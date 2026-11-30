import { isUtf8 } from "node:buffer";
import { closeSync, promises as fs, fstatSync, openSync, readSync } from "node:fs";
import path from "node:path";
import {
  type CorruptedItem,
  formatCorruptedArrayError,
  isPlainObject,
  parseMaybeJsonArray,
  TOOL_VALIDATION_EXAMPLES,
  withValidationExample,
} from "../utils/arg-validation.js";
import {
  type ExecResult,
  execBinaryAsync,
  isRipgrepAvailable,
  withNonInteractiveGitEnv,
} from "../utils/exec-utils.js";
import {
  DEFAULT_IGNORE_DIRS,
  globToRegExp,
  isLikelyBinary,
  resolvePath,
  toPosixPath,
  walkFiles,
} from "../utils/fs-utils.js";
import { rankFuzzyPaths } from "../utils/fuzzy-match.js";
import { listSearchableFiles, type SearchableFilesResult } from "../utils/ignore-walk.js";
import {
  computeWaterFillBudgets,
  DEFAULT_INLINE_MAX_BYTES,
  fitSectionsToByteBudget,
  sliceSafeChars,
} from "../utils/output-filter.js";
import { reserveSpill } from "../utils/spill.js";
import { getFileOutline, type SymbolEntry } from "./read-slices.js";

export type SearchQueryType = "text" | "regex" | "glob" | "fuzzy" | "git" | "def" | "refs";

export interface SearchQuery {
  type: SearchQueryType;
  pattern: string;
  path?: string;
  glob?: string;
  fileType?: string;
  multiline?: boolean;
  outputMode?: "content" | "files_with_matches" | "count";
  sortBy?: "path" | "mtime";
  caseSensitive?: boolean;
  contextLines?: number;
  maxResults?: number;
}

export interface BatchSearchInput {
  cwd?: string;
  queries: SearchQuery[];
  maxChars?: number;
}

export const MAX_CONTEXT_LINES = 10;
const DEFAULT_BATCH_SEARCH_CALL_TIMEOUT_MS = 60_000;
const DEFAULT_WALK_TIMEOUT_MS = 12_000;
const DEFAULT_WALK_MAX_DIRS = 20_000;

export interface BatchSearchRuntimeOptions {
  forceNodeFallback?: boolean;
  /**
   * Always use ripgrep's count pass followed by a line pass: no single-pass attempt and no
   * in-process search.
   */
  forceTwoPassRg?: boolean;
  /** Keep text searches on ripgrep even where the in-process search would answer them. */
  disableInProcessSearch?: boolean;
  /** Time limit of one in-process search (default 15 ms); tests raise it. */
  inProcessTimeoutMs?: number;
  /** Wall-clock soft budget for the entire batch_search call (default 60_000 ms). */
  callTimeoutMs?: number;
  /** Soft wall-clock budget for each walkFiles scan (default 12_000 ms). */
  walkTimeoutMs?: number;
  /** Max directories visited per walkFiles scan (default 20_000). */
  walkMaxDirs?: number;
}

interface QueryBudgetContext {
  callDeadline: number;
  walkTimeoutMs: number;
  walkMaxDirs: number;
  /** False keeps directory searches on the count pass + line pass. */
  rgSinglePass?: boolean;
  /** False keeps text searches on ripgrep. */
  inProcessSearch?: boolean;
  inProcessTimeoutMs?: number;
  /** Per-call cache of the files the in-process text searches listed and read. */
  inProcessCache?: InProcessCallCache;
  /** Estimated time of the in-process searches this call has taken on so far. */
  inProcessPlannedMs?: number;
  /** Per-call cache of parsed files shared by `def` / `refs` queries. */
  symbolFiles?: Map<string, Promise<SymbolFile | null>>;
}

interface SymbolFile {
  lines: string[];
  symbols: SymbolEntry[];
}

function getRemainingMs(deadline: number): number {
  return Math.max(0, deadline - Date.now());
}

function getEffectiveWalkTimeoutMs(budget: QueryBudgetContext): number {
  return Math.min(budget.walkTimeoutMs, getRemainingMs(budget.callDeadline));
}

const READONLY_GIT_SUBCOMMANDS = new Set([
  "status",
  "diff",
  "log",
  "show",
  "branch",
  "rev-parse",
  "ls-files",
  "blame",
  "shortlog",
  "describe",
  "tag",
  "remote",
]);

const FORBIDDEN_GIT_GLOBAL_FLAGS = new Set([
  "-c",
  "--config",
  "--config-env",
  "--exec-path",
  "--ext-diff",
  "--textconv",
  "--output",
  "--exec",
  "--upload-pack",
  "--git-dir",
  "--work-tree",
]);

// `--no-index` turns `git diff` into a plain two-path diff that reads files outside the
// repository. Git may accept unambiguous abbreviations of long options, so reject every
// prefix down to `--no-i` while keeping unrelated flags such as `--no-indent-heuristic`.
const GIT_NO_INDEX_FLAG = "--no-index";
const GIT_NO_INDEX_MIN_PREFIX = "--no-i".length;

function isGitNoIndexFlag(flagName: string): boolean {
  return flagName.length >= GIT_NO_INDEX_MIN_PREFIX && GIT_NO_INDEX_FLAG.startsWith(flagName);
}

const ALLOWED_BRANCH_BOOL_FLAGS = new Set([
  "--all",
  "--remotes",
  "--verbose",
  "--list",
  "--show-current",
  "--no-abbrev",
  "--no-color",
  "--ignore-case",
  "--omit-empty",
  "--no-column",
  "--quiet",
]);

const ALLOWED_BRANCH_EQ_ONLY_OPTIONAL_FLAGS = new Set(["--abbrev", "--color", "--column"]);

const ALLOWED_BRANCH_COMMIT_OPTIONAL_FLAGS = new Set(["--merged", "--no-merged"]);

const ALLOWED_BRANCH_COMMIT_VALUE_FLAGS = new Set(["--contains", "--no-contains", "--points-at"]);

const ALLOWED_BRANCH_VALUE_FLAGS = new Set([
  "--contains",
  "--no-contains",
  "--points-at",
  "--sort",
  "--format",
]);

const ALLOWED_BRANCH_SHORT_CHARS = new Set(["a", "r", "v", "l", "q", "i"]);

const ALLOWED_TAG_BOOL_FLAGS = new Set([
  "--list",
  "--no-color",
  "--ignore-case",
  "--omit-empty",
  "--no-column",
]);

const ALLOWED_TAG_EQ_ONLY_OPTIONAL_FLAGS = new Set(["--color", "--column"]);

const ALLOWED_TAG_COMMIT_OPTIONAL_FLAGS = new Set(["--merged", "--no-merged"]);

const ALLOWED_TAG_COMMIT_VALUE_FLAGS = new Set(["--contains", "--no-contains", "--points-at"]);

const ALLOWED_TAG_VALUE_FLAGS = new Set([
  "--contains",
  "--no-contains",
  "--points-at",
  "--sort",
  "--format",
]);

const ALLOWED_TAG_SHORT_CHARS = new Set(["l", "i"]);

const ALLOWED_REMOTE_SUBCOMMANDS = new Set(["show", "get-url"]);

