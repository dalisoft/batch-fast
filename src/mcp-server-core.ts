import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpStdioServer, type McpToolDefinition } from './protocol/mcp.js';
import {
  type ApplyEditsInput,
  isExperimentalBatchTuningEnabled,
  runApplyEdits
} from './tools/apply-edits.js';
import { type BatchSearchInput, runBatchSearch } from './tools/batch-search.js';
import {
  type QuickOutlineInput,
  type ReadSlicesInput,
  runQuickOutline,
  runReadSlices
} from './tools/read-slices.js';
import { type RunChecksInput, runChecks } from './tools/run-checks.js';
import { getFastEnv } from './utils/env.js';
import { MCP_CALL_BUDGET_SEC } from './utils/exec-utils.js';
import {
  type EditsFormatMode,
  type ResolvedHostCompat,
  readSavedEditsFormatSync,
  resolveHostCompat
} from './utils/host-compat.js';
import {
  assertPathWithinRoots,
  parseAllowedRootsList,
  parseBooleanFlagEnvStrict,
  parseWorkspaceBoundaryMode,
  type WorkspaceBoundaryMode
} from './utils/path-boundary.js';
import {
  canonicalizeDirSync,
  detectPluginInstallDir,
  isFullAbsolutePath
} from './utils/session-workspace.js';

const SERVER_VERSION = '0.0.1-agy';
const DEFAULT_PLUGIN_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

export const ALL_MCP_TOOLS = [
  'batch_search',
  'apply_edits',
  'read_slices',
  'quick_outline',
  'run_checks'
] as const;

export type AgyFastToolName = (typeof ALL_MCP_TOOLS)[number];
const ALL_MCP_TOOL_SET = new Set<string>(ALL_MCP_TOOLS);

export type SchemaCompatMode = 'standard' | 'minimal';

export interface AgyFastServerOptions {
  env?: NodeJS.ProcessEnv;
  configEditsFormat?: EditsFormatMode;
  schemaCompat?: SchemaCompatMode;
  processCwd?: () => string;
  pluginRoot?: string;
  tools?: readonly AgyFastToolName[] | ReadonlySet<AgyFastToolName>;
  workspaceBoundary?: WorkspaceBoundaryMode;
  allowedRoots?: readonly string[];
  disableVerify?: boolean;
}

export function parseToolFilter(
  raw: string,
  sourceLabel = '--tools'
): Set<AgyFastToolName> {
  const parts = raw.split(',').map((s) => s.trim());
  if (parts.length === 0 || parts.some((p) => p.length === 0)) {
    throw new Error(
      `Invalid ${sourceLabel} value "${raw}". Expected comma-separated tool names from: ${ALL_MCP_TOOLS.join(', ')}.`
    );
  }
  const invalid = parts.filter((p) => !ALL_MCP_TOOL_SET.has(p));
  if (invalid.length > 0) {
    throw new Error(
      `Unknown tool(s) in ${sourceLabel}: ${invalid.join(', ')}. Valid tools: ${ALL_MCP_TOOLS.join(', ')}.`
    );
  }
  return new Set(parts as AgyFastToolName[]);
}

function normalizeProvidedTools(
  tools: Iterable<AgyFastToolName>
): Set<AgyFastToolName> {
  const list = [...tools];
  if (list.length === 0) {
    throw new Error(
      `Invalid options.tools value (empty). Expected at least one tool from: ${ALL_MCP_TOOLS.join(', ')}.`
    );
  }
  const invalid = list.filter((name) => !ALL_MCP_TOOL_SET.has(name));
  if (invalid.length > 0) {
    throw new Error(
      `Unknown tool(s) in options.tools: ${invalid.join(', ')}. Valid tools: ${ALL_MCP_TOOLS.join(', ')}.`
    );
  }
  return new Set(list);
}

const MINIMAL_SCHEMA_STRIPPED_KEYWORDS = new Set([
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minItems',
  'maxItems',
  'minLength',
  'maxLength',
  'pattern',
  'multipleOf'
]);

export function parseSchemaCompatMode(raw: unknown): SchemaCompatMode | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'standard' || v === 'minimal') return v;
  return null;
}

/**
 * Recursively strips JSON Schema range/length constraint keywords (minimum,
 * maximum, minItems, maxItems, etc.) while preserving schema structure and
 * property names (including properties literally named "pattern"). Runtime
 * argument validation inside every tool remains unchanged.
 */
export function sanitizeSchemaToMinimalSubset(
  node: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (MINIMAL_SCHEMA_STRIPPED_KEYWORDS.has(key)) continue;
    if (
      key === 'properties' &&
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      const props: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(
        value as Record<string, unknown>
      )) {
        props[propName] =
          propSchema !== null &&
          typeof propSchema === 'object' &&
          !Array.isArray(propSchema)
            ? sanitizeSchemaToMinimalSubset(
                propSchema as Record<string, unknown>
              )
            : propSchema;
      }
      out.properties = props;
    } else if (
      key === 'items' &&
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      out.items = sanitizeSchemaToMinimalSubset(
        value as Record<string, unknown>
      );
    } else if (Array.isArray(value)) {
      out[key] = value.map((item) =>
        item !== null && typeof item === 'object' && !Array.isArray(item)
          ? sanitizeSchemaToMinimalSubset(item as Record<string, unknown>)
          : item
      );
    } else if (value !== null && typeof value === 'object') {
      out[key] = sanitizeSchemaToMinimalSubset(
        value as Record<string, unknown>
      );
    } else {
      out[key] = value;
    }
  }
  return out;
}

