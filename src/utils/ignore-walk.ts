// Lists the files ripgrep would search in a directory, without launching ripgrep.
//
// ripgrep decides which files to search from several sources: hidden names, `.gitignore`,
// `.ignore` and `.rgignore` files of every directory and of the parents of the search root,
// `.git/info/exclude`, the global git excludes file, `--glob` overrides and `--type` filters.
// This module reproduces those rules for the common cases and refuses everything else:
// whenever something is met that it cannot reproduce exactly (an ignore pattern outside the
// supported subset, a symlinked ignore file, an unreadable directory, ...), the result is
// `{ ok: false }` and the caller runs ripgrep instead. It never guesses.
//
// The rules follow ripgrep's `ignore` crate and are checked against `rg --files` in
// test/ignore-walk.test.ts.
import { isUtf8 } from "node:buffer";
import type { Dirent } from "node:fs";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

/** One line of an ignore file. */
interface IgnoreRule {
  whitelist: boolean;
  dirOnly: boolean;
  re: RegExp;
}

/** The rules of one ignore file, in file order (the last matching rule wins). */
export type IgnoreRules = readonly IgnoreRule[];

type MatchResult = "ignore" | "whitelist" | "none";

const MAX_IGNORE_FILE_BYTES = 64 * 1024;
const MAX_IGNORE_RULES = 400;

// Characters whose handling differs between ripgrep's parser and a simple one: control
// characters (tabs included) and non-ASCII white space.
const UNSUPPORTED_LINE_CHARS =
  /[\u0000-\u001f\u007f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/u;
// Character classes are limited to letters, digits, ranges of them and a few plain symbols
const SUPPORTED_CLASS_BODY = /^(?:[A-Za-z0-9]-[A-Za-z0-9]|[A-Za-z0-9_.~+@%=, ])+$/;

const DOUBLE_STAR = Symbol("**");
type Component = string | typeof DOUBLE_STAR;

/** Regex source for one path component of a glob, or null when it is outside the subset. */
function compileComponent(text: string): Component | null {
  if (text === "**") return DOUBLE_STAR;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "*") {
      // `**` is only supported as a whole component
      if (text[i + 1] === "*") return null;
      out += "[^/]*";
    } else if (ch === "?") {
      out += "[^/]";
    } else if (ch === "[") {
      const close = text.indexOf("]", i + 1);
      if (close === -1) return null;
      let body = text.slice(i + 1, close);
      let negated = false;
      if (body.startsWith("!") || body.startsWith("^")) {
        negated = true;
        body = body.slice(1);
      }
      if (!SUPPORTED_CLASS_BODY.test(body)) return null;
      // A class never matches the path separator
      out += negated ? `[^${body}/]` : `[${body}]`;
      i = close;
    } else if (ch === "\\") {
      const next = text[i + 1];
      // An escaped separator or a dangling escape is not reproduced
      if (next === undefined || next === "/") return null;
      out += escapeRegExp(next);
      i += 1;
    } else if (ch === "]" || ch === "{" || ch === "}") {
      // ripgrep reads `{a,b}` as alternatives (git does not): left to ripgrep
      return null;
    } else {
      out += escapeRegExp(ch);
    }
  }
  return out;
}

function escapeRegExp(ch: string): string {
  return /[\\^$.*+?()[\]{}|/]/.test(ch) ? `\\${ch}` : ch;
}

/**
 * Compiles one glob (the body of an ignore line, without `!`, a leading `/` or a trailing
 * `/`) into a regular expression over a `/`-separated path relative to the ignore file.
 */
function compileGlob(body: string, anchored: boolean): RegExp | null {
  if (body === "") return null;
  const parts = body.split("/");
  const comps: Component[] = [];
  for (const part of parts) {
    if (part === "") return null;
    const comp = compileComponent(part);
    if (comp === null) return null;
    comps.push(comp);
  }
  // A glob without a slash matches at any depth
  if (!anchored && comps.length === 1) {
    if (comps[0] === DOUBLE_STAR) return null;
    comps.unshift(DOUBLE_STAR);
  }
  // `dir/**` matches everything inside the directory but not the directory itself
  if (comps.at(-1) === DOUBLE_STAR) comps.push("[^/]*");

  let source = "^";
  let needSeparator = false;
  for (let i = 0; i < comps.length; i++) {
    const comp = comps[i]!;
    if (comp === DOUBLE_STAR) {
      if (comps[i + 1] === DOUBLE_STAR) return null;
      // Leading: any number of directories. Elsewhere: a separator, optionally with
      // directories in between.
      source += i === 0 ? "(?:.*/)?" : "(?:/|/.*/)";
      needSeparator = false;
    } else {
      if (needSeparator) source += "/";
      source += comp;
      needSeparator = true;
    }
  }
  try {
    return new RegExp(`${source}$`, "u");
  } catch {
    return null;
  }
}

