import { buildWorkspaceSnapshot } from "../utils/snapshot.js";

export interface OpenCodePluginContext {
  directory?: string;
  worktree?: string;
  [key: string]: unknown;
}

export interface OpenCodeSystemTransformOutput {
  system?: string[];
  [key: string]: unknown;
}

const MAX_SNAPSHOT_BYTES = 1500;

const OPENCODE_ROUTING_RULES = [
  "## batch-fast Routing (OpenCode)",
  "Batch >=2 independent operations into one `batch-fast` MCP call (output capped at <=8.8 KB UTF-8):",
  "- `quick_outline`: map symbol/section line ranges in unknown large files (>800 lines, or >=3 >300-line files; max 40) before targeted `read`.",
  "- `read_slices`: read multiple <=120-line ranges (`lineRanges: ['path:s-e']`, <=150 lines total); use native `read` for single files or >150-line ranges.",
  "- `batch_search`: pack >=2 text/regex/glob/fuzzy/read-only git queries into 1 call (`pattern` required; glob uses `*`/`{a,b}`, no `|`).",
  "- `apply_edits`: apply >=2 hunks/files atomically (`create` XOR `hunks`; omit bounds on unique blocks; `bestEffort: true` for >=3 files) + optional inline `verify`.",
  "- `run_checks`: run >=2 independent non-interactive shell commands concurrently (`outputMode: \"compact\"` default; single short commands stay on `bash`).",
].join("\n");

export const AgyFastPlugin = async (ctx: OpenCodePluginContext = {}) => {
  const snapshotCache = new Map<string, string>();
  const defaultDir =
    (typeof ctx?.directory === "string" && ctx.directory.trim()) ||
    (typeof ctx?.worktree === "string" && ctx.worktree.trim()) ||
    process.cwd();

  return {
    "experimental.chat.system.transform": async (
      _input: unknown,
      output: OpenCodeSystemTransformOutput,
    ) => {
      if (!output || !Array.isArray(output.system)) return;
      let snapshot = snapshotCache.get(defaultDir);
      if (snapshot === undefined) {
        snapshot =
          (await buildWorkspaceSnapshot(defaultDir, {
            maxChars: MAX_SNAPSHOT_BYTES,
            maxBytes: MAX_SNAPSHOT_BYTES,
            gitTimeoutMs: 800,
          }).catch(() => null)) ?? "";
        snapshotCache.set(defaultDir, snapshot);
      }
      const block = snapshot
        ? `${OPENCODE_ROUTING_RULES}\n\n${snapshot}`
        : OPENCODE_ROUTING_RULES;
      output.system.push(block);
    },
  };
};

export default AgyFastPlugin;