type ParsedServerCliArgs =
  | { ok: true; help: true }
  | {
      ok: true;
      help: false;
      schemaCompat?: SchemaCompatMode;
      tools?: Set<AgyFastToolName>;
      workspaceBoundary?: WorkspaceBoundaryMode;
      allowedRoots?: string[];
      disableVerify?: boolean;
    }
  | { ok: false; error: string };

export function parseMcpServerCliArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): ParsedServerCliArgs {
  let schemaCompat: SchemaCompatMode | undefined;
  let tools: Set<AgyFastToolName> | undefined;
  let workspaceBoundary: WorkspaceBoundaryMode | undefined;
  let allowedRoots: string[] | undefined;
  let disableVerify: boolean | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '-h' || arg === '--help') {
      return { help: true, ok: true };
    }
    if (arg === '--tools' || arg.startsWith('--tools=')) {
      let rawTools: string;
      if (arg.startsWith('--tools=')) {
        rawTools = arg.slice('--tools='.length);
      } else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('-')) {
          return {
            error: `Missing value after --tools. Valid tools: ${ALL_MCP_TOOLS.join(', ')}.`,
            ok: false
          };
        }
        rawTools = next;
        i++;
      }
      try {
        tools = parseToolFilter(rawTools, '--tools');
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : String(err),
          ok: false
        };
      }
      continue;
    }
    if (arg === '--schema-compat' || arg.startsWith('--schema-compat=')) {
      const rawValue = arg.startsWith('--schema-compat=')
        ? arg.slice('--schema-compat='.length)
        : argv[++i];
      if (rawValue === undefined || !rawValue.trim()) {
        return {
          error:
            'Missing value for --schema-compat (expected: standard | minimal).',
          ok: false
        };
      }
      const parsed = parseSchemaCompatMode(rawValue);
      if (!parsed) {
        return {
          error: `Invalid --schema-compat value ${JSON.stringify(rawValue)} (expected: standard | minimal).`,
          ok: false
        };
      }
      schemaCompat = parsed;
      continue;
    }
    if (
      arg === '--workspace-boundary' ||
      arg.startsWith('--workspace-boundary=')
    ) {
      const rawValue = arg.startsWith('--workspace-boundary=')
        ? arg.slice('--workspace-boundary='.length)
        : argv[++i];
      if (rawValue === undefined || !rawValue.trim()) {
        return {
          error:
            'Missing value for --workspace-boundary (expected: auto | strict | off).',
          ok: false
        };
      }
      const parsed = parseWorkspaceBoundaryMode(rawValue);
      if (!parsed) {
        return {
          error: `Invalid --workspace-boundary value ${JSON.stringify(rawValue)} (expected: auto | strict | off).`,
          ok: false
        };
      }
      workspaceBoundary = parsed;
      continue;
    }
    if (arg === '--allowed-roots' || arg.startsWith('--allowed-roots=')) {
      const rawValue = arg.startsWith('--allowed-roots=')
        ? arg.slice('--allowed-roots='.length)
        : argv[++i];
      if (rawValue === undefined || !rawValue.trim()) {
        return {
          error: 'Missing value for --allowed-roots.',
          ok: false
        };
      }
      try {
        allowedRoots = parseAllowedRootsList(rawValue);
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : String(err),
          ok: false
        };
      }
      continue;
    }
    if (arg === '--disable-verify') {
      disableVerify = true;
      continue;
    }
    return {
      error: `Unknown argument ${JSON.stringify(arg)}. Run with --help for usage.`,
      ok: false
    };
  }
  if (tools === undefined) {
    const envTools = getFastEnv(env, 'TOOLS')?.trim();
    if (envTools) {
      try {
        tools = parseToolFilter(envTools, 'BATCH_FAST_TOOLS');
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : String(err),
          ok: false
        };
      }
    }
  }
  const rawBoundary = getFastEnv(env, 'WORKSPACE_BOUNDARY')?.trim();
  if (workspaceBoundary === undefined && rawBoundary) {
    const parsedBoundary = parseWorkspaceBoundaryMode(rawBoundary);
    if (!parsedBoundary) {
      return {
        error: `Invalid BATCH_FAST_WORKSPACE_BOUNDARY value ${JSON.stringify(rawBoundary)} (expected: auto | strict | off).`,
        ok: false
      };
    }
    workspaceBoundary = parsedBoundary;
  }
  const rawAllowedRoots = getFastEnv(env, 'ALLOWED_ROOTS')?.trim();
  if (allowedRoots === undefined && rawAllowedRoots) {
    try {
      allowedRoots = parseAllowedRootsList(rawAllowedRoots);
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : String(err),
        ok: false
      };
    }
  }
  const rawDisableVerify = getFastEnv(env, 'DISABLE_VERIFY')?.trim();
  if (disableVerify === undefined && rawDisableVerify) {
    const parsedDisable = parseBooleanFlagEnvStrict(rawDisableVerify);
    if (parsedDisable === null) {
      return {
        error: `Invalid BATCH_FAST_DISABLE_VERIFY value ${JSON.stringify(rawDisableVerify)} (expected boolean).`,
        ok: false
      };
    }
    disableVerify = parsedDisable;
  }
  return {
    help: false,
    ok: true,
    schemaCompat,
    tools,
    ...(workspaceBoundary !== undefined ? { workspaceBoundary } : {}),
    ...(allowedRoots !== undefined ? { allowedRoots } : {}),
    ...(disableVerify !== undefined ? { disableVerify } : {})
  };
}

export function parseServerCliArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): {
  help: boolean;
  schemaCompat?: SchemaCompatMode;
  tools?: Set<AgyFastToolName>;
} {
  const parsed = parseMcpServerCliArgs(argv, env);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  if (parsed.help) {
    return { help: true };
  }
  return {
    help: false,
    schemaCompat: parsed.schemaCompat,
    tools: parsed.tools
  };
}

