// batch-fast host adapters: shared zero-dependency helpers (Pi extension, OpenCode plugin).
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const MCP_SERVER_PATH = path.join(PACKAGE_ROOT, "dist", "mcp-server.mjs");
export const SESSION_START_PATH = path.join(PACKAGE_ROOT, "dist", "session-start.mjs");

const DEFAULT_TIMEOUT_MS = 3000;
const MAX_OUTPUT_BYTES = 64 * 1024;

/**
 * Node.js binary used to run the bundled scripts. Hosts that run on Bun or ship as a
 * compiled binary (OpenCode, standalone Pi builds) report themselves in `process.execPath`,
 * so fall back to `node` from PATH unless the current runtime really is Node.js.
 */
export function nodeCommand() {
  const isBun = typeof process.versions.bun === "string";
  const base = path.basename(process.execPath || "").toLowerCase();
  if (!isBun && /^node(?:js)?(?:\.exe)?$/.test(base)) return process.execPath;
  return "node";
}

/**
 * Runs a bundled Node.js script and resolves with its stdout. Fails open: a missing
 * `node`, a non-zero exit, a timeout or oversized output all resolve to "".
 */
export function runNodeScript(scriptPath, args = [], options = {}) {
  const { input = "", cwd, timeoutMs = DEFAULT_TIMEOUT_MS, env } = options;
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let bytes = 0;
    let child;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      try {
        child?.kill();
      } catch {
        // Already gone
      }
      finish("");
    }, timeoutMs);
    if (typeof timer.unref === "function") timer.unref();
    try {
      child = spawn(nodeCommand(), [scriptPath, ...args], {
        cwd,
        env: env ?? process.env,
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
      });
    } catch {
      finish("");
      return;
    }
    child.on("error", () => finish(""));
    child.stdout.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_OUTPUT_BYTES) {
        try {
          child.kill();
        } catch {
          // Already gone
        }
        finish("");
        return;
      }
      stdout += chunk.toString("utf8");
    });
    child.on("close", (code) => finish(code === 0 ? stdout : ""));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

/**
 * Builds the <=1.5 KB workspace snapshot (git state, 2-level tree, scripts) for `cwd`.
 * Resolves to "" when the directory is unusable or the snapshot cannot be built.
 */
export async function buildSnapshot(cwd, options = {}) {
  if (typeof cwd !== "string" || !cwd.trim()) return "";
  const out = await runNodeScript(SESSION_START_PATH, ["--format=text"], {
    ...options,
    input: JSON.stringify({ cwd }),
  });
  return out.trim();
}

/**
 * Loads the routing guidance for a host from the bundled server, as
 * `{ host, label, summary, guidelines: [{ tool, text }] }`, or `null` when unavailable.
 */
export async function loadHostRules(host, options = {}) {
  const out = await runNodeScript(MCP_SERVER_PATH, ["--host-rules", host, "--json"], options);
  if (!out.trim()) return null;
  try {
    const parsed = JSON.parse(out);
    if (!parsed || !Array.isArray(parsed.guidelines)) return null;
    return {
      ...parsed,
      guidelines: parsed.guidelines.filter(
        (g) => g && typeof g.tool === "string" && typeof g.text === "string" && g.text.trim(),
      ),
    };
  } catch {
    return null;
  }
}
