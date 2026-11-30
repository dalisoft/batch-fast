import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { analyzeTranscriptSessions, parseTranscriptJsonl } from "../src/benchmark-core.js";

const ROOT = process.cwd();
const sim: any = await import(
  pathToFileURL(path.join(ROOT, "scripts", "lib", "session-sim.mjs")).href
);

/** A small repository: eight source files that define names used by their neighbours. */
function fixtureFiles(): Array<{ path: string; content: string }> {
  const files = [];
  for (let f = 0; f < 8; f++) {
    const lines = [`// module ${f} of the secretproject fixture`];
    for (let i = 0; i < 4; i++) {
      lines.push(`export function computeValue${f}x${i}(input: number): number {`);
      for (let j = 0; j < 30; j++)
        lines.push(
          `  const local${f}x${i}x${j} = input + ${f * 1000 + i * 100 + j}; // step ${j} of unit ${f}.${i}`,
        );
      lines.push(`  return computeValue${(f + 1) % 8}x${i}(input) + 1;`, "}", "");
    }
    files.push({ path: `${f < 4 ? "src" : "lib"}/module${f}.ts`, content: lines.join("\n") });
  }
  files.push({ path: "README.md", content: "# secretproject\n" });
  return files;
}

describe("session simulation", () => {
  const files = fixtureFiles();
  const workload = sim.planWorkload(files);

  it("plans the same tasks for the same files", () => {
    assert.deepEqual(sim.planWorkload(fixtureFiles()), workload);
    assert.equal(workload.tasks.length, 3);
    for (const task of workload.tasks) {
      assert.equal(
        task.actions,
        task.steps.reduce((n: number, s: { actions: unknown[] }) => n + s.actions.length, 0),
      );
    }
  });

  it("gives every arm the same actions", () => {
    for (const agent of sim.AGENTS) {
      for (const task of workload.tasks) {
        const count = (turns: Array<Array<{ actions: number }>>) =>
          turns.flat().reduce((n, call) => n + call.actions, 0);
        const baseline = sim.baselineTurns(task, agent, 2);
        const batched = sim.batchedTurns(task, agent, "batch-fast");
        assert.equal(count(baseline), task.actions);
        assert.equal(count(batched), task.actions);
        assert.ok(baseline.every((turn: unknown[]) => turn.length >= 1 && turn.length <= 2));
        assert.equal(batched.length, task.steps.length);
        assert.ok(baseline.length > batched.length);
      }
    }
  });

  it("puts a baseline edit before the command that checks it", () => {
    const agent = sim.AGENTS[0];
    const calls = sim.baselineTurns(workload.tasks[0], agent, 3).flat();
    const lastEdit = calls
      .map((c: { action: { kind: string } }) => c.action.kind)
      .lastIndexOf("edit");
    const firstCheck = calls.findIndex(
      (c: { action: { kind: string } }) => c.action.kind === "check",
    );
    assert.ok(lastEdit >= 0 && firstCheck > lastEdit);
  });

  it("removes names, paths and text but keeps sizes and what the analyzer reads", () => {
    const deid = sim.createDeidentifier();
    const raw = "export const secretToken = 42; // 密钥 in /Users/someone/secretproject\n";
    const masked = deid.text(raw);
    assert.equal(Buffer.byteLength(masked), Buffer.byteLength(raw));
    assert.doesNotMatch(masked, /secret|someone|Users|42|密钥/);
    assert.equal(masked.endsWith("\n"), true);

    assert.equal(deid.path("src/tools/secret.ts"), deid.path("src/tools/secret.ts"));
    assert.doesNotMatch(
      deid.path("/Users/someone/secretproject/src/secret.ts:10-20"),
      /secret|someone|Users/,
    );
    assert.match(deid.path("src/secret.ts:10-20"), /\.ts:10-20$/);

    assert.equal(
      deid.text("[batch-fast startup snapshot] Workspace: /Users/someone"),
      "[batch-fast startup snapshot] Xxxxxxxxx: /Xxxxx/xxxxxxx",
    );
    assert.match(
      deid.text("... [truncated: 12 more lines]"),
      /^\.\.\. \[truncated: 00 xxxx xxxxx\]$/,
    );

    const args = deid.value({
      cwd: "/Users/someone/secretproject",
      queries: [{ type: "regex", pattern: "secretToken\\(", path: "src" }],
      edits: [
        {
          path: "src/secret.ts",
          hunks: [{ target: "secretToken", replacement: "publicToken", startLine: 7 }],
        },
      ],
      verify: "bun test secretproject",
      dryRun: false,
    });
    assert.doesNotMatch(JSON.stringify(args), /secret|someone|public/i);
    assert.equal(args.queries[0].type, "regex");
    assert.equal(args.edits[0].hunks[0].startLine, 7);
    assert.equal(args.dryRun, false);
    assert.match(args.verify, /^bun xxxx xxxxxxxxxxxxx$/);
  });

  it("builds transcripts the analyzer reads, with nothing of the project in them", async () => {
    const agent = sim.AGENTS.find((a: { id: string }) => a.id === "antigravity");
    const task = workload.tasks[0];
    const execute = async (call: { name: string }) => ({
      text: `result of ${call.name} in /Users/someone/secretproject\nVerify [PASS 12ms] secretproject`,
      ms: 5,
    });
    const play = (turns: unknown) =>
      sim.playSession({
        agent,
        turns,
        execute,
        overheadBytes: 3420,
        snapshot: "[batch-fast startup snapshot] secretproject",
        prompt: "fix secretproject",
        options: sim.DEFAULTS,
      });
    const baseline = await play(sim.baselineTurns(task, agent, 2));
    const batched = await play(sim.batchedTurns(task, agent, "batch-fast"));

    for (const session of [baseline, batched]) {
      const jsonl = session.builder.toJsonl();
      assert.doesNotMatch(jsonl, /secretproject|someone|computeValue/);
      assert.match(jsonl, /"created_at":"2000-01-01T/);
      const analyzed = analyzeTranscriptSessions([parseTranscriptJsonl(jsonl)]);
      assert.equal(analyzed.sessions, 1);
      assert.equal(analyzed.llmTurns, session.totals.llmTurns);
      assert.equal(analyzed.totalToolCalls, session.totals.toolCalls);
    }
    assert.equal(baseline.totals.actions, task.actions);
    assert.equal(batched.totals.actions, task.actions);
    // One closing turn without tools in both; a server call per step in the batched session
    assert.equal(batched.totals.llmTurns, task.steps.length + 1);
    assert.equal(
      analyzeTranscriptSessions([parseTranscriptJsonl(batched.builder.toJsonl())]).totalLogicalOps,
      task.actions,
    );
    // Antigravity checks every server call, and of the built-in calls the edits and commands
    assert.equal(batched.totals.remoteChecks, task.steps.length);
    assert.equal(baseline.totals.remoteChecks, 4);

    // First turn: nothing cached. Later turns: what was sent before is a cache read.
    const first = parseTranscriptJsonl(batched.builder.toJsonl()).find(
      (s) => s.type === "PLANNER_RESPONSE",
    );
    assert.equal(first?.cache_read_tokens, 0);
    assert.ok(batched.totals.cacheReadTokens > 0);
    assert.equal(
      batched.totals.uncachedTokens + batched.totals.cacheReadTokens,
      batched.totals.contextTokens,
    );
  });

  it("formats one table per agent with the change against the baseline", () => {
    const totals = {
      actions: 10,
      llmTurns: 6,
      toolCalls: 10,
      remoteChecks: 4,
      uncachedTokens: 20000,
      cacheReadTokens: 80000,
      outputTokens: 1000,
      contextTokens: 100000,
      toolReturnBytes: 51200,
      toolMs: 30,
    };
    const half = { ...totals, llmTurns: 3, uncachedTokens: 10000, remoteChecks: 3 };
    const arms = [
      { name: "Baseline", metrics: sim.metricsOf(totals) },
      { name: "batch-fast", metrics: sim.metricsOf(half) },
    ];
    assert.equal(arms[0]?.metrics.turnsPer10, 6);
    assert.equal(arms[0]?.metrics.quotaPerAction, (20000 + 8000 + 5000) / 10);
    assert.equal(arms[0]?.metrics.toolReturnKbPerAction, 5);
    const antigravity = sim.formatAgentTable({ label: "Antigravity", remoteChecks: true }, arms);
    assert.match(
      antigravity,
      /\| \*\*LLM turns \/ 10 actions\*\* \| 6\.00 \| \*\*3\.00\*\* \| -50\.0% \|/,
    );
    assert.match(antigravity, /Upstream requests/);
    const other = sim.formatAgentTable({ label: "Pi", remoteChecks: false }, arms);
    assert.doesNotMatch(other, /Upstream requests/);
    assert.equal(sim.ratioOf(arms[1]?.metrics, arms[0]?.metrics).turnsPer10, 0.5);
  });
});