export function tokenizeArgs(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }

  if (quote) {
    throw new Error("Unterminated quote in git query");
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export function validateReadonlyGitArgs(pattern: string): string[] {
  const rawTokens = tokenizeArgs(pattern.trim());
  const tokens = rawTokens[0] === "git" ? rawTokens.slice(1) : rawTokens;
  if (tokens.length === 0) {
    throw new Error("Empty git query. Example: 'status --short' or 'log -n 5 --oneline'");
  }

  const subcmd = tokens[0]!;
  if (subcmd.startsWith("-")) {
    throw new Error(`Git query must start with a read-only subcommand (got '${subcmd}')`);
  }
  if (!READONLY_GIT_SUBCOMMANDS.has(subcmd)) {
    throw new Error(
      `Git subcommand '${subcmd}' is not allowed in batch_search (read-only only: ${[...READONLY_GIT_SUBCOMMANDS].join(", ")})`,
    );
  }

  const rest = tokens.slice(1);
  for (const arg of rest) {
    if (arg === "&&" || arg === "||" || arg === ";" || arg === "|") {
      throw new Error(
        `Shell operator '${arg}' is not supported in git queries; split chained commands into separate batch_search queries`,
      );
    }
    const flagName = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
    if (
      FORBIDDEN_GIT_GLOBAL_FLAGS.has(flagName) ||
      arg.startsWith("--output=") ||
      flagName === "--ext" ||
      flagName.startsWith("--ext-") ||
      flagName.startsWith("--textc") ||
      (arg.startsWith("-c") && arg.length > 2)
    ) {
      throw new Error(`Flag '${arg}' is not allowed in read-only git query`);
    }
    if (isGitNoIndexFlag(flagName)) {
      throw new Error(
        `Flag '${arg}' is not allowed in read-only git query (--no-index compares paths outside the repository)`,
      );
    }
  }

  if (subcmd === "status") {
    for (const arg of rest) {
      if (arg === "--") break;
      if (arg.startsWith("--")) {
        const flagName = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
        if (flagName.startsWith("--v")) {
          throw new Error(
            `Flag '${arg}' is not allowed in read-only git status query (verbose status executes diff textconv; use 'diff' instead)`,
          );
        }
      } else if (arg.startsWith("-") && arg.length > 1) {
        for (const ch of arg.slice(1)) {
          // -u[<mode>] and -M[<n>] consume the remainder of the token as their value
          if (ch === "u" || ch === "M") break;
          if (ch === "v") {
            throw new Error(
              `Flag '${arg}' is not allowed in read-only git status query (verbose status executes diff textconv; use 'diff' instead)`,
            );
          }
        }
      }
    }
  } else if (subcmd === "branch") {
    let hasListFlag = false;
    let expectValue = false;
    let expectNonFlagCommit = false;
    for (const arg of rest) {
      if (expectValue) {
        expectValue = false;
        continue;
      }
      if (expectNonFlagCommit) {
        expectNonFlagCommit = false;
        if (arg.startsWith("-")) {
          throw new Error(`Expected commit ref after commit filter flag (got '${arg}')`);
        }
        continue;
      }
      if (arg === "--") {
        if (!hasListFlag) {
          throw new Error(
            "Positional branch arguments are only allowed with --list in read-only mode",
          );
        }
        break;
      }
      if (arg.startsWith("--")) {
        const eqIdx = arg.indexOf("=");
        const flagName = eqIdx !== -1 ? arg.slice(0, eqIdx) : arg;
        if (eqIdx !== -1) {
          if (
            !ALLOWED_BRANCH_VALUE_FLAGS.has(flagName) &&
            !ALLOWED_BRANCH_EQ_ONLY_OPTIONAL_FLAGS.has(flagName) &&
            !ALLOWED_BRANCH_COMMIT_OPTIONAL_FLAGS.has(flagName)
          ) {
            throw new Error(`Flag '${arg}' is not allowed in read-only git branch query`);
          }
        } else if (ALLOWED_BRANCH_COMMIT_VALUE_FLAGS.has(flagName)) {
          expectNonFlagCommit = true;
          hasListFlag = true;
        } else if (ALLOWED_BRANCH_COMMIT_OPTIONAL_FLAGS.has(flagName)) {
          expectNonFlagCommit = true;
          hasListFlag = true;
        } else if (ALLOWED_BRANCH_VALUE_FLAGS.has(flagName)) {
          expectValue = true;
        } else if (
          !ALLOWED_BRANCH_BOOL_FLAGS.has(flagName) &&
          !ALLOWED_BRANCH_EQ_ONLY_OPTIONAL_FLAGS.has(flagName)
        ) {
          throw new Error(`Flag '${arg}' is not allowed in read-only git branch query`);
        }
        if (
          flagName === "--list" ||
          ALLOWED_BRANCH_COMMIT_OPTIONAL_FLAGS.has(flagName) ||
          ALLOWED_BRANCH_COMMIT_VALUE_FLAGS.has(flagName)
        ) {
          hasListFlag = true;
        }
      } else if (arg.startsWith("-") && arg.length > 1) {
        for (const ch of arg.slice(1)) {
          if (!ALLOWED_BRANCH_SHORT_CHARS.has(ch)) {
            throw new Error(`Flag '${arg}' is not allowed in read-only git branch query`);
          }
          if (ch === "l") hasListFlag = true;
        }
      } else if (!hasListFlag) {
        throw new Error(
          `Positional branch argument '${arg}' is only allowed with --list in read-only mode`,
        );
      }
    }
  } else if (subcmd === "tag") {
    let allowsPositionals = false;
    let expectValue = false;
    let expectNonFlagCommit = false;
    for (const arg of rest) {
      if (expectValue) {
        expectValue = false;
        continue;
      }
      if (expectNonFlagCommit) {
        expectNonFlagCommit = false;
        if (arg.startsWith("-")) {
          throw new Error(`Expected commit ref after commit filter flag (got '${arg}')`);
        }
        continue;
      }
      if (arg === "--") {
        if (!allowsPositionals) {
          throw new Error(
            "Positional tag arguments are only allowed with --list in read-only mode",
          );
        }
        break;
      }
      if (arg.startsWith("--")) {
        const eqIdx = arg.indexOf("=");
        const flagName = eqIdx !== -1 ? arg.slice(0, eqIdx) : arg;
        if (eqIdx !== -1) {
          if (
            !ALLOWED_TAG_VALUE_FLAGS.has(flagName) &&
            !ALLOWED_TAG_EQ_ONLY_OPTIONAL_FLAGS.has(flagName) &&
            !ALLOWED_TAG_COMMIT_OPTIONAL_FLAGS.has(flagName)
          ) {
            throw new Error(`Flag '${arg}' is not allowed in read-only git tag query`);
          }
        } else if (ALLOWED_TAG_COMMIT_VALUE_FLAGS.has(flagName)) {
          expectNonFlagCommit = true;
          allowsPositionals = true;
        } else if (ALLOWED_TAG_COMMIT_OPTIONAL_FLAGS.has(flagName)) {
          expectNonFlagCommit = true;
          allowsPositionals = true;
        } else if (ALLOWED_TAG_VALUE_FLAGS.has(flagName)) {
          expectValue = true;
        } else if (
          !ALLOWED_TAG_BOOL_FLAGS.has(flagName) &&
          !ALLOWED_TAG_EQ_ONLY_OPTIONAL_FLAGS.has(flagName)
        ) {
          throw new Error(`Flag '${arg}' is not allowed in read-only git tag query`);
        }
        if (
          flagName === "--list" ||
          ALLOWED_TAG_COMMIT_OPTIONAL_FLAGS.has(flagName) ||
          ALLOWED_TAG_COMMIT_VALUE_FLAGS.has(flagName)
        ) {
          allowsPositionals = true;
        }
      } else if (arg.startsWith("-") && arg.length > 1) {
        if (/^-n\d*$/.test(arg)) {
          allowsPositionals = true;
        } else {
          for (const ch of arg.slice(1)) {
            if (!ALLOWED_TAG_SHORT_CHARS.has(ch)) {
              throw new Error(`Flag '${arg}' is not allowed in read-only git tag query`);
            }
            if (ch === "l") allowsPositionals = true;
          }
        }
      } else if (!allowsPositionals) {
        throw new Error(
          `Positional tag argument '${arg}' is only allowed with --list in read-only mode`,
        );
      }
    }
  } else if (subcmd === "remote") {
    let remoteSubcmd: string | null = null;
    for (const arg of rest) {
      if (!remoteSubcmd) {
        if (arg === "-v" || arg === "--verbose") continue;
        if (arg.startsWith("-")) {
          throw new Error(`Flag '${arg}' is not allowed in read-only git remote query`);
        }
        if (!ALLOWED_REMOTE_SUBCOMMANDS.has(arg)) {
          throw new Error(`Mutating git remote subcommand '${arg}' is not allowed`);
        }
        remoteSubcmd = arg;
      } else if (arg.startsWith("-")) {
        const okFlag =
          (remoteSubcmd === "show" && arg === "-n") ||
          (remoteSubcmd === "get-url" && (arg === "--push" || arg === "--all"));
        if (!okFlag) {
          throw new Error(`Flag '${arg}' is not allowed for read-only git remote ${remoteSubcmd}`);
        }
      } else if (
        arg.includes("://") ||
        arg.includes(":") ||
        arg.includes("/") ||
        arg.includes("\\")
      ) {
        throw new Error(
          `Remote target '${arg}' must be a configured remote name, not a URL or path`,
        );
      }
    }
  }

  return ["--no-pager", subcmd, ...rest];
}

const FILE_TYPE_GLOBS: Record<string, string[]> = {
  ts: ["*.ts", "*.tsx", "*.mts", "*.cts"],
  typescript: ["*.ts", "*.tsx", "*.mts", "*.cts"],
  js: ["*.js", "*.jsx", "*.mjs", "*.cjs"],
  javascript: ["*.js", "*.jsx", "*.mjs", "*.cjs"],
  py: ["*.py", "*.pyi"],
  python: ["*.py", "*.pyi"],
  go: ["*.go"],
  gd: ["*.gd"],
  gdscript: ["*.gd"],
  rust: ["*.rs"],
  rs: ["*.rs"],
  java: ["*.java"],
  kt: ["*.kt", "*.kts"],
  kotlin: ["*.kt", "*.kts"],
  c: ["*.c", "*.h"],
  cpp: ["*.cc", "*.cpp", "*.cxx", "*.hpp", "*.hh", "*.hxx", "*.h"],
  cs: ["*.cs"],
  csharp: ["*.cs"],
  swift: ["*.swift"],
  rb: ["*.rb"],
  ruby: ["*.rb"],
  php: ["*.php"],
  css: ["*.css", "*.scss", "*.sass", "*.less"],
  html: ["*.html", "*.htm"],
  vue: ["*.vue"],
  svelte: ["*.svelte"],
  md: ["*.md", "*.mdx", "*.markdown"],
  markdown: ["*.md", "*.mdx", "*.markdown"],
  json: ["*.json", "*.jsonc"],
  yaml: ["*.yml", "*.yaml"],
  yml: ["*.yml", "*.yaml"],
  toml: ["*.toml"],
  xml: ["*.xml"],
  sql: ["*.sql"],
  sh: ["*.sh", "*.bash", "*.zsh"],
  shell: ["*.sh", "*.bash", "*.zsh"],
};

function resolveFileTypeGlobs(fileType?: string): string[] | null {
  if (fileType === undefined) return null;
  if (typeof fileType !== "string") throw new Error("fileType must be a string");
  const key = fileType.trim().toLowerCase().replace(/^\./, "");
  if (!key) return null;
  const mapped = FILE_TYPE_GLOBS[key];
  if (Object.hasOwn(FILE_TYPE_GLOBS, key)) return mapped!;
  if (/^[a-z0-9]+$/i.test(key)) return [`*.${key}`];
  throw new Error(`Unsupported fileType '${fileType}'`);
}

function fileTypeMatcher(fileType?: string): (file: string) => boolean {
  const matchers = (resolveFileTypeGlobs(fileType) ?? []).map(globToRegExp);
  return (file) =>
    matchers.length === 0 || matchers.some((matcher) => matcher.test(path.basename(file)));
}

interface SearchLine {
  lineNumber: number;
  text: string;
  isMatch: boolean;
  matchStart?: number;
  matchEnd?: number;
}

interface MatchedLineInfo {
  lineIndex: number;
  matchStart?: number;
  matchEnd?: number;
  /** Byte range of the line in the file (without its line feed), set by the byte matcher. */
  byteStart?: number;
  byteEnd?: number;
}

interface FileMatches {
  file: string;
  lines: SearchLine[];
  count?: number;
}

/** Directories whose contents every ripgrep search skips unless the query targets them. */
const RG_DEFAULT_EXCLUDED_DIRS = [
  "node_modules",
  ".git",
  "dist",
  "build",
  "target",
  "coverage",
  "__pycache__",
  ".venv",
  ".next",
] as const;

// A directory search needs the matching files in path order (ripgrep reports them in thread
// order) and then their lines. Two ripgrep runs give that for any result size: a count pass, then
// a line pass over the chosen files. On a small tree, launching ripgrep costs more than the
// search, so one run that prints the lines of every matching file is tried first:
// - it runs with `--sort path` (one thread, files in path order), which is the faster mode on a
//   small tree and puts the files the result keeps at the start of the output;
// - complete output answers the query with that single run;
// - an attempt that prints more than its limit is stopped at once; the count pass then decides
//   which files are kept, and the line pass is skipped when their lines had arrived whole;
// - a tree that one thread scans slowly is remembered and goes straight to the two passes for a
//   while, so larger trees keep ripgrep's parallel scan.
// The attempt never changes a result: `forceTwoPassRg` gives the same text (see the tests).
/** The single-pass attempt is stopped after this long. */
const RG_SINGLE_PASS_TIMEOUT_MS = 40;
/** A complete attempt slower than this is used, but marks its search root as slow. */
const RG_SINGLE_PASS_SLOW_MS = 20;
/** Output limit of the single-pass attempt. */
const RG_SINGLE_PASS_MAX_OUTPUT_BYTES = 256 * 1024;
/** How long a slow search root skips the single-pass attempt. */
const RG_SLOW_ROOT_TTL_MS = 5 * 60_000;
/** The same for a time limit hit while other queries were running (see `soloProbe`). */
const BUSY_ROOT_TTL_MS = 10_000;
const RG_SLOW_ROOTS_MAX = 256;

// Queries of one call run side by side and delay each other, so the time one of them took says
// little about its search root. A timing only counts in full when the query ran alone.
let activeQueries = 0;
let queryStarts = 0;

/** Returns a check that no other query ran since this call (to be made inside a query). */
function soloProbe(): () => boolean {
  const alone = activeQueries <= 1;
  const starts = queryStarts;
  return () => alone && queryStarts === starts;
}
const rgSlowRoots = new Map<string, number>();

function isSlowRgRoot(key: string): boolean {
  const until = rgSlowRoots.get(key);
  if (until === undefined) return false;
  if (Date.now() < until) return true;
  rgSlowRoots.delete(key);
  return false;
}

function markSlowRgRoot(key: string, ttlMs: number): void {
  if (rgSlowRoots.size >= RG_SLOW_ROOTS_MAX) rgSlowRoots.clear();
  rgSlowRoots.set(key, Date.now() + ttlMs);
}

/** Test hook: forget which search roots were too slow for the single-pass attempt. */
export function resetRgSinglePassState(): void {
  rgSlowRoots.clear();
}

async function runTextOrRegexWithRg(
  query: SearchQuery,
  searchRoot: string,
  baseCwd: string,
  budget: QueryBudgetContext,
): Promise<{
  files: FileMatches[];
  totalMatches: number;
  truncated: boolean;
  budgetExceeded?: boolean;
}> {
  const maxResults = clampInt(query.maxResults, 1, 200, 40);
  const contextLines = clampInt(query.contextLines, 0, MAX_CONTEXT_LINES, 0);
  const summary = query.outputMode === "count" || query.outputMode === "files_with_matches";
  const typeGlobs = resolveFileTypeGlobs(query.fileType);
  const matchesType = fileTypeMatcher(query.fileType);
  const fileStat = await fs.stat(searchRoot);
  const isFileTarget = fileStat.isFile();
  if (isFileTarget) {
    if (typeGlobs && !matchesType(searchRoot)) {
      return { files: [], totalMatches: 0, truncated: false };
    }
    if (fileStat.size > 2 * 1024 * 1024) {
      return { files: [], totalMatches: 0, truncated: false };
    }
    if (query.glob) {
      const negated = query.glob.startsWith("!");
      const rawGlob = negated ? query.glob.slice(1) : query.glob;
      const globRe = globToRegExp(rawGlob);
      const relPosix = relativeFile(baseCwd, searchRoot);
      const matched = globRe.test(relPosix) || globRe.test(path.basename(searchRoot));
      if (negated ? matched : !matched) {
        return { files: [], totalMatches: 0, truncated: false };
      }
    }
    const fh = await fs.open(searchRoot, "r");
    try {
      const head = Buffer.alloc(Math.min(fileStat.size, 8192));
      const { bytesRead } = await fh.read(head, 0, head.length, 0);
      if (isLikelyBinary(head.subarray(0, bytesRead))) {
        return { files: [], totalMatches: 0, truncated: false };
      }
    } finally {
      await fh.close();
    }
  }
  const perFileCap = isFileTarget ? maxResults : Math.min(maxResults, 50);

  const args = ["--no-config", "--no-messages", "--max-filesize", "2M", "--crlf"];
  if (query.multiline) args.push("--multiline", "--multiline-dotall");
  if (typeGlobs) {
    for (const glob of typeGlobs) args.push("--type-add", `agyfilter:${glob}`);
    args.push("--type", "agyfilter");
  }

  if (query.type === "text") {
    args.push("--fixed-strings");
  }
  if (query.caseSensitive === false) {
    args.push("--ignore-case");
  }
  if (query.glob) {
    args.push(`--glob=${query.glob}`);
  }
  // Always skip heavy vendor/build noise directories unless explicitly targeted
  // by searchRoot (including paths outside baseCwd) or a positive query.glob.
  // Emit default exclusions AFTER user query.glob so positive globs like `*.mjs`
  // cannot override them under ripgrep's last-match-wins precedence.
  const relNative = path.relative(baseCwd, searchRoot);
  const relRoot = toPosixPath(relNative);
  const isInsideBaseCwd =
    relRoot === "" || (relRoot !== ".." && !relRoot.startsWith("../") && !path.isAbsolute(relRoot));
  // Pass a cwd-relative search target when inside baseCwd so ripgrep matches
  // anchored globs (e.g. `dist/*.mjs`, `{dist,src}/*.mjs`, `!src/**`) even
  // when baseCwd traverses a symlink (e.g. macOS `/var` -> `/private/var`).
  const rgSearchTarget = isInsideBaseCwd
    ? !relNative
      ? "."
      : relNative === "-"
        ? `.${path.sep}-`
        : relNative
    : searchRoot;
  const rootSegments = isInsideBaseCwd
    ? relRoot
      ? relRoot.split("/")
      : []
    : toPosixPath(searchRoot).split("/").filter(Boolean);
  const positiveGlob = query.glob && !query.glob.startsWith("!") ? query.glob : null;
  for (const dir of RG_DEFAULT_EXCLUDED_DIRS) {
    if (!rootSegments.includes(dir) && !(positiveGlob && globTargetsDir(positiveGlob, dir))) {
      args.push(`--glob=!**/${dir}/**`);
    }
  }

  let rgTimedOut = false;
  const runRg = async (
    runArgs: string[],
    opts?: {
      allowPartialError?: boolean;
      /** Tighter limits for the single-pass attempt. */
      limits?: { timeoutMs: number; maxOutputBytes: number };
      /** Leave `rgTimedOut` alone: the caller decides whether this run's timeout counts. */
      deferTimeoutFlag?: boolean;
    },
  ): Promise<ExecResult> => {
    const remainingMs = getRemainingMs(budget.callDeadline);
    if (remainingMs <= 0) {
      if (!opts?.deferTimeoutFlag) rgTimedOut = true;
      return {
        exitCode: null,
        signal: null,
        timedOut: true,
        durationMs: 0,
        stdout: "",
        stderr: "",
        truncated: false,
      };
    }
    const res = await execBinaryAsync("rg", runArgs, {
      cwd: baseCwd,
      timeoutMs: opts?.limits
        ? Math.max(1, Math.min(opts.limits.timeoutMs, remainingMs))
        : Math.max(250, Math.min(15_000, remainingMs)),
      maxOutputBytes: opts?.limits?.maxOutputBytes ?? 2 * 1024 * 1024,
      // The attempt is abandoned once it runs or prints more than it may: stop it there
      ...(opts?.limits ? { killOnTruncate: true, minTimeoutMs: 1 } : {}),
    });
    if (res.timedOut && !opts?.deferTimeoutFlag) {
      rgTimedOut = true;
    }
    if (res.error) {
      throw new Error(`rg spawn error: ${res.error}`);
    }
    // rg exit code 0 = matches found, 1 = no matches, 2 = error (e.g. bad regex or ENOENT).
    // In Pass 2 over explicit files from Pass 1, the regex is already validated; exit code 2
    // with empty stderr (--no-messages) means a listed file vanished mid-search while stdout
    // still carries valid JSON matches for the remaining files.
    if (res.exitCode === 2 && !(opts?.allowPartialError && !res.stderr.trim())) {
      throw new Error(res.stderr.trim() || `rg failed for pattern: ${query.pattern}`);
    }
    return res;
  };
  const cutShort = (res: ExecResult): boolean =>
    res.truncated || res.timedOut || res.exitCode === null;

  if (summary) {
    const res = await runRg([
      ...args,
      ...(query.outputMode === "count"
        ? [query.multiline ? "--count-matches" : "--count", "--with-filename", "--null"]
        : ["--files-with-matches", "--null"]),
      "--",
      query.pattern,
      rgSearchTarget,
    ]);
    const files: FileMatches[] = [];
    const out = res.stdout;
    let pos = 0;
    while (pos < out.length) {
      const nul = out.indexOf("\0", pos);
      if (nul === -1) break;
      const rawFile = out.slice(pos, nul);
      let count = 0;
      if (query.outputMode === "count") {
        const nl = out.indexOf("\n", nul + 1);
        if (nl === -1) break;
        const rawCount = out.slice(nul + 1, nl).trim();
        count = Number(rawCount);
        pos = nl + 1;
      } else {
        pos = nul + 1;
      }
      if (!rawFile || !matchesType(rawFile)) continue;
      files.push({
        file: relativeFile(baseCwd, rawFile),
        lines: [],
        count: Number.isFinite(count) ? count : 0,
      });
    }
    files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
    return {
      files: files.slice(0, maxResults),
      totalMatches: 0,
      truncated: files.length > maxResults || cutShort(res),
      ...(rgTimedOut ? { budgetExceeded: true } : {}),
    };
  }

  // Request perFileCap + 1 so hitting the per-file cap still shows as `truncated`.
  const maxCountArgs = query.multiline ? [] : ["--max-count", String(perFileCap + 1)];
  let chosen: Array<{ rawFile: string; relFile: string; count: number }>;
  let truncated = false;
  /** True once `byFile` holds the lines of every chosen file. */
  let linesLoaded = false;
  /** Files whose lines arrived whole in a single-pass attempt that was cut short. */
  let attemptEndedFiles: Set<string> | null = null;

  const byFile = new Map<string, Map<number, SearchLine>>();
  interface JsonPassStats {
    /** Match events per file as ripgrep printed its path: what `--count` reports for it. */
    matchEvents: Map<string, { relFile: string; count: number }>;
    /** Files (relative to cwd) whose closing event arrived. */
    endedFiles: Set<string>;
    sawBinaryStop: boolean;
  }
  /** Adds the match and context lines of one `rg --json` output to `byFile`. */
  const ingestJson = (stdout: string, stats?: JsonPassStats): void => {
    for (const rawLine of stdout.split("\n")) {
      if (!rawLine.trim()) continue;
      let ev: {
        type?: string;
        data?: {
          path?: { text?: string; bytes?: string };
          binary_offset?: number | null;
          line_number?: number;
          lines?: { text?: string; bytes?: string };
          submatches?: Array<{ start?: number; end?: number }>;
        };
      };
      try {
        ev = JSON.parse(rawLine);
      } catch {
        continue;
      }
      if (ev.type !== "match" && ev.type !== "context" && ev.type !== "end") continue;
      const rawFile =
        ev.data?.path?.text ??
        (ev.data?.path?.bytes
          ? Buffer.from(ev.data.path.bytes, "base64").toString("utf8")
          : undefined);
      if (ev.type === "end") {
        if (stats && rawFile) {
          stats.endedFiles.add(relativeFile(baseCwd, rawFile));
          // ripgrep stopped reading this file at a NUL byte
          if (typeof ev.data?.binary_offset === "number") stats.sawBinaryStop = true;
        }
        continue;
      }
      const lineNumber = ev.data?.line_number;
      const rawBuf = ev.data?.lines?.bytes ? Buffer.from(ev.data.lines.bytes, "base64") : null;
      const rawText = ev.data?.lines?.text ?? (rawBuf ? rawBuf.toString("utf8") : "");
      if (!rawFile || typeof lineNumber !== "number") continue;

      const relFile = relativeFile(baseCwd, rawFile);
      let lineMap = byFile.get(relFile);
      if (!lineMap) {
        lineMap = new Map<number, SearchLine>();
        byFile.set(relFile, lineMap);
      }
      const isMatch = ev.type === "match";
      if (isMatch && stats) {
        const seen = stats.matchEvents.get(rawFile);
        if (seen) seen.count += 1;
        else stats.matchEvents.set(rawFile, { relFile, count: 1 });
      }
      const submatchRanges: Array<{ start: number; end: number }> = [];
      if (isMatch && Array.isArray(ev.data?.submatches) && ev.data.submatches.length > 0) {
        let utf8Buf = rawBuf;
        const isAsciiOnly = !utf8Buf && Buffer.byteLength(rawText, "utf8") === rawText.length;
        const byteToChar = (byteOffset: number): number => {
          if (byteOffset <= 0) return 0;
          if (isAsciiOnly) return Math.min(byteOffset, rawText.length);
          if (!utf8Buf) utf8Buf = Buffer.from(rawText, "utf8");
          const clamped = Math.min(byteOffset, utf8Buf.length);
          return utf8Buf.subarray(0, clamped).toString("utf8").length;
        };
        for (const sm of ev.data.submatches) {
          if (typeof sm?.start !== "number") continue;
          const start = byteToChar(sm.start);
          const end = typeof sm.end === "number" ? Math.max(start, byteToChar(sm.end)) : start;
          submatchRanges.push({ start, end });
        }
      }

      const lineText = rawText.replace(/\r?\n$/, "");
      // A multiline match event spans several lines; each one counts as a match.
      const segments = isMatch && query.multiline ? lineText.split(/\r?\n/) : [lineText];
      let segStart = 0;
      for (const [offset, text] of segments.entries()) {
        const segEnd = segStart + text.length;
        const line = lineNumber + offset;
        if (!lineMap.get(line)?.isMatch) {
          let matchStart: number | undefined;
          let matchEnd: number | undefined;
          if (isMatch && submatchRanges.length > 0) {
            const hit = submatchRanges.find((r) =>
              r.start === r.end
                ? r.start >= segStart && r.start <= segEnd
                : r.start <= segEnd && r.end > segStart,
            );
            if (hit) {
              matchStart = Math.max(0, Math.min(hit.start - segStart, text.length));
              matchEnd = Math.max(matchStart, Math.min(hit.end - segStart, text.length));
            }
          }
          lineMap.set(line, {
            lineNumber: line,
            text,
            isMatch,
            ...(matchStart !== undefined ? { matchStart, matchEnd } : {}),
          });
        }
        segStart = segEnd;
        if (rawText[segStart] === "\r" && rawText[segStart + 1] === "\n") {
          segStart += 2;
        } else if (rawText[segStart] === "\n") {
          segStart += 1;
        }
      }
    }
  };

  if (isFileTarget) {
    // Single-file searches have no multi-file thread ordering nondeterminism;
    // skip the counting pass to avoid spawning rg twice.
    chosen = [
      {
        rawFile: searchRoot,
        relFile: relativeFile(baseCwd, searchRoot),
        count: Number.POSITIVE_INFINITY,
      },
    ];
  } else {
    // rg reports files in thread order, so the kept files are chosen from per-file
    // counts in path order, and only those files are searched for lines.
    let counted: Array<{ rawFile: string; relFile: string; count: number }> | null = null;
    let countsCutShort = false;

    // Single-pass attempt (see RG_SINGLE_PASS_TIMEOUT_MS)
    const slowRootKey = `${baseCwd}\0${searchRoot}`;
    if (budget.rgSinglePass !== false && !isSlowRgRoot(slowRootKey)) {
      const attemptBudgetMs = getRemainingMs(budget.callDeadline);
      const ranAlone = soloProbe();
      const attempt = await runRg(
        [
          ...args,
          ...maxCountArgs,
          "--json",
          "--sort",
          "path",
          ...(contextLines > 0 ? ["-C", String(contextLines)] : []),
          "--",
          query.pattern,
          rgSearchTarget,
        ],
        {
          limits: {
            timeoutMs: RG_SINGLE_PASS_TIMEOUT_MS,
            maxOutputBytes: RG_SINGLE_PASS_MAX_OUTPUT_BYTES,
          },
          deferTimeoutFlag: true,
        },
      );
      // A tree this slow to scan on one thread goes straight to the parallel count pass for a
      // while (a complete answer is still used); only briefly when other queries were running
      if (attempt.timedOut && attemptBudgetMs > RG_SINGLE_PASS_TIMEOUT_MS) {
        markSlowRgRoot(slowRootKey, ranAlone() ? RG_SLOW_ROOT_TTL_MS : BUSY_ROOT_TTL_MS);
      } else if (!cutShort(attempt) && attempt.durationMs > RG_SINGLE_PASS_SLOW_MS && ranAlone()) {
        markSlowRgRoot(slowRootKey, RG_SLOW_ROOT_TTL_MS);
      }
      const stats: JsonPassStats = {
        matchEvents: new Map(),
        endedFiles: new Set(),
        sawBinaryStop: false,
      };
      ingestJson(attempt.stdout, stats);
      if (stats.sawBinaryStop) {
        // The line pass reads an explicitly named binary file past the NUL byte at which
        // a directory scan stops; leave such results to the two passes.
      } else if (!cutShort(attempt)) {
        // Complete output: the match events per file are what `--count` reports
        counted = [];
        for (const [rawFile, { relFile, count }] of stats.matchEvents) {
          if (!matchesType(rawFile)) continue;
          counted.push({ rawFile, relFile, count });
        }
        linesLoaded = true;
      } else {
        // Cut short: the count pass decides which files are kept; files whose output
        // arrived whole need no line pass.
        attemptEndedFiles = stats.endedFiles;
      }
    }

    if (!counted) {
      const counts = await runRg([
        ...args,
        ...maxCountArgs,
        "--count",
        "--with-filename",
        "--null",
        "--",
        query.pattern,
        rgSearchTarget,
      ]);
      countsCutShort = cutShort(counts);
      counted = [];
      // The text after the last newline is empty or a record cut by the output budget.
      for (const record of counts.stdout.split("\n").slice(0, -1)) {
        const sep = record.lastIndexOf("\0");
        const count = Number(record.slice(sep + 1));
        if (sep <= 0 || !Number.isInteger(count) || count <= 0) continue;
        const rawFile = record.slice(0, sep);
        if (!matchesType(rawFile)) continue;
        counted.push({ rawFile, relFile: relativeFile(baseCwd, rawFile), count });
      }
    }
    counted.sort((a, b) => (a.relFile < b.relFile ? -1 : a.relFile > b.relFile ? 1 : 0));

    // A multiline count is a lower bound on the matched lines, so the chosen files
    // still cover maxResults.
    chosen = [];
    let coveredMatches = 0;
    for (const item of counted) {
      if (coveredMatches >= maxResults) break;
      chosen.push(item);
      coveredMatches += query.multiline ? item.count : Math.min(item.count, perFileCap);
    }
    truncated = countsCutShort || chosen.length < counted.length;
    if (chosen.length === 0) {
      return {
        files: [],
        totalMatches: 0,
        truncated,
        ...(rgTimedOut ? { budgetExceeded: true } : {}),
      };
    }
    if (!linesLoaded) {
      const ended = attemptEndedFiles;
      if (ended && chosen.every((item) => ended.has(item.relFile))) {
        linesLoaded = true;
      } else {
        // Lines of a cut-short attempt that the line pass will read again
        byFile.clear();
      }
    }
  }

  // Pass compact relative paths (when inside baseCwd) and chunk arguments so
  // large maxResults batches stay well below Windows' 32 KB CreateProcess limit.
  const toRgArgPath = (rawFile: string): string => {
    const rel = path.relative(baseCwd, path.resolve(baseCwd, rawFile));
    const chosenPath =
      rel && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
        ? rel
        : rawFile;
    // Never pass bare "-" as a path argument (rg interprets "-" as stdin)
    return chosenPath === "-" ? `.${path.sep}-` : chosenPath;
  };
  const rgChunks: string[][] = [];
  let currentChunk: string[] = [];
  let currentChunkChars = 0;
  const maxArgChars = 20_000;
  for (const item of chosen) {
    const argPath = toRgArgPath(item.rawFile);
    const est = argPath.length + 3;
    if (currentChunk.length > 0 && currentChunkChars + est > maxArgChars) {
      rgChunks.push(currentChunk);
      currentChunk = [];
      currentChunkChars = 0;
    }
    currentChunk.push(argPath);
    currentChunkChars += est;
  }
  if (currentChunk.length > 0) rgChunks.push(currentChunk);

  if (!linesLoaded) {
    for (const chunk of rgChunks) {
      const res = await runRg(
        [
          ...args,
          ...maxCountArgs,
          "--json",
          ...(contextLines > 0 ? ["-C", String(contextLines)] : []),
          "--",
          query.pattern,
          ...chunk,
        ],
        { allowPartialError: !isFileTarget },
      );
      if (cutShort(res)) truncated = true;
      ingestJson(res.stdout);
    }
  }

  // Keep matches in path and line order up to maxResults. Without multiline, a
  // file keeps at most its counted matches: rg searches an explicitly named
  // binary file past the NUL byte at which the counting pass stopped.
  const files: FileMatches[] = [];
  let totalMatches = 0;
  for (const { relFile, count } of chosen) {
    if (totalMatches >= maxResults) {
      truncated = true;
      break;
    }
    const fileCap = query.multiline ? maxResults : Math.min(count, perFileCap);
    const budget = Math.min(fileCap, maxResults - totalMatches);
    const sorted = [...(byFile.get(relFile)?.values() ?? [])].sort(
      (a, b) => a.lineNumber - b.lineNumber,
    );
    const lines: SearchLine[] = [];
    let kept = 0;
    let lastKeptMatchLine = -1;
    for (const line of sorted) {
      if (line.isMatch) {
        if (kept === budget) {
          truncated = true;
          if (lastKeptMatchLine !== -1 && line.lineNumber <= lastKeptMatchLine + contextLines) {
            lines.push({ lineNumber: line.lineNumber, text: line.text, isMatch: false });
          }
          continue;
        }
        kept += 1;
        lastKeptMatchLine = line.lineNumber;
        lines.push(line);
      } else if (kept < budget || line.lineNumber <= lastKeptMatchLine + contextLines) {
        // Before the budget is spent, a context line belongs to a kept match;
        // afterwards only the after-context of the last kept match remains.
        lines.push(line);
      }
    }
    if (kept === 0) continue;
    files.push({ file: relFile, lines });
    totalMatches += kept;
  }

  return {
    files,
    totalMatches,
    truncated,
    ...(rgTimedOut ? { budgetExceeded: true } : {}),
  };
}

function* multilineMatches(content: string, regex: RegExp): Generator<RegExpMatchArray> {
  let previousEnd = -1;
  for (const match of content.matchAll(regex)) {
    const start = match.index!;
    if (start === content.length && (content.length === 0 || content.endsWith("\n"))) break;
    if (match[0] === "") {
      // Match rg's CRLF boundaries and omit empty matches adjacent to the prior match.
      if (start === previousEnd || (content[start - 1] === "\r" && content[start] === "\n"))
        continue;
    }
    previousEnd = start + match[0].length;
    yield match;
  }
}

function multilineMatchLines(content: string, regex: RegExp, limit: number): MatchedLineInfo[] {
  const results: MatchedLineInfo[] = [];
  let line = 0;
  let lineStart = 0;
  let nextBreak = content.indexOf("\n");

  // Matches arrive in offset order. Track line boundaries as the matches advance.
  for (const match of multilineMatches(content, regex)) {
    const start = match.index!;
    const rawEnd = start + match[0].length;
    const end = start + Math.max(0, match[0].length - 1);
    while (nextBreak !== -1 && nextBreak < start) {
      line++;
      lineStart = nextBreak + 1;
      nextBreak = content.indexOf("\n", lineStart);
    }
    while (true) {
      if (results.at(-1)?.lineIndex !== line) {
        const rawLineEnd = nextBreak === -1 ? content.length : nextBreak;
        const lineEnd =
          rawLineEnd > lineStart && content[rawLineEnd - 1] === "\r" ? rawLineEnd - 1 : rawLineEnd;
        const lineLen = lineEnd - lineStart;
        const matchStart = Math.max(0, Math.min(start - lineStart, lineLen));
        const matchEnd = Math.max(matchStart, Math.min(rawEnd - lineStart, lineLen));
        results.push({ lineIndex: line, matchStart, matchEnd });
      }
      if (results.length >= limit) return results;
      if (nextBreak === -1 || nextBreak >= end) break;
      line++;
      lineStart = nextBreak + 1;
      nextBreak = content.indexOf("\n", lineStart);
    }
  }
  return results;
}

/** Thrown by the in-process search when only ripgrep can answer the query exactly. */
class InProcessBail extends Error {
  constructor(
    reason: string,
    /** Something ripgrep treats specially, a tree over the size limits, or the time limit. */
    readonly kind: "unsupported" | "large" | "slow" = "unsupported",
  ) {
    super(reason);
  }
}

/**
 * Finds an ASCII fixed string, whatever its case, in file bytes read as Latin-1, the way
 * ripgrep folds case: U+017F also counts as `s` and U+212A as `k` (`special` when the pattern
 * has such a letter). No `i` flag: it would pair up the bytes of other characters.
 */
function ripgrepCaseFoldRegex(pattern: string): { regex: RegExp; special: boolean } {
  let source = "";
  let special = false;
  for (const ch of pattern) {
    const lower = ch.toLowerCase();
    const upper = ch.toUpperCase();
    if (lower === upper) {
      source += ch.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
    } else if (lower === "s") {
      source += "(?:[sS]|\\xc5\\xbf)";
      special = true;
    } else if (lower === "k") {
      source += "(?:[kK]|\\xe2\\x84\\xaa)";
      special = true;
    } else {
      source += `[${lower}${upper}]`;
    }
  }
  return { regex: new RegExp(source), special };
}

interface InProcessFile {
  buf: Buffer;
  text?: string;
  lines?: string[];
}

/** Files read by the in-process searches of one call, shared by its queries. */
interface InProcessCallCache {
  listings: Map<string, SearchableFilesResult>;
  /** By absolute path; `null` is a file over the size limit. */
  files: Map<string, InProcessFile | null>;
  /** Bytes held outside the arena. */
  bytes: number;
  /** The shared read buffer while this call holds it, and how much of it is filled. */
  arena: Buffer | null;
  arenaUsed: number;
}

// The in-process search reads files into one buffer that is kept between calls. A fresh
// buffer per file would leave megabytes for the garbage collector on every call, and the
// collector does not hurry for memory outside its heap (peak memory doubled). The buffer is
// lent to one call at a time; pages of it that were never written cost nothing, and it is
// given back to the system when no search used it for a while.
const IN_PROCESS_ARENA_BYTES = 9 * 1024 * 1024;
const IN_PROCESS_ARENA_IDLE_MS = 30_000;
let inProcessArena: Buffer | null = null;
let inProcessArenaLent = false;
let inProcessArenaTimer: ReturnType<typeof setTimeout> | null = null;

function newInProcessCallCache(): InProcessCallCache {
  let arena: Buffer | null = null;
  if (!inProcessArenaLent) {
    inProcessArenaLent = true;
    if (inProcessArenaTimer) {
      clearTimeout(inProcessArenaTimer);
      inProcessArenaTimer = null;
    }
    arena = inProcessArena ??= Buffer.allocUnsafeSlow(IN_PROCESS_ARENA_BYTES);
  }
  return { listings: new Map(), files: new Map(), bytes: 0, arena, arenaUsed: 0 };
}

/** Ends a call's use of the files it read (their buffers are reused by the next call). */
function releaseInProcessCallCache(cache: InProcessCallCache | undefined): void {
  if (!cache) return;
  cache.files.clear();
  if (!cache.arena) return;
  cache.arena = null;
  inProcessArenaLent = false;
  inProcessArenaTimer = setTimeout(() => {
    inProcessArenaTimer = null;
    if (!inProcessArenaLent) inProcessArena = null;
  }, IN_PROCESS_ARENA_IDLE_MS);
  inProcessArenaTimer.unref();
}

/** ripgrep is run with --max-filesize 2M: larger files are not searched. */
const SEARCH_MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Reads a file for the in-process search (into the arena while there is room). */
function readInProcessFile(cache: InProcessCallCache, absFile: string): InProcessFile | null {
  const fd = openSync(absFile, "r");
  try {
    const arena = cache.arena;
    // One read past the size limit tells a file apart that is too large: no stat call needed
    const want = SEARCH_MAX_FILE_BYTES + 1;
    if (arena !== null && cache.arenaUsed + want <= arena.length) {
      const start = cache.arenaUsed;
      let got = 0;
      while (got < want) {
        const n = readSync(fd, arena, start + got, want - got, null);
        if (n === 0) break;
        got += n;
      }
      if (got >= want) {
        cache.files.set(absFile, null);
        return null;
      }
      cache.arenaUsed += got;
      const file: InProcessFile = { buf: arena.subarray(start, start + got) };
      cache.files.set(absFile, file);
      return file;
    }
    const size = fstatSync(fd).size;
    if (size > SEARCH_MAX_FILE_BYTES) {
      cache.files.set(absFile, null);
      return null;
    }
    let buf = Buffer.allocUnsafeSlow(size);
    let got = 0;
    while (got < size) {
      const n = readSync(fd, buf, got, size - got, null);
      if (n === 0) break;
      got += n;
    }
    if (got < size) buf = buf.subarray(0, got);
    const file: InProcessFile = { buf };
    if (cache.bytes < IN_PROCESS_CACHE_MAX_BYTES) {
      cache.bytes += got;
      cache.files.set(absFile, file);
    }
    return file;
  } finally {
    closeSync(fd);
  }
}

/** A file list from `listSearchableFiles`, searched under ripgrep's rules or not at all. */
interface InProcessFiles {
  /** Paths relative to the search root, `/`-separated. */
  files: string[];
  /** `Date.now()` value after which the search is handed to ripgrep. */
  deadline: number;
  maxBytes: number;
  cache: InProcessCallCache;
  /** Set by the search: the size of the files it went through. */
  bytesSearched?: number;
}

async function runTextOrRegexWithNode(
  query: SearchQuery,
  searchRoot: string,
  baseCwd: string,
  budget: QueryBudgetContext,
  inProcess?: InProcessFiles,
): Promise<{
  files: FileMatches[];
  totalMatches: number;
  truncated: boolean;
  budgetExceeded?: boolean;
}> {
  const maxResults = clampInt(query.maxResults, 1, 200, 40);
  const contextLines = clampInt(query.contextLines, 0, MAX_CONTEXT_LINES, 0);
  const flags = (query.caseSensitive === false ? "i" : "") + (query.multiline ? "gmsu" : "");

  let regex: RegExp;
  if (query.type === "regex") {
    try {
      regex = new RegExp(query.pattern, flags);
    } catch (err) {
      // Retry without strict Unicode 'u' mode so ripgrep-valid identity escapes
      // (e.g. `\:` or `\#`) remain compatible in multiline Node fallback.
      if (flags.includes("u")) {
        try {
          regex = new RegExp(query.pattern, flags.replace("u", ""));
        } catch {
          throw new Error(
            `Invalid regex '${query.pattern}': ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      } else {
        throw new Error(
          `Invalid regex '${query.pattern}': ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  } else {
    const escaped = query.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    regex = new RegExp(escaped, flags);
  }

  const summary = query.outputMode === "count" || query.outputMode === "files_with_matches";
  const matchesType = fileTypeMatcher(query.fileType);
  let discoveryTruncated = false;
  const globNegated = Boolean(query.glob && query.glob.startsWith("!"));
  const rawGlob = query.glob ? (globNegated ? query.glob.slice(1) : query.glob) : null;
  const globRegex = rawGlob ? globToRegExp(rawGlob) : null;
  const globMatchesFile = (relPosix: string): boolean => {
    if (!matchesType(relPosix)) return false;
    if (!globRegex) return true;
    let matched = globRegex.test(relPosix);
    // Also match basename when pattern has no slash (like '*.ts' or '!*.ts')
    if (!matched && !rawGlob!.includes("/")) {
      const base = relPosix.split("/").pop() ?? relPosix;
      matched = globRegex.test(base);
    }
    return globNegated ? !matched : matched;
  };

  const stat = await fs.stat(searchRoot);
  const perFileCap = stat.isFile() ? maxResults : Math.min(maxResults, 50);
  let targetFiles: Array<{ abs: string; rel: string }>;
  let discoveryBudgetExceeded = false;
  if (stat.isFile()) {
    const relPosix = toPosixPath(path.relative(baseCwd, searchRoot)) || path.basename(searchRoot);
    targetFiles = globMatchesFile(relPosix)
      ? [{ abs: searchRoot, rel: relativeFile(baseCwd, searchRoot) }]
      : [];
  } else {
    const includeHidden = Boolean(rawGlob && !globNegated && patternTargetsHidden(rawGlob));
    let ignoreDirs: Set<string> | undefined;
    if (rawGlob && !globNegated) {
      const targeted = [...DEFAULT_IGNORE_DIRS].filter((dir) => globTargetsDir(rawGlob, dir));
      if (targeted.length > 0) {
        ignoreDirs = new Set(DEFAULT_IGNORE_DIRS);
        for (const dir of targeted) ignoreDirs.delete(dir);
      }
    }
    let walked: {
      files: string[];
      truncated: boolean;
      timedOut?: boolean;
      dirsTruncated?: boolean;
    };
    if (inProcess) {
      walked = { files: inProcess.files, truncated: false };
    } else {
      const walkRemainingMs = getEffectiveWalkTimeoutMs(budget);
      if (walkRemainingMs <= 0) {
        return { files: [], totalMatches: 0, truncated: true, budgetExceeded: true };
      }
      walked = await walkFiles(searchRoot, {
        maxFiles: 8000,
        includeHidden,
        ignoreDirs,
        fileFilter: globMatchesFile,
        timeoutMs: walkRemainingMs,
        maxDirs: budget.walkMaxDirs,
      });
    }
    discoveryTruncated = walked.truncated;
    if (walked.timedOut || walked.dirsTruncated) {
      discoveryBudgetExceeded = true;
    }
    // Precompute relative paths once in O(N) instead of O(N log N) inside sort.
    const rootRel = toPosixPath(path.relative(baseCwd, searchRoot));
    const useFastPrefix = Boolean(
      rootRel === "" || (!rootRel.startsWith("..") && !path.isAbsolute(rootRel)),
    );
    targetFiles = walked.files.map((rel) => {
      const abs = path.join(searchRoot, rel);
      const displayRel = useFastPrefix
        ? rootRel
          ? `${rootRel}/${rel}`
          : rel
        : relativeFile(baseCwd, abs);
      return { abs, rel: displayRel };
    });
    targetFiles.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  }

  // Fast whole-buffer / whole-file prechecks skip UTF-8 decoding and line splitting
  // on non-matching files while staying 100% faithful to line-by-line matching.
  const canBufPrecheck =
    query.type === "text" &&
    query.caseSensitive !== false &&
    !query.multiline &&
    query.pattern.length > 0 &&
    !query.pattern.includes("\uFFFD");
  const patternBuf = canBufPrecheck ? Buffer.from(query.pattern, "utf8") : null;
  const canTextCaseInsensitivePrecheck =
    query.type === "text" &&
    query.caseSensitive === false &&
    !query.multiline &&
    query.pattern.length > 0;
  // An ASCII pattern is found in the bytes read as Latin-1 exactly when it is found in the
  // decoded text (no other character folds to an ASCII letter without the `u` flag), and
  // decoding megabytes of UTF-8 costs far more than the search itself
  const canLatin1CaseInsensitivePrecheck =
    canTextCaseInsensitivePrecheck && !/[^\x00-\x7f]/.test(query.pattern);
  /** A fixed string, found in a line without the regex engine. */
  const literal =
    query.type === "text" && query.caseSensitive !== false && !query.multiline
      ? query.pattern
      : null;
  let wholeFileRegex: RegExp | null = null;
  const regexHasDollar = query.type === "regex" && query.pattern.includes("$");
  // Whole-file /m precheck can false-negative on lookarounds matching whitespace/newlines
  // across line boundaries (e.g. `foo(?!\s)` or `(?<!\s)foo`) or inline modifiers disabling
  // multiline mode (e.g. `(?-m:^foo)`), so skip precheck for them.
  const regexUnsafeForWholeFile =
    query.type === "regex" && /\(\?<?[=!]|\(\?[a-z]*-[a-z]*m/.test(query.pattern);
  if (query.type === "regex" && !query.multiline && !regexUnsafeForWholeFile) {
    try {
      wholeFileRegex = new RegExp(regex.source, `${query.caseSensitive === false ? "i" : ""}m`);
    } catch {
      wholeFileRegex = null;
    }
  }

  const files: FileMatches[] = [];
  let totalMatches = 0;
  let truncated = false;

  // The same from file bytes: only the lines that are shown are decoded
  const buildFileMatchesFromBytes = (
    relFile: string,
    buf: Buffer,
    keptMatches: MatchedLineInfo[],
  ): FileMatches => {
    const lineMap = new Map<number, SearchLine>();
    // A line ends before its line feed, and before the carriage return in front of that
    const decodeLine = (start: number, end: number): string =>
      buf.toString(
        "utf8",
        start,
        end < buf.length && end > start && buf[end - 1] === 0x0d ? end - 1 : end,
      );
    for (const match of keptMatches) {
      const ln = match.lineIndex + 1;
      const matchLineStart = match.byteStart ?? 0;
      const matchLineEnd = match.byteEnd ?? 0;
      if (!lineMap.get(ln)?.isMatch) {
        lineMap.set(ln, {
          lineNumber: ln,
          text: decodeLine(matchLineStart, matchLineEnd),
          isMatch: true,
          ...(match.matchStart !== undefined
            ? { matchStart: match.matchStart, matchEnd: match.matchEnd }
            : {}),
        });
      }
      let start = matchLineStart;
      for (let k = 1; k <= contextLines && start > 0; k++) {
        const end = start - 1;
        start = end === 0 ? 0 : buf.lastIndexOf(0x0a, end - 1) + 1;
        if (!lineMap.has(ln - k)) {
          lineMap.set(ln - k, { lineNumber: ln - k, text: decodeLine(start, end), isMatch: false });
        }
      }
      let end = matchLineEnd;
      for (let k = 1; k <= contextLines; k++) {
        const next = end + 1;
        // No line after the last line feed
        if (next >= buf.length) break;
        const lf = buf.indexOf(0x0a, next);
        end = lf === -1 ? buf.length : lf;
        if (!lineMap.has(ln + k)) {
          lineMap.set(ln + k, { lineNumber: ln + k, text: decodeLine(next, end), isMatch: false });
        }
      }
    }
    return {
      file: relFile,
      lines: [...lineMap.values()].sort((a, b) => a.lineNumber - b.lineNumber),
    };
  };

  // Fixed strings are matched on the bytes of a file, without decoding it or splitting it
  // into lines (megabytes of garbage per search otherwise): a case-sensitive one with the
  // byte search, an ASCII one of any case with a regex on the bytes read as Latin-1. Byte
  // offsets are the same in both, and a UTF-8 sequence never contains a line feed.
  const lineBreakInPattern = /[\r\n]/.test(query.pattern);
  const byteLiteral =
    patternBuf && !lineBreakInPattern && patternBuf.toString("utf8") === query.pattern
      ? patternBuf
      : null;
  const byteFoldRegex =
    !byteLiteral && canLatin1CaseInsensitivePrecheck && !lineBreakInPattern
      ? new RegExp(regex.source, "gi")
      : null;
  const matchLinesInBytes = (
    buf: Buffer,
    latin1: string | null,
  ): { matchedLines: MatchedLineInfo[]; fileTruncated: boolean } => {
    const matchedLines: MatchedLineInfo[] = [];
    let fileTruncated = false;
    let from = 0;
    let lineIndex = 0;
    let counted = 0;
    for (;;) {
      let pos: number;
      if (byteLiteral) {
        pos = buf.indexOf(byteLiteral, from);
      } else {
        byteFoldRegex!.lastIndex = from;
        pos = byteFoldRegex!.exec(latin1!)?.index ?? -1;
      }
      if (pos === -1) break;
      if (!summary && matchedLines.length >= perFileCap) {
        fileTruncated = true;
        break;
      }
      const lineStart = pos === 0 ? 0 : buf.lastIndexOf(0x0a, pos - 1) + 1;
      const lf = buf.indexOf(0x0a, pos);
      for (let i = counted; i < lineStart; i++) {
        if (buf[i] === 0x0a) lineIndex++;
      }
      counted = lineStart;
      if (summary) {
        matchedLines.push({ lineIndex, matchStart: 0, matchEnd: 0 });
        if (query.outputMode === "files_with_matches") break;
      } else {
        // Columns count UTF-16 units of the decoded line, as the line matcher does
        const matchStart = pos === lineStart ? 0 : buf.toString("utf8", lineStart, pos).length;
        matchedLines.push({
          lineIndex,
          matchStart,
          matchEnd: matchStart + query.pattern.length,
          byteStart: lineStart,
          byteEnd: lf === -1 ? buf.length : lf,
        });
      }
      // The first match of a line is the one reported; go on with the next line
      if (lf === -1) break;
      from = lf + 1;
    }
    return { matchedLines, fileTruncated };
  };

  const buildFileMatches = (
    relFile: string,
    allLines: string[],
    keptMatches: MatchedLineInfo[],
  ): FileMatches => {
    const lineMap = new Map<number, SearchLine>();
    for (const match of keptMatches) {
      const mIdx = match.lineIndex;
      const from = Math.max(0, mIdx - contextLines);
      const to = Math.min(allLines.length - 1, mIdx + contextLines);
      for (let j = from; j <= to; j++) {
        const ln = j + 1;
        const prev = lineMap.get(ln);
        if (j === mIdx) {
          if (!prev?.isMatch) {
            lineMap.set(ln, {
              lineNumber: ln,
              text: allLines[j]!,
              isMatch: true,
              ...(match.matchStart !== undefined
                ? { matchStart: match.matchStart, matchEnd: match.matchEnd }
                : {}),
            });
          }
        } else if (!prev) {
          lineMap.set(ln, {
            lineNumber: ln,
            text: allLines[j]!,
            isMatch: false,
          });
        }
      }
    }
    return {
      file: relFile,
      lines: [...lineMap.values()].sort((a, b) => a.lineNumber - b.lineNumber),
    };
  };

  // In-process files are read without waiting, one at a time: a search that has its results
  // stops before reading, decoding and splitting the files that follow
  const batchSize = inProcess ? 1 : 16;
  let anyFileTruncated = false;
  let scanTimedOut = false;
  let inProcessBytes = 0;
  // In-process mode: what ripgrep treats specially is not reproduced but handed to ripgrep
  const caseFold =
    inProcess && query.caseSensitive === false ? ripgrepCaseFoldRegex(query.pattern) : null;
  const verifyLikeRipgrep = (buf: Buffer): void => {
    // UTF-16 and UTF-32 text is transcoded by ripgrep before it is searched
    if (
      buf.length >= 2 &&
      ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))
    ) {
      throw new InProcessBail("a file is UTF-16 text");
    }
  };
  const verifyMatchedLikeRipgrep = (buf: Buffer): void => {
    // ripgrep stops at a NUL byte (where depends on its read buffer) and strips a BOM
    if (buf.indexOf(0) !== -1) throw new InProcessBail("a matching file is binary");
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      throw new InProcessBail("a matching file starts with a byte order mark");
    }
    if (!isUtf8(buf)) throw new InProcessBail("a matching file is not UTF-8");
  };
  for (let i = 0; i < targetFiles.length && !truncated; i += batchSize) {
    if (Date.now() >= budget.callDeadline) {
      scanTimedOut = true;
      truncated = true;
      break;
    }
    if (inProcess && Date.now() > inProcess.deadline) {
      throw new InProcessBail("the search takes too long in-process", "slow");
    }
    const batch = targetFiles.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(
        async ({
          abs: absFile,
          rel: relFile,
        }): Promise<{
          relFile: string;
          lines: string[];
          bytes?: Buffer;
          matchedLines: MatchedLineInfo[];
          count: number;
          fileTruncated: boolean;
        } | null> => {
          try {
            let cached: InProcessFile | null | undefined;
            if (inProcess) {
              cached = inProcess.cache.files.get(absFile);
              if (cached === undefined) cached = readInProcessFile(inProcess.cache, absFile);
            } else {
              const st = await fs.stat(absFile);
              cached = st.size > 2 * 1024 * 1024 ? null : { buf: await fs.readFile(absFile) };
            }
            if (!cached) return null;
            const buf = cached.buf;
            if (inProcess) {
              inProcessBytes += buf.length;
              inProcess.bytesSearched = inProcessBytes;
              if (inProcessBytes > inProcess.maxBytes) {
                throw new InProcessBail("too much text to read in-process", "large");
              }
              verifyLikeRipgrep(buf);
            } else if (isLikelyBinary(buf)) {
              return null;
            }
            if (patternBuf && buf.indexOf(patternBuf) === -1) return null;
            const latin1 =
              caseFold || canLatin1CaseInsensitivePrecheck ? buf.toString("latin1") : null;
            if (caseFold) {
              // No match under ripgrep's case folding: nothing to report. A match in a file
              // with one of the two specially folded letters is left to ripgrep.
              if (!caseFold.regex.test(latin1!)) return null;
              if (caseFold.special && (buf.includes("\u017f") || buf.includes("\u212a"))) {
                throw new InProcessBail("a matching file has letters with a special case folding");
              }
            } else if (canLatin1CaseInsensitivePrecheck && !regex.test(latin1!)) {
              return null;
            }
            if (byteLiteral || byteFoldRegex) {
              const found = matchLinesInBytes(buf, latin1);
              if (found.matchedLines.length === 0) return null;
              if (inProcess) verifyMatchedLikeRipgrep(buf);
              return {
                relFile,
                lines: [],
                bytes: summary ? undefined : buf,
                matchedLines: found.matchedLines,
                count: found.matchedLines.length,
                fileTruncated: found.fileTruncated,
              };
            }

            const content = (cached.text ??= buf.toString("utf8"));
            if (
              canTextCaseInsensitivePrecheck &&
              !canLatin1CaseInsensitivePrecheck &&
              !regex.test(content)
            ) {
              return null;
            }
            if (wholeFileRegex && (!regexHasDollar || buf.indexOf(0x0d) === -1)) {
              if (!wholeFileRegex.test(content)) return null;
            }

            let lines: string[] = [];
            let matchedLines: MatchedLineInfo[] = [];
            let count = 0;
            let fileTruncated = false;
            if (query.multiline && summary) {
              for (const _match of multilineMatches(content, regex)) {
                count++;
                if (query.outputMode === "files_with_matches") break;
              }
            } else if (query.multiline) {
              matchedLines = multilineMatchLines(content, regex, maxResults + 1);
              count = matchedLines.length;
              if (count > 0) {
                lines = content.split(/\r?\n/);
                if (lines.length > 0 && lines.at(-1) === "") lines.pop();
              }
            } else {
              if (!cached.lines) {
                cached.lines = content.split(/\r?\n/);
                if (cached.lines.length > 0 && cached.lines.at(-1) === "") cached.lines.pop();
              }
              lines = cached.lines;
              for (let idx = 0; idx < lines.length; idx++) {
                const line = lines[idx]!;
                let hitIndex = -1;
                let hitLength = 0;
                if (literal !== null) {
                  hitIndex = line.indexOf(literal);
                  if (summary && hitIndex !== -1) hitIndex = 0;
                  else hitLength = literal.length;
                } else if (summary) {
                  if (regex.test(line)) hitIndex = 0;
                } else {
                  const m = regex.exec(line);
                  if (m) {
                    hitIndex = m.index;
                    hitLength = m[0].length;
                  }
                }
                if (hitIndex !== -1) {
                  if (!summary && matchedLines.length >= perFileCap) {
                    fileTruncated = true;
                    break;
                  }
                  matchedLines.push({
                    lineIndex: idx,
                    matchStart: hitIndex,
                    matchEnd: hitIndex + hitLength,
                  });
                  if (query.outputMode === "files_with_matches") break;
                }
              }
              count = matchedLines.length;
            }
            if (!count) return null;
            if (inProcess) verifyMatchedLikeRipgrep(buf);
            return {
              relFile,
              lines: summary ? [] : lines,
              matchedLines,
              count,
              fileTruncated,
            };
          } catch (err) {
            if (inProcess) {
              // ripgrep reports an unreadable file as an error of the search
              throw err instanceof InProcessBail ? err : new InProcessBail("cannot read a file");
            }
            return null;
          }
        },
      ),
    );

    for (const item of results) {
      if (!item) continue;
      if (summary) {
        if (files.length === maxResults) {
          truncated = true;
          break;
        }
        files.push({ file: item.relFile, lines: [], count: item.count });
        continue;
      }
      if (item.fileTruncated) {
        anyFileTruncated = true;
      }
      if (totalMatches + item.matchedLines.length > maxResults) {
        const remaining = maxResults - totalMatches;
        if (remaining > 0) {
          const kept = item.matchedLines.slice(0, remaining);
          files.push(
            item.bytes
              ? buildFileMatchesFromBytes(item.relFile, item.bytes, kept)
              : buildFileMatches(item.relFile, item.lines, kept),
          );
          totalMatches += kept.length;
        }
        truncated = true;
        break;
      }
      files.push(
        item.bytes
          ? buildFileMatchesFromBytes(item.relFile, item.bytes, item.matchedLines)
          : buildFileMatches(item.relFile, item.lines, item.matchedLines),
      );
      totalMatches += item.matchedLines.length;
    }
  }

  return {
    files,
    totalMatches,
    truncated: truncated || anyFileTruncated || discoveryTruncated,
    ...(discoveryBudgetExceeded || scanTimedOut ? { budgetExceeded: true } : {}),
  };
}

interface GlobFallbackPlan {
  match: (relPosix: string, base: string) => boolean;
  matchedNote: string;
  emptyMessage: string;
}

function buildGlobFallbackPlan(pattern: string): GlobFallbackPlan | null {
  // Case 1: Regex alternation (`a|b|c`) accidentally passed to a glob query
  if (!pattern.includes("{") && pattern.includes("|")) {
    const terms = pattern
      .split("|")
      .map((part) => part.trim())
      .filter(Boolean);
    if (terms.length >= 2) {
      const termMatchers = terms.map((term) => {
        const hasGlobMeta = /[*?[\]{}]/.test(term);
        if (hasGlobMeta) {
          try {
            const re = globToRegExp(term);
            const matchBase = !term.includes("/");
            return (relPosix: string, base: string) =>
              re.test(relPosix) || (matchBase && re.test(base));
          } catch {
            // Fall through to case-insensitive substring matching
          }
        }
        const needle = term.toLowerCase();
        return (relPosix: string) => relPosix.toLowerCase().includes(needle);
      });
      const allBare = terms.every((t) => !/[*?[\]{}/]/.test(t));
      const label = allBare ? `**/*{${terms.join(",")}}*` : `{${terms.join(",")}}`;
      return {
        match: (relPosix, base) => termMatchers.some((fn) => fn(relPosix, base)),
        matchedNote: `[note: exact glob matched 0 files; auto-expanded regex '|' to "${label}" (glob uses * and {a,b}, not |)]`,
        emptyMessage: "(no files matched; hint: glob uses * and {a,b}, not regex |)",
      };
    }
  }

  // Case 2: Bare keyword without glob wildcards, slashes, or extension dot (e.g. "proxy")
  if (/^[A-Za-z0-9_-]+$/.test(pattern)) {
    const needle = pattern.toLowerCase();
    return {
      match: (relPosix) => relPosix.toLowerCase().includes(needle),
      matchedNote: `[note: exact glob "${pattern}" matched 0 files; showing case-insensitive path matches for "*${pattern}*"]`,
      emptyMessage: "(no files matched)",
    };
  }

  return null;
}

async function formatGlobWalkResult(
  walked: { files: string[]; truncated: boolean; timedOut?: boolean; dirsTruncated?: boolean },
  searchRoot: string,
  baseCwd: string,
  maxResults: number,
  sortBy: SearchQuery["sortBy"],
  notePrefix?: string,
): Promise<string> {
  const relPrefix = toPosixPath(path.relative(baseCwd, searchRoot));
  const sortedFiles = [...walked.files].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (sortBy === "mtime") {
    const mtimes = new Map<string, number>();
    for (let i = 0; i < sortedFiles.length; i += 32) {
      await Promise.all(
        sortedFiles.slice(i, i + 32).map(async (file) => {
          const stat = await fs.lstat(path.join(searchRoot, file)).catch(() => undefined);
          mtimes.set(file, stat?.mtimeMs ?? -Infinity);
        }),
      );
    }
    sortedFiles.sort((a, b) => mtimes.get(b)! - mtimes.get(a)! || (a < b ? -1 : a > b ? 1 : 0));
  }
  const items = sortedFiles.slice(0, maxResults).map((f) => {
    if (!relPrefix || relPrefix === ".") return f;
    return `${relPrefix}/${f}`;
  });
  const truncated = walked.truncated || sortedFiles.length > maxResults;
  const header = notePrefix ? `${notePrefix}\n` : "";

  if (!truncated) {
    return `${header}${items.join("\n")}`;
  }

  // Summarize omitted matches by top-level directory so callers can scope follow-ups
  const omitted = sortedFiles.slice(maxResults);
  const dirCounts = new Map<string, number>();
  for (const f of omitted) {
    const slash = f.indexOf("/");
    const bucket = slash === -1 ? "(root)" : `${f.slice(0, slash)}/`;
    dirCounts.set(bucket, (dirCounts.get(bucket) ?? 0) + 1);
  }
  const topDirs = [...dirCounts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, 6)
    .map(([dir, cnt]) => `${dir} (${cnt})`);
  const totalLabel = walked.truncated ? `${walked.files.length}+` : String(walked.files.length);
  const dirSummary = topDirs.length > 0 ? `; omitted dirs: ${topDirs.join(", ")}` : "";
  const budgetNote =
    walked.timedOut || walked.dirsTruncated
      ? "; scan budget reached — narrow 'path' or 'glob'"
      : "";
  const suffix = `\n... [truncated at ${maxResults} of ${totalLabel} files${dirSummary}${budgetNote}]`;
  return `${header}${items.join("\n")}${suffix}`;
}

async function runGlobQuery(
  query: SearchQuery,
  searchRoot: string,
  baseCwd: string,
  isFileTarget: boolean,
  budget: QueryBudgetContext,
): Promise<string> {
  const maxResults = clampInt(query.maxResults, 1, 300, 80);
  const pattern = query.pattern.trim() || "**/*";
  const matcher = globToRegExp(pattern);
  const matchBasename = !pattern.includes("/");
  const includeHidden = patternTargetsHidden(pattern);

  if (isFileTarget) {
    const rel = toPosixPath(path.relative(baseCwd, searchRoot)) || path.basename(searchRoot);
    const base = path.basename(searchRoot);
    const matched = matcher.test(rel) || (matchBasename && matcher.test(base));
    if (matched) return rel;
    const fallback = buildGlobFallbackPlan(pattern);
    if (fallback) {
      return fallback.match(rel, base) ? `${fallback.matchedNote}\n${rel}` : fallback.emptyMessage;
    }
    return "(no files matched)";
  }

  const walkRemainingMs = getEffectiveWalkTimeoutMs(budget);
  if (walkRemainingMs <= 0) {
    return "(no files matched before scan budget reached — narrow 'path' or 'glob')";
  }

  const scanLimit = Math.max(maxResults + 1, 2000);
  const walked = await walkFiles(searchRoot, {
    maxFiles: scanLimit,
    includeHidden,
    timeoutMs: walkRemainingMs,
    maxDirs: budget.walkMaxDirs,
    fileFilter: (relPosix) => {
      if (matcher.test(relPosix)) return true;
      if (matchBasename) {
        const base = relPosix.split("/").pop() ?? relPosix;
        return matcher.test(base);
      }
      return false;
    },
  });

  if (walked.files.length > 0) {
    return formatGlobWalkResult(walked, searchRoot, baseCwd, maxResults, query.sortBy);
  }

  if (walked.timedOut || walked.dirsTruncated) {
    return "(no files matched before scan budget reached — narrow 'path' or 'glob')";
  }

  const fallback = buildGlobFallbackPlan(pattern);
  if (fallback) {
    const fallbackRemainingMs = getEffectiveWalkTimeoutMs(budget);
    if (fallbackRemainingMs <= 0) {
      return "(no files matched before scan budget reached — narrow 'path' or 'glob')";
    }
    const fallbackWalked = await walkFiles(searchRoot, {
      maxFiles: scanLimit,
      includeHidden,
      timeoutMs: fallbackRemainingMs,
      maxDirs: budget.walkMaxDirs,
      fileFilter: (relPosix) => {
        const base = relPosix.split("/").pop() ?? relPosix;
        return fallback.match(relPosix, base);
      },
    });
    if (fallbackWalked.files.length > 0) {
      return formatGlobWalkResult(
        fallbackWalked,
        searchRoot,
        baseCwd,
        maxResults,
        query.sortBy,
        fallback.matchedNote,
      );
    }
    if (fallbackWalked.timedOut || fallbackWalked.dirsTruncated) {
      return "(no files matched before scan budget reached — narrow 'path' or 'glob')";
    }
    return fallback.emptyMessage;
  }

  return "(no files matched)";
}

function relativeFile(baseCwd: string, file: string): string {
  return toPosixPath(path.relative(baseCwd, path.resolve(baseCwd, file))) || path.basename(file);
}

async function runFuzzyQuery(
  query: SearchQuery,
  searchRoot: string,
  baseCwd: string,
  isFileTarget: boolean,
  budget: QueryBudgetContext,
): Promise<string> {
  const pattern = query.pattern.trim();
  if (!pattern) throw new Error("Fuzzy pattern must not be blank");
  const matchesType = fileTypeMatcher(query.fileType);
  const maxResults = clampInt(query.maxResults, 1, 200, 30);
  const walkRemainingMs = getEffectiveWalkTimeoutMs(budget);
  if (!isFileTarget && walkRemainingMs <= 0) {
    return "(no files matched before scan budget reached — narrow 'path')";
  }
  const walked = isFileTarget
    ? { files: [searchRoot], truncated: false, timedOut: false, dirsTruncated: false }
    : await walkFiles(searchRoot, {
        maxFiles: 8000,
        fileFilter: matchesType,
        timeoutMs: walkRemainingMs,
        maxDirs: budget.walkMaxDirs,
      });
  const candidates = walked.files
    .filter(matchesType)
    .map((file) => relativeFile(baseCwd, path.resolve(searchRoot, file)));
  const { matches, totalMatched } = rankFuzzyPaths(pattern, candidates, maxResults);
  const budgetHit = Boolean(walked.timedOut || walked.dirsTruncated);
  if (matches.length === 0) {
    return budgetHit
      ? "(no files matched before scan budget reached — narrow 'path')"
      : "(no files matched)";
  }
  const body = matches.map((match) => match.path).join("\n");
  const budgetNote = budgetHit ? "; scan budget reached — narrow 'path'" : "";
  const footer =
    walked.truncated || totalMatched > maxResults
      ? `\n... [truncated; showing ${matches.length} files${budgetNote}]`
      : "";
  return body + footer;
}

const SHORTLOG_VALUE_FLAGS = new Set([
  "--group",
  "--format",
  "--since",
  "--after",
  "--until",
  "--before",
  "--author",
  "--committer",
  "--grep",
  "--max-count",
  "--skip",
]);

const SHORTLOG_REV_SELECTOR_FLAGS = new Set([
  "--all",
  "--branches",
  "--tags",
  "--remotes",
  "--glob",
  "--stdin",
]);

function hardenGitExecArgs(validatedArgs: string[]): string[] {
  // validatedArgs is ["--no-pager", subcmd, ...rest]
  const subcmd = validatedArgs[1];
  const rest = validatedArgs.slice(2);
  let subArgs = rest;

  if (subcmd === "diff" || subcmd === "log" || subcmd === "show") {
    subArgs = ["--no-ext-diff", "--no-textconv", ...rest];
  } else if (subcmd === "blame") {
    subArgs = ["--no-textconv", ...rest];
  } else if (subcmd === "remote") {
    const remoteSubIdx = rest.findIndex((a) => !a.startsWith("-"));
    if (remoteSubIdx !== -1 && rest[remoteSubIdx] === "show" && !rest.includes("-n")) {
      subArgs = [...rest.slice(0, remoteSubIdx + 1), "-n", ...rest.slice(remoteSubIdx + 1)];
    }
  } else if (subcmd === "shortlog") {
    // With stdin ignored (/dev/null), `git shortlog` without a revision reads empty stdin
    // unless HEAD (or an explicit rev/selector) is provided.
    let hasRev = false;
    let expectVal = false;
    let dashDashIdx = -1;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]!;
      if (expectVal) {
        expectVal = false;
        continue;
      }
      if (a === "--") {
        dashDashIdx = i;
        break;
      }
      if (a.startsWith("-")) {
        const flagName = a.includes("=") ? a.slice(0, a.indexOf("=")) : a;
        if (SHORTLOG_REV_SELECTOR_FLAGS.has(flagName)) {
          hasRev = true;
        } else if (!a.includes("=") && SHORTLOG_VALUE_FLAGS.has(flagName)) {
          expectVal = true;
        }
        continue;
      }
      hasRev = true;
    }
    if (!hasRev) {
      subArgs =
        dashDashIdx === -1
          ? [...rest, "HEAD"]
          : [...rest.slice(0, dashDashIdx), "HEAD", ...rest.slice(dashDashIdx)];
    }
    subArgs = ["--no-ext-diff", "--no-textconv", ...subArgs];
  }

  return [
    "--no-optional-locks",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.quotePath=false",
    "-c",
    "diff.external=",
    "-c",
    "gpg.program=false",
    "-c",
    "gpg.openpgp.program=false",
    "-c",
    "gpg.ssh.program=false",
    "-c",
    "gpg.x509.program=false",
    "--no-pager",
    ...(subcmd ? [subcmd, ...subArgs] : subArgs),
  ];
}

async function runGitQuery(
  query: SearchQuery,
  searchRoot: string,
  budget: QueryBudgetContext,
): Promise<string> {
  const gitArgs = validateReadonlyGitArgs(query.pattern);
  const execArgs = hardenGitExecArgs(gitArgs);
  const remainingMs = getRemainingMs(budget.callDeadline);
  if (remainingMs <= 0) {
    throw new Error("git query timed out");
  }
  const res = await execBinaryAsync("git", execArgs, {
    cwd: searchRoot,
    timeoutMs: Math.max(250, Math.min(10_000, remainingMs)),
    maxOutputBytes: 512 * 1024,
    env: withNonInteractiveGitEnv(),
  });

  if (res.error) {
    throw new Error(`git execution error: ${res.error}`);
  }
  if (res.timedOut) {
    throw new Error("git query timed out");
  }
  if (res.exitCode !== 0) {
    const msg = (res.stderr || res.stdout).trim();
    throw new Error(msg || `git exited with code ${res.exitCode}`);
  }

  const out = res.stdout.trimEnd();
  return out || "(empty output)";
}

const MAX_SEARCH_LINE_CHARS = 240;

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function formatLineSnippet(line: SearchLine, maxChars = MAX_SEARCH_LINE_CHARS): string {
  const text = line.text;
  if (text.length <= maxChars) return text;
  if (!line.isMatch || line.matchStart === undefined) {
    return `${sliceSafeChars(text, maxChars)}...`;
  }

  const len = text.length;
  const mStart = clampInt(line.matchStart, 0, len);
  const mEnd = line.matchEnd !== undefined ? clampInt(line.matchEnd, mStart, len) : mStart;

  // Keep existing prefix truncation whenever the matched span fits inside [0, maxChars]
  const prefix = sliceSafeChars(text, maxChars);
  if (mStart < prefix.length && mEnd <= prefix.length) {
    return `${prefix}...`;
  }

  // Center a ~maxChars window around [mStart, mEnd] while keeping the match start visible
  const matchLen = mEnd - mStart;
  const lead =
    matchLen >= maxChars
      ? Math.min(Math.floor(maxChars * 0.1), mStart)
      : Math.min(Math.min(80, Math.floor(maxChars * 0.35)), Math.floor((maxChars - matchLen) / 2));

  let winStart = Math.max(0, mStart - lead);
  let winEnd = Math.min(len, winStart + maxChars);
  if (winEnd === len) {
    winStart = Math.max(0, winEnd - maxChars);
  }

  // Keep both boundaries UTF-16 surrogate-pair safe
  if (winStart > 0 && winStart < len && isLowSurrogate(text.charCodeAt(winStart))) {
    if (winStart === mStart && isHighSurrogate(text.charCodeAt(winStart - 1))) {
      winStart -= 1;
    } else {
      winStart += 1;
    }
  }
  if (winEnd < len && winEnd > winStart && isHighSurrogate(text.charCodeAt(winEnd - 1))) {
    winEnd -= 1;
  }
  if (winEnd < winStart) winEnd = winStart;

  const leadEllipsis = winStart > 0 ? "..." : "";
  const trailEllipsis = winEnd < len ? "..." : "";
  return `${leadEllipsis}${text.slice(winStart, winEnd)}${trailEllipsis}`;
}

function formatFileMatches(files: FileMatches[], totalMatches: number, truncated: boolean): string {
  if (files.length === 0) {
    return "(no matches)";
  }
  const blocks: string[] = [];
  for (const fm of files) {
    const lines = fm.lines.map((l) => {
      const sep = l.isMatch ? ":" : "-";
      return `  ${l.lineNumber}${sep} ${formatLineSnippet(l)}`;
    });
    blocks.push(`${fm.file}\n${lines.join("\n")}`);
  }
  const footer = truncated ? `\n... [truncated at ${totalMatches} matches]` : "";
  return `${blocks.join("\n")}${footer}`;
}

interface TextCost {
  chars: number;
  bytes: number;
}

function measureCost(text: string): TextCost {
  return { chars: text.length, bytes: Buffer.byteLength(text, "utf8") };
}

interface BudgetedLineEntry {
  lineNumber: number;
  isMatch: boolean;
  formatted: string;
  cost: TextCost;
}

interface BudgetedFileState {
  file: string;
  headerCost: TextCost;
  matchEntries: BudgetedLineEntry[];
  contextEntries: BudgetedLineEntry[];
  firstMatchLine: SearchLine;
  shownMatches: number;
  selectedContexts: BudgetedLineEntry[];
  selectedLineNums: Set<number>;
}

function fileOmissionMarker(omitted: number): string {
  if (omitted <= 0) return "";
  return `\n  ... (+${omitted} more ${omitted === 1 ? "match" : "matches"})`;
}

function buildTruncatedNotice(
  shownMatches: number,
  totalMatches: number,
  shownFiles: number,
  totalFiles: number,
  maxResultsTruncated: boolean,
  omittedContextOnly: boolean,
): string {
  const totalLabel = maxResultsTruncated ? `${totalMatches}+` : `${totalMatches}`;
  const filesLabel =
    shownFiles < totalFiles
      ? `across ${shownFiles} of ${totalFiles} files`
      : totalFiles === 1
        ? "in 1 file"
        : `across ${totalFiles} files`;
  if (omittedContextOnly) {
    return `\n... [truncated: showed all ${shownMatches} ${shownMatches === 1 ? "match" : "matches"} ${filesLabel}; omitted context lines${maxResultsTruncated ? `; capped at ${totalMatches} matches` : ""}]`;
  }
  return `\n... [truncated: showed ${shownMatches} of ${totalLabel} matches ${filesLabel}]`;
}

function fitShrunkMatchLine(line: SearchLine, maxChars: number, maxBytes: number): string | null {
  const prefix = `  ${line.lineNumber}: `;
  const prefixBytes = Buffer.byteLength(prefix, "utf8");
  const availChars = maxChars - prefix.length;
  const availBytes = maxBytes - prefixBytes;
  if (availChars < 24 || availBytes < 24) return null;

  let winBudget = Math.min(
    MAX_SEARCH_LINE_CHARS,
    Math.max(16, Math.min(availChars, availBytes) - 6),
  );
  for (let attempt = 0; attempt < 6; attempt++) {
    const snippet = formatLineSnippet(line, winBudget);
    const full = `${prefix}${snippet}`;
    const fullBytes = Buffer.byteLength(full, "utf8");
    if (full.length <= maxChars && fullBytes <= maxBytes) {
      return full;
    }
    const ratio = Math.min(
      availChars / Math.max(1, snippet.length),
      availBytes / Math.max(1, fullBytes - prefixBytes),
    );
    const nextWin = Math.floor(Math.min(winBudget, snippet.length) * ratio) - 4;
    if (nextWin < 16 || nextWin >= winBudget) break;
    winBudget = nextWin;
  }
  return null;
}

function formatBudgetedContentSection(params: {
  header: string;
  files: FileMatches[];
  totalMatches: number;
  maxResultsTruncated: boolean;
  contextLines: number;
  charBudget: number;
  byteBudget: number;
}): string | null {
  const { header, files, totalMatches, maxResultsTruncated, contextLines, charBudget, byteBudget } =
    params;

  const headerCost = measureCost(header);
  if (charBudget <= headerCost.chars + 40 || byteBudget <= headerCost.bytes + 40) {
    return null;
  }

  const states: BudgetedFileState[] = [];
  let totalContextCount = 0;
  for (const fm of files) {
    const matchEntries: BudgetedLineEntry[] = [];
    const contextEntries: BudgetedLineEntry[] = [];
    let firstMatchLine: SearchLine | undefined;
    for (const l of fm.lines) {
      const sep = l.isMatch ? ":" : "-";
      const formatted = `  ${l.lineNumber}${sep} ${formatLineSnippet(l)}`;
      const entry: BudgetedLineEntry = {
        lineNumber: l.lineNumber,
        isMatch: l.isMatch,
        formatted,
        cost: {
          chars: 1 + formatted.length,
          bytes: 1 + Buffer.byteLength(formatted, "utf8"),
        },
      };
      if (l.isMatch) {
        if (!firstMatchLine) firstMatchLine = l;
        matchEntries.push(entry);
      } else {
        contextEntries.push(entry);
        totalContextCount += 1;
      }
    }
    if (matchEntries.length === 0 || !firstMatchLine) continue;
    states.push({
      file: fm.file,
      headerCost: {
        chars: 1 + fm.file.length,
        bytes: 1 + Buffer.byteLength(fm.file, "utf8"),
      },
      matchEntries,
      contextEntries,
      firstMatchLine,
      shownMatches: 0,
      selectedContexts: [],
      selectedLineNums: new Set<number>(),
    });
  }

  if (states.length === 0) return null;

  const totalFiles = states.length;
  const effectiveTotalMatches = states.reduce((acc, s) => acc + s.matchEntries.length, 0);
  const actualTotalMatches = Math.max(totalMatches, effectiveTotalMatches);

  let usedChars = headerCost.chars;
  let usedBytes = headerCost.bytes;
  let shownMatches = 0;
  let shownContexts = 0;
  let shownFiles = 0;

  // Phase 1: File coverage first — ensure as many matched files as fit get header + first real match line
  let allFilesFirstChars = headerCost.chars;
  let allFilesFirstBytes = headerCost.bytes;
  for (const st of states) {
    const first = st.matchEntries[0]!;
    const markerCost = measureCost(fileOmissionMarker(st.matchEntries.length - 1));
    allFilesFirstChars += st.headerCost.chars + first.cost.chars + markerCost.chars;
    allFilesFirstBytes += st.headerCost.bytes + first.cost.bytes + markerCost.bytes;
  }
  const allShownInitialNotice = measureCost(
    buildTruncatedNotice(
      totalFiles,
      actualTotalMatches,
      totalFiles,
      totalFiles,
      maxResultsTruncated,
      totalFiles === actualTotalMatches,
    ),
  );

  if (
    allFilesFirstChars + allShownInitialNotice.chars <= charBudget &&
    allFilesFirstBytes + allShownInitialNotice.bytes <= byteBudget
  ) {
    for (const st of states) {
      const first = st.matchEntries[0]!;
      const markerCost = measureCost(fileOmissionMarker(st.matchEntries.length - 1));
      st.shownMatches = 1;
      st.selectedLineNums.add(first.lineNumber);
      usedChars += st.headerCost.chars + first.cost.chars + markerCost.chars;
      usedBytes += st.headerCost.bytes + first.cost.bytes + markerCost.bytes;
      shownMatches += 1;
      shownFiles += 1;
    }
  } else {
    const worstTruncNotice = measureCost(
      buildTruncatedNotice(
        actualTotalMatches,
        actualTotalMatches,
        totalFiles,
        totalFiles,
        maxResultsTruncated,
        false,
      ),
    );
    const minOmittedNotice =
      totalFiles > 1
        ? measureCost(`\n... [+${totalFiles} more files; use outputMode: "files_with_matches"]`)
        : { chars: 0, bytes: 0 };
    const bodyChars = Math.max(0, charBudget - headerCost.chars - worstTruncNotice.chars);
    const bodyBytes = Math.max(0, byteBudget - headerCost.bytes - worstTruncNotice.bytes);
    const targetOmittedChars =
      totalFiles > 1
        ? Math.max(minOmittedNotice.chars, Math.min(220, Math.floor(bodyChars * 0.25)))
        : 0;
    const targetOmittedBytes =
      totalFiles > 1
        ? Math.max(minOmittedNotice.bytes, Math.min(220, Math.floor(bodyBytes * 0.25)))
        : 0;

    const tryAddFirstMatch = (
      st: BudgetedFileState,
      reserveChars: number,
      reserveBytes: number,
    ): boolean => {
      const first = st.matchEntries[0]!;
      const markerCost = measureCost(fileOmissionMarker(st.matchEntries.length - 1));
      const addChars = st.headerCost.chars + first.cost.chars + markerCost.chars;
      const addBytes = st.headerCost.bytes + first.cost.bytes + markerCost.bytes;
      if (
        usedChars + addChars + worstTruncNotice.chars + reserveChars <= charBudget &&
        usedBytes + addBytes + worstTruncNotice.bytes + reserveBytes <= byteBudget
      ) {
        st.shownMatches = 1;
        st.selectedLineNums.add(first.lineNumber);
        usedChars += addChars;
        usedBytes += addBytes;
        shownMatches += 1;
        shownFiles += 1;
        return true;
      }
      return false;
    };

    for (const st of states) {
      if (tryAddFirstMatch(st, targetOmittedChars, targetOmittedBytes)) {
        continue;
      }
      if (shownFiles === 0) {
        if (tryAddFirstMatch(st, minOmittedNotice.chars, minOmittedNotice.bytes)) {
          break;
        }
        const markerCost = measureCost(fileOmissionMarker(st.matchEntries.length - 1));
        const availLineChars =
          charBudget -
          usedChars -
          st.headerCost.chars -
          markerCost.chars -
          worstTruncNotice.chars -
          minOmittedNotice.chars -
          1;
        const availLineBytes =
          byteBudget -
          usedBytes -
          st.headerCost.bytes -
          markerCost.bytes -
          worstTruncNotice.bytes -
          minOmittedNotice.bytes -
          1;
        const shrunk = fitShrunkMatchLine(st.firstMatchLine, availLineChars, availLineBytes);
        if (shrunk) {
          const shrunkCost: TextCost = {
            chars: 1 + shrunk.length,
            bytes: 1 + Buffer.byteLength(shrunk, "utf8"),
          };
          st.matchEntries[0] = {
            ...st.matchEntries[0]!,
            formatted: shrunk,
            cost: shrunkCost,
          };
          st.shownMatches = 1;
          st.selectedLineNums.add(st.matchEntries[0]!.lineNumber);
          usedChars += st.headerCost.chars + shrunkCost.chars + markerCost.chars;
          usedBytes += st.headerCost.bytes + shrunkCost.bytes + markerCost.bytes;
          shownMatches += 1;
          shownFiles += 1;
        }
      }
      break;
    }

    if (shownFiles === 0) {
      return null;
    }
  }

  // Phase 2: Fair expansion when all matched files are covered (additional match lines first, then adjacent context)
  if (shownFiles === totalFiles) {
    const matchExhausted = new Array<boolean>(totalFiles).fill(false);
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (let f = 0; f < totalFiles; f++) {
        if (matchExhausted[f]) continue;
        const st = states[f]!;
        if (st.shownMatches >= st.matchEntries.length) {
          matchExhausted[f] = true;
          continue;
        }
        const entry = st.matchEntries[st.shownMatches]!;
        const prevMarkerCost = measureCost(
          fileOmissionMarker(st.matchEntries.length - st.shownMatches),
        );
        const nextMarkerCost = measureCost(
          fileOmissionMarker(st.matchEntries.length - (st.shownMatches + 1)),
        );
        const deltaChars = entry.cost.chars + nextMarkerCost.chars - prevMarkerCost.chars;
        const deltaBytes = entry.cost.bytes + nextMarkerCost.bytes - prevMarkerCost.bytes;
        const nextShownMatches = shownMatches + 1;
        const nextNoticeCost = measureCost(
          buildTruncatedNotice(
            nextShownMatches,
            actualTotalMatches,
            shownFiles,
            totalFiles,
            maxResultsTruncated,
            nextShownMatches === actualTotalMatches,
          ),
        );
        if (
          usedChars + deltaChars + nextNoticeCost.chars <= charBudget &&
          usedBytes + deltaBytes + nextNoticeCost.bytes <= byteBudget
        ) {
          st.shownMatches += 1;
          st.selectedLineNums.add(entry.lineNumber);
          usedChars += deltaChars;
          usedBytes += deltaBytes;
          shownMatches = nextShownMatches;
          progressed = true;
        } else {
          matchExhausted[f] = true;
        }
      }
    }

    if (contextLines > 0 && totalContextCount > 0) {
      const eligibleByFile: BudgetedLineEntry[][] = states.map((st) => {
        if (st.contextEntries.length === 0) return [];
        const renderedMatches = st.matchEntries.slice(0, st.shownMatches).map((m) => m.lineNumber);
        const unrenderedSet = new Set(
          st.matchEntries.slice(st.shownMatches).map((m) => m.lineNumber),
        );
        const eligible: Array<{ entry: BudgetedLineEntry; dist: number }> = [];
        for (const ctx of st.contextEntries) {
          let bestDist = Number.POSITIVE_INFINITY;
          for (const mLn of renderedMatches) {
            const dist = Math.abs(ctx.lineNumber - mLn);
            if (dist > contextLines || dist >= bestDist) continue;
            const lo = Math.min(ctx.lineNumber, mLn);
            const hi = Math.max(ctx.lineNumber, mLn);
            let blocked = false;
            for (let ln = lo + 1; ln < hi; ln++) {
              if (unrenderedSet.has(ln)) {
                blocked = true;
                break;
              }
            }
            if (!blocked) {
              bestDist = dist;
            }
          }
          if (bestDist <= contextLines) {
            eligible.push({ entry: ctx, dist: bestDist });
          }
        }
        eligible.sort((a, b) => a.dist - b.dist || a.entry.lineNumber - b.entry.lineNumber);
        return eligible.map((e) => e.entry);
      });

      const noticeCost = measureCost(
        buildTruncatedNotice(
          shownMatches,
          actualTotalMatches,
          shownFiles,
          totalFiles,
          maxResultsTruncated,
          shownMatches === actualTotalMatches,
        ),
      );
      const pickedCtxIdx = states.map(() => new Set<number>());
      let ctxProgressed = true;
      while (ctxProgressed) {
        ctxProgressed = false;
        for (let f = 0; f < totalFiles; f++) {
          const candidates = eligibleByFile[f]!;
          if (candidates.length === 0) continue;
          const st = states[f]!;
          const picked = pickedCtxIdx[f]!;
          for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
            if (picked.has(cIdx)) continue;
            const ctx = candidates[cIdx]!;
            if (
              !st.selectedLineNums.has(ctx.lineNumber - 1) &&
              !st.selectedLineNums.has(ctx.lineNumber + 1)
            ) {
              continue;
            }
            if (
              usedChars + ctx.cost.chars + noticeCost.chars <= charBudget &&
              usedBytes + ctx.cost.bytes + noticeCost.bytes <= byteBudget
            ) {
              picked.add(cIdx);
              st.selectedContexts.push(ctx);
              st.selectedLineNums.add(ctx.lineNumber);
              usedChars += ctx.cost.chars;
              usedBytes += ctx.cost.bytes;
              shownContexts += 1;
              ctxProgressed = true;
              break;
            }
          }
        }
      }
    }
  }

  // Phase 3: Render chosen lines, per-file omission markers, remaining-files summary, and truncated notice
  const parts: string[] = [header];
  for (let f = 0; f < shownFiles; f++) {
    const st = states[f]!;
    parts.push(`\n${st.file}`);
    const chosenLines = [...st.matchEntries.slice(0, st.shownMatches), ...st.selectedContexts].sort(
      (a, b) => a.lineNumber - b.lineNumber,
    );
    for (const line of chosenLines) {
      parts.push(`\n${line.formatted}`);
    }
    const omittedInFile = st.matchEntries.length - st.shownMatches;
    if (omittedInFile > 0) {
      parts.push(fileOmissionMarker(omittedInFile));
    }
  }

  const omittedContextOnly =
    shownFiles === totalFiles &&
    shownMatches === actualTotalMatches &&
    shownContexts < totalContextCount;
  const truncLine =
    shownFiles < totalFiles ||
    shownMatches < actualTotalMatches ||
    shownContexts < totalContextCount
      ? buildTruncatedNotice(
          shownMatches,
          actualTotalMatches,
          shownFiles,
          totalFiles,
          maxResultsTruncated,
          omittedContextOnly,
        )
      : maxResultsTruncated
        ? `\n... [truncated at ${totalMatches} matches]`
        : "";

  let omittedFilesLine = "";
  if (shownFiles < totalFiles) {
    const bodySoFar = parts.join("");
    const truncCost = measureCost(truncLine);
    const remChars = charBudget - bodySoFar.length - truncCost.chars;
    const remBytes = byteBudget - Buffer.byteLength(bodySoFar, "utf8") - truncCost.bytes;
    const unshown = states.slice(shownFiles);

    const allItems = unshown.map((st) => `${st.file} (${st.matchEntries.length})`);
    const allLine = `\n... [more files: ${allItems.join(", ")}]`;
    if (allLine.length <= remChars && Buffer.byteLength(allLine, "utf8") <= remBytes) {
      omittedFilesLine = allLine;
    } else {
      const named: string[] = [];
      let bestLine = "";
      for (let i = 0; i < unshown.length; i++) {
        const item = allItems[i]!;
        const leftAfter = unshown.length - (i + 1);
        const list = named.length === 0 ? item : `${named.join(", ")}, ${item}`;
        const suffix =
          leftAfter > 0
            ? `, +${leftAfter} more ${leftAfter === 1 ? "file" : "files"}; use outputMode: "files_with_matches"]`
            : "]";
        const candidate = `\n... [more files: ${list}${suffix}`;
        if (candidate.length <= remChars && Buffer.byteLength(candidate, "utf8") <= remBytes) {
          named.push(item);
          bestLine = candidate;
        } else {
          break;
        }
      }
      if (bestLine) {
        omittedFilesLine = bestLine;
      } else {
        const fallback = `\n... [+${unshown.length} more ${unshown.length === 1 ? "file" : "files"}; use outputMode: "files_with_matches"]`;
        const shortFallback = `\n... [+${unshown.length} more ${unshown.length === 1 ? "file" : "files"}]`;
        if (fallback.length <= remChars && Buffer.byteLength(fallback, "utf8") <= remBytes) {
          omittedFilesLine = fallback;
        } else if (
          shortFallback.length <= remChars &&
          Buffer.byteLength(shortFallback, "utf8") <= remBytes
        ) {
          omittedFilesLine = shortFallback;
        }
      }
    }
  }

  const result = `${parts.join("")}${omittedFilesLine}${truncLine}`;
  if (result.length <= charBudget && Buffer.byteLength(result, "utf8") <= byteBudget) {
    return result;
  }
  return null;
}

