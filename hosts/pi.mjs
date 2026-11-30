// batch-fast extension for Pi (https://pi.dev), zero dependencies.
//
// Install:  pi install git:github.com/dalisoft/batch-fast   (or `pi install /path/to/batch-fast`)
// Try once: pi -e ./hosts/pi.mjs
//
// What it does:
// - Registers the bundled MCP stdio server with `direct` exposure, so the five batch tools are
//   declared to the model as `mcp__batch_fast__<tool>` (Pi's default `codemode` exposure hides them).
// - Adds one routing guideline per active batch-fast tool to the system prompt rules. Pi does not
//   show MCP server instructions for directly exposed tools, so the guidance is added here.
// - Injects the <=1.5 KB workspace snapshot once, before the first prompt of a new session.
//
// Switches: BATCH_FAST_SNAPSHOT=off (no snapshot), BATCH_FAST_INSTRUCTIONS=off (no guidelines),
// BATCH_FAST_TOOLS=<list> (tool subset, read by the server).
import {
  BUN_ISOLATION_ARGS,
  buildSnapshot,
  bunCommand,
  bunServerEnv,
  loadHostRules,
  MCP_SERVER_PATH,
} from "./shared.mjs";

export const SERVER_NAME = "batch-fast";
export const SNAPSHOT_MESSAGE_TYPE = "batch-fast-snapshot";
// Pi names MCP tools `mcp__<server>__<tool>` with non-alphanumerics replaced by `_`
export const TOOL_PREFIX = "mcp__batch_fast__";

function isOff(value) {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  return raw === "off" || raw === "0" || raw === "false" || raw === "no";
}

/** Guideline bullets for the batch-fast tools that are active in this run. */
export function selectGuidelines(rules, selectedTools) {
  if (!rules || !Array.isArray(rules.guidelines)) return [];
  const active = new Set(Array.isArray(selectedTools) ? selectedTools : []);
  const out = [];
  for (const entry of rules.guidelines) {
    if (entry.tool === "cwd") {
      if (out.length > 0) out.push(entry.text);
    } else if (active.has(`${TOOL_PREFIX}${entry.tool}`)) {
      out.push(entry.text);
    }
  }
  return out;
}

export default function batchFastPiExtension(pi) {
  const env = process.env;

  try {
    pi.registerMcpServer(SERVER_NAME, {
      command: bunCommand(),
      args: [...BUN_ISOLATION_ARGS, MCP_SERVER_PATH],
      env: bunServerEnv(),
      exposure: "direct",
      description:
        "Batched search, symbol outlines, atomic multi-file edits and concurrent checks in single calls",
    });
  } catch {
    // Another extension owns the name or replaced the built-in MCP support. A server named
    // "batch-fast" in mcp.json takes precedence without throwing; either way keep the rest working.
  }

  let snapshotPending = false;
  let rulesPromise = null;

  pi.on("session_start", (event) => {
    const reason = event?.reason;
    // Resumed, forked and reloaded sessions already carry their snapshot in the transcript
    snapshotPending =
      !isOff(env.BATCH_FAST_SNAPSHOT) &&
      (reason === undefined || reason === "startup" || reason === "new");
    if (!rulesPromise && !isOff(env.BATCH_FAST_INSTRUCTIONS)) {
      rulesPromise = loadHostRules("pi").catch(() => null);
    }
  });

  pi.on("before_agent_start", async (event, ctx) => {
    const options = event?.systemPromptOptions;
    if (rulesPromise && options && Array.isArray(options.promptGuidelines)) {
      const rules = await rulesPromise;
      for (const text of selectGuidelines(rules, options.selectedTools)) {
        if (!options.promptGuidelines.includes(text)) options.promptGuidelines.push(text);
      }
    }

    if (!snapshotPending) return undefined;
    // Runs started by another extension's custom message are not the user's first prompt
    if (event?.messageType !== undefined && event.messageType !== "user") return undefined;
    snapshotPending = false;
    const snapshot = await buildSnapshot(ctx?.cwd ?? options?.cwd);
    if (!snapshot) return undefined;
    return {
      message: {
        customType: SNAPSHOT_MESSAGE_TYPE,
        content: snapshot,
        display: false,
      },
    };
  });
}