/**
 * Parses the text of a `.gitignore`-style file. Returns null when a line is outside the
 * supported subset (the caller then leaves the whole search to ripgrep).
 */
export function parseIgnoreFile(text: string): IgnoreRules | null {
  if (text.charCodeAt(0) === 0xfeff) return null;
  const rules: IgnoreRule[] = [];
  for (const rawLine of text.split("\n")) {
    let line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line.startsWith("#")) continue;
    if (UNSUPPORTED_LINE_CHARS.test(line)) return null;
    // An escaped trailing space keeps the white space: not reproduced
    if (line.endsWith("\\ ")) return null;
    line = line.replace(/ +$/, "");
    if (line === "") continue;

    let whitelist = false;
    let anchored = false;
    if (line.startsWith("\\!") || line.startsWith("\\#")) {
      line = line.slice(1);
      if (line.startsWith("/")) return null;
    } else {
      if (line.startsWith("!")) {
        whitelist = true;
        line = line.slice(1);
      }
      if (line.startsWith("/")) {
        anchored = true;
        line = line.slice(1);
      }
    }
    let dirOnly = false;
    if (line.endsWith("/")) {
      dirOnly = true;
      line = line.slice(0, -1);
      if (line.endsWith("\\")) return null;
    }
    // A slash anywhere else also ties the glob to the directory of the ignore file
    const re = compileGlob(line, anchored || line.includes("/"));
    if (!re) return null;
    rules.push({ whitelist, dirOnly, re });
    if (rules.length > MAX_IGNORE_RULES) return null;
  }
  return rules;
}

/** Applies the rules of one ignore file to a path relative to that file's directory. */
export function matchIgnoreRules(rules: IgnoreRules, relPath: string, isDir: boolean): MatchResult {
  for (let i = rules.length - 1; i >= 0; i--) {
    const rule = rules[i]!;
    if (rule.dirOnly && !isDir) continue;
    if (rule.re.test(relPath)) return rule.whitelist ? "whitelist" : "ignore";
  }
  return "none";
}

class Unsupported extends Error {}

function unsupported(reason: string): never {
  throw new Unsupported(reason);
}

function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

/** Reads an ignore file: null when it does not exist, an error when it cannot be reproduced. */
async function readIgnoreFile(file: string): Promise<IgnoreRules | null> {
  let buf: Buffer;
  try {
    const st = await fs.lstat(file);
    // ripgrep cannot read a directory as an ignore file and finds no rules in it
    if (st.isDirectory()) return null;
    if (!st.isFile()) unsupported(`${path.basename(file)} is not a regular file`);
    if (st.size > MAX_IGNORE_FILE_BYTES) unsupported(`${path.basename(file)} is too large`);
    buf = await fs.readFile(file);
  } catch (err) {
    if (err instanceof Unsupported) throw err;
    if (isMissing(err)) return null;
    return unsupported(`cannot read ${path.basename(file)}`);
  }
  if (buf.length === 0) return null;
  if (buf.indexOf(0) !== -1) unsupported(`${path.basename(file)} is binary`);
  if (!isUtf8(buf)) unsupported(`${path.basename(file)} is not UTF-8`);
  const text = buf.toString("utf8");
  const rules = parseIgnoreFile(text);
  if (!rules) unsupported(`${path.basename(file)} has a pattern outside the supported subset`);
  return rules.length > 0 ? rules : null;
}

type GitMarker = "none" | "dir" | "file";

async function gitMarker(dir: string): Promise<GitMarker> {
  try {
    const st = await fs.lstat(path.join(dir, ".git"));
    if (st.isDirectory()) return "dir";
    if (st.isFile()) return "file";
    return unsupported(".git is neither a file nor a directory");
  } catch (err) {
    if (err instanceof Unsupported) throw err;
    if (isMissing(err)) return "none";
    return unsupported("cannot inspect .git");
  }
}

