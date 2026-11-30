#!/usr/bin/env bun
// Simulated coding sessions: the same scripted tasks played three ways for every agent, to show
// approximately what batching changes in the numbers of the README's Real-World Benchmarks.
//
//   A  baseline   every action is one built-in tool call (read, search, edit, shell)
//   B, C, ...     one call to a batching server per step (agy-fast 0.3.3, batch-fast, ...)
//
// No model is involved. A fixed script decides the calls; the tool calls are really run (the
// servers over MCP stdio, the built-in tools by reading files and running ripgrep and the check
// commands), so result sizes and tool run times are measured. Tokens are estimated from bytes.
// Each session is written as a transcript.jsonl in the format `batch-fast benchmark` reads, with
// project names, paths and text replaced while the transcript is built.
//
//   bun scripts/bench-sessions.mjs [--repo <dir>] [--out <dir>] [--agents <id,...>] [--rounds <n>]
//       [--baseline-parallel <n>] [--base-tokens <n>] [--think-tokens <n>] [--json <file>]
//       [--markdown] <name>::<plugin dir>::<runtime>[::<arg>...] ...
//
//   bun scripts/bench-sessions.mjs --markdown \
//       "agy-fast 0.3.3::/path/to/agy-fast::node" "batch-fast::.::bun"
//
// <plugin dir> holds dist/mcp-server.mjs, dist/session-start.mjs and rules/AGENTS.md. The first
// word of <name> is the server name in tool names (mcp_agy-fast_fast_batch_search).
import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  AGENTS,
  addTotals,
  baselineTurns,
  batchedTurns,
  DEFAULTS,
  formatAgentTable,
  metricsOf,
  planWorkload,
  playSession,
  ratioOf,
  TranscriptBuilder,
  utf8Bytes,
} from "./lib/session-sim.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const USAGE =
  "Usage: bench-sessions.mjs [--repo <dir>] [--out <dir>] [--agents <id,...>] [--rounds <n>] [--baseline-parallel <n>] [--base-tokens <n>] [--think-tokens <n>] [--json <file>] [--markdown] <name>::<plugin dir>::<runtime>[::<arg>...] ...";

function parseArgs(argv) {
  const opts = {
    repo: rootDir,
    out: "",
    agents: AGENTS.map((a) => a.id),
    rounds: 3,
    json: "",
    markdown: false,
    servers: [],
    model: { ...DEFAULTS },
  };
  const positive = (raw, fallback) =>
    Number.isFinite(Number(raw)) && Number(raw) > 0 ? Math.floor(Number(raw)) : fallback;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--repo") opts.repo = path.resolve(argv[++i]);
    else if (arg === "--out") opts.out = path.resolve(argv[++i]);
    else if (arg === "--agents")
      opts.agents = argv[++i]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    else if (arg === "--rounds") opts.rounds = positive(argv[++i], 3);
    else if (arg === "--baseline-parallel")
      opts.model.baselineParallel = positive(argv[++i], DEFAULTS.baselineParallel);
    else if (arg === "--base-tokens")
      opts.model.baseTokens = positive(argv[++i], DEFAULTS.baseTokens);
    else if (arg === "--think-tokens")
      opts.model.thinkTokens = positive(argv[++i], DEFAULTS.thinkTokens);
    else if (arg === "--json") opts.json = argv[++i];
    else if (arg === "--markdown") opts.markdown = true;
    else if (arg.includes("::")) {
      const [name, dir, ...runtime] = arg.split("::");
      if (!name || !dir || runtime.length === 0) fail(USAGE);
      opts.servers.push({
        name,
        serverName: name.split(/\s+/)[0],
        dir: path.resolve(dir),
        runtime,
      });
    } else fail(`Unknown argument ${JSON.stringify(arg)}\n${USAGE}`);
  }
  const unknown = opts.agents.filter((id) => !AGENTS.some((a) => a.id === id));
  if (unknown.length > 0)
    fail(`Unknown agent ${unknown.join(", ")} (known: ${AGENTS.map((a) => a.id).join(", ")})`);
  return opts;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!process.versions.bun) fail("Run this script with Bun (bun scripts/bench-sessions.mjs ...).");
const opts = parseArgs(process.argv.slice(2));
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Server environment: no update checks, no switches from the caller's shell, JIT off as the
// launchers start Bun
const serverEnv = { ...process.env };
for (const key of Object.keys(serverEnv))
  if (/^(?:BATCH|AGY)_FAST_/.test(key)) delete serverEnv[key];