export function printMcpServerHelp(): void {
  process.stdout.write(
    [
      'agy-fast MCP stdio server',
      '',
      'Usage:',
      '  agy-fast-mcp [--tools <tool1,tool2,...>] [--schema-compat <standard|minimal>]',
      '  agy-fast mcp [--tools <tool1,tool2,...>] [--schema-compat <standard|minimal>]',
      '  agy-fast-mcp --cli <search|outline|slice|edit|check> [args...]',
      '',
      'Options:',
      '  --tools <list>',
      '      Comma-separated subset of MCP tools to expose',
      `      (valid: ${ALL_MCP_TOOLS.join(', ')}; env: BATCH_FAST_TOOLS).`,
      '  --schema-compat <standard|minimal>',
      '      Schema keyword profile for tools/list (env: BATCH_FAST_SCHEMA_COMPAT).',
      "      'minimal' strips numeric/array range keywords (minimum/maximum/minItems/maxItems)",
      '      for strict JSON Schema subset hosts while keeping all runtime checks intact.',
      '  --workspace-boundary <auto|strict|off>',
      '      Enforce workspace boundary checks on tool paths (env: BATCH_FAST_WORKSPACE_BOUNDARY).',
      '  --allowed-roots <paths>',
      '      Delimiter-separated absolute workspace roots (env: BATCH_FAST_ALLOWED_ROOTS).',
      '  --disable-verify',
      '      Disable apply_edits.verify shell execution (env: BATCH_FAST_DISABLE_VERIFY).',
      '  -h, --help',
      '      Show this help message.',
      ''
    ].join('\n')
  );
}

function isSameDir(a: string, b: string): boolean {
  const caseInsensitive =
    process.platform === 'win32' || process.platform === 'darwin';
  return caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
}

// A host that reports no MCP roots may start the server somewhere that is never a workspace:
// the filesystem root or the user's home directory itself. Resolving an omitted or relative
// `cwd` there writes files and runs commands outside any project, so ask for `cwd` instead.
function detectNonWorkspaceCwd(
  env: NodeJS.ProcessEnv,
  currentCwd: string
): { dir: string; place: string } | null {
  const canonCwd = canonicalizeDirSync(currentCwd);
  if (path.parse(canonCwd).root === canonCwd) {
    return { dir: canonCwd, place: 'the filesystem root' };
  }
  const driveHome =
    process.platform === 'win32' &&
    typeof env.HOMEDRIVE === 'string' &&
    typeof env.HOMEPATH === 'string' &&
    env.HOMEDRIVE.trim() &&
    env.HOMEPATH.trim()
      ? `${env.HOMEDRIVE.trim()}${env.HOMEPATH.trim()}`
      : '';
  const homes = [env.HOME, env.USERPROFILE, driveHome]
    .map((h) => (typeof h === 'string' ? h.trim() : ''))
    .filter((h) => h && isFullAbsolutePath(h));
  if (homes.length === 0 && env === process.env) {
    try {
      const osHome = os.homedir();
      if (isFullAbsolutePath(osHome)) homes.push(osHome);
    } catch {
      // No home directory to compare against
    }
  }
  for (const home of homes) {
    if (home && isSameDir(canonCwd, canonicalizeDirSync(home))) {
      return { dir: canonCwd, place: 'the home directory' };
    }
  }
  return null;
}

function detectPluginInstallCwd(
  env: NodeJS.ProcessEnv,
  currentCwd: string,
  scriptPluginRoot: string
): string | null {
  return detectPluginInstallDir(currentCwd, scriptPluginRoot, env);
}

function parseMaybeArrayForCwdCheck(
  raw: unknown,
  allowBareString = false
): unknown[] | null {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }
    if (allowBareString) return [trimmed];
  }
  return null;
}

function extractLineRangePathPrefix(spec: string): string {
  const trimmed = spec.trim();
  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx <= 0) return '';
  // Preserve Windows drive prefixes (e.g. C:\file.ts:1-10) by only stripping trailing line ranges
  const suffix = trimmed.slice(colonIdx + 1);
  if (!/^\d+(?:-\d+)?(?:\s*,\s*\d+(?:-\d+)?)*$/.test(suffix)) return '';
  return trimmed.slice(0, colonIdx).trim();
}

function nearestExistingDirSync(targetPath: string): string | null {
  let cur = path.resolve(targetPath);
  for (let depth = 0; depth < 32; depth++) {
    try {
      const st = fs.statSync(cur);
      if (st.isDirectory()) return cur;
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      cur = parent;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      cur = parent;
    }
  }
  return null;
}

/**
 * When a host omits MCP roots/list and starts the server in a non-workspace directory
 * (plugin dir / $HOME / root), allow omitting `cwd` ONLY if every target path in the call
 * is already an explicit full absolute path and no implicit workspace scan/command exists.
 */