/** `info/exclude` of the repository whose work tree is `dir` (the linked-worktree form included). */
async function readGitExclude(dir: string, marker: GitMarker): Promise<IgnoreRules | null> {
  if (marker === "none") return null;
  let gitDir = path.join(dir, ".git");
  if (marker === "file") {
    // `.git` file of a linked work tree or submodule: "gitdir: <path>"; the shared
    // directory is named by <gitdir>/commondir. Without it ripgrep finds no exclude file.
    let commonDir: string;
    try {
      const head = (await fs.readFile(gitDir, "utf8")).split("\n")[0] ?? "";
      const m = /^gitdir: (.+?)\r?$/.exec(head);
      if (!m) return null;
      const realGitDir = path.resolve(dir, m[1]!);
      const common = (
        (await fs.readFile(path.join(realGitDir, "commondir"), "utf8")).split("\n")[0] ?? ""
      ).replace(/\r$/, "");
      if (!common) return null;
      commonDir = path.resolve(realGitDir, common);
    } catch (err) {
      if (isMissing(err)) return null;
      return unsupported("cannot read the .git file");
    }
    gitDir = commonDir;
  }
  return readIgnoreFile(path.join(gitDir, "info", "exclude"));
}

/** A directory and the ignore rules that live in it. */
interface DirNode {
  /** Absolute path with a trailing separator, so entry paths can be cut relative to it. */
  prefix: string;
  hasGit: boolean;
  /** This directory or one above it holds `.git`: only then do git ignore files apply. */
  anyGit: boolean;
  rgignore: IgnoreRules | null;
  ignore: IgnoreRules | null;
  gitignore: IgnoreRules | null;
  exclude: IgnoreRules | null;
  /** This node and the ones above it that carry rules or `.git`, deepest first. */
  chain: readonly DirNode[];
}

function makeNode(
  prefix: string,
  parent: DirNode | null,
  data: Pick<DirNode, "hasGit" | "rgignore" | "ignore" | "gitignore" | "exclude">,
): DirNode {
  const node: DirNode = {
    prefix,
    ...data,
    anyGit: data.hasGit || (parent?.anyGit ?? false),
    chain: [],
  };
  const relevant = data.hasGit || data.rgignore || data.ignore || data.gitignore || data.exclude;
  node.chain = relevant ? [node, ...(parent?.chain ?? [])] : (parent?.chain ?? []);
  return node;
}

/**
 * The global git excludes file, located the way ripgrep locates it: `core.excludesFile`
 * of `~/.gitconfig`, then of `$XDG_CONFIG_HOME/git/config`, then `$XDG_CONFIG_HOME/git/ignore`
 * (`~/.config` when the variable is unset). Includes of the git config are not followed.
 */
async function loadGlobalRules(env: NodeJS.ProcessEnv, cwd: string): Promise<IgnoreRules | null> {
  const home = env.HOME || os.homedir();
  const xdg = env.XDG_CONFIG_HOME || (home ? path.join(home, ".config") : "");
  const readConfig = async (file: string): Promise<string | null> => {
    try {
      return await fs.readFile(file, "utf8");
    } catch (err) {
      if (isMissing(err)) return null;
      return unsupported("cannot read the git config");
    }
  };
  const excludesFileOf = (config: string | null): string | null => {
    if (config === null) return null;
    const m = /^[^\S\n]*excludesfile[^\S\n]*=[^\S\n]*"?[^\S\n]*(.+?)[^\S\n]*"?[^\S\n]*$/im.exec(
      config,
    );
    if (!m) return null;
    return home ? m[1]!.replaceAll("~", home) : m[1]!;
  };
  let file: string | null = home
    ? excludesFileOf(await readConfig(path.join(home, ".gitconfig")))
    : null;
  if (file === null && xdg)
    file = excludesFileOf(await readConfig(path.join(xdg, "git", "config")));
  if (file === null && xdg) file = path.join(xdg, "git", "ignore");
  if (file === null) return null;
  return readIgnoreFile(path.resolve(cwd, file));
}