Object.assign(serverEnv, {
  BATCH_FAST_AUTO_UPDATE: "off",
  AGY_FAST_AUTO_UPDATE: "off",
  BUN_JSC_useJIT: "false",
});

// --- Repository files and scratch copies -------------------------------------------------------

const MAX_FILE_BYTES = 200 * 1024;

async function listRepoFiles(repo) {
  const git = spawnSync("git", ["-C", repo, "ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  let rels;
  if (git.status === 0 && git.stdout) rels = git.stdout.split("\0").filter(Boolean);
  else {
    rels = [];
    const walk = async (dir) => {
      for (const entry of await fs.readdir(path.join(repo, dir), { withFileTypes: true })) {
        if (entry.name === ".git" || entry.name === "node_modules") continue;
        const rel = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await walk(rel);
        else if (entry.isFile()) rels.push(rel);
      }
    };
    await walk("");
  }
  const files = [];
  for (const rel of rels.sort()) {
    // Bundles, lockfiles and images are left out: no task works on them
    if (/(?:^|\/)(?:dist|node_modules)\//.test(rel)) continue;
    const abs = path.join(repo, rel);
    const stat = await fs.lstat(abs).catch(() => null);
    if (!stat?.isFile() || stat.size > MAX_FILE_BYTES) continue;
    const buf = await fs.readFile(abs);
    if (buf.includes(0)) continue;
    files.push({ path: rel, content: buf.toString("utf8") });
  }
  return files;
}

async function makeScratch(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bf-sessions-"));
  for (const file of files) {
    const abs = path.join(dir, file.path);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, file.content);
  }
  return dir;
}

// --- Tool execution ----------------------------------------------------------------------------

function run(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (res.error) throw res.error;
  return { out: `${res.stdout ?? ""}${res.stderr ?? ""}`, status: res.status ?? 1 };
}
const capLines = (text, cap) => {
  const lines = text.split("\n");
  return lines.length > cap ? `${lines.slice(0, cap).join("\n")}\n` : text;
};

/** Built-in tools of an agent, emulated: the same work on the scratch copy, the agent's read format. */
function builtinExecutor(agent, scratch, model) {
  return async (call) => {
    const action = call.action;
    const started = performance.now();
    let text;
    if (action.kind === "search") {
      const args = [
        "-n",
        "--no-heading",
        "--color",
        "never",
        ...(action.type === "regex" ? [] : ["-F"]),
        "-e",
        action.pattern,
        action.path,
      ];
      text = capLines(run("rg", args, scratch).out, model.searchCapLines);
    } else if (action.kind === "glob") {
      text = capLines(
        run("rg", ["--files", "--sort", "path", "-g", action.pattern], scratch).out,
        model.searchCapLines,
      );
    } else if (action.kind === "outline" || action.kind === "read") {
      const lines = (await fs.readFile(path.join(scratch, action.path), "utf8")).split("\n");
      const start = action.kind === "read" ? action.start : 1;
      const end = Math.min(
        action.kind === "read" ? action.end : lines.length,
        start + model.readCapLines - 1,
      );
      text = lines
        .slice(start - 1, end)
        .map((line, i) => `${agent.linePrefix(start + i)}${line}`)
        .join("\n");
      if (utf8Bytes(text) > model.readCapBytes)
        text = Buffer.from(text).subarray(0, model.readCapBytes).toString("utf8");
    } else if (action.kind === "edit") {
      const abs = path.join(scratch, action.path);
      const before = await fs.readFile(abs, "utf8");
      if (!before.includes(action.target))
        throw new Error(`edit target not found in ${action.path}`);
      await fs.writeFile(
        abs,
        before.replace(action.target, () => action.replacement),
      );
      text = `Updated ${action.path}`;
    } else {
      const res = run("sh", ["-c", action.command], scratch);
      text = `${res.out}Exit code: ${res.status}`;
    }
    return { text, ms: performance.now() - started };
  };
}

class McpClient {
  constructor(cmd, cwd) {
    this.proc = Bun.spawn({
      cmd,
      cwd,
      env: serverEnv,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "ignore",
    });
    this.waiters = new Map();
    this.id = 0;
    this.reader = this.read();
  }
  async read() {
    const decoder = new TextDecoder();
    let buf = "";
    for await (const part of this.proc.stdout) {
      buf += decoder.decode(part, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        this.waiters.get(msg.id)?.(msg);
        this.waiters.delete(msg.id);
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
  async close() {
    this.proc.stdin.end();
    await this.proc.exited;
    await this.reader;
  }
}

async function openServer(server, agent, scratch) {
  const client = new McpClient(
    [...server.runtime, path.join(server.dir, "dist", "mcp-server.mjs")],
    scratch,
  );
  const init = await client.request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: agent.client, version: "1" },
  });
  const list = await client.request("tools/list", {});
  if (init.error || list.error) throw new Error(`${server.name}: handshake failed`);
  return {
    client,
    instructions: init.result.instructions ?? "",
    toolsJson: JSON.stringify(list.result.tools),
  };
}

/** Longest string in a hook's output: the snapshot text, whatever JSON the host format wraps it in. */
function longestString(value) {
  if (typeof value === "string") return value;
  if (value === null || typeof value !== "object") return "";
  return Object.values(value)
    .map(longestString)
    .reduce((a, b) => (b.length > a.length ? b : a), "");
}

function snapshotOf(server, scratch) {
  const script = path.join(server.dir, "dist", "session-start.mjs");
  const res = spawnSync(server.runtime[0], [...server.runtime.slice(1), script, "--format=text"], {
    cwd: scratch,
    env: serverEnv,
    input: JSON.stringify({ cwd: scratch }),
    encoding: "utf8",
  });
  const out = (res.stdout ?? "").trim();
  if (!out) return "";
  try {
    return longestString(JSON.parse(out));
  } catch {
    return out;
  }
}

// --- Sessions ----------------------------------------------------------------------------------

const files = await listRepoFiles(opts.repo);
const workload = planWorkload(files);
const agents = AGENTS.filter((a) => opts.agents.includes(a.id));
const outDir = opts.out || (await fs.mkdtemp(path.join(os.tmpdir(), "bf-sessions-out-")));
const analyzer = await import("../src/benchmark-core.ts");
const prompt = (task) =>
  `Simulated task ${task.id}: ${task.actions} scripted actions in ${task.steps.length} steps.`;
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-|-$/g, "");

/** Guidance the model gets for a server: the plugin's rules file in Antigravity, MCP instructions elsewhere. */
async function guidanceOf(server, agent, instructions) {
  if (agent.id !== "antigravity" && instructions) return instructions;
  return fs.readFile(path.join(server.dir, "rules", "AGENTS.md"), "utf8").catch(() => instructions);
}

async function playOnce(agent, arm, task, round) {
  const scratch = await makeScratch(files);
  let client;
  try {
    let turns;
    let execute;
    let overheadBytes = 0;
    let snapshot = "";
    if (arm.server) {
      const opened = await openServer(arm.server, agent, scratch);
      client = opened.client;
      overheadBytes =
        utf8Bytes(opened.toolsJson) +
        utf8Bytes(await guidanceOf(arm.server, agent, opened.instructions));
      // agy-fast has a start hook for Antigravity only; batch-fast has one for every agent here
      if (opened.instructions || agent.id === "antigravity")
        snapshot = snapshotOf(arm.server, scratch);
      turns = batchedTurns(task, agent, arm.server.serverName);
      execute = async (call) => {
        const started = performance.now();
        const res = await client.request("tools/call", {
          name: call.tool,
          arguments: { cwd: scratch, ...call.args },
        });
        const ms = performance.now() - started;
        if (res.error || res.result?.isError)
          throw new Error(`${arm.name} ${call.tool} failed: ${JSON.stringify(res).slice(0, 400)}`);
        return { text: res.result.content.map((c) => c.text ?? "").join(""), ms };
      };
    } else {
      turns = baselineTurns(task, agent, opts.model.baselineParallel);
      execute = builtinExecutor(agent, scratch, opts.model);
    }
    const { builder, totals } = await playSession({
      agent,
      turns,
      execute,
      overheadBytes,
      snapshot,
      prompt: prompt(task),
      options: opts.model,
      builder: new TranscriptBuilder(),
    });
    if (totals.actions !== task.actions)
      throw new Error(
        `${arm.name}/${task.id}: played ${totals.actions} of ${task.actions} actions`,
      );
    const jsonl = builder.toJsonl();
    // Nothing of the scratch copy's location may be left in what is written
    if (jsonl.includes(scratch) || jsonl.includes(os.homedir()))
      throw new Error("a path survived de-identification");
    if (round === 0) {
      const dir = path.join(outDir, agent.id, slug(arm.name), task.id);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, "transcript.jsonl"), jsonl);
    }
    return { totals, steps: analyzer.parseTranscriptJsonl(jsonl) };
  } finally {
    await client?.close();
    await fs.rm(scratch, { recursive: true, force: true });
  }
}