type TextSearchResult = Awaited<ReturnType<typeof runTextOrRegexWithRg>>;

// A fixed-string search of a small directory tree is answered without launching ripgrep: the
// files are listed under ripgrep's own rules (`listSearchableFiles`) and read here. Anything
// that cannot be reproduced exactly - an unsupported ignore pattern, a binary, UTF-16 or
// BOM-prefixed file with a match, an unreadable file, a tree beyond the limits below - hands
// the query to ripgrep, so the result is the same text either way (see the tests).
const IN_PROCESS_MAX_FILES = 400;
const IN_PROCESS_MAX_DIRS = 200;
const IN_PROCESS_MAX_BYTES = 6 * 1024 * 1024;
/** Files that did not fit the shared read buffer are kept for the call up to this size. */
const IN_PROCESS_CACHE_MAX_BYTES = 8 * 1024 * 1024;
/** The in-process search is abandoned after this long. */
const IN_PROCESS_TIMEOUT_MS = 15;
/** A complete in-process search slower than this is used, but its root goes back to ripgrep. */
const IN_PROCESS_SLOW_MS = 8;
/** How long a root that is too large or slow stays on ripgrep. */
const IN_PROCESS_LARGE_TTL_MS = 5 * 60_000;
/** How long a root that holds something unsupported stays on ripgrep. */
const IN_PROCESS_UNSUPPORTED_TTL_MS = 60_000;
/**
 * In-process searches run one after the other while ripgrep processes run side by side: a call
 * only takes on in-process searches estimated to fit in this time, the rest go to ripgrep.
 */
