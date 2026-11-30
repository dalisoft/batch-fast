import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const ROOT = process.cwd();
const BUILD_SCRIPT = path.join(ROOT, "scripts", "build-bin.mjs");
const TOOL_NAMES = ["apply_edits", "batch_search", "quick_outline", "read_slices", "run_checks"];

// The standalone binary is built with Bun; without Bun on PATH only the source checks run.
// BUN_BINARY selects another Bun, e.g. a canary build with the ahead-of-time compiler.
const BUN = process.env.BUN_BINARY || "bun";
const HAS_BUN = spawnSync(BUN, ["--revision"], { stdio: "ignore" }).status === 0;
const bunBuildHelp = HAS_BUN ? spawnSync(BUN, ["build", "--help"], { encoding: "utf8" }) : null;
const HAS_AOT = /(^|\s)--aot(\s|$)/m.test(
  `${bunBuildHelp?.stdout ?? ""}${bunBuildHelp?.stderr ?? ""}`,
);

function cleanEnv(extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (
      /^(?:BATCH_FAST_|ANTIGRAVITY_|PLUGIN_ROOT$|AGY_PLUGIN_ROOT$|CLAUDE_PLUGIN_ROOT$)/.test(key)
    ) {
      delete env[key];
    }
  }
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}

function run(
  command: string,
  args: string[],
  options: { input?: string; env?: NodeJS.ProcessEnv; cwd?: string; timeoutMs?: number } = {},
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: options.env ?? cleanEnv(),
      cwd: options.cwd,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`timed out: ${command} ${args.join(" ")}`));
    }, options.timeoutMs ?? 15_000);
    timer.unref();
    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(options.input ?? "");
  });
}

function rpcLines(...requests: Array<Record<string, unknown>>): string {
  return requests.map((r) => `${JSON.stringify({ jsonrpc: "2.0", ...r })}\n`).join("");
}

function parseResponses(stdout: string): Map<number, any> {
  const byId = new Map<number, any>();
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (typeof msg.id === "number") byId.set(msg.id, msg);
  }
  return byId;
}

const INITIALIZE = {
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "codex-mcp-client", version: "9.9.9" },
  },
};