const arms = [
  { name: "Baseline" },
  ...opts.servers.map((server) => ({ name: server.name, server })),
];
const results = [];
for (const agent of agents) {
  const row = { agent: agent.id, label: agent.label, arms: [] };
  for (const arm of arms) {
    let totals = null;
    const sessions = [];
    for (const task of workload.tasks) {
      const rounds = [];
      for (let round = 0; round < opts.rounds; round++)
        rounds.push(await playOnce(agent, arm, task, round));
      // Only the tool run time differs between rounds: take its median
      const taskTotals = {
        ...rounds[0].totals,
        toolMs: median(rounds.map((r) => r.totals.toolMs)),
      };
      totals = totals ? addTotals(totals, taskTotals) : taskTotals;
      sessions.push(rounds[0].steps);
    }
    // Cross-check with the analyzer that reads real transcripts: it must see the same turns
    const analyzed = analyzer.analyzeTranscriptSessions(sessions);
    if (analyzed.llmTurns !== totals.llmTurns)
      throw new Error(
        `${agent.id}/${arm.name}: analyzer counted ${analyzed.llmTurns} turns, simulation ${totals.llmTurns}`,
      );
    row.arms.push({
      name: arm.name,
      totals,
      metrics: metricsOf(totals, opts.model.quotaWeights),
      analyzer: {
        sessions: analyzed.sessions,
        llmTurns: analyzed.llmTurns,
        toolCalls: analyzed.totalToolCalls,
        logicalOps: analyzed.totalLogicalOps,
        cacheHitRate: analyzed.avgCacheHitRate,
      },
    });
  }
  // Every later server against the first one (batch-fast against agy-fast): the factor that
  // carries numbers measured with the first server over to the later one
  const firstServer = row.arms[1];
  for (const arm of row.arms.slice(2))
    arm.ratioToFirstServer = {
      reference: firstServer.name,
      ...ratioOf(arm.metrics, firstServer.metrics),
    };
  results.push(row);
}

