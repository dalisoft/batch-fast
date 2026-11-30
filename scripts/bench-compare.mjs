#!/usr/bin/env bun
// Compares MCP servers (other versions, other runtimes, the standalone executable) on the same
// tool calls: latency per call, CPU time and memory. No model is involved; every server gets
// the same JSON-RPC requests over stdio against the same repository.
//
//   bun scripts/bench-compare.mjs [--repo <dir>] [--rounds <n>] [--passes <n>] [--only <text>]
//       [--json <file>] [--markdown] <name>::<command>[::<arg>...] ...
//
//   bun scripts/bench-compare.mjs "agy-fast 0.3.3::node::/path/to/agy-fast/dist/mcp-server.mjs" \
//       "batch-fast::bun::dist/mcp-server.mjs" "batch-fast AoT::dist-bin/batch-fast-darwin-arm64"
//
// Needs Bun: `Bun.spawn` reports, for each server, the CPU time including the processes it
// started (ripgrep, checks) and its peak memory. Idle memory is read with `ps` after the
// handshake and again after the calls. With `--passes <n>` every server is measured n times,
// starting with a different server each pass, and the median of the passes is reported: other
// work on the machine then moves all servers alike instead of the one that ran during it.
import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = {
    repo: rootDir,
    rounds: 60,
    passes: 1,
    json: "",
    markdown: false,
    only: "",
    specs: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--repo") opts.repo = path.resolve(argv[++i]);
    else if (arg === "--rounds") opts.rounds = Math.max(5, Number(argv[++i]) || 60);
    else if (arg === "--passes") opts.passes = Math.max(1, Math.floor(Number(argv[++i])) || 1);
    else if (arg === "--json") opts.json = argv[++i];
    else if (arg === "--markdown") opts.markdown = true;
    else if (arg === "--only") opts.only = argv[++i];
    else if (arg.includes("::")) {
      const [name, ...cmd] = arg.split("::");
      opts.specs.push({ name, cmd });
    } else {
      console.error(`Unknown argument ${JSON.stringify(arg)}`);
      process.exit(1);
    }
  }
  if (opts.specs.length === 0) {
    console.error(
      "Usage: bench-compare.mjs [--repo <dir>] [--rounds <n>] [--passes <n>] [--only <text>] [--json <file>] [--markdown] <name>::<command>[::<arg>...] ...",
    );
    process.exit(1);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

if (!process.versions.bun) {
  console.error(
    "Run this script with Bun (bun scripts/bench-compare.mjs ...): it reads the CPU time and peak memory of each server from Bun.spawn.",
  );
  process.exit(1);
}

/** Resident memory of a process in MB, or NaN where `ps` is not allowed (sandboxes). */
function rssMb(pid) {
  const ps = spawnSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" });
  const kb = Number((ps.stdout ?? "").trim());
  return Number.isFinite(kb) && kb > 0 ? kb / 1024 : NaN;
}

class Client {
  constructor(cmd, env) {
    this.proc = Bun.spawn({ cmd, env, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    this.pid = this.proc.pid;
    this.waiters = new Map();
    this.id = 0;
    this.reader = this.read();
  }
  async read() {
    const decoder = new TextDecoder();
    let buf = "";
    for await (const chunk of this.proc.stdout) {
      buf += decoder.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        const waiter = this.waiters.get(msg.id);
        if (waiter) {
          this.waiters.delete(msg.id);
          waiter(msg);
        }
      }
    }
  }
  request(method, params) {
    const id = ++this.id;
    return new Promise((resolve) => {
      this.waiters.set(id, resolve);
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      this.proc.stdin.flush();
    });
  }
  async call(name, args) {
    const started = performance.now();
    const res = await this.request("tools/call", { name, arguments: args });
    const took = performance.now() - started;
    if (res.error || res.result?.isError) {
      throw new Error(`${name} failed: ${JSON.stringify(res).slice(0, 400)}`);
    }
    return { took, bytes: Buffer.byteLength(res.result.content.map((c) => c.text ?? "").join("")) };
  }
  /** Stops the server; returns its CPU time (with the processes it started) and peak memory. */
  async close() {
    this.proc.stdin.end();
    await this.proc.exited;
    await this.reader;
    const usage = this.proc.resourceUsage();
    return {
      cpuUserMs: Number(usage.cpuTime.user) / 1000,
      cpuSysMs: Number(usage.cpuTime.system) / 1000,
      // Bytes on macOS, kilobytes on Linux
      peakRssMb: process.platform === "darwin" ? usage.maxRSS / 1024 / 1024 : usage.maxRSS / 1024,
    };
  }
}

const repo = opts.repo;
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "bf-bench-compare-"));
const editFile = path.join(scratch, "edit.ts");
const editBody = [
  "const a = 1;",
  ...Array.from({ length: 400 }, (_, i) => `export const v${i} = ${i};`),
  "const z = 1;",
  "",
].join("\n");