const IN_PROCESS_CALL_BUDGET_MS = 12;
/** Estimate for a search root that has not been searched in-process yet. */
const IN_PROCESS_UNKNOWN_COST_MS = 1;
/** Estimate for a known one: a fixed part plus the time to go through its files (Node.js). */
const IN_PROCESS_BASE_COST_MS = 0.4;
const IN_PROCESS_COST_MS_PER_MIB = 1;
/** The first searches of a process run cold; their timings do not send a root to ripgrep. */
const IN_PROCESS_WARMUP_RUNS = 3;
const IN_PROCESS_ROOTS_MAX = 256;
const inProcessSkippedRoots = new Map<string, number>();
/** Roots whose last in-process search was slow: a second one in a row sends the root back. */
const inProcessSlowRoots = new Set<string>();
/** Size of the files the last in-process search of a root (and file type) went through. */
const inProcessRootBytes = new Map<string, number>();
let inProcessRuns = 0;
const inProcessStats = { answered: 0, handedBack: 0 };

/** Test hook: forget which search roots were handed back to ripgrep. */
export function resetInProcessSearchState(): void {
  inProcessSkippedRoots.clear();
  inProcessRootBytes.clear();
  inProcessSlowRoots.clear();
  inProcessStats.answered = 0;
  inProcessStats.handedBack = 0;
}