function inferCwdFromExplicitAbsoluteTargets(
  toolName: AgyFastToolName,
  args: Record<string, unknown>
): string | null {
  const absTargets: string[] = [];
  if (toolName === 'quick_outline') {
    const rawPaths =
      args.paths !== undefined
        ? args.paths
        : args.outlines !== undefined
          ? args.outlines
          : args.files;
    const paths = parseMaybeArrayForCwdCheck(rawPaths, true);
    if (!paths || paths.length === 0) return null;
    for (const item of paths) {
      if (typeof item !== 'string' || !isFullAbsolutePath(item.trim()))
        return null;
      absTargets.push(item.trim());
    }
  } else if (toolName === 'read_slices') {
    const outlines =
      args.outlines !== undefined
        ? parseMaybeArrayForCwdCheck(args.outlines, true)
        : [];
    const slices =
      args.slices !== undefined
        ? parseMaybeArrayForCwdCheck(args.slices, false)
        : [];
    const lineRanges =
      args.lineRanges !== undefined
        ? parseMaybeArrayForCwdCheck(args.lineRanges, true)
        : [];
    if (!outlines || !slices || !lineRanges) return null;
    if (outlines.length === 0 && slices.length === 0 && lineRanges.length === 0)
      return null;
    for (const o of outlines) {
      if (typeof o !== 'string' || !isFullAbsolutePath(o.trim())) return null;
      absTargets.push(o.trim());
    }
    for (const s of slices) {
      if (typeof s === 'string') {
        const p = extractLineRangePathPrefix(s);
        if (!p || !isFullAbsolutePath(p)) return null;
        absTargets.push(p);
        continue;
      }
      if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
      const p = (s as Record<string, unknown>).path;
      if (typeof p !== 'string' || !isFullAbsolutePath(p.trim())) return null;
      absTargets.push(p.trim());
    }
    for (const lr of lineRanges) {
      if (typeof lr !== 'string') return null;
      const p = extractLineRangePathPrefix(lr);
      if (!p || !isFullAbsolutePath(p)) return null;
      absTargets.push(p);
    }
  } else if (toolName === 'apply_edits') {
    const hasVerify =
      args.verify !== undefined &&
      args.verify !== null &&
      (typeof args.verify !== 'string' || args.verify.trim() !== '');
    if (hasVerify) {
      if (
        typeof args.verify === 'object' &&
        !Array.isArray(args.verify) &&
        typeof (args.verify as Record<string, unknown>).cwd === 'string' &&
        isFullAbsolutePath(
          ((args.verify as Record<string, unknown>).cwd as string).trim()
        )
      ) {
        absTargets.push(
          ((args.verify as Record<string, unknown>).cwd as string).trim()
        );
      } else {
        return null;
      }
    }
    const edits = parseMaybeArrayForCwdCheck(args.edits, false);
    if (!edits || edits.length === 0) return null;
    for (const e of edits) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
      const p = (e as Record<string, unknown>).path;
      if (typeof p !== 'string' || !isFullAbsolutePath(p.trim())) return null;
      absTargets.push(p.trim());
    }
  } else if (toolName === 'batch_search') {
    const queries = parseMaybeArrayForCwdCheck(args.queries, false);
    if (!queries || queries.length === 0) return null;
    for (const q of queries) {
      if (!q || typeof q !== 'object' || Array.isArray(q)) return null;
      const p = (q as Record<string, unknown>).path;
      if (typeof p !== 'string' || !isFullAbsolutePath(p.trim())) return null;
      absTargets.push(p.trim());
    }
  } else if (toolName === 'run_checks') {
    const commands = parseMaybeArrayForCwdCheck(args.commands, false);
    if (!commands || commands.length === 0) return null;
    for (const c of commands) {
      if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
      const cCwd = (c as Record<string, unknown>).cwd;
      if (typeof cCwd !== 'string' || !isFullAbsolutePath(cCwd.trim()))
        return null;
      absTargets.push(cCwd.trim());
    }
  }

  if (absTargets.length === 0) return null;
  for (const target of absTargets) {
    const dir = nearestExistingDirSync(target);
    if (dir) return dir;
  }
  return null;
}

function buildApplyEditsToolDefinition(
  compat: ResolvedHostCompat,
  disableVerify = false
): McpToolDefinition {
  const preferStringEdits = compat.editsFormat === 'string';
  const editsSchema = preferStringEdits
    ? {
        description:
          'JSON array string (1-50 files): [{"path","hunks"?:[{"target"?,"replacement","startLine"?,"endLine"?,"anchorStart"?,"anchorEnd"?,"replaceAll"?}],"create"?,"overwrite"?,"delete"?,"moveTo"?}]. Exact target or guarded startLine/endLine+anchor. Mutually exclusive create/hunks/delete/moveTo. Native arrays also work, but call_mcp_tool can turn long ones into [].',
        type: 'string'
      }
    : {
        items: {
          properties: {
            create: { type: 'string' },
            delete: { type: 'boolean' },
            hunks: {
              items: {
                properties: {
                  anchorEnd: { type: 'string' },
                  anchorStart: { type: 'string' },
                  endLine: { minimum: 1, type: 'integer' },
                  replaceAll: { type: 'boolean' },
                  replacement: { type: 'string' },
                  startLine: { minimum: 1, type: 'integer' },
                  target: { type: 'string' }
                },
                required: ['replacement'],
                type: 'object'
              },
              type: 'array'
            },
            moveTo: { type: 'string' },
            overwrite: { type: 'boolean' },
            path: { type: 'string' }
          },
          required: ['path'],
          type: 'object'
        },
        maxItems: 50,
        minItems: 1,
        type: 'array'
      };

  const verifyClause = disableVerify
    ? ''
    : ` verify cmd in cwd (${MCP_CALL_BUDGET_SEC}s max).`;
  const baseDesc = `Atomic multi-file edits. One edits entry per file; copy target or line bounds+anchor. Omit line bounds for a unique target. bestEffort commits valid files. dryRun validates.${verifyClause} diff=+-2 lines. 8800B max.`;

  const experimentalTuning = isExperimentalBatchTuningEnabled();
  const properties: Record<string, unknown> = {
    bestEffort: { type: 'boolean' },
    cwd: { type: 'string' },
    diff: { type: 'boolean' },
    dryRun: { type: 'boolean' },
    edits: editsSchema
  };
  if (experimentalTuning) {
    properties.patternEdits = preferStringEdits
      ? { type: 'string' }
      : { items: { type: 'object' }, type: 'array' };
  }
  if (!disableVerify) {
    properties.verify = { type: 'string' };
    properties.verifyTimeoutSec = {
      maximum: MCP_CALL_BUDGET_SEC,
      minimum: 1,
      type: 'integer'
    };
    properties.maxVerifyChars = {
      maximum: 7500,
      minimum: 300,
      type: 'integer'
    };
  }

  return {
    description: preferStringEdits
      ? baseDesc
      : experimentalTuning
        ? `${baseDesc} patternEdits:[{pattern,replacement,glob,regex}].`
        : `${baseDesc} create/hunks/delete/moveTo are mutually exclusive; overwrite replaces; replaceAll covers scope.`,
    inputSchema: {
      properties,
      ...(experimentalTuning ? {} : { required: ['edits'] }),
      type: 'object'
    },
    name: 'apply_edits'
  };
}

