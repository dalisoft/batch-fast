import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import { detectHostIdentity } from "../src/utils/host-compat.js";

const REPO_ROOT = process.cwd();
const PI_EXTENSION_DIST = path.join(REPO_ROOT, "dist", "pi-extension.mjs");
const OPENCODE_PLUGIN_DIST = path.join(REPO_ROOT, "dist", "opencode-plugin.mjs");
const SESSION_START_DIST = path.join(REPO_ROOT, "dist", "session-start.mjs");

function runHook(
  args: string[],
  stdinText: string,
  extraEnv: Record<string, string | undefined> = {},
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { ...process.env, AGY_FAST_AUTO_UPDATE: "off" };
    for (const [k, v] of Object.entries(extraEnv)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    const child = spawn(process.execPath, [SESSION_START_DIST, ...args], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(stdinText);
  });
}

describe("multi-host ports", () => {
  it("recognizes pi and chatgpt clients as explicit third-party hosts", () => {
    for (const name of ["pi", "pi-coding-agent", "chatgpt", "chatgpt-desktop"]) {
      const id = detectHostIdentity({
        clientInfo: { name, version: "1.0.0" },
        env: { ANTIGRAVITY_LS_VERSION: "cli-1.5.13" },
      });
      assert.equal(id.surface, "unknown", `Expected third-party isolation for ${name}`);
      assert.equal(id.version, null);
    }
  });

  it("supports claude, codex, and text output formats in session-start hook", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "agy-fast-port-hook-"));
    try {
      await fs.writeFile(
        path.join(tmpDir, "package.json"),
        JSON.stringify({ name: "port-demo", scripts: { test: "node --test" } }),
        "utf8",
      );

      // Claude format with CLAUDE_PROJECT_DIR fallback and empty stdin
      const claudeRes = await runHook(["--format", "claude"], "", {
        CLAUDE_PROJECT_DIR: tmpDir,
      });
      assert.equal(claudeRes.code, 0);
      assert.equal(claudeRes.stderr, "");
      const claudeJson = JSON.parse(claudeRes.stdout);
      assert.equal(claudeJson.hookSpecificOutput.hookEventName, "SessionStart");
      assert.match(claudeJson.hookSpecificOutput.additionalContext, /port-demo/);
      assert.doesNotMatch(claudeJson.hookSpecificOutput.additionalContext, /\[agy-fast compat\]/);

      // Codex format
      const codexRes = await runHook(
        ["--format=codex"],
        JSON.stringify({ cwd: tmpDir }),
      );
      assert.equal(codexRes.code, 0);
      const codexJson = JSON.parse(codexRes.stdout);
      assert.equal(codexJson.hookSpecificOutput.hookEventName, "SessionStart");
      assert.match(codexJson.hookSpecificOutput.additionalContext, /port-demo/);

      // Plain text format
      const textRes = await runHook(
        ["--format", "text"],
        JSON.stringify({ cwd: tmpDir }),
      );
      assert.equal(textRes.code, 0);
      assert.match(textRes.stdout, /port-demo/);
      assert.doesNotMatch(textRes.stdout, /^\{/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("registers and executes all 5 tools and before_agent_start in Pi extension", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "agy-fast-pi-ext-"));
    try {
      await fs.writeFile(
        path.join(tmpDir, "sample.ts"),
        "export function greet(name: string) {\n  return `hi ${name}`;\n}\n",
        "utf8",
      );

      const mod = await import(pathToFileURL(PI_EXTENSION_DIST).href);
      const registerFn = mod.default;
      assert.equal(typeof registerFn, "function");

      const tools = new Map<string, any>();
      const handlers = new Map<string, Function>();
      registerFn({
        registerTool(def: any) {
          tools.set(def.name, def);
        },
        on(event: string, handler: Function) {
          handlers.set(event, handler);
        },
      });

      assert.deepEqual([...tools.keys()].sort(), [
        "apply_edits",
        "batch_search",
        "quick_outline",
        "read_slices",
        "run_checks",
      ]);

      // Execute batch_search via Pi tool wrapper
      const searchRes = await tools.get("batch_search").execute(
        "call-1",
        { queries: [{ type: "text", pattern: "greet" }] },
        undefined,
        undefined,
        { cwd: tmpDir },
      );
      assert.equal(searchRes.details.isError, false);
      assert.match(searchRes.content[0].text, /sample\.ts/);

      // Execute quick_outline
      const outlineRes = await tools.get("quick_outline").execute(
        "call-2",
        { paths: ["sample.ts"] },
        undefined,
        undefined,
        { cwd: tmpDir },
      );
      assert.equal(outlineRes.details.isError, false);
      assert.match(outlineRes.content[0].text, /greet/);

      // Execute apply_edits
      const editRes = await tools.get("apply_edits").execute(
        "call-3",
        {
          edits: [
            {
              path: "sample.ts",
              hunks: [{ target: "hi ${name}", replacement: "hello ${name}" }],
            },
          ],
        },
        undefined,
        undefined,
        { cwd: tmpDir },
      );
      assert.equal(editRes.details.isError, false);
      const updated = await fs.readFile(path.join(tmpDir, "sample.ts"), "utf8");
      assert.match(updated, /hello \$\{name\}/);

      // before_agent_start injects rules + snapshot
      const beforeHandler = handlers.get("before_agent_start");
      assert.ok(beforeHandler);
      const eventObj = { systemPromptOptions: { appendSystemPrompt: "base" } };
      await beforeHandler(eventObj, { cwd: tmpDir });
      assert.match(eventObj.systemPromptOptions.appendSystemPrompt, /batch-fast Routing \(Pi\)/);
      assert.match(eventObj.systemPromptOptions.appendSystemPrompt, /sample\.ts/);

      // session_shutdown clears cache without throwing
      const shutdownHandler = handlers.get("session_shutdown");
      assert.ok(shutdownHandler);
      await shutdownHandler();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("injects OpenCode V2 routing rules and workspace snapshot via experimental.chat.system.transform", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "agy-fast-oc-plugin-"));
    try {
      await fs.writeFile(
        path.join(tmpDir, "package.json"),
        JSON.stringify({ name: "oc-demo" }),
        "utf8",
      );
      const mod = await import(pathToFileURL(OPENCODE_PLUGIN_DIST).href);
      const hooks = await mod.AgyFastPlugin({ directory: tmpDir });
      const transform = hooks["experimental.chat.system.transform"];
      assert.equal(typeof transform, "function");

      const output = { system: ["existing-prompt"] };
      await transform({ sessionID: "s1" }, output);
      assert.equal(output.system.length, 2);
      assert.match(output.system[1]!, /batch-fast Routing \(OpenCode\)/);
      assert.match(output.system[1]!, /oc-demo/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("ships valid Claude Code plugin manifest, .mcp.json, hooks/hooks.json, and SKILL.md", async () => {
    const claudePluginDir = path.join(REPO_ROOT, "ports", "claude-code");
    const pluginJson = JSON.parse(
      await fs.readFile(path.join(claudePluginDir, ".claude-plugin", "plugin.json"), "utf8"),
    );
    assert.equal(pluginJson.name, "batch-fast");

    const mcpJson = JSON.parse(
      await fs.readFile(path.join(claudePluginDir, ".mcp.json"), "utf8"),
    );
    assert.deepEqual(mcpJson.mcpServers["agy-fast"].args, [
      "${CLAUDE_PLUGIN_ROOT}/../../dist/mcp-server.mjs",
    ]);

    const hooksJson = JSON.parse(
      await fs.readFile(path.join(claudePluginDir, "hooks", "hooks.json"), "utf8"),
    );
    assert.match(
      hooksJson.hooks.SessionStart[0].hooks[0].command,
      /session-start\.mjs.*--format claude/,
    );

    const skillMd = await fs.readFile(
      path.join(claudePluginDir, "skills", "batch-fast", "SKILL.md"),
      "utf8",
    );
    assert.match(skillMd, /^---\nname: batch-fast\n/);
  });
});