/** How many eligible text searches were answered in-process or handed back to ripgrep. */
export function getInProcessSearchStats(): { answered: number; handedBack: number } {
  return { ...inProcessStats };
}

// In-process searches share one thread: they take turns, so that each is timed on its own and
// the later ones of a call find the files of the earlier ones already read.
let inProcessTurn: Promise<unknown> = Promise.resolve();

function takeInProcessTurn<T>(run: () => Promise<T>): Promise<T> {
  const result = inProcessTurn.then(run, run);
  inProcessTurn = result.catch(() => undefined);
  return result;
}

function inProcessEligible(query: SearchQuery, budget: QueryBudgetContext): boolean {
  if (budget.inProcessSearch === false || process.platform === "win32") return false;
  if (query.type !== "text" || query.multiline || query.glob) return false;
  if (typeof query.pattern !== "string" || query.pattern === "") return false;
  // A fixed string cannot span lines; Unicode case folding is left to ripgrep
  if (/[\r\n]/.test(query.pattern)) return false;
  if (query.caseSensitive === false && /[^\x00-\x7f]/.test(query.pattern)) return false;
  return true;
}

function inProcessRootSkipped(rootKey: string): boolean {
  const skipUntil = inProcessSkippedRoots.get(rootKey);
  if (skipUntil === undefined) return false;
  if (Date.now() < skipUntil) return true;
  inProcessSkippedRoots.delete(rootKey);
  return false;
}