// Largest source files of the repository, for the outline and slice scenarios
const sourceFiles = [];
for (const dir of ["src/tools", "src/utils", "src"]) {
  for (const entry of await fs
    .readdir(path.join(repo, dir), { withFileTypes: true })
    .catch(() => [])) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const rel = `${dir}/${entry.name}`;
    sourceFiles.push({ rel, size: (await fs.stat(path.join(repo, rel))).size });
  }
}
sourceFiles.sort((a, b) => b.size - a.size);
const bigFiles = sourceFiles.slice(0, 3).map((f) => f.rel);
if (bigFiles.length < 3) {
  console.error(`--repo ${repo} needs TypeScript sources under src/ for the outline scenarios`);
  process.exit(1);
}

const text = (pattern, extra = {}) => ({ type: "text", pattern, ...extra });
const allScenarios = [
  [
    "search: 1 text query, one folder",
    () => ["batch_search", { cwd: repo, queries: [text("resolveHostKind", { path: "src" })] }],
  ],
  [
    "search: 1 text query, whole repo",
    () => ["batch_search", { cwd: repo, queries: [text("resolveHostKind")] }],
  ],
  [
    "search: 1 case-insensitive text query",
    () => [
      "batch_search",
      { cwd: repo, queries: [text("resolvehostkind", { caseSensitive: false })] },
    ],
  ],
  [
    "search: 1 regex query, one folder",
    () => [
      "batch_search",
      {
        cwd: repo,
        queries: [{ type: "regex", pattern: "export (async )?function \\w+Snapshot", path: "src" }],
      },
    ],
  ],
  [
    "search: 6 text queries",
    () => [
      "batch_search",
      {
        cwd: repo,
        queries: [
          text("resolveHostKind", { path: "src" }),
          text("buildWorkspaceSnapshot", { path: "src" }),
          text("TOOLS"),
          text("execBinaryAsync", { path: "src/utils" }),
          text("tools/list", { path: "test" }),
          text("node:child_process", { path: "scripts" }),
        ],
      },
    ],
  ],
  [
    "search: 3 text + 3 regex queries",
    () => [
      "batch_search",
      {
        cwd: repo,
        queries: [
          text("resolveHostKind", { path: "src" }),
          { type: "regex", pattern: "export (async )?function \\w+Snapshot", path: "src" },
          text("TOOLS"),
          { type: "regex", pattern: "process\\.env\\.[A-Z_]+", path: "src/utils" },
          text("tools/list", { path: "test" }),
          { type: "regex", pattern: '^import .* from "node:', path: "scripts" },
        ],
      },
    ],
  ],
  [
    "search: glob + git status",
    () => [
      "batch_search",
      {
        cwd: repo,
        queries: [
          { type: "glob", pattern: "src/**/*.ts" },
          { type: "git", pattern: "status --short" },
        ],
      },
    ],
  ],
  ["outline: 3 largest source files", () => ["quick_outline", { cwd: repo, paths: bigFiles }]],
  [
    "read: outline + 3 line ranges",
    () => [
      "read_slices",
      { cwd: repo, outlines: [bigFiles[0]], lineRanges: bigFiles.map((p) => `${p}:100-160`) },
    ],
  ],
  [
    "edit: 2 hunks in one file",
    (i) => [
      "apply_edits",
      {
        cwd: scratch,
        edits: [
          {
            path: "edit.ts",
            hunks:
              i % 2 === 0
                ? [
                    { target: "const a = 1;", replacement: "const a = 2;" },
                    { target: "const z = 1;", replacement: "const z = 2;" },
                  ]
                : [
                    { target: "const a = 2;", replacement: "const a = 1;" },
                    { target: "const z = 2;", replacement: "const z = 1;" },
                  ],
          },
        ],
      },
    ],
  ],
  [
    "checks: 2 shell commands",
    () => [
      "run_checks",
      {
        cwd: scratch,
        commands: [
          { name: "echo", command: "echo ok" },
          { name: "true", command: "true" },
        ],
      },
    ],
  ],
];

const scenarios = allScenarios.filter(([label]) => label.includes(opts.only));