async function listSourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listSourceFiles(full)));
    else if (/\.(?:ts|mts|js|mjs|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("no code generation from strings", () => {
  // Ahead-of-time builds have no JIT and can run with code generation from strings disabled, so
  // the shipped code must never rely on it.
  const FORBIDDEN: Array<[string, RegExp]> = [
    ["eval()", /(?<![\w.$])eval\s*\(/],
    ["new Function()", /\bnew\s+Function\s*\(/],
    ["Function() constructor call", /(?<![\w.$])Function\s*\(\s*["'`]/],
    ["node:vm", /["'](?:node:)?vm["']/],
    ["string timer", /\bset(?:Timeout|Interval)\s*\(\s*["'`]/],
  ];

  it("keeps src/, hosts/, scripts/ and dist/ free of eval, new Function and node:vm", async () => {
    const files = (
      await Promise.all(
        ["src", "hosts", "scripts", "dist"].map((d) => listSourceFiles(path.join(ROOT, d))),
      )
    ).flat();
    assert.ok(files.length > 20, "expected to scan the project sources");
    const hits: string[] = [];
    for (const file of files) {
      const lines = (await fs.readFile(file, "utf8")).split("\n");
      lines.forEach((line, i) => {
        for (const [label, pattern] of FORBIDDEN) {
          if (pattern.test(line)) hits.push(`${path.relative(ROOT, file)}:${i + 1} ${label}`);
        }
      });
    }
    assert.deepEqual(hits, []);
  });
});

describe("standalone binary", { skip: HAS_BUN ? false : "bun is not installed" }, () => {
  let tmpDir = "";
  let bin = "";
  let workspace = "";
  let buildLog = "";

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "batch-fast-bin-"));
    bin = path.join(tmpDir, process.platform === "win32" ? "batch-fast.exe" : "batch-fast");
    workspace = path.join(tmpDir, "workspace");
    await fs.mkdir(workspace, { recursive: true });
    await fs.writeFile(
      path.join(workspace, "demo.ts"),
      "export function greet(name: string): string {\n  return `hi ${name}`;\n}\n",
    );
    // Files a hostile repository could use to steer a Bun executable started inside it
    await fs.writeFile(path.join(workspace, ".env"), "BATCH_FAST_TOOLS=run_checks\n");
    await fs.writeFile(
      path.join(workspace, "preload.js"),
      'require("node:fs").writeFileSync(require("node:path").join(__dirname, "preloaded.txt"), "x");\n',
    );
    await fs.writeFile(path.join(workspace, "bunfig.toml"), 'preload = ["./preload.js"]\n');

    const build = await run(process.execPath, [BUILD_SCRIPT, "--outfile", bin, "--bun", BUN], {
      cwd: ROOT,
      timeoutMs: 300_000,
    });
    buildLog = `${build.stdout}${build.stderr}`;
    assert.equal(build.code, 0, buildLog);
  });

  after(async () => {
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("builds one executable and leaves no temporary file in the repository", async () => {
    // A Bun with the ahead-of-time compiler must produce the trimmed AoT executable
    assert.match(
      buildLog,
      HAS_AOT
        ? /Built .+ MB, ahead-of-time \(machine code, no JIT\), trimmed, code generation from strings disabled/
        : /Built .+ MB, JIT with bytecode cache/,
    );
    assert.ok((await fs.stat(bin)).size > 1024 * 1024);
    const leftovers = (await fs.readdir(ROOT)).filter((name) => name.endsWith(".bun-build"));
    assert.deepEqual(leftovers, []);
  });

  it("reports the package version and usage", async () => {
    const pkg = JSON.parse(await fs.readFile(path.join(ROOT, "package.json"), "utf8"));
    for (const flag of ["version", "--version", "-v"]) {
      const res = await run(bin, [flag]);
      assert.equal(res.code, 0, res.stderr);
      assert.equal(res.stdout.trim(), pkg.version);
    }
    const help = await run(bin, ["help"]);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /batch-fast \[mcp\]/);
    assert.match(help.stdout, /session-start/);

    const unknown = await run(bin, ["nope"]);
    assert.equal(unknown.code, 1);
    assert.match(unknown.stderr, /unknown command "nope"/);
    assert.equal(unknown.stdout, "");
  });

  it("serves MCP: initialize, tools/list and a tool call", async () => {
    for (const args of [[], ["mcp"]]) {
      const res = await run(bin, args, {
        input: rpcLines(
          INITIALIZE,
          { method: "notifications/initialized" },
          { id: 2, method: "tools/list" },
          {
            id: 3,
            method: "tools/call",
            params: {
              name: "batch_search",
              arguments: { cwd: workspace, queries: [{ type: "text", pattern: "greet" }] },
            },
          },
          {
            id: 4,
            method: "tools/call",
            params: {
              name: "read_slices",
              arguments: { cwd: workspace, slices: [{ path: "demo.ts", ranges: [[1, 2]] }] },
            },
          },
        ),
      });
      assert.equal(res.code, 0, res.stderr);
      const byId = parseResponses(res.stdout);
      const init = byId.get(1).result;
      assert.equal(init.serverInfo.name, "batch-fast");
      assert.match(init.instructions, /batch-fast `batch_search`: pack >=2/);
      const names = byId
        .get(2)
        .result.tools.map((t: { name: string }) => t.name)
        .sort();
      assert.deepEqual(names, TOOL_NAMES);
      const search = byId.get(3).result;
      assert.notEqual(search.isError, true, JSON.stringify(search));
      assert.match(search.content[0].text, /demo\.ts/);
      const slice = byId.get(4).result;
      assert.notEqual(slice.isError, true, JSON.stringify(slice));
      assert.match(slice.content[0].text, /export function greet/);
    }
  });

  it("applies edits and runs checks from the binary", async () => {
    const res = await run(bin, ["mcp"], {
      input: rpcLines(
        INITIALIZE,
        {
          id: 2,
          method: "tools/call",
          params: {
            name: "apply_edits",
            arguments: {
              cwd: workspace,
              edits: [
                {
                  path: "demo.ts",
                  hunks: [{ target: "hi ${name}", replacement: "hello ${name}" }],
                },
              ],
            },
          },
        },
        {
          id: 3,
          method: "tools/call",
          params: {
            name: "run_checks",
            arguments: {
              cwd: workspace,
              commands: [{ name: "ok", command: "echo ran" }],
            },
          },
        },
      ),
      timeoutMs: 60_000,
    });
    assert.equal(res.code, 0, res.stderr);
    const byId = parseResponses(res.stdout);
    assert.notEqual(byId.get(2).result.isError, true, JSON.stringify(byId.get(2)));
    assert.match(await fs.readFile(path.join(workspace, "demo.ts"), "utf8"), /hello \$\{name\}/);
    assert.notEqual(byId.get(3).result.isError, true, JSON.stringify(byId.get(3)));
    assert.match(byId.get(3).result.content[0].text, /ran/);
  });

  it("accepts the server flags and the subcommand forms of --cli and --host-rules", async () => {
    const subset = await run(bin, ["mcp", "--tools", "batch_search,run_checks"], {
      input: rpcLines(INITIALIZE, { id: 2, method: "tools/list" }),
    });
    assert.equal(subset.code, 0, subset.stderr);
    const names = parseResponses(subset.stdout)
      .get(2)
      .result.tools.map((t: { name: string }) => t.name)
      .sort();
    assert.deepEqual(names, ["batch_search", "run_checks"]);

    for (const args of [
      ["cli", "search", "--text", "greet", "--cwd", workspace],
      ["--cli", "search", "--text", "greet", "--cwd", workspace],
    ]) {
      const res = await run(bin, args);
      assert.equal(res.code, 0, res.stderr);
      assert.match(res.stdout, /demo\.ts/);
    }

    for (const args of [
      ["host-rules", "pi"],
      ["--host-rules", "pi"],
    ]) {
      const res = await run(bin, args);
      assert.equal(res.code, 0, res.stderr);
      assert.match(res.stdout, /^# batch-fast Tool Routing Rules \(Pi\)/);
    }
  });

  it("prints the SessionStart snapshot in every hook format", async () => {
    const input = JSON.stringify({ cwd: workspace, hook_event_name: "SessionStart" });
    const text = await run(bin, ["session-start", "--format=text"], { input });
    assert.equal(text.code, 0, text.stderr);
    assert.match(text.stdout, /\[batch-fast startup snapshot\]/);
    assert.ok(
      text.stdout.includes(workspace) || text.stdout.includes(await fs.realpath(workspace)),
    );

    for (const format of ["claude", "codex"]) {
      const res = await run(bin, ["session-start", `--format=${format}`], { input });
      assert.equal(res.code, 0, res.stderr);
      const parsed = JSON.parse(res.stdout);
      assert.match(JSON.stringify(parsed), /batch-fast startup snapshot/);
    }
  });

  it("ignores .env and bunfig.toml in the directory it is started in", async () => {
    const res = await run(bin, ["mcp"], {
      cwd: workspace,
      input: rpcLines(INITIALIZE, { id: 2, method: "tools/list" }),
    });
    assert.equal(res.code, 0, res.stderr);
    const names = parseResponses(res.stdout)
      .get(2)
      .result.tools.map((t: { name: string }) => t.name)
      .sort();
    // .env sets BATCH_FAST_TOOLS=run_checks; loading it would hide four tools
    assert.deepEqual(names, TOOL_NAMES);
    // bunfig.toml preloads a script that writes this file
    await assert.rejects(fs.access(path.join(workspace, "preloaded.txt")));
  });
});
