import {
  type AgyFastToolName,
  ALL_MCP_TOOLS,
  getCoreToolDefinitions,
  parseSchemaCompatMode,
  parseToolFilter,
  type SchemaCompatMode
} from '../mcp-server-core.js';
import type { McpToolResult } from '../protocol/mcp.js';
import { type ApplyEditsInput, runApplyEdits } from '../tools/apply-edits.js';
import {
  type BatchSearchInput,
  runBatchSearch
} from '../tools/batch-search.js';
import {
  type QuickOutlineInput,
  type ReadSlicesInput,
  runQuickOutline,
  runReadSlices
} from '../tools/read-slices.js';
import { type RunChecksInput, runChecks } from '../tools/run-checks.js';
import { getFastEnv } from '../utils/env.js';
import { buildWorkspaceSnapshot } from '../utils/snapshot.js';

export interface PiToolContext {
  cwd?: string;
  [key: string]: unknown;
}

export interface PiToolResult {
  content: Array<{ type: 'text'; text: string }>;
  details?: Record<string, unknown>;
}

export interface PiToolDefinition {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (
    toolCallId: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    onUpdate?: (update: unknown) => void,
    ctx?: PiToolContext
  ) => Promise<PiToolResult>;
}

export interface PiBeforeAgentStartEvent {
  systemPrompt?: string;
  systemPromptOptions?: {
    appendSystemPrompt?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface PiExtensionAPI {
  registerTool: (definition: PiToolDefinition) => void;
  on: (
    event: string,
    handler: (event: any, ctx?: PiToolContext) => unknown | Promise<unknown>
  ) => void;
}

export interface CreatePiExtensionOptions {
  tools?: readonly AgyFastToolName[] | ReadonlySet<AgyFastToolName>;
  schemaCompat?: SchemaCompatMode;
  env?: NodeJS.ProcessEnv;
}

const TOOL_LABELS: Record<AgyFastToolName, string> = {
  apply_edits: 'Apply Edits',
  batch_search: 'Batch Search',
  quick_outline: 'Quick Outline',
  read_slices: 'Read Slices',
  run_checks: 'Run Checks'
};

const MAX_SNAPSHOT_BYTES = 1500;

function buildPiRoutingRules(enabled: ReadonlySet<AgyFastToolName>): string {
  const rows: string[] = [];
  if (enabled.has('quick_outline')) {
    rows.push(
      '- `quick_outline`: map symbol/section line ranges in unknown large files (>800 lines, or >=3 >300-line files; max 40) before targeted `read`.'
    );
  }
  if (enabled.has('read_slices')) {
    rows.push(
      "- `read_slices`: read multiple <=120-line slices (`lineRanges: ['path:s-e']`, <=150 lines total); use built-in `read` for single files or >150-line ranges."
    );
  }
  if (enabled.has('batch_search')) {
    rows.push(
      '- `batch_search`: run >=2 text/regex/glob/fuzzy/read-only git queries concurrently (`pattern` required; glob uses `*`/`{a,b}`, no `|`).'
    );
  }
  if (enabled.has('apply_edits')) {
    rows.push(
      '- `apply_edits`: apply >=2 hunks/files atomically (`create` XOR `hunks`; omit bounds on unique blocks; `bestEffort: true` for >=3 files) + optional inline `verify`.'
    );
  }
  if (enabled.has('run_checks')) {
    rows.push(
      '- `run_checks`: run >=2 independent non-interactive shell commands concurrently (`outputMode: "compact"` default; use built-in `bash` for single short commands).'
    );
  }
  return [
    '## batch-fast Routing (Pi)',
    "Prefer Pi's built-in `read`, `write`, `edit`, `bash` for single simple ops; batch >=2 ops into `batch-fast` tools (8.8 KB UTF-8 cap):",
    ...rows
  ].join('\n');
}

async function dispatchTool(
  name: AgyFastToolName,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  switch (name) {
    case 'batch_search':
      return runBatchSearch(args as unknown as BatchSearchInput);
    case 'apply_edits':
      return runApplyEdits(args as unknown as ApplyEditsInput);
    case 'read_slices':
      return runReadSlices(args as unknown as ReadSlicesInput);
    case 'quick_outline':
      return runQuickOutline(args as unknown as QuickOutlineInput);
    case 'run_checks':
      return runChecks(args as unknown as RunChecksInput);
  }
}

export function createPiExtension(options: CreatePiExtensionOptions = {}) {
  const env = options.env ?? process.env;
  const envTools = getFastEnv(env, 'TOOLS')?.trim();
  const enabledTools: Set<AgyFastToolName> = options.tools
    ? new Set(options.tools)
    : envTools
      ? parseToolFilter(envTools, 'BATCH_FAST_TOOLS')
      : new Set(ALL_MCP_TOOLS);
  const schemaCompat: SchemaCompatMode =
    options.schemaCompat ??
    parseSchemaCompatMode(getFastEnv(env, 'SCHEMA_COMPAT')) ??
    'standard';

  return function agyFastPiExtension(pi: PiExtensionAPI): void {
    const snapshotCache = new Map<string, string>();
    const defs = getCoreToolDefinitions({
      schemaCompat,
      tools: enabledTools
    });

    for (const def of defs) {
      const toolName = def.name as AgyFastToolName;
      pi.registerTool({
        description: def.description,
        async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
          const baseArgs =
            params !== null &&
            typeof params === 'object' &&
            !Array.isArray(params)
              ? { ...params }
              : {};
          if (baseArgs.cwd === undefined) {
            baseArgs.cwd = ctx?.cwd || process.cwd();
          }
          const result = await dispatchTool(toolName, baseArgs);
          return {
            content: [{ text: result.text, type: 'text' }],
            details: { isError: Boolean(result.isError) }
          };
        },
        label: TOOL_LABELS[toolName] ?? toolName,
        name: toolName,
        parameters: def.inputSchema
      });
    }

    const rulesBlock = buildPiRoutingRules(enabledTools);

    pi.on(
      'before_agent_start',
      async (event: PiBeforeAgentStartEvent, ctx?: PiToolContext) => {
        const cwd = ctx?.cwd || process.cwd();
        let snapshot = snapshotCache.get(cwd);
        if (snapshot === undefined) {
          snapshot =
            (await buildWorkspaceSnapshot(cwd, {
              gitTimeoutMs: 800,
              maxBytes: MAX_SNAPSHOT_BYTES,
              maxChars: MAX_SNAPSHOT_BYTES
            }).catch(() => null)) ?? '';
          snapshotCache.set(cwd, snapshot);
        }

        const injection = snapshot
          ? `${rulesBlock}\n\n${snapshot}`
          : rulesBlock;
        if (
          event?.systemPromptOptions &&
          typeof event.systemPromptOptions === 'object'
        ) {
          const prev = event.systemPromptOptions.appendSystemPrompt;
          event.systemPromptOptions.appendSystemPrompt = prev
            ? `${prev}\n\n${injection}`
            : injection;
          return;
        }
        if (typeof event?.systemPrompt === 'string') {
          return {
            systemPrompt: event.systemPrompt
              ? `${event.systemPrompt}\n\n${injection}`
              : injection
          };
        }
        return { systemPrompt: injection };
      }
    );

    pi.on('session_shutdown', () => {
      snapshotCache.clear();
    });
  };
}

export default createPiExtension();