export function getCoreToolDefinitions(options?: {
  schemaCompat?: SchemaCompatMode;
  tools?: ReadonlySet<AgyFastToolName>;
}): McpToolDefinition[] {
  const schemaCompat = options?.schemaCompat ?? 'standard';
  const applySchemaCompat = (def: McpToolDefinition): McpToolDefinition =>
    schemaCompat === 'minimal'
      ? { ...def, inputSchema: sanitizeSchemaToMinimalSubset(def.inputSchema) }
      : def;
  const shouldInclude = (name: AgyFastToolName): boolean =>
    !options?.tools || options.tools.has(name);

  const defs: McpToolDefinition[] = [];
  if (shouldInclude('batch_search')) {
    defs.push(
      applySchemaCompat({
        description:
          'Parallel search: symbol/def/refs, text, regex, fuzzy, glob (*/{a,b}), read-only git. Absolute cwd if no roots/list. path rel/abs; glob/fileType filter; multiline spans lines. Defaults: outputMode=content, caseSensitive=true, contextLines=0, maxResults=40, maxChars=8500 (8800B max); glob sortBy=path.',
        inputSchema: {
          properties: {
            cwd: { type: 'string' },
            maxChars: { maximum: 8800, minimum: 500, type: 'integer' },
            queries: {
              items: {
                properties: {
                  caseSensitive: { type: 'boolean' },
                  contextLines: { maximum: 10, minimum: 0, type: 'integer' },
                  fileType: { type: 'string' },
                  glob: { type: 'string' },
                  includeBody: { type: 'boolean' },
                  maxResults: { maximum: 200, minimum: 1, type: 'integer' },
                  multiline: { type: 'boolean' },
                  outputMode: {
                    enum: ['content', 'files_with_matches', 'count'],
                    type: 'string'
                  },
                  path: { type: 'string' },
                  pattern: { type: 'string' },
                  sortBy: { enum: ['path', 'mtime'], type: 'string' },
                  type: {
                    enum: [
                      'symbol',
                      'def',
                      'refs',
                      'text',
                      'regex',
                      'glob',
                      'fuzzy',
                      'git'
                    ],
                    type: 'string'
                  }
                },
                required: ['type', 'pattern'],
                type: 'object'
              },
              maxItems: 20,
              minItems: 1,
              type: 'array'
            }
          },
          required: ['queries'],
          type: 'object'
        },
        name: 'batch_search'
      })
    );
  }
  if (shouldInclude('apply_edits')) {
    defs.push(
      applySchemaCompat(
        buildApplyEditsToolDefinition({
          callBudgetSec: MCP_CALL_BUDGET_SEC,
          editsFormat: 'array',
          editsFormatSource: 'token-saving-default',
          identity: { source: 'unknown', surface: 'unknown', version: null },
          inlineMaxBytes: 8800,
          matchedRuleIds: [],
          reason: ''
        })
      )
    );
  }
  if (shouldInclude('read_slices')) {
    defs.push(
      applySchemaCompat({
        description:
          "Batch outlines (TS/JS/HTML/Vue/Svelte/CSS/Py/GDScript/Go/Rust/Java/MD/JSON/YAML; prefer 10-20, max 40) + tiny <=120-line slices. For >150 known lines total, prefer parallel read_file(StartLine, EndLine) if available (agy: 46KB/call, no remote check). Absolute cwd if no roots/list (Desktop 2.0 Hub). slices: 1-based inclusive [start,end]; lineRanges: 'path:start-end,s2-e2'. maxChars default 8500; 8800 UTF-8 bytes total.",
        inputSchema: {
          properties: {
            cwd: { type: 'string' },
            lineRanges: {
              items: { type: 'string' },
              maxItems: 30,
              type: 'array'
            },
            maxChars: { maximum: 8800, minimum: 1000, type: 'integer' },
            outlines: {
              items: { type: 'string' },
              maxItems: 40,
              type: 'array'
            },
            slices: {
              items: {
                properties: {
                  path: { type: 'string' },
                  ranges: {
                    items: {
                      items: { minimum: 1, type: 'integer' },
                      maxItems: 2,
                      minItems: 2,
                      type: 'array'
                    },
                    minItems: 1,
                    type: 'array'
                  }
                },
                required: ['path', 'ranges'],
                type: 'object'
              },
              maxItems: 30,
              type: 'array'
            }
          },
          type: 'object'
        },
        name: 'read_slices'
      })
    );
  }
  if (shouldInclude('quick_outline')) {
    defs.push(
      applySchemaCompat({
        description:
          'Fast symbol/section line-range outlines for large files (TS/JS/HTML/Vue/Svelte/CSS/Py/GDScript/Go/Rust/Java/MD/JSON/YAML; prefer 10-20, max 40) before parallel ranged read_file(StartLine, EndLine). Flat paths-only schema. Absolute cwd if no roots/list (Desktop 2.0 Hub). maxChars default 8500; 8800 UTF-8 bytes total.',
        inputSchema: {
          properties: {
            cwd: { type: 'string' },
            maxChars: { maximum: 8800, minimum: 1000, type: 'integer' },
            paths: {
              items: { type: 'string' },
              maxItems: 40,
              minItems: 1,
              type: 'array'
            }
          },
          required: ['paths'],
          type: 'object'
        },
        name: 'quick_outline'
      })
    );
  }
  if (shouldInclude('run_checks')) {
    defs.push(
      applySchemaCompat({
        description: `Batch >=2 independent non-interactive shell commands concurrently (for 1 lightweight command, prefer run_command). outputMode 'compact' (default) hides pass logs, keeps failures; 'full' keeps passing stdout. concurrency default 4. Per-cmd timeoutSec default 60; shared ${MCP_CALL_BUDGET_SEC}s budget (agy drops results at 180s; commands that cannot start are marked not run). Absolute cwd if no roots/list (Desktop 2.0 Hub); command.cwd overrides; name is label. maxChars default 8000; 8800 UTF-8 bytes total.`,
        inputSchema: {
          properties: {
            commands: {
              items: {
                properties: {
                  command: { type: 'string' },
                  cwd: { type: 'string' },
                  name: { type: 'string' },
                  timeoutSec: {
                    maximum: MCP_CALL_BUDGET_SEC,
                    minimum: 1,
                    type: 'integer'
                  }
                },
                required: ['command'],
                type: 'object'
              },
              maxItems: 12,
              minItems: 1,
              type: 'array'
            },
            concurrency: { maximum: 8, minimum: 1, type: 'integer' },
            cwd: { type: 'string' },
            maxChars: { maximum: 8800, minimum: 500, type: 'integer' },
            outputMode: { enum: ['compact', 'full'], type: 'string' },
            timeoutSec: {
              maximum: MCP_CALL_BUDGET_SEC,
              minimum: 1,
              type: 'integer'
            }
          },
          required: ['commands'],
          type: 'object'
        },
        name: 'run_checks'
      })
    );
  }
  return defs;
}