async function tryInProcessTextSearch(
  query: SearchQuery,
  searchRoot: string,
  baseCwd: string,
  budget: QueryBudgetContext,
): Promise<TextSearchResult | null> {
  if (!inProcessEligible(query, budget)) return null;
  const rootKey = `${baseCwd}\0${searchRoot}`;
  if (inProcessRootSkipped(rootKey)) return null;

  let matchesType: (file: string) => boolean;
  try {
    // A file target is searched by ripgrep whatever the ignore rules say: left to ripgrep,
    // as are an invalid fileType and a missing path, so their errors stay the same
    if (!(await fs.stat(searchRoot)).isDirectory()) return null;
    matchesType = fileTypeMatcher(query.fileType);
  } catch {
    return null;
  }
  const relRoot = toPosixPath(path.relative(baseCwd, searchRoot));
  if (relRoot === ".." || relRoot.startsWith("../") || path.isAbsolute(relRoot)) return null;
  const rootSegments = relRoot ? relRoot.split("/") : [];
  const typeGlobs = resolveFileTypeGlobs(query.fileType);
  const ranAlone = soloProbe();

  // The first in-process search of a call always runs; further ones while they fit the budget
  const sizeKey = `${rootKey}\0${typeGlobs ? (query.fileType ?? "") : ""}`;
  const knownBytes = inProcessRootBytes.get(sizeKey);
  const planned = budget.inProcessPlannedMs ?? 0;
  const estimate =
    knownBytes === undefined
      ? IN_PROCESS_UNKNOWN_COST_MS
      : IN_PROCESS_BASE_COST_MS + (knownBytes / (1024 * 1024)) * IN_PROCESS_COST_MS_PER_MIB;
  if (
    planned > 0 &&
    budget.inProcessTimeoutMs === undefined &&
    planned + estimate > IN_PROCESS_CALL_BUDGET_MS
  ) {
    return null;
  }
  budget.inProcessPlannedMs = planned + estimate;

  return takeInProcessTurn(async () => {
    // An earlier query of the call may have handed the root back in the meantime
    if (budget.inProcessSearch === false || inProcessRootSkipped(rootKey)) return null;
    // Timings of a cold process, or taken while other queries ran, say little about the root
    const warm = inProcessRuns >= IN_PROCESS_WARMUP_RUNS;
    inProcessRuns += 1;
    const timingCounts = (): boolean => warm && ranAlone();
    const skipRoot = (ttlMs: number): null => {
      if (inProcessSkippedRoots.size >= IN_PROCESS_ROOTS_MAX) inProcessSkippedRoots.clear();
      inProcessSkippedRoots.set(rootKey, Date.now() + ttlMs);
      return null;
    };
    /** A slow search that counts sends the root back when the one before it was slow too. */
    const noteSlow = (): void => {
      if (!timingCounts()) return;
      if (inProcessSlowRoots.delete(rootKey)) {
        skipRoot(IN_PROCESS_LARGE_TTL_MS);
      } else {
        if (inProcessSlowRoots.size >= IN_PROCESS_ROOTS_MAX) inProcessSlowRoots.clear();
        inProcessSlowRoots.add(rootKey);
      }
    };
    const handBack = (kind: "unsupported" | "large" | "slow"): null => {
      inProcessStats.handedBack += 1;
      if (kind === "unsupported") return skipRoot(IN_PROCESS_UNSUPPORTED_TTL_MS);
      if (kind === "large") return skipRoot(IN_PROCESS_LARGE_TTL_MS);
      // Out of time, perhaps not because of the root: no further attempts in this call
      noteSlow();
      budget.inProcessSearch = false;
      return null;
    };

    const startedAt = performance.now();
    const timeoutMs = budget.inProcessTimeoutMs ?? IN_PROCESS_TIMEOUT_MS;
    const deadline = Date.now() + timeoutMs;
    const cache = (budget.inProcessCache ??= newInProcessCallCache());

    const listingKey = `${searchRoot}\0${typeGlobs ? (query.fileType ?? "") : ""}`;
    let listed = cache.listings.get(listingKey);
    if (!listed) {
      listed = await listSearchableFiles({
        root: searchRoot,
        cwd: baseCwd,
        excludedDirNames: RG_DEFAULT_EXCLUDED_DIRS.filter((dir) => !rootSegments.includes(dir)),
        typeMatcher: typeGlobs ? matchesType : undefined,
        maxFiles: IN_PROCESS_MAX_FILES,
        maxDirs: IN_PROCESS_MAX_DIRS,
        deadline,
      });
      // A listing cut off by the clock is not a property of the tree
      if (listed.ok || !listed.timedOut) cache.listings.set(listingKey, listed);
    }
    if (!listed.ok) {
      return handBack(listed.timedOut ? "slow" : listed.tooLarge ? "large" : "unsupported");
    }
    try {
      const files: InProcessFiles = {
        files: listed.files,
        deadline,
        maxBytes: IN_PROCESS_MAX_BYTES,
        cache,
      };
      const result = await runTextOrRegexWithNode(query, searchRoot, baseCwd, budget, files);
      if (inProcessRootBytes.size >= IN_PROCESS_ROOTS_MAX) inProcessRootBytes.clear();
      inProcessRootBytes.set(sizeKey, files.bytesSearched ?? 0);
      // A slow answer is used, but the root goes back to ripgrep (not with a raised limit)
      const slowMs = budget.inProcessTimeoutMs === undefined ? IN_PROCESS_SLOW_MS : timeoutMs;
      const tookMs = performance.now() - startedAt;
      if (tookMs > slowMs) noteSlow();
      else if (timingCounts()) inProcessSlowRoots.delete(rootKey);
      inProcessStats.answered += 1;
      return result;
    } catch (err) {
      if (err instanceof InProcessBail) return handBack(err.kind);
      throw err;
    }
  });
}

