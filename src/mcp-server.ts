import { runBatchFastCli } from "./cli-runner.js";
import {
  ALL_MCP_TOOLS,
  createBatchFastServer,
  parseMcpServerCliArgs,
  parseToolFilter,
  printMcpServerHelp,
  type BatchFastToolName,
} from "./mcp-server-core.js";
import {
  PORTED_HOSTS,
  getHostProfile,
  parseHostKind,
  renderHostGuidelineEntries,
  renderHostRulesMarkdown,
  renderHostSummary,
} from "./utils/host-profiles.js";

export {
  ALL_MCP_TOOLS,
  createBatchFastServer,
  parseMcpServerCliArgs,
  parseSchemaCompatMode,
  parseServerCliArgs,
  parseToolFilter,
  printMcpServerHelp,
  sanitizeSchemaToMinimalSubset,
  type BatchFastServerOptions,
  type BatchFastToolName,
  type SchemaCompatMode,
} from "./mcp-server-core.js";

/**
 * `--host-rules <host> [--json] [--tools <list>]`: prints the routing guidance for a host as
 * Markdown (for AGENTS.md / CLAUDE.md) or JSON `{ host, label, summary, guidelines: [{ tool, text }] }`
 * (for the Pi extension and other adapters).
 */
function printHostRules(argv: readonly string[]): number {
  let hostRaw: string | undefined;
  let json = false;
  let tools: Set<BatchFastToolName> | undefined;
  try {
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i]!;
      if (arg === "--json") {
        json = true;
      } else if (arg === "--tools" || arg.startsWith("--tools=")) {
        const raw = arg.startsWith("--tools=") ? arg.slice("--tools=".length) : argv[++i];
        if (raw === undefined) throw new Error("Missing value after --tools.");
        tools = parseToolFilter(raw, "--tools");
      } else if (!arg.startsWith("-") && hostRaw === undefined) {
        hostRaw = arg;
      } else {
        throw new Error(`Unknown argument ${JSON.stringify(arg)}.`);
      }
    }
    const kind = parseHostKind(hostRaw);
    if (!kind) {
      throw new Error(
        `Unknown host ${JSON.stringify(hostRaw ?? "")} (expected: ${[...PORTED_HOSTS, "antigravity", "generic"].join(" | ")}).`,
      );
    }
    const enabled = tools ?? ALL_MCP_TOOLS;
    process.stdout.write(
      json
        ? `${JSON.stringify({
            host: kind,
            label: getHostProfile(kind).label,
            summary: renderHostSummary(enabled),
            guidelines: renderHostGuidelineEntries(kind, enabled),
          })}\n`
        : renderHostRulesMarkdown(kind, enabled),
    );
    return 0;
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}

function main(): void {
  // The plugin launchers start Bun with BUN_JSC_useJIT=false, which keeps the server's memory
  // low (docs/BENCHMARK.md). Bun read the setting when it started; dropping it here keeps it
  // away from the commands the server starts, whose own Bun would otherwise lose its JIT too.
  if (typeof process.versions.bun === "string") delete process.env.BUN_JSC_useJIT;

  if (process.argv[2] === "--cli") {
    void runBatchFastCli(process.argv.slice(3))
      .then((code) => {
        process.exitCode = code;
      })
      .catch((err) => {
        process.stderr.write(
          `Error: ${err instanceof Error ? err.message : String(err)}\n`,
        );
        process.exitCode = 1;
      });
    return;
  }

  if (process.argv[2] === "--host-rules") {
    process.exitCode = printHostRules(process.argv.slice(3));
    return;
  }

  const cliParsed = parseMcpServerCliArgs(process.argv.slice(2), process.env);
  if (!cliParsed.ok) {
    process.stderr.write(`Error: ${cliParsed.error}\n`);
    process.exitCode = 1;
    return;
  }
  if (cliParsed.help) {
    printMcpServerHelp();
    return;
  }

  const server = createBatchFastServer({
    schemaCompat: cliParsed.schemaCompat,
    tools: cliParsed.tools,
    disableVerify: cliParsed.disableVerify,
  });
  let flushing = false;
  const exitImmediately = () => {
    process.exit(0);
  };
  const flushAndExit = () => {
    if (flushing) return;
    flushing = true;
    // Failsafe timer prevents broken Windows named pipes from stalling stdout.end()
    // and provoking forced CTRL_C/CTRL_BREAK termination (0xc000013a).
    const failsafe = setTimeout(() => {
      process.exit(0);
    }, 150);
    failsafe.unref();
    try {
      // Wait for buffered stdout pipe writes (>64KB) to drain before exiting
      process.stdout.end(() => {
        process.exit(0);
      });
    } catch {
      process.exit(0);
    }
  };
  process.stdout.on("error", (err: NodeJS.ErrnoException) => {
    if (
      flushing ||
      err.code === "EPIPE" ||
      err.code === "EOF" ||
      err.code === "ECONNRESET" ||
      err.code === "ERR_STREAM_DESTROYED" ||
      err.code === "ERR_STREAM_WRITE_AFTER_END"
    ) {
      exitImmediately();
    }
  });
  process.on("SIGINT", exitImmediately);
  process.on("SIGTERM", exitImmediately);
  if (process.platform === "win32") {
    process.on("SIGBREAK", exitImmediately);
  }
  server.listen(process.stdin, process.stdout, flushAndExit);
}

main();
