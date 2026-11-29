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
/**
 * Bun loads `.env` and `bunfig.toml` (which can preload code) from the directory it is started
 * in. These arguments make it read the package's own empty `bunfig.toml` instead, so the
 * repository a host works in cannot steer the server.
 */
export const BUN_ISOLATION_ARGS = Object.freeze([
  "--no-env-file",
  `--config=${path.join(PACKAGE_ROOT, "bunfig.toml")}`,
]);

/**
 * Environment for the server process. Without its JIT compiler Bun holds about a third of the
 * memory at the peak and uses about a third more CPU time (docs/BENCHMARK.md). The server
 * removes the variable again, so the commands it starts are not affected. A value that is
 * already set in the host's environment is left alone and reaches the server as it is.
 */
export function bunServerEnv(env = process.env) {
  return typeof env.BUN_JSC_useJIT === "string" ? {} : { BUN_JSC_useJIT: "false" };
}

const DEFAULT_TIMEOUT_MS = 3000;
const MAX_OUTPUT_BYTES = 64 * 1024;

/**
 * Bun binary used to run the bundled scripts. Hosts that ship as a compiled binary (OpenCode,
 * standalone Pi builds) or run on Node.js report themselves in `process.execPath`, so fall
 * back to `bun` from PATH unless the current process really is the `bun` executable.
 */
export function bunCommand() {
  const isBun = typeof process.versions.bun === "string";
  const base = path.basename(process.execPath || "").toLowerCase();
  if (isBun && /^bun(?:\.exe)?$/.test(base)) return process.execPath;
  return "bun";
}

/**
 * Runs a bundled script with Bun and resolves with its stdout. Fails open: a missing
 * `bun`, a non-zero exit, a timeout or oversized output all resolve to "".
 */
export function runBundledScript(scriptPath, args = [], options = {}) {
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
      child = spawn(bunCommand(), [...BUN_ISOLATION_ARGS, scriptPath, ...args], {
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
  const out = await runBundledScript(SESSION_START_PATH, ["--format=text"], {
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
  const out = await runBundledScript(MCP_SERVER_PATH, ["--host-rules", host, "--json"], options);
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