async function searchTextOrRegex(
  query: SearchQuery,
  searchRoot: string,
  baseCwd: string,
  useRg: boolean,
  budget: QueryBudgetContext,
): Promise<TextSearchResult> {
  if (!useRg) {
    return runTextOrRegexWithNode(query, searchRoot, baseCwd, budget);
  }
  const inProcess = await tryInProcessTextSearch(query, searchRoot, baseCwd, budget);
  if (inProcess) return inProcess;
  try {
    return await runTextOrRegexWithRg(query, searchRoot, baseCwd, budget);
  } catch (err) {
    // Only fallback on spawn error; surface regex errors directly
    if (err instanceof Error && err.message.startsWith("rg spawn error:")) {
      return runTextOrRegexWithNode(query, searchRoot, baseCwd, budget);
    }
    throw err;
  }
}

const MAX_DEF_CANDIDATE_FILES = 60;
const MAX_SYMBOL_FILE_BYTES = 250 * 1024;
const MAX_INLINE_DEF_BODY_LINES = 40;
// Bodies inlined by one query; later definitions fall back to previews so all stay listed
const MAX_INLINE_DEF_TOTAL_CHARS = 5_000;
const DEF_PREVIEW_LINES = 3;
const MAX_REFS_SYMBOL_FILES = 15;
const SYMBOL_SEGMENT_RE = /^[A-Za-z_$][\w$]*$/;
const SYMBOL_QUALIFIER_RE = /::|[.#]/;
// Go methods outline as "(s *Store) Lookup"
const GO_RECEIVER_NAME_RE = /^\(\s*(?:[\w$]+\s+)?\*?\s*([\w$]+)[^)]*\)\s*([\w$]+)$/;
const MAX_ENCLOSING_NAME_CHARS = 60;
const HASH_COMMENT_EXTS = new Set([
  ".py",
  ".pyi",
  ".rb",
  ".sh",
  ".bash",
  ".zsh",
  ".gd",
  ".yml",
  ".yaml",
  ".toml",
]);

interface SymbolTarget {
  name: string;
  parent: string | null;
}

/** Parses `name`, `Parent.name`, `Parent::name` or `Parent#name` into its last two segments. */
function parseSymbolTarget(pattern: string): SymbolTarget {
  const raw = pattern.trim();
  const parts = raw.split(SYMBOL_QUALIFIER_RE).map((part) => part.trim());
  if (parts.some((part) => !SYMBOL_SEGMENT_RE.test(part))) {
    throw new Error(
      `'pattern' must be a symbol name such as "run" or "Server.run" (got '${sliceSafeChars(raw, 80)}'); use type 'text' or 'regex' for anything else`,
    );
  }
  return {
    name: parts[parts.length - 1]!,
    parent: parts.length > 1 ? parts[parts.length - 2]! : null,
  };
}

function escapeSymbolForRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// `\b` does not hold next to `$`, so only anchor the sides that are word characters
function symbolWordPattern(name: string): string {
  const left = /^\w/.test(name) ? "\\b" : "";
  const right = /\w$/.test(name) ? "\\b" : "";
  return `${left}${escapeSymbolForRegex(name)}${right}`;
}

/**
 * Declaration-anchored prefilter (no lookarounds, so it runs in ripgrep and in the Node
 * fallback alike). It only narrows the candidate files; `extractSymbols` decides what a
 * definition is.
 */
function symbolDeclarationPattern(name: string): string {
  const escaped = escapeSymbolForRegex(name);
  // ASCII classes instead of \s, \w and \b: ripgrep compiles Unicode-aware ones far slower
  const sp = "[ \\t]";
  const end = /\w$/.test(name) ? "(?:[^A-Za-z0-9_$]|$)" : "";
  const modifiers = `(?:(?:export|default|public|private|protected|internal|static|readonly|abstract|override|virtual|async|declare|extern|pub(?:\\([^)]*\\))?|inline|final|suspend|unsafe|open|sealed|partial|get|set|constexpr|const)${sp}+)*`;
  const keyword = `(?:function\\*?|class|interface|type|enum|const|let|var|val|def|fn|fun|func(?:${sp}*\\([^)]*\\))?|struct|trait|impl|mod|module|namespace|signal|record|protocol|object|union|typedef)${sp}+[*&]*${escaped}${end}`;
  // Out-of-class definitions such as `void Server::run(`
  const scope = "(?:[A-Za-z0-9_]+::)*";
  const member = `${scope}${escaped}${sp}*(?:<[^>{}]*>)?${sp}*[(=:]`;
  const typed = `[A-Za-z_][A-Za-z0-9_.:<>\\[\\]*&?, ]*${sp}[*&]*${scope}${escaped}${sp}*(?:<[^>{}]*>)?${sp}*\\(`;
  return `^${sp}*${modifiers}(?:${keyword}|${member}|${typed})`;
}

function isTestLikePath(file: string): boolean {
  return (
    /(?:^|\/)(?:__tests__|__mocks__|tests?|specs?|fixtures?|e2e)\//.test(file) ||
    /[._](?:test|spec|e2e|stories)\.[^/]+$/.test(file) ||
    /(?:^|\/)test_[^/]+$/.test(file)
  );
}

function isCommentOnlyLine(text: string, file: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("<!--") ||
    /^\*(?:\s|\/|$)/.test(trimmed)
  ) {
    return true;
  }
  return trimmed.startsWith("#") && HASH_COMMENT_EXTS.has(path.extname(file).toLowerCase());
}

function loadSymbolFile(absPath: string, budget: QueryBudgetContext): Promise<SymbolFile | null> {
  const cache = (budget.symbolFiles ??= new Map());
  let pending = cache.get(absPath);
  if (!pending) {
    pending = (async (): Promise<SymbolFile | null> => {
      try {
        const stat = await fs.stat(absPath);
        if (!stat.isFile() || stat.size > MAX_SYMBOL_FILE_BYTES) return null;
        const buf = await fs.readFile(absPath);
        if (isLikelyBinary(buf)) return null;
        const raw = buf.toString("utf8");
        const content = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
        const lines = content.replace(/\r\n/g, "\n").split("\n");
        return { lines, symbols: getFileOutline(absPath, buf, () => lines).symbols };
      } catch {
        return null;
      }
    })();
    cache.set(absPath, pending);
  }
  return pending;
}

interface QualifiedSymbol {
  sym: SymbolEntry;
  /** Bare name (last segment of the outlined name). */
  bare: string;
  /** Name of the enclosing symbol, from nesting or from a qualified outlined name. */
  parentName: string | null;
}

function qualifySymbols(symbols: readonly SymbolEntry[]): QualifiedSymbol[] {
  const stack: QualifiedSymbol[] = [];
  const out: QualifiedSymbol[] = [];
  for (const sym of symbols) {
    while (stack.length > 0 && stack[stack.length - 1]!.sym.depth >= sym.depth) stack.pop();
    let name = sym.name.trim();
    let owner: string | null = null;
    const receiver = GO_RECEIVER_NAME_RE.exec(name);
    if (receiver) {
      owner = receiver[1]!;
      name = receiver[2]!;
    } else if (sym.kind === "impl") {
      // `impl<T> Display for Point<T>` outlines as "Display for Point<T>": the type is the last word
      const words = name
        .replace(/<[^<>]*>/g, "")
        .trim()
        .split(/\s+/);
      name = words[words.length - 1] || name;
    }
    // Other names with spaces (test titles, routes) are not identifiers; keep them whole
    const segments = /\s/.test(name) ? [name] : name.split(SYMBOL_QUALIFIER_RE);
    const entry: QualifiedSymbol = {
      sym,
      bare: segments[segments.length - 1]!,
      parentName:
        owner ??
        (segments.length > 1
          ? segments[segments.length - 2]!
          : (stack[stack.length - 1]?.bare ?? null)),
    };
    out.push(entry);
    stack.push(entry);
  }
  return out;
}

function sameSymbolName(a: string, b: string, caseSensitive: boolean): boolean {
  return caseSensitive ? a === b : a.toLowerCase() === b.toLowerCase();
}

function matchesSymbolTarget(
  entry: QualifiedSymbol,
  target: SymbolTarget,
  caseSensitive: boolean,
): boolean {
  if (!sameSymbolName(entry.bare, target.name, caseSensitive)) return false;
  if (target.parent === null) return true;
  return (
    entry.parentName !== null && sameSymbolName(entry.parentName, target.parent, caseSensitive)
  );
}

function formatSymbolSpan(sym: SymbolEntry): string {
  return sym.endLine > sym.startLine ? `L${sym.startLine}-L${sym.endLine}` : `L${sym.startLine}`;
}

function scanBudgetNote(budgetExceeded: boolean | undefined): string {
  return budgetExceeded ? "\n... [scan budget reached — narrow 'path' or 'glob']" : "";
}

interface DefFile {
  file: string;
  defs: QualifiedSymbol[];
  data: SymbolFile;
}

/** `def`: where a symbol is declared, with its body (or a preview for long bodies). */
async function runDefQuery(
  query: SearchQuery,
  searchRoot: string,
  baseCwd: string,
  useRg: boolean,
  budget: QueryBudgetContext,
): Promise<string> {
  const target = parseSymbolTarget(query.pattern);
  const caseSensitive = query.caseSensitive !== false;
  const maxResults = clampInt(query.maxResults, 1, 200, 40);

  const collect = async (
    pattern: string,
  ): Promise<{ files: DefFile[]; budgetExceeded?: boolean }> => {
    const res = await searchTextOrRegex(
      {
        type: "regex",
        pattern,
        path: query.path,
        glob: query.glob,
        fileType: query.fileType,
        caseSensitive,
        outputMode: "files_with_matches",
        maxResults: MAX_DEF_CANDIDATE_FILES,
      },
      searchRoot,
      baseCwd,
      useRg,
      budget,
    );
    // Source files first, so a capped result shows the implementation before its tests
    const candidates = res.files
      .map((fm) => fm.file)
      .sort(
        (a, b) =>
          Number(isTestLikePath(a)) - Number(isTestLikePath(b)) || (a < b ? -1 : a > b ? 1 : 0),
      );
    const loaded = await Promise.all(
      candidates.map((file) => loadSymbolFile(resolvePath(file, baseCwd), budget)),
    );
    const files: DefFile[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const data = loaded[i];
      if (!data) continue;
      const defs = qualifySymbols(data.symbols).filter((entry) =>
        matchesSymbolTarget(entry, target, caseSensitive),
      );
      if (defs.length > 0) files.push({ file: candidates[i]!, defs, data });
    }
    return { files, budgetExceeded: res.budgetExceeded };
  };

  let found = await collect(symbolDeclarationPattern(target.name));
  if (found.files.length === 0) {
    // Declaration forms the prefilter does not know (e.g. `Type Class::name(`): scan every mention
    found = await collect(symbolWordPattern(target.name));
  }
  if (found.files.length === 0) {
    return found.budgetExceeded
      ? "(no definitions before scan budget reached — narrow 'path' or 'glob')"
      : "(no definitions; try type 'refs' or 'text')";
  }

  if (query.outputMode === "files_with_matches" || query.outputMode === "count") {
    const shown = found.files.slice(0, maxResults);
    const body = shown
      .map((f) =>
        query.outputMode === "count"
          ? `${f.file}: ${f.defs.length} ${f.defs.length === 1 ? "definition" : "definitions"}`
          : f.file,
      )
      .join("\n");
    const footer =
      shown.length < found.files.length ? `\n... [truncated; showing ${shown.length} files]` : "";
    return `${body}${footer}${scanBudgetNote(found.budgetExceeded)}`;
  }

  const total = found.files.reduce((sum, f) => sum + f.defs.length, 0);
  const blocks: string[] = [];
  let shownDefs = 0;
  let inlineCharsLeft = MAX_INLINE_DEF_TOTAL_CHARS;
  for (const { file, defs, data } of found.files) {
    if (shownDefs >= maxResults) break;
    const parts: string[] = [file];
    for (const entry of defs) {
      if (shownDefs >= maxResults) break;
      shownDefs++;
      const { sym } = entry;
      const qualified = entry.parentName ? `${entry.parentName}.${entry.bare}` : entry.bare;
      parts.push(`  ${formatSymbolSpan(sym)} [${sym.kind}] ${qualified}`);
      const start = Math.max(1, sym.startLine);
      const end = Math.min(data.lines.length, Math.max(start, sym.endLine));
      const numbered = (from: number, to: number): string[] => {
        const out: string[] = [];
        for (let ln = from; ln <= to; ln++) {
          const text = data.lines[ln - 1] ?? "";
          out.push(
            `  ${ln}: ${text.length > MAX_SEARCH_LINE_CHARS ? `${sliceSafeChars(text, MAX_SEARCH_LINE_CHARS)}...` : text}`,
          );
        }
        return out;
      };
      if (end - start < MAX_INLINE_DEF_BODY_LINES) {
        const body = numbered(start, end);
        const bodyChars = body.reduce((sum, line) => sum + line.length + 1, 0);
        if (bodyChars <= inlineCharsLeft) {
          inlineCharsLeft -= bodyChars;
          parts.push(...body);
          continue;
        }
      }
      const lastShown = Math.min(end, start + DEF_PREVIEW_LINES - 1);
      parts.push(...numbered(start, lastShown));
      if (lastShown < end) {
        parts.push(`  ... [+${end - lastShown} lines; read L${start}-L${end}]`);
      }
    }
    blocks.push(parts.join("\n"));
  }
  const footer =
    shownDefs < total ? `\n... [truncated at ${shownDefs} of ${total} definitions]` : "";
  return `${blocks.join("\n")}${footer}${scanBudgetNote(found.budgetExceeded)}`;
}