const actions = workload.tasks.reduce((sum, t) => sum + t.actions, 0);
const summary = {
  repo: { files: files.length, bytes: files.reduce((sum, f) => sum + utf8Bytes(f.content), 0) },
  tasks: workload.tasks.map((t) => ({ id: t.id, steps: t.steps.length, actions: t.actions })),
  actions,
  rounds: opts.rounds,
  model: opts.model,
  transcripts: outDir,
  results,
};
if (opts.json) await fs.writeFile(opts.json, `${JSON.stringify(summary, null, 2)}\n`);

for (const row of results) {
  const agent = AGENTS.find((a) => a.id === row.agent);
  console.log(`\n#### ${row.label}\n`);
  if (opts.markdown) console.log(formatAgentTable(agent, row.arms));
  else {
    for (const arm of row.arms.filter((a) => a.ratioToFirstServer)) {
      const r = arm.ratioToFirstServer;
      console.log(
        `${arm.name} / ${r.reference}: turns ${r.turnsPer10.toFixed(3)}  requests ${r.requestsPer10.toFixed(3)}  cache hit ${(r.cacheHitRate * 100).toFixed(2)} pp  uncached ${r.uncachedPerAction.toFixed(3)}  quota ${r.quotaPerAction.toFixed(3)}  tool return ${r.toolReturnKbPerAction.toFixed(3)}  full context ${r.fullContextKbPerAction.toFixed(3)}  tool time ${r.toolMsPerAction.toFixed(2)}`,
      );
    }
    for (const arm of row.arms) {
      const m = arm.metrics;
      console.log(
        `${arm.name.padEnd(16)} turns/10 ${m.turnsPer10.toFixed(2)}  uncached/action ${Math.round(m.uncachedPerAction)} tok  quota/action ${Math.round(m.quotaPerAction)} eq  tool return ${m.toolReturnKbPerAction.toFixed(2)} KB  tool time ${m.toolMsPerAction.toFixed(1)} ms`,
      );
    }
  }
}
console.error(
  `\n${workload.tasks.length} tasks, ${actions} actions, ${files.length} files; transcripts in ${outDir}`,
);