const initialize = {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "bench-compare", version: "1" },
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function measure(spec) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(?:BATCH|AGY)_FAST_/.test(key)) delete env[key];
  // Version checks and background updates are not what is measured
  env.BATCH_FAST_AUTO_UPDATE = "off";
  env.AGY_FAST_AUTO_UPDATE = "off";
  await fs.writeFile(editFile, editBody);

  // Start-up: one launch that is not counted (the system checks a new executable once), then
  // the median of five launches up to the answer to `initialize`, and what a server that
  // only did the handshake used
  const starts = [];
  let idleStart = { cpuUserMs: NaN, cpuSysMs: NaN, peakRssMb: NaN };
  for (let i = 0; i < 6; i++) {
    const started = performance.now();
    const probe = new Client(spec.cmd, env);
    await probe.request("initialize", initialize);
    if (i > 0) starts.push(performance.now() - started);
    await probe.request("tools/list", {});
    idleStart = await probe.close();
  }
  const startMs = median(starts);

  const client = new Client(spec.cmd, env);
  await client.request("initialize", initialize);
  const list = await client.request("tools/list", {});
  const schemaBytes = Buffer.byteLength(JSON.stringify(list.result));
  await pause(300);
  const idleRssMb = rssMb(client.pid);

  const row = {
    name: spec.name,
    command: spec.cmd.join(" "),
    startMs,
    schemaBytes,
    idleRssMb,
    startPeakRssMb: idleStart.peakRssMb,
    startCpuMs: idleStart.cpuUserMs + idleStart.cpuSysMs,
    scenarios: {},
  };
  const callsStarted = performance.now();
  for (const [label, make] of scenarios) {
    const times = [];
    let bytes = 0;
    for (let i = 0; i < opts.rounds; i++) {
      const [name, args] = make(i);
      const res = await client.call(name, args);
      times.push(res.took);
      bytes = res.bytes;
    }
    row.scenarios[label] = {
      firstMs: times[0],
      medianMs: median(times.slice(Math.min(5, times.length - 1))),
      bytes,
    };
  }
  row.callsWallMs = performance.now() - callsStarted;
  row.calls = scenarios.length * opts.rounds;
  await pause(300);
  row.idleAfterRssMb = rssMb(client.pid);
  Object.assign(row, await client.close());
  return row;
}

/** One row per server: the median over the passes of every number that was measured. */
function combine(passRows) {
  const merge = (values) => {
    if (typeof values[0] === "number") return median(values);
    if (values[0] && typeof values[0] === "object") {
      return Object.fromEntries(
        Object.keys(values[0]).map((key) => [key, merge(values.map((v) => v[key]))]),
      );
    }
    return values[0];
  };
  return merge(passRows);
}

const passes = opts.specs.map(() => []);
for (let pass = 0; pass < opts.passes; pass++) {
  for (let k = 0; k < opts.specs.length; k++) {
    const index = (k + pass) % opts.specs.length;
    passes[index].push(await measure(opts.specs[index]));
    process.stderr.write(
      `done: ${opts.specs[index].name}${opts.passes > 1 ? ` (pass ${pass + 1}/${opts.passes})` : ""}\n`,
    );
  }
}
const results = passes.map(combine);
await fs.rm(scratch, { recursive: true, force: true });

if (opts.json)
  await fs.writeFile(
    opts.json,
    JSON.stringify(
      {
        repo,
        rounds: opts.rounds,
        passes: opts.passes,
        platform: `${process.platform} ${process.arch}`,
        results,
      },
      null,
      1,
    ),
  );

const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "n/a");
const f0 = (x) => (Number.isFinite(x) ? x.toFixed(0) : "n/a");
const rows = [
  ["Start + handshake (ms)", (r) => f1(r.startMs)],
  ...scenarios.map(([label]) => [`${label} (ms)`, (r) => f1(r.scenarios[label].medianMs)]),
  [`All ${results[0].calls} calls, wall time (s)`, (r) => (r.callsWallMs / 1000).toFixed(2)],
  [
    "CPU time, user + system, incl. child processes (s)",
    (r) => ((r.cpuUserMs + r.cpuSysMs) / 1000).toFixed(2),
  ],
  ["CPU time per call (ms)", (r) => f1((r.cpuUserMs + r.cpuSysMs) / r.calls)],
  ["CPU time of a start + handshake (ms)", (r) => f0(r.startCpuMs)],
  ["Memory after a start + handshake, peak (MB)", (r) => f0(r.startPeakRssMb)],
  ["Memory idle after the handshake (MB)", (r) => f0(r.idleRssMb)],
  ["Memory idle after all calls (MB)", (r) => f0(r.idleAfterRssMb)],
  ["Memory peak during the calls (MB)", (r) => f0(r.peakRssMb)],
];
if (opts.markdown) {
  console.log(`| Measure | ${results.map((r) => r.name).join(" | ")} |`);
  console.log(`| :--- | ${results.map(() => "---:").join(" | ")} |`);
  for (const [label, get] of rows) console.log(`| ${label} | ${results.map(get).join(" | ")} |`);
} else {
  const width = Math.max(...rows.map(([label]) => label.length)) + 2;
  console.log("".padEnd(width) + results.map((r) => r.name.padStart(22)).join(""));
  for (const [label, get] of rows)
    console.log(label.padEnd(width) + results.map((r) => get(r).padStart(22)).join(""));
}