export function createAgyFastServer(
  options: AgyFastServerOptions = {}
): McpStdioServer {
  const env = options.env ?? process.env;
  const getProcessCwd = options.processCwd ?? (() => process.cwd());
  const scriptPluginRoot = options.pluginRoot ?? DEFAULT_PLUGIN_ROOT;
  const savedEditsFormat =
    options.configEditsFormat ?? readSavedEditsFormatSync(env);
  const selectedTools =
    options.tools !== undefined
      ? normalizeProvidedTools(options.tools)
      : undefined;
  const shouldRegister = (name: AgyFastToolName): boolean =>
    !selectedTools || selectedTools.has(name);
  const schemaCompat: SchemaCompatMode =
    options.schemaCompat ??
    parseSchemaCompatMode(getFastEnv(env, 'SCHEMA_COMPAT')) ??
    'standard';
  const applySchemaCompat = (def: McpToolDefinition): McpToolDefinition =>
    schemaCompat === 'minimal'
      ? { ...def, inputSchema: sanitizeSchemaToMinimalSubset(def.inputSchema) }
      : def;
  let hostCompat = resolveHostCompat({
    configEditsFormat: savedEditsFormat,
    env
  });

  const rawEnvAllowedRoots = getFastEnv(env, 'ALLOWED_ROOTS')?.trim();
  const explicitAllowedRoots: string[] = options.allowedRoots
    ? options.allowedRoots.map((r) => path.resolve(r))
    : rawEnvAllowedRoots
      ? parseAllowedRootsList(rawEnvAllowedRoots)
      : [];
  const boundaryMode: WorkspaceBoundaryMode =
    options.workspaceBoundary ??
    parseWorkspaceBoundaryMode(getFastEnv(env, 'WORKSPACE_BOUNDARY')) ??
    (explicitAllowedRoots.length > 0 ? 'auto' : 'off');
  const rawEnvDisableVerify = getFastEnv(env, 'DISABLE_VERIFY')?.trim();
  const disableVerify =
    options.disableVerify ??
    (rawEnvDisableVerify
      ? parseBooleanFlagEnvStrict(rawEnvDisableVerify) === true
      : false);
  const trustedMcpRoots: string[] = [];

  // agy starts plugin servers in the plugin directory; resolve omitted or relative
  // tool `cwd` values against the first valid workspace root without mutating process.cwd().
  // Never silently fall back to the installed plugin directory, the filesystem root or the
  // home directory when roots/list is unavailable.
  let defaultCwd: string | undefined = explicitAllowedRoots[0];

  const collectToolTargetPaths = (
    toolName: AgyFastToolName,
    args: Record<string, unknown>
  ): Array<{ path: string; label: string }> => {
    const out: Array<{ path: string; label: string }> = [];
    if (toolName === 'batch_search') {
      for (const q of parseMaybeArrayForCwdCheck(args.queries, false) ?? []) {
        if (q && typeof q === 'object' && !Array.isArray(q)) {
          const p = (q as Record<string, unknown>).path;
          if (typeof p === 'string' && p.trim())
            out.push({ label: 'queries[].path', path: p });
        }
      }
    } else if (toolName === 'apply_edits') {
      for (const e of parseMaybeArrayForCwdCheck(args.edits, false) ?? []) {
        if (e && typeof e === 'object' && !Array.isArray(e)) {
          const rec = e as Record<string, unknown>;
          if (typeof rec.path === 'string' && rec.path.trim()) {
            out.push({ label: 'edits[].path', path: rec.path });
          }
          if (typeof rec.moveTo === 'string' && rec.moveTo.trim()) {
            out.push({ label: 'edits[].moveTo', path: rec.moveTo });
          }
        }
      }
      if (
        args.verify &&
        typeof args.verify === 'object' &&
        !Array.isArray(args.verify)
      ) {
        const vCwd = (args.verify as Record<string, unknown>).cwd;
        if (typeof vCwd === 'string' && vCwd.trim()) {
          out.push({ label: 'verify.cwd', path: vCwd });
        }
      }
    } else if (toolName === 'quick_outline') {
      for (const p of parseMaybeArrayForCwdCheck(args.paths, true) ?? []) {
        if (typeof p === 'string' && p.trim())
          out.push({ label: 'paths[]', path: p });
      }
    } else if (toolName === 'read_slices') {
      for (const p of parseMaybeArrayForCwdCheck(args.outlines, true) ?? []) {
        if (typeof p === 'string' && p.trim())
          out.push({ label: 'outlines[]', path: p });
      }
      for (const s of parseMaybeArrayForCwdCheck(args.slices, false) ?? []) {
        if (s && typeof s === 'object' && !Array.isArray(s)) {
          const p = (s as Record<string, unknown>).path;
          if (typeof p === 'string' && p.trim())
            out.push({ label: 'slices[].path', path: p });
        }
      }
      for (const lr of parseMaybeArrayForCwdCheck(args.lineRanges, true) ??
        []) {
        if (typeof lr === 'string' && lr.trim()) {
          const p = extractLineRangePathPrefix(lr);
          if (p) out.push({ label: 'lineRanges[]', path: p });
        }
      }
    } else if (toolName === 'run_checks') {
      for (const c of parseMaybeArrayForCwdCheck(args.commands, false) ?? []) {
        if (c && typeof c === 'object' && !Array.isArray(c)) {
          const cCwd = (c as Record<string, unknown>).cwd;
          if (typeof cCwd === 'string' && cCwd.trim()) {
            out.push({ label: 'commands[].cwd', path: cCwd });
          }
        }
      }
    }
    return out;
  };

  const enforceWorkspaceBoundary = (
    toolName: AgyFastToolName,
    resolvedArgs: Record<string, unknown>
  ): { ok: true } | { ok: false; error: string } => {
    if (boundaryMode === 'off') return { ok: true };
    const activeRoots = [...explicitAllowedRoots, ...trustedMcpRoots];
    if (activeRoots.length === 0) {
      if (boundaryMode === 'strict') {
        return {
          error:
            "Error: Workspace boundary is in 'strict' mode, but no trusted roots were provided via MCP roots/list or --allowed-roots / BATCH_FAST_ALLOWED_ROOTS.",
          ok: false
        };
      }
      return { ok: true };
    }
    const baseCwd =
      typeof resolvedArgs.cwd === 'string' && resolvedArgs.cwd.trim()
        ? resolvedArgs.cwd.trim()
        : getProcessCwd();
    try {
      assertPathWithinRoots(baseCwd, activeRoots, 'cwd', getProcessCwd());
      for (const item of collectToolTargetPaths(toolName, resolvedArgs)) {
        assertPathWithinRoots(item.path, activeRoots, item.label, baseCwd);
      }
      return { ok: true };
    } catch (err) {
      return {
        error: `Error: ${err instanceof Error ? err.message : String(err)}`,
        ok: false
      };
    }
  };

  const resolveToolArgs = <T extends { cwd?: string }>(
    toolName: AgyFastToolName,
    args: Record<string, unknown>
  ): { ok: true; value: T } | { ok: false; error: string } => {
    if (
      args.cwd !== undefined &&
      args.cwd !== null &&
      typeof args.cwd !== 'string'
    ) {
      return {
        error: `Error: 'cwd' must be a string path (received ${Array.isArray(args.cwd) ? 'array' : typeof args.cwd}).`,
        ok: false
      };
    }
    const rawCwd = typeof args.cwd === 'string' ? args.cwd.trim() : '';
    const isHomePath =
      rawCwd === '~' || rawCwd.startsWith('~/') || rawCwd.startsWith('~\\');
    if (!rawCwd) {
      if (defaultCwd) {
        return {
          ok: true,
          value: { ...args, cwd: defaultCwd } as unknown as T
        };
      }
      const pluginFallbackDir = detectPluginInstallCwd(
        env,
        getProcessCwd(),
        scriptPluginRoot
      );
      if (pluginFallbackDir) {
        const inferred = inferCwdFromExplicitAbsoluteTargets(toolName, args);
        if (inferred) {
          return {
            ok: true,
            value: { ...args, cwd: inferred } as unknown as T
          };
        }
        return {
          error: `Error: 'cwd' is required because this host did not report a workspace root via MCP roots/list and the MCP server started inside the plugin directory (${pluginFallbackDir}). Pass the active workspace root explicitly in 'cwd'.`,
          ok: false
        };
      }
      const nonWorkspace = detectNonWorkspaceCwd(env, getProcessCwd());
      if (nonWorkspace) {
        const inferred = inferCwdFromExplicitAbsoluteTargets(toolName, args);
        if (inferred) {
          return {
            ok: true,
            value: { ...args, cwd: inferred } as unknown as T
          };
        }
        return {
          error: `Error: 'cwd' is required because this host did not report a workspace root via MCP roots/list and the MCP server started in ${nonWorkspace.place} (${nonWorkspace.dir}), which is not a workspace. Pass the active workspace root explicitly in 'cwd'.`,
          ok: false
        };
      }
      return {
        ok: true,
        value: { ...args, cwd: undefined } as unknown as T
      };
    }
    if (!path.isAbsolute(rawCwd) && !isHomePath) {
      if (defaultCwd) {
        return {
          ok: true,
          value: {
            ...args,
            cwd: path.resolve(defaultCwd, rawCwd)
          } as unknown as T
        };
      }
      const pluginFallbackDir = detectPluginInstallCwd(
        env,
        getProcessCwd(),
        scriptPluginRoot
      );
      if (pluginFallbackDir) {
        return {
          error: `Error: 'cwd' must be an absolute workspace path because this host did not report a workspace root via MCP roots/list and the MCP server started inside the plugin directory (${pluginFallbackDir}). Received relative cwd: ${JSON.stringify(rawCwd)}.`,
          ok: false
        };
      }
      const nonWorkspace = detectNonWorkspaceCwd(env, getProcessCwd());
      if (nonWorkspace) {
        return {
          error: `Error: 'cwd' must be an absolute workspace path because this host did not report a workspace root via MCP roots/list and the MCP server started in ${nonWorkspace.place} (${nonWorkspace.dir}), which is not a workspace. Received relative cwd: ${JSON.stringify(rawCwd)}.`,
          ok: false
        };
      }
    }
    return { ok: true, value: { ...args, cwd: rawCwd } as unknown as T };
  };

  const server = new McpStdioServer({
    name: 'agy-fast',
    onInitialize: ({ clientInfo }) => {
      hostCompat = resolveHostCompat({
        clientInfo,
        configEditsFormat: savedEditsFormat,
        env
      });
    },
    onWorkspaceRoots: (paths) => {
      trustedMcpRoots.length = 0;
      let updatedDefault = false;
      for (const candidate of paths) {
        try {
          if (fs.statSync(candidate).isDirectory()) {
            trustedMcpRoots.push(candidate);
            if (!updatedDefault) {
              defaultCwd = candidate;
              updatedDefault = true;
            }
          }
        } catch {
          // Ignore nonexistent or inaccessible root paths
        }
      }
    },
    shouldRequestRoots: (_toolName, args) => {
      const rawCwd = args.cwd;
      if (
        rawCwd !== undefined &&
        rawCwd !== null &&
        typeof rawCwd !== 'string'
      ) {
        return false;
      }
      if (typeof rawCwd !== 'string' || !rawCwd.trim()) return true;
      const trimmed = rawCwd.trim();
      const isHome =
        trimmed === '~' ||
        trimmed.startsWith('~/') ||
        trimmed.startsWith('~\\');
      return !path.isAbsolute(trimmed) && !isHome;
    },
    version: SERVER_VERSION
  });

  const coreDefs = new Map(
    getCoreToolDefinitions({ schemaCompat }).map((def) => [def.name, def])
  );

  if (shouldRegister('batch_search')) {
    server.registerTool(coreDefs.get('batch_search')!, async (args) => {
      const resolved = resolveToolArgs<BatchSearchInput>('batch_search', args);
      if (!resolved.ok) return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary(
        'batch_search',
        resolved.value as unknown as Record<string, unknown>
      );
      if (!boundary.ok) return { isError: true, text: boundary.error };
      return runBatchSearch(resolved.value);
    });
  }

  if (shouldRegister('apply_edits')) {
    server.registerTool(
      () =>
        applySchemaCompat(
          buildApplyEditsToolDefinition(hostCompat, disableVerify)
        ),
      async (args) => {
        if (disableVerify && args.verify !== undefined) {
          return {
            isError: true,
            text: 'Error: verify is disabled by server policy (--disable-verify).'
          };
        }
        const resolved = resolveToolArgs<ApplyEditsInput>('apply_edits', args);
        if (!resolved.ok) return { isError: true, text: resolved.error };
        const boundary = enforceWorkspaceBoundary(
          'apply_edits',
          resolved.value as unknown as Record<string, unknown>
        );
        if (!boundary.ok) return { isError: true, text: boundary.error };
        return runApplyEdits(resolved.value);
      }
    );
  }

  if (shouldRegister('read_slices')) {
    server.registerTool(coreDefs.get('read_slices')!, async (args) => {
      const resolved = resolveToolArgs<ReadSlicesInput>('read_slices', args);
      if (!resolved.ok) return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary(
        'read_slices',
        resolved.value as unknown as Record<string, unknown>
      );
      if (!boundary.ok) return { isError: true, text: boundary.error };
      return runReadSlices(resolved.value);
    });
  }

  if (shouldRegister('quick_outline')) {
    server.registerTool(coreDefs.get('quick_outline')!, async (args) => {
      const resolved = resolveToolArgs<QuickOutlineInput>(
        'quick_outline',
        args
      );
      if (!resolved.ok) return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary(
        'quick_outline',
        resolved.value as unknown as Record<string, unknown>
      );
      if (!boundary.ok) return { isError: true, text: boundary.error };
      return runQuickOutline(resolved.value);
    });
  }

  if (shouldRegister('run_checks')) {
    server.registerTool(coreDefs.get('run_checks')!, async (args) => {
      const resolved = resolveToolArgs<RunChecksInput>('run_checks', args);
      if (!resolved.ok) return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary(
        'run_checks',
        resolved.value as unknown as Record<string, unknown>
      );
      if (!boundary.ok) return { isError: true, text: boundary.error };
      return runChecks(resolved.value);
    });
  }

  return server;
}
