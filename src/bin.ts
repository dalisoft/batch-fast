// batch-fast single-binary entry point (zero dependencies).
//
// The Node.js distribution ships one script per job (dist/mcp-server.mjs, dist/session-start.mjs,
// ...). A standalone executable cannot be handed a script path, so this entry point exposes the
// same jobs as subcommands of one program. It is the input of `scripts/build-bin.mjs`
// (`bun build --compile`, with `--aot --trim` when the Bun in use supports them).
//
// Every subcommand is a static module of the build: nothing is loaded from disk at run time and
// nothing is generated from strings, so the binary also works with code generation disabled.
import { SERVER_VERSION } from "./mcp-server-core.js";

const USAGE = [
  `batch-fast ${SERVER_VERSION} (standalone binary)`,
  "",
  "Usage:",
  "  batch-fast [mcp] [--tools <list>] [--schema-compat <standard|minimal>] [--disable-verify]",
  "      Start the MCP stdio server (default when no subcommand is given).",
  "  batch-fast cli <search|outline|slice|edit|check> [args...]",
  "      Run one tool directly, without MCP (same as --cli).",
  "  batch-fast session-start [--format=claude|codex|text]",
  "      Print the workspace snapshot for a SessionStart hook (hook JSON on stdin).",
  "  batch-fast host-rules <host> [--json] [--tools <list>]",
  "      Print the routing guidance for a host (same as --host-rules).",
  "  batch-fast benchmark <analyze|compare> [args...]",
  "      Offline transcript benchmark.",
  "  batch-fast version | help",
  "",
  "The background auto-updater of the Antigravity plugin is not part of the binary:",
  "replace the file to update it.",
  "",
].join("\n");

/** Replaces the arguments the selected job reads from `process.argv`. */
function forwardArgs(args: readonly string[]): void {
  process.argv.splice(2, process.argv.length - 2, ...args);
}

async function run(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);

  // A binary is replaced as a whole; the git-based plugin updater must never run from it
  process.env.BATCH_FAST_AUTO_UPDATE = "off";

  switch (command) {
    case "version":
    case "--version":
    case "-v":
      process.stdout.write(`${SERVER_VERSION}\n`);
      return;
    case "help":
    case "--help":
    case "-h":
      process.stdout.write(USAGE);
      return;
    case undefined:
      forwardArgs([]);
      await import("./mcp-server.js");
      return;
    case "mcp":
      forwardArgs(rest);
      await import("./mcp-server.js");
      return;
    case "cli":
      forwardArgs(["--cli", ...rest]);
      await import("./mcp-server.js");
      return;
    case "host-rules":
      forwardArgs(["--host-rules", ...rest]);
      await import("./mcp-server.js");
      return;
    case "session-start":
      forwardArgs(rest);
      await import("./session-start.js");
      return;
    case "benchmark":
      forwardArgs(rest);
      await import("./benchmark.js");
      return;
    default:
      if (command.startsWith("-")) {
        // Same flags as `node dist/mcp-server.mjs` (--tools, --cli, --host-rules, ...)
        await import("./mcp-server.js");
        return;
      }
      process.stderr.write(`Error: unknown command ${JSON.stringify(command)}.\n\n${USAGE}`);
      process.exitCode = 1;
  }
}

void run().catch((err: unknown) => {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
