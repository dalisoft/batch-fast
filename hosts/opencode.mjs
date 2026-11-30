// batch-fast server plugin for OpenCode V2 (https://opencode.ai), zero dependencies.
//
// Install:  clone the repository, then { "plugins": ["/path/to/batch-fast"] } in opencode.json(c)
//
// What it does:
// - Registers the bundled MCP stdio server as `batch-fast` with `codemode: false`, so the five batch
//   tools are listed to the model directly as `batch-fast_<tool>` (Code Mode, the V2 default, only
//   reaches MCP tools through `execute`). An `batch-fast` entry in your own config is left alone.
// - Adds the <=1.5 KB workspace snapshot to the system prompt of each session. It is built once
//   per session, so the text stays byte-identical across requests and remains cacheable.
// Routing guidance needs no plugin code: OpenCode shows the server's MCP `instructions` itself.
//
// Options ({ "package": "/path/to/batch-fast", "options": { ... } }):
//   mcp: false          do not register the MCP server (you configured it yourself)
//   snapshot: false     do not add the workspace snapshot
//   tools: ["batch_search", ...]   expose a subset of the tools
//   codemode: true      keep the server in Code Mode instead of listing its tools directly
import {
  BUN_ISOLATION_ARGS,
  buildSnapshot,
  bunCommand,
  bunServerEnv,
  MCP_SERVER_PATH,
} from "./shared.mjs";

export const PLUGIN_ID = "batch-fast";
export const SERVER_NAME = "batch-fast";
const MAX_CACHED_SESSIONS = 64;
const VALID_TOOLS = new Set([
  "batch_search",
  "apply_edits",
  "read_slices",
  "quick_outline",
  "run_checks",
]);

function isOff(value) {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  return raw === "off" || raw === "0" || raw === "false" || raw === "no";
}

/** MCP server entry in the OpenCode V2 `mcp.servers.<name>` shape. */
export function buildServerConfig(options = {}) {
  const command = [bunCommand(), ...BUN_ISOLATION_ARGS, MCP_SERVER_PATH];
  const tools = Array.isArray(options.tools)
    ? [...new Set(options.tools.filter((name) => VALID_TOOLS.has(name)))]
    : [];
  if (tools.length > 0) command.push("--tools", tools.join(","));
  const environment = bunServerEnv();
  return {
    type: "local",
    command,
    ...(Object.keys(environment).length > 0 ? { environment } : {}),
    codemode: options.codemode === true,
  };
}

async function setup(ctx) {
  const options = ctx?.options ?? {};
  const cleanups = [];

  if (options.mcp !== false && typeof ctx?.mcp?.transform === "function") {
    const serverConfig = buildServerConfig(options);
    await ctx.mcp.transform((editor) => {
      const existing = editor.get(SERVER_NAME);
      // Keep a server the user configured under the same name; refresh only our own entry
      if (existing && existing.command?.[1] !== MCP_SERVER_PATH) return;
      editor.set(SERVER_NAME, serverConfig);
    });
  }

  if (
    options.snapshot !== false &&
    !isOff(process.env.BATCH_FAST_SNAPSHOT) &&
    typeof ctx?.session?.hook === "function"
  ) {
    const directory = ctx?.location?.directory;
    const snapshots = new Map();
    const snapshotFor = (sessionID) => {
      const key = typeof sessionID === "string" && sessionID ? sessionID : "";
      let pending = snapshots.get(key);
      if (!pending) {
        pending = buildSnapshot(directory).catch(() => "");
        snapshots.set(key, pending);
        if (snapshots.size > MAX_CACHED_SESSIONS) {
          snapshots.delete(snapshots.keys().next().value);
        }
      }
      return pending;
    };
    const registration = await ctx.session.hook("context", async (event) => {
      if (!Array.isArray(event?.system)) return;
      const text = await snapshotFor(event.sessionID);
      if (text) event.system.push({ type: "text", text });
    });
    cleanups.push(() => {
      snapshots.clear();
      if (typeof registration?.dispose === "function") registration.dispose();
    });
  }

  return () => {
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // Unload must not throw
      }
    }
  };
}

// Same shape `Plugin.define({ id, setup })` from "@opencode/plugin" returns
export default { id: PLUGIN_ID, setup };
