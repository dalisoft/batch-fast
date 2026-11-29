import { runAgyFastCli } from "./cli-runner.js";
import {
  createAgyFastServer,
  parseMcpServerCliArgs,
  printMcpServerHelp,
} from "./mcp-server-core.js";
import { runSessionStart } from "./session-start-core.js";

function startMcpStdio(rawArgs: readonly string[]): void {
  const cliParsed = parseMcpServerCliArgs(rawArgs, process.env);
  if (!cliParsed.ok) {
    process.stderr.write(`Error: ${cliParsed.error}\n`);
    process.exitCode = 1;
    return;
  }
  if (cliParsed.help) {
    printMcpServerHelp();
    return;
  }

  const server = createAgyFastServer({
    schemaCompat: cliParsed.schemaCompat,
    tools: cliParsed.tools,
    workspaceBoundary: cliParsed.workspaceBoundary,
    allowedRoots: cliParsed.allowedRoots,
    disableVerify: cliParsed.disableVerify,
  });

  let flushing = false;
  const exitImmediately = () => {
    process.exit(0);
  };
  const flushAndExit = () => {
    if (flushing) return;
    flushing = true;
    const failsafe = setTimeout(() => {
      process.exit(0);
    }, 150);
    failsafe.unref();
    try {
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

function main(): void {
  const subcommand = process.argv[2];
  if (subcommand === "session-start") {
    void runSessionStart(process.argv.slice(3));
    return;
  }
  if (subcommand === "--cli") {
    void runAgyFastCli(process.argv.slice(3))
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
  const mcpArgs =
    subcommand === "mcp" ? process.argv.slice(3) : process.argv.slice(2);
  startMcpStdio(mcpArgs);
}

main();