export interface SearchableFilesOptions {
  /** Directory to list (absolute). */
  root: string;
  /** Working directory ripgrep would run in; `root` must be inside it. */
  cwd: string;
  /** Directory names whose contents the caller's negative `--glob` exclusions drop. */
  excludedDirNames?: readonly string[];
  /** `--type` filter on the file name; a matching file is searched even when hidden. */
  typeMatcher?: (fileName: string) => boolean;
  env?: NodeJS.ProcessEnv;
  maxFiles: number;
  maxDirs: number;
  /** `Date.now()` value after which the listing is abandoned. */
  deadline: number;
}

export type SearchableFilesResult =
  | { ok: true; files: string[] }
  | { ok: false; reason: string; tooLarge?: boolean; timedOut?: boolean };

/**
 * Lists the files below `root` that `rg` (run in `cwd` with the target given relative to
 * it) would search, as `/`-separated paths relative to `root`, unsorted.
 */
export async function listSearchableFiles(
  options: SearchableFilesOptions,
): Promise<SearchableFilesResult> {
  try {
    return await listFiles(options);
  } catch (err) {
    if (err instanceof Unsupported) return { ok: false, reason: err.message };
    throw err;
  }
}

async function listFiles(options: SearchableFilesOptions): Promise<SearchableFilesResult> {
  if (process.platform === "win32") return { ok: false, reason: "not available on Windows" };
  const env = options.env ?? process.env;
  const excluded = new Set(options.excludedDirNames ?? []);
  const typeMatcher = options.typeMatcher;

  const rootRelNative = path.relative(options.cwd, options.root);
  if (
    rootRelNative === ".." ||
    rootRelNative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(rootRelNative)
  ) {
    return { ok: false, reason: "search root is outside the working directory" };
  }
  // Global rules see the path the way ripgrep prints it: relative to the working directory
  const cwdRelPrefix = rootRelNative ? `${rootRelNative.split(path.sep).join("/")}/` : "";

  let realRoot: string;
  try {
    realRoot = await fs.realpath(options.root);
  } catch {
    return { ok: false, reason: "cannot resolve the search root" };
  }

  // Directories above the search root, outermost first
  const ancestors: string[] = [];
  for (let dir = path.dirname(realRoot); ; dir = path.dirname(dir)) {
    ancestors.unshift(dir);
    if (dir === path.dirname(dir)) break;
  }
  const [globalRules, ancestorData] = await Promise.all([
    loadGlobalRules(env, options.cwd),
    Promise.all(
      ancestors.map(async (dir) => {
        const [rgignore, ignore, gitignore, marker] = await Promise.all([
          readIgnoreFile(path.join(dir, ".rgignore")),
          readIgnoreFile(path.join(dir, ".ignore")),
          readIgnoreFile(path.join(dir, ".gitignore")),
          gitMarker(dir),
        ]);
        return {
          dir,
          rgignore,
          ignore,
          gitignore,
          marker,
          exclude: await readGitExclude(dir, marker),
        };
      }),
    ),
  ]);
  let parentNode: DirNode | null = null;
  for (const a of ancestorData) {
    parentNode = makeNode(a.dir.endsWith(path.sep) ? a.dir : a.dir + path.sep, parentNode, {
      hasGit: a.marker !== "none",
      rgignore: a.rgignore,
      ignore: a.ignore,
      gitignore: a.gitignore,
      exclude: a.exclude,
    });
  }

  const matchIgnore = (
    entryAbs: string,
    entryRel: string,
    isDir: boolean,
    dir: DirNode,
  ): MatchResult => {
    let custom: MatchResult = "none";
    let ignore: MatchResult = "none";
    let gitignore: MatchResult = "none";
    let exclude: MatchResult = "none";
    // Above a directory that holds `.git`, git ignore files no longer apply
    let sawGit = false;
    for (const node of dir.chain) {
      const rel = entryAbs.slice(node.prefix.length);
      if (custom === "none" && node.rgignore) custom = matchIgnoreRules(node.rgignore, rel, isDir);
      if (ignore === "none" && node.ignore) ignore = matchIgnoreRules(node.ignore, rel, isDir);
      if (dir.anyGit && !sawGit) {
        if (gitignore === "none" && node.gitignore)
          gitignore = matchIgnoreRules(node.gitignore, rel, isDir);
        if (exclude === "none" && node.exclude)
          exclude = matchIgnoreRules(node.exclude, rel, isDir);
      }
      sawGit = sawGit || node.hasGit;
    }
    if (custom !== "none") return custom;
    if (ignore !== "none") return ignore;
    if (gitignore !== "none") return gitignore;
    if (exclude !== "none") return exclude;
    if (dir.anyGit && globalRules)
      return matchIgnoreRules(globalRules, cwdRelPrefix + entryRel, isDir);
    return "none";
  };

  const files: string[] = [];
  let dirCount = 0;
  let tooLarge = false;
  let timedOut = false;

  interface Pending {
    abs: string;
    rel: string;
    parent: DirNode | null;
  }

  const processDir = async ({ abs, rel, parent }: Pending): Promise<Pending[]> => {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(abs, { withFileTypes: true });
    } catch {
      // ripgrep reports an unreadable directory as an error
      return unsupported("cannot read a directory");
    }
    let hasRgignore = false;
    let hasIgnore = false;
    let hasGitignore = false;
    let hasGitEntry = false;
    for (const entry of entries) {
      if (entry.name === ".rgignore") hasRgignore = true;
      else if (entry.name === ".ignore") hasIgnore = true;
      else if (entry.name === ".gitignore") hasGitignore = true;
      else if (entry.name === ".git") hasGitEntry = true;
    }
    let node: DirNode;
    if (hasRgignore || hasIgnore || hasGitignore || hasGitEntry) {
      const [rgignore, ignore, gitignore, marker] = await Promise.all([
        hasRgignore ? readIgnoreFile(path.join(abs, ".rgignore")) : null,
        hasIgnore ? readIgnoreFile(path.join(abs, ".ignore")) : null,
        hasGitignore ? readIgnoreFile(path.join(abs, ".gitignore")) : null,
        hasGitEntry ? gitMarker(abs) : ("none" as GitMarker),
      ]);
      node = makeNode(abs + path.sep, parent, {
        hasGit: marker !== "none",
        rgignore,
        ignore,
        gitignore,
        exclude: await readGitExclude(abs, marker),
      });
    } else {
      node = makeNode(abs + path.sep, parent, {
        hasGit: false,
        rgignore: null,
        ignore: null,
        gitignore: null,
        exclude: null,
      });
    }

    const subdirs: Pending[] = [];
    for (const entry of entries) {
      const name = entry.name;
      const isDir = entry.isDirectory();
      if (!isDir && !entry.isFile()) {
        // Symlinks are not followed, and devices, sockets and pipes are not searched
        if (
          entry.isSymbolicLink() ||
          entry.isFIFO() ||
          entry.isSocket() ||
          entry.isBlockDevice() ||
          entry.isCharacterDevice()
        ) {
          continue;
        }
        return unsupported("a directory entry has no known type");
      }
      const entryAbs = abs + path.sep + name;
      const entryRel = rel ? `${rel}/${name}` : name;
      const hidden = name.startsWith(".");
      if (isDir) {
        // Override exclusions come first: everything inside such a directory is dropped
        if (excluded.has(name)) continue;
        const m = matchIgnore(entryAbs, entryRel, true, node);
        if (m === "ignore" || (m === "none" && hidden)) continue;
        subdirs.push({ abs: entryAbs, rel: entryRel, parent: node });
      } else {
        const m = matchIgnore(entryAbs, entryRel, false, node);
        if (m === "ignore") continue;
        let whitelisted = m === "whitelist";
        if (typeMatcher) {
          if (!typeMatcher(name)) continue;
          whitelisted = true;
        }
        if (!whitelisted && hidden) continue;
        files.push(entryRel);
      }
    }
    return subdirs;
  };

  let level: Pending[] = [{ abs: realRoot, rel: "", parent: parentNode }];
  while (level.length > 0) {
    dirCount += level.length;
    if (dirCount > options.maxDirs) {
      tooLarge = true;
      break;
    }
    if (Date.now() > options.deadline) {
      timedOut = true;
      break;
    }
    const next = await Promise.all(level.map(processDir));
    if (files.length > options.maxFiles) {
      tooLarge = true;
      break;
    }
    level = next.flat();
  }
  if (timedOut) return { ok: false, reason: "listing the tree takes too long", timedOut: true };
  if (tooLarge)
    return { ok: false, reason: "the tree is too large for the in-process search", tooLarge: true };
  return { ok: true, files };
}