/** `refs`: uses of a symbol, grouped by the enclosing symbol, without its definitions. */
async function runRefsQuery(
  query: SearchQuery,
  searchRoot: string,
  baseCwd: string,
  useRg: boolean,
  budget: QueryBudgetContext,
): Promise<string> {
  const target = parseSymbolTarget(query.pattern);
  const caseSensitive = query.caseSensitive !== false;
  const maxResults = clampInt(query.maxResults, 1, 200, 40);
  const summary = query.outputMode === "count" || query.outputMode === "files_with_matches";

  const res = await searchTextOrRegex(
    {
      type: "regex",
      pattern: symbolWordPattern(target.name),
      path: query.path,
      glob: query.glob,
      fileType: query.fileType,
      caseSensitive,
      outputMode: "content",
      contextLines: 0,
      // Definition and comment lines are dropped below, so over-fetch to still fill maxResults
      maxResults: summary ? 200 : Math.min(200, maxResults * 2 + 10),
    },
    searchRoot,
    baseCwd,
    useRg,
    budget,
  );

  const blocks: string[] = [];
  const summaryLines: string[] = [];
  let shown = 0;
  let kept = 0;
  let skippedDefs = 0;
  let skippedComments = 0;
  let capped = false;

  for (let fileIdx = 0; fileIdx < res.files.length; fileIdx++) {
    const fm = res.files[fileIdx]!;
    // Enclosing-symbol tags cost a parse per file, so only the first files get them
    const data =
      fileIdx < MAX_REFS_SYMBOL_FILES
        ? await loadSymbolFile(resolvePath(fm.file, baseCwd), budget)
        : null;
    const qualified = data ? qualifySymbols(data.symbols) : [];
    const defLines = new Set<number>();
    for (const entry of qualified) {
      if (sameSymbolName(entry.bare, target.name, caseSensitive)) {
        defLines.add(entry.sym.startLine);
      }
    }
    const enclosingOf = (lineNumber: number): QualifiedSymbol | null => {
      let best: QualifiedSymbol | null = null;
      for (const entry of qualified) {
        if (entry.sym.startLine > lineNumber) break;
        if (entry.sym.endLine >= lineNumber && (!best || entry.sym.depth >= best.sym.depth)) {
          best = entry;
        }
      }
      return best;
    };

    const parts: string[] = [];
    let fileKept = 0;
    let currentGroup: string | null | undefined;
    for (const line of fm.lines) {
      if (!line.isMatch) continue;
      if (defLines.has(line.lineNumber)) {
        skippedDefs++;
        continue;
      }
      if (isCommentOnlyLine(line.text, fm.file)) {
        skippedComments++;
        continue;
      }
      kept++;
      fileKept++;
      if (summary) continue;
      if (shown >= maxResults) {
        capped = true;
        continue;
      }
      shown++;
      if (data) {
        const enclosing = enclosingOf(line.lineNumber);
        const group = enclosing
          ? `[in ${sliceSafeChars(enclosing.sym.name, MAX_ENCLOSING_NAME_CHARS)} ${formatSymbolSpan(enclosing.sym)}]`
          : null;
        if (group !== currentGroup) {
          // A top-level hit after a tagged one needs its own marker to end that group
          if (group !== null) parts.push(`  ${group}`);
          else if (currentGroup !== undefined) parts.push("  [top level]");
          currentGroup = group;
        }
      }
      parts.push(`  ${line.lineNumber}: ${formatLineSnippet(line)}`);
    }
    if (fileKept === 0) continue;
    if (summary) {
      summaryLines.push(
        query.outputMode === "count"
          ? `${fm.file}: ${fileKept} ${fileKept === 1 ? "reference" : "references"}`
          : fm.file,
      );
    } else if (parts.length > 0) {
      blocks.push(`${fm.file}\n${parts.join("\n")}`);
    }
  }

  const skipped: string[] = [];
  if (skippedDefs > 0) skipped.push(`${skippedDefs} definition`);
  if (skippedComments > 0) skipped.push(`${skippedComments} comment`);
  const skippedNote = skipped.length > 0 ? `\n[skipped ${skipped.join(", ")} lines]` : "";

  if (kept === 0) {
    const empty = res.budgetExceeded
      ? "(no references before scan budget reached — narrow 'path' or 'glob')"
      : "(no references)";
    return `${empty}${skippedNote}`;
  }
  if (summary) {
    const shownFiles = summaryLines.slice(0, maxResults);
    const footer =
      shownFiles.length < summaryLines.length || res.truncated
        ? `\n... [truncated; showing ${shownFiles.length} files]`
        : "";
    return `${shownFiles.join("\n")}${footer}${scanBudgetNote(res.budgetExceeded)}`;
  }
  const footer = capped || res.truncated ? `\n... [truncated at ${shown} references]` : "";
  return `${blocks.join("\n")}${footer}${skippedNote}${scanBudgetNote(res.budgetExceeded)}`;
}

interface ExecutedQuerySection {
  text: string;
  header: string;
  contentResult?: {
    files: FileMatches[];
    totalMatches: number;
    truncated: boolean;
    contextLines: number;
  };
}

async function executeSingleQuery(
  query: SearchQuery,
  index: number,
  baseCwd: string,
  useRg: boolean,
  budget: QueryBudgetContext,
): Promise<ExecutedQuerySection> {
  const header = `## Query ${index + 1} [${query.type}] ${query.pattern}${query.path ? ` (in ${query.path})` : ""}`;
  activeQueries += 1;
  queryStarts += 1;
  try {
    if (!query.pattern || typeof query.pattern !== "string") {
      throw new Error(
        withValidationExample(
          "Query 'pattern' must be a non-empty string",
          TOOL_VALIDATION_EXAMPLES.batch_search,
        ),
      );
    }
    if (query.multiline !== undefined && typeof query.multiline !== "boolean") {
      throw new Error(
        withValidationExample("multiline must be a boolean", TOOL_VALIDATION_EXAMPLES.batch_search),
      );
    }
    if (
      query.outputMode !== undefined &&
      !["content", "files_with_matches", "count"].includes(query.outputMode)
    ) {
      throw new Error(
        withValidationExample("Invalid outputMode", TOOL_VALIDATION_EXAMPLES.batch_search),
      );
    }
    if (query.sortBy !== undefined && !["path", "mtime"].includes(query.sortBy)) {
      throw new Error(
        withValidationExample("Invalid sortBy", TOOL_VALIDATION_EXAMPLES.batch_search),
      );
    }
    const searchRoot = query.path ? resolvePath(query.path, baseCwd) : baseCwd;
    let targetStat;
    try {
      targetStat = await fs.stat(searchRoot);
    } catch {
      throw new Error(`Path does not exist: ${query.path || baseCwd}`);
    }

    if (query.type === "git") {
      const gitCwd = targetStat.isFile() ? path.dirname(searchRoot) : searchRoot;
      const out = await runGitQuery(query, gitCwd, budget);
      return { header, text: `${header}\n${out}` };
    }

    if (query.type === "glob") {
      const out = await runGlobQuery(query, searchRoot, baseCwd, targetStat.isFile(), budget);
      return { header, text: `${header}\n${out}` };
    }

    if (query.type === "fuzzy") {
      const out = await runFuzzyQuery(query, searchRoot, baseCwd, targetStat.isFile(), budget);
      return { header, text: `${header}\n${out}` };
    }

    if (query.type === "def") {
      const out = await runDefQuery(query, searchRoot, baseCwd, useRg, budget);
      return { header, text: `${header}\n${out}` };
    }

    if (query.type === "refs") {
      const out = await runRefsQuery(query, searchRoot, baseCwd, useRg, budget);
      return { header, text: `${header}\n${out}` };
    }

    if (query.type === "text" || query.type === "regex") {
      const res = await searchTextOrRegex(query, searchRoot, baseCwd, useRg, budget);
      const budgetNote = res.budgetExceeded
        ? "; scan budget reached — narrow 'path' or 'glob'"
        : "";
      if (query.outputMode === "count" || query.outputMode === "files_with_matches") {
        const body =
          res.files
            .map(({ file, count }) =>
              query.outputMode === "count"
                ? `${file}: ${count} ${query.multiline ? "matches" : "matching lines"}`
                : file,
            )
            .join("\n") ||
          (res.budgetExceeded
            ? "(no matches before scan budget reached — narrow 'path' or 'glob')"
            : "(no matches)");
        const footer =
          res.truncated && res.files.length > 0
            ? `\n... [truncated; showing ${res.files.length} files${budgetNote}]`
            : "";
        return { header, text: `${header}\n${body}${footer}` };
      }
      const formattedBody =
        res.files.length === 0 && res.budgetExceeded
          ? "(no matches before scan budget reached — narrow 'path' or 'glob')"
          : formatFileMatches(res.files, res.totalMatches, res.truncated) +
            (res.budgetExceeded && res.files.length > 0
              ? "\n... [scan budget reached — narrow 'path' or 'glob']"
              : "");
      const text = `${header}\n${formattedBody}`;
      return {
        header,
        text,
        contentResult:
          res.files.length > 0
            ? {
                files: res.files,
                totalMatches: res.totalMatches,
                truncated: res.truncated,
                contextLines: clampInt(query.contextLines, 0, MAX_CONTEXT_LINES, 0),
              }
            : undefined,
      };
    }

    throw new Error(
      withValidationExample(
        `Unsupported query type: ${String(query.type)}`,
        TOOL_VALIDATION_EXAMPLES.batch_search,
      ),
    );
  } catch (err) {
    return {
      header,
      text: `${header}\nERROR: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    activeQueries -= 1;
  }
}

export async function runBatchSearch(
  input: BatchSearchInput,
  options: BatchSearchRuntimeOptions = {},
): Promise<{ text: string; isError: boolean }> {
  const parsedQueries = parseMaybeJsonArray(input?.queries);
  if (!parsedQueries.ok) {
    if (
      parsedQueries.kind === "corrupted_literal" ||
      (parsedQueries.kind === "wrong_type" &&
        (typeof input?.queries === "boolean" || input?.queries === null))
    ) {
      return {
        text: formatCorruptedArrayError({
          header: "Validation failed",
          toolName: "batch_search",
          items: [
            {
              label: "queries",
              value:
                parsedQueries.kind === "corrupted_literal" ? parsedQueries.value : input.queries,
              expected: "an array of query objects",
            },
          ],
          fallbackAdvice:
            "split into smaller queries or use a single compound read-only run_command.",
        }),
        isError: true,
      };
    }
    return {
      text: withValidationExample(
        "Error: 'queries' must be a non-empty array of search queries.",
        TOOL_VALIDATION_EXAMPLES.batch_search,
      ),
      isError: true,
    };
  }
  const rawQueries = parsedQueries.value;
  if (rawQueries.length === 0) {
    return {
      text: withValidationExample(
        "Error: 'queries' must be a non-empty array of search queries.",
        TOOL_VALIDATION_EXAMPLES.batch_search,
      ),
      isError: true,
    };
  }
  if (rawQueries.length > 20) {
    return {
      text: "Error: 'queries' supports at most 20 queries per call.",
      isError: true,
    };
  }

  const corruptedQueries: CorruptedItem[] = [];
  for (let i = 0; i < rawQueries.length; i++) {
    if (!isPlainObject(rawQueries[i])) {
      corruptedQueries.push({
        label: `queries[${i}]`,
        value: rawQueries[i],
        expected: "a query object ({ type, pattern, ... })",
      });
    }
  }
  if (corruptedQueries.length > 0) {
    return {
      text: formatCorruptedArrayError({
        header: "Validation failed",
        toolName: "batch_search",
        items: corruptedQueries,
        fallbackAdvice:
          "split into smaller queries or use a single compound read-only run_command.",
      }),
      isError: true,
    };
  }
  const queries = rawQueries as unknown as SearchQuery[];

  const baseCwd = resolvePath(input.cwd || process.cwd());
  try {
    const st = await fs.stat(baseCwd);
    if (!st.isDirectory()) {
      return { text: `Error: cwd is not a directory: ${baseCwd}`, isError: true };
    }
  } catch {
    return { text: `Error: cwd does not exist: ${baseCwd}`, isError: true };
  }

  const maxChars = clampInt(input.maxChars, 500, DEFAULT_INLINE_MAX_BYTES, 8_500);
  const maxBytes = DEFAULT_INLINE_MAX_BYTES;
  const needsTextSearch = queries.some(
    (q) => q.type === "text" || q.type === "regex" || q.type === "def" || q.type === "refs",
  );
  const useRg = needsTextSearch && !options.forceNodeFallback && (await isRipgrepAvailable());

  const callTimeoutMs =
    options.callTimeoutMs !== undefined &&
    Number.isFinite(options.callTimeoutMs) &&
    options.callTimeoutMs > 0
      ? Math.max(1, Math.trunc(options.callTimeoutMs))
      : DEFAULT_BATCH_SEARCH_CALL_TIMEOUT_MS;
  const walkTimeoutMs =
    options.walkTimeoutMs !== undefined &&
    Number.isFinite(options.walkTimeoutMs) &&
    options.walkTimeoutMs > 0
      ? Math.max(1, Math.trunc(options.walkTimeoutMs))
      : DEFAULT_WALK_TIMEOUT_MS;
  const walkMaxDirs =
    options.walkMaxDirs !== undefined &&
    Number.isFinite(options.walkMaxDirs) &&
    options.walkMaxDirs > 0
      ? Math.max(1, Math.trunc(options.walkMaxDirs))
      : DEFAULT_WALK_MAX_DIRS;
  const budget: QueryBudgetContext = {
    callDeadline: Date.now() + callTimeoutMs,
    walkTimeoutMs,
    walkMaxDirs,
    rgSinglePass: !options.forceTwoPassRg,
    inProcessSearch:
      !options.forceTwoPassRg &&
      !options.disableInProcessSearch &&
      !/^(?:off|0|false|no)$/i.test((process.env.BATCH_FAST_INPROCESS_SEARCH ?? "").trim()),
    inProcessTimeoutMs:
      options.inProcessTimeoutMs !== undefined && options.inProcessTimeoutMs > 0
        ? options.inProcessTimeoutMs
        : undefined,
  };

  let executed: ExecutedQuerySection[];
  try {
    executed = await Promise.all(
      queries.map((q, idx) => executeSingleQuery(q, idx, baseCwd, useRg, budget)),
    );
  } finally {
    releaseInProcessCallCache(budget.inProcessCache);
  }

  const separator = "\n\n";
  const rawSections = executed.map((e) => e.text);
  const joined = rawSections.join(separator);
  const joinedBytes = Buffer.byteLength(joined, "utf8");
  const sepChars = separator.length * Math.max(0, rawSections.length - 1);
  const sepBytes = Buffer.byteLength(separator, "utf8") * Math.max(0, rawSections.length - 1);
  const rawCharLens = rawSections.map((s) => s.length);
  const rawByteLens = rawSections.map((s) => Buffer.byteLength(s, "utf8"));

  const broadScanTip =
    '\n... [tip: for broad scans, use outputMode: "files_with_matches" or "count"]';
  const broadScanTipBytes = Buffer.byteLength(broadScanTip, "utf8");
  const overBaseChars = joined.length > maxChars;
  const overBaseBytes = joinedBytes > maxBytes;
  const hasBroadContentTruncation = executed.some(
    (ex) =>
      Boolean(ex.contentResult) &&
      ((ex.contentResult!.truncated && ex.contentResult!.totalMatches >= 40) ||
        ((overBaseChars || overBaseBytes) &&
          (ex.contentResult!.totalMatches >= 10 ||
            (ex.contentResult!.totalMatches >= 4 && ex.text.length >= 1200)))),
  );

  const renderFittedSections = (targetMaxChars: number, targetMaxBytes: number): string => {
    const overChars = joined.length > targetMaxChars;
    const overBytes = joinedBytes > targetMaxBytes;

    let finalSections = rawSections;
    if (overChars || overBytes) {
      const byteBudgets = overBytes
        ? computeWaterFillBudgets(rawByteLens, Math.max(0, targetMaxBytes - sepBytes))
        : rawByteLens.map(() => targetMaxBytes);
      const charBudgets = overChars
        ? computeWaterFillBudgets(rawCharLens, Math.max(0, targetMaxChars - sepChars))
        : computeWaterFillBudgets(
            rawCharLens.map((len, idx) =>
              rawByteLens[idx]! > byteBudgets[idx]! ? targetMaxChars : len,
            ),
            Math.max(0, targetMaxChars - sepChars),
          );

      finalSections = executed.map((ex, idx) => {
        const charBudget = charBudgets[idx] ?? 0;
        const byteBudget = byteBudgets[idx] ?? 0;
        if (
          !ex.contentResult ||
          (rawCharLens[idx]! <= charBudget && rawByteLens[idx]! <= byteBudget)
        ) {
          return ex.text;
        }
        const budgeted = formatBudgetedContentSection({
          header: ex.header,
          files: ex.contentResult.files,
          totalMatches: ex.contentResult.totalMatches,
          maxResultsTruncated: ex.contentResult.truncated,
          contextLines: ex.contentResult.contextLines,
          charBudget,
          byteBudget,
        });
        return budgeted ?? ex.text;
      });
    }

    // Allocate budget fairly across queries via water-filling within targetMaxChars & UTF-8 byte ceiling
    return fitSectionsToByteBudget(finalSections, targetMaxChars, targetMaxBytes, separator);
  };

  const hasInlineFilesModeHint = (text: string): boolean =>
    text.includes('use outputMode: "files_with_matches"]');

  const renderWithOptionalTip = (
    targetMaxChars: number,
    targetMaxBytes: number,
    allowShrinkForTip: boolean,
  ): string => {
    if (!allowShrinkForTip) {
      if (
        hasBroadContentTruncation &&
        !hasInlineFilesModeHint(initialFitted) &&
        initialFitted.length + broadScanTip.length <= targetMaxChars &&
        Buffer.byteLength(initialFitted, "utf8") + broadScanTipBytes <= targetMaxBytes
      ) {
        return `${initialFitted}${broadScanTip}`;
      }
      return initialFitted;
    }
    if (
      hasBroadContentTruncation &&
      targetMaxChars >= 400 + broadScanTip.length &&
      targetMaxBytes >= 400 + broadScanTipBytes
    ) {
      const fitted = renderFittedSections(
        targetMaxChars - broadScanTip.length,
        targetMaxBytes - broadScanTipBytes,
      );
      if (
        !hasInlineFilesModeHint(fitted) &&
        fitted.length + broadScanTip.length <= targetMaxChars &&
        Buffer.byteLength(fitted, "utf8") + broadScanTipBytes <= targetMaxBytes
      ) {
        return `${fitted}${broadScanTip}`;
      }
    }
    return renderFittedSections(targetMaxChars, targetMaxBytes);
  };

  const initialFitted = renderFittedSections(maxChars, maxBytes);
  const wasTruncated = overBaseChars || overBaseBytes || initialFitted !== joined;

  if (wasTruncated) {
    const spillContent = joined.endsWith("\n") ? joined : `${joined}\n`;
    const reservation = reserveSpill({
      tool: "batch_search",
      rawContent: spillContent,
      totalMaxChars: maxChars,
      totalMaxBytes: maxBytes,
      availableBodyChars: Math.max(0, maxChars - sepChars),
      availableBodyBytes: Math.max(0, maxBytes - sepBytes),
    });
    if (reservation) {
      const footer = reservation.commit();
      if (footer) {
        const reducedText = renderWithOptionalTip(
          maxChars - reservation.footerChars,
          maxBytes - reservation.footerBytes,
          true,
        );
        const withFooter = `${reducedText}${footer}`;
        if (withFooter.length <= maxChars && Buffer.byteLength(withFooter, "utf8") <= maxBytes) {
          return { text: withFooter, isError: false };
        }
      }
    }
  }

  return {
    text: renderWithOptionalTip(maxChars, maxBytes, wasTruncated),
    isError: false,
  };
}

function patternTargetsHidden(pattern: string): boolean {
  const normalized = pattern.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
  return /(?:^|[/,{])\.[^./]/.test(normalized);
}

function globTargetsDir(glob: string, dir: string): boolean {
  const normalized = glob.replace(/\\/g, "/").replace(/(^|[,{])(?:\.\/)+/g, "$1");
  const escaped = dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[/,{])${escaped}(?:$|[/},])`).test(normalized);
}

function clampInt(val: unknown, min: number, max: number, fallback = min): number {
  const num =
    typeof val === "number"
      ? val
      : typeof val === "string" && val.trim() !== ""
        ? Number(val)
        : NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}
