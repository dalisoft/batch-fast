import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import {
  detectPortedHost,
  HOST_PROFILES,
  PORTED_HOSTS,
  parseHostKind,
  renderHostGuidelineEntries,
  renderHostInstructions,
  renderHostRulesMarkdown,
  renderHostSummary,
  resolveHostKind,
} from "../src/utils/host-profiles.js";

const ROOT = process.cwd();
const MCP_SERVER_SCRIPT = path.join(ROOT, "dist", "mcp-server.mjs");
const INSTALL_SCRIPT = path.join(ROOT, "scripts", "install.mjs");
// Every launcher starts Bun with these, so a workspace .env / bunfig.toml is never loaded
const BUN_ISOLATION_ARGS = ["--no-env-file", `--config=${path.join(ROOT, "bunfig.toml")}`];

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

function runProcess(
  command: string,
  args: string[],
  options: { input?: string; env?: NodeJS.ProcessEnv; cwd?: string; shell?: boolean } = {},
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: options.env ?? cleanEnv(),
      cwd: options.cwd,
      shell: options.shell ?? false,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`timed out: ${command} ${args.join(" ")}`));
    }, 15_000);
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

async function initializeAs(
  clientName: string | undefined,
  extraEnv: Record<string, string | undefined> = {},
  extraArgs: string[] = [],
): Promise<{ instructions?: string; serverInfo: { name: string } }> {
  const request = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      ...(clientName ? { clientInfo: { name: clientName, version: "9.9.9" } } : {}),
    },
  };
  const res = await runProcess(process.execPath, [MCP_SERVER_SCRIPT, ...extraArgs], {
    input: `${JSON.stringify(request)}\n`,
    env: cleanEnv(extraEnv),
  });
  assert.equal(res.code, 0, res.stderr);
  const first = res.stdout.split("\n").find((line) => line.trim());
  assert.ok(first, "initialize produced no response");
  return JSON.parse(first).result;
}

function importHostModule(file: string): Promise<Record<string, any>> {
  // Loaded by path at runtime so the modules keep resolving ../dist from their real location
  return import(pathToFileURL(path.join(ROOT, "hosts", file)).href);
}

describe("host profiles", () => {
  it("maps MCP client names to ported hosts without matching look-alikes", () => {
    const cases: Array<[string, string | null]> = [
      ["claude-code", "claude-code"],
      ["Claude Code", "claude-code"],
      ["local-agent-mode-batch-fast", "claude-desktop"],
      ["claude-desktop", "claude-desktop"],
      ["claude-ai", "claude-chat"],
      ["codex-mcp-client", "codex"],
      ["chatgpt-desktop", "codex"],
      ["opencode", "opencode"],
      ["pi", "pi"],
      ["pi-coding-agent", "pi"],
      ["pilot", null],
      ["pipeline-runner", null],
      ["cursor", null],
      ["antigravity-cli", null],
      ["", null],
    ];
    for (const [name, expected] of cases) {
      assert.equal(detectPortedHost({ name }), expected, name);
    }
    assert.equal(detectPortedHost(undefined), null);
    assert.equal(detectPortedHost({ name: 42 }), null);

    assert.equal(parseHostKind("ChatGPT Desktop"), "codex");
    assert.equal(parseHostKind("claude_code"), "claude-code");
    assert.equal(parseHostKind("opencode-v2"), "opencode");
    assert.equal(parseHostKind("cli@1.5.3"), null);
    assert.equal(parseHostKind(undefined), null);
  });

  it("prefers an explicit override, then the client name, then Antigravity signals", () => {
    assert.equal(
      resolveHostKind({ clientInfo: { name: "claude-code" }, hostOverride: "codex" }),
      "codex",
    );
    // A third-party client launched from an Antigravity shell is still that client
    assert.equal(
      resolveHostKind({ clientInfo: { name: "claude-code" }, antigravityDetected: true }),
      "claude-code",
    );
    assert.equal(
      resolveHostKind({ clientInfo: { name: "mystery" }, antigravityDetected: true }),
      "antigravity",
    );
    assert.equal(resolveHostKind({ clientInfo: { name: "mystery" } }), "generic");
    // Antigravity surface overrides are not host kinds and fall through to detection
    assert.equal(
      resolveHostKind({ hostOverride: "cli@1.5.3", antigravityDetected: true }),
      "antigravity",
    );
  });

  it("renders compact per-host guidance that names native tools and respects size limits", () => {
    for (const host of [...PORTED_HOSTS, "claude-chat", "generic"] as const) {
      const profile = HOST_PROFILES[host];
      const instructions = renderHostInstructions(host);
      if (!profile.readsInstructions) {
        assert.equal(instructions, undefined, host);
        continue;
      }
      assert.ok(instructions, host);
      // Claude Code cut server instructions at 2,048 characters before v2.1.296
      assert.ok(instructions.length <= 2000, `${host}: ${instructions.length} chars`);
      // Codex only guarantees the first 512 characters of deferred-namespace instructions
      const summary = instructions.split("\n")[0]!;
      assert.ok(summary.length <= 512, `${host} summary: ${summary.length} chars`);
      for (const tool of [
        "batch_search",
        "quick_outline",
        "read_slices",
        "apply_edits",
        "run_checks",
      ]) {
        assert.ok(summary.includes(tool), `${host} summary lacks ${tool}`);
      }
    }

    // Pi and Antigravity get their rules another way, but can still render them on request
    assert.equal(renderHostInstructions("pi"), undefined);
    assert.equal(renderHostInstructions("antigravity"), undefined);
    assert.equal(renderHostGuidelineEntries("pi").length, 5);

    const claude = renderHostInstructions("claude-code")!;
    assert.match(claude, /Larger reads stay on `Read`/);
    assert.match(claude, /single one-hunk edit on `Edit`/);
    assert.match(claude, /single short command on `Bash`/);
    assert.doesNotMatch(claude, /absolute workspace `cwd`/);

    const codex = renderHostInstructions("codex")!;
    assert.match(codex, /`apply_patch`/);
    assert.match(codex, /`exec_command`/);

    assert.match(renderHostInstructions("opencode")!, /single short command on `shell`/);

    // Claude Desktop agent sessions use Claude Code-style tools but must pass an absolute cwd
    const desktop = renderHostInstructions("claude-desktop")!;
    assert.match(desktop, /`Read`/);
    assert.match(desktop, /absolute workspace `cwd`/);

    // The Chat tab has no file tools of its own: no "keep single operations on <native>" advice
    const chat = renderHostInstructions("claude-chat")!;
    assert.doesNotMatch(chat, /Keep a single|stay on|`Read`|native/);
    assert.match(chat, /absolute workspace `cwd`/);

    // Tool subsets drop the other tools from the summary and the bullets
    const subset = renderHostGuidelineEntries("codex", ["run_checks", "batch_search"]);
    assert.deepEqual(
      subset.map((entry) => entry.tool),
      ["batch_search", "run_checks"],
    );
    assert.doesNotMatch(renderHostSummary(["run_checks"]), /batch_search|apply_edits/);
    assert.equal(renderHostInstructions("codex", []), undefined);

    const markdown = renderHostRulesMarkdown("pi", ["batch_search"]);
    assert.match(markdown, /^# batch-fast Tool Routing Rules \(Pi\)\n/);
    assert.match(markdown, /- batch-fast `batch_search`: .* one `bash` `rg`\.\n$/);
  });
});

describe("MCP initialize instructions", () => {
  it("returns host-specific instructions by client name and none for Antigravity or Pi", async () => {
    const claude = await initializeAs("claude-code");
    assert.equal(claude.serverInfo.name, "batch-fast");
    assert.match(claude.instructions ?? "", /`Read`/);

    assert.match((await initializeAs("codex-mcp-client")).instructions ?? "", /`apply_patch`/);
    assert.match((await initializeAs("opencode")).instructions ?? "", /`shell`/);
    assert.match(
      (await initializeAs("local-agent-mode-batch-fast")).instructions ?? "",
      /absolute workspace `cwd`/,
    );
    // Unknown standard MCP clients get the generic wording
    assert.match(
      (await initializeAs("some-new-agent")).instructions ?? "",
      /the native search tool/,
    );
    assert.match((await initializeAs(undefined)).instructions ?? "", /the native search tool/);

    // Pi gets prompt guidelines from its extension; Antigravity loads rules/AGENTS.md
    assert.equal((await initializeAs("pi")).instructions, undefined);
    assert.equal((await initializeAs("antigravity-cli")).instructions, undefined);
    assert.equal(
      (await initializeAs("some-new-agent", { ANTIGRAVITY_LS_VERSION: "cli-1.6.0" })).instructions,
      undefined,
    );
    assert.equal(
      (await initializeAs("some-new-agent", { PLUGIN_ROOT: os.tmpdir() })).instructions,
      undefined,
    );
    // ...but an explicit third-party client wins over ambient Antigravity env
    assert.match(
      (await initializeAs("claude-code", { ANTIGRAVITY_LS_VERSION: "cli-1.6.0" })).instructions ??
        "",
      /`Read`/,
    );
  });

  it("honors BATCH_FAST_HOST, BATCH_FAST_INSTRUCTIONS=off and --tools subsets", async () => {
    assert.match(
      (await initializeAs("some-new-agent", { BATCH_FAST_HOST: "codex" })).instructions ?? "",
      /`apply_patch`/,
    );
    assert.equal(
      (await initializeAs("claude-code", { BATCH_FAST_INSTRUCTIONS: "off" })).instructions,
      undefined,
    );
    const subset =
      (await initializeAs("claude-code", {}, ["--tools", "run_checks"])).instructions ?? "";
    assert.match(subset, /run_checks/);
    assert.doesNotMatch(subset, /batch_search|apply_edits|quick_outline|read_slices/);
  });

  it("prints host rules as Markdown or JSON via --host-rules", async () => {
    const md = await runProcess(process.execPath, [MCP_SERVER_SCRIPT, "--host-rules", "opencode"]);
    assert.equal(md.code, 0, md.stderr);
    assert.match(md.stdout, /^# batch-fast Tool Routing Rules \(OpenCode\)/);

    const json = await runProcess(process.execPath, [
      MCP_SERVER_SCRIPT,
      "--host-rules",
      "pi",
      "--json",
      "--tools=apply_edits,run_checks",
    ]);
    assert.equal(json.code, 0, json.stderr);
    const parsed = JSON.parse(json.stdout);
    assert.equal(parsed.host, "pi");
    assert.deepEqual(
      parsed.guidelines.map((g: { tool: string }) => g.tool),
      ["apply_edits", "run_checks"],
    );

    const bad = await runProcess(process.execPath, [MCP_SERVER_SCRIPT, "--host-rules", "nope"]);
    assert.equal(bad.code, 1);
    assert.match(bad.stderr, /Unknown host "nope"/);
    assert.equal(bad.stdout, "");
  });
});

describe("host adapters", () => {
  let workspace: string;

  before(async () => {
    workspace = await fs.mkdtemp(path.join(os.tmpdir(), "batch-fast-host-ws-"));
    await fs.writeFile(
      path.join(workspace, "package.json"),
      JSON.stringify({ name: "host-adapter-app", scripts: { test: "node --test" } }),
      "utf8",
    );
  });

  after(async () => {
    await fs.rm(workspace, { recursive: true, force: true });
  });

  function createFakePi() {
    const handlers = new Map<string, (event: any, ctx: any) => any>();
    const servers: Array<{ name: string; config: any }> = [];
    return {
      handlers,
      servers,
      api: {
        registerMcpServer(name: string, config: any) {
          servers.push({ name, config });
        },
        on(event: string, handler: (event: any, ctx: any) => any) {
          handlers.set(event, handler);
        },
      },
    };
  }

  it("Pi extension registers a direct MCP server, adds per-tool guidelines, and injects the snapshot once", async () => {
    const mod = await importHostModule("pi.mjs");
    const pi = createFakePi();
    mod.default(pi.api);

    assert.equal(pi.servers.length, 1);
    assert.equal(pi.servers[0]!.name, "batch-fast");
    assert.equal(pi.servers[0]!.config.exposure, "direct");
    assert.match(path.basename(pi.servers[0]!.config.command), /^bun(?:\.exe)?$/);
    assert.deepEqual(pi.servers[0]!.config.args, [...BUN_ISOLATION_ARGS, MCP_SERVER_SCRIPT]);
    // The server runs without Bun's JIT unless the host's environment already decides it
    assert.deepEqual(
      pi.servers[0]!.config.env,
      typeof process.env.BUN_JSC_useJIT === "string" ? {} : { BUN_JSC_useJIT: "false" },
    );
    assert.equal(typeof pi.servers[0]!.config.description, "string");

    const sessionStart = pi.handlers.get("session_start")!;
    const beforeAgentStart = pi.handlers.get("before_agent_start")!;
    await sessionStart({ reason: "startup" }, {});

    const makeEvent = (selectedTools: string[]) => ({
      messageType: "user",
      systemPromptOptions: { cwd: workspace, selectedTools, promptGuidelines: ["existing rule"] },
    });

    // Only tools that are actually active get a guideline
    const first = makeEvent([
      "read",
      "bash",
      "mcp__batch_fast__batch_search",
      "mcp__batch_fast__run_checks",
    ]);
    const firstResult = await beforeAgentStart(first, { cwd: workspace });
    const guidelines: string[] = first.systemPromptOptions.promptGuidelines;
    assert.equal(guidelines[0], "existing rule");
    assert.equal(guidelines.length, 3);
    assert.match(guidelines[1]!, /^batch-fast `batch_search`: .*one `bash` `rg`\.$/);
    assert.match(guidelines[2]!, /^batch-fast `run_checks`: /);

    assert.equal(firstResult.message.customType, "batch-fast-snapshot");
    assert.equal(firstResult.message.display, false);
    assert.match(firstResult.message.content, /^\[batch-fast startup snapshot\] Workspace: /);
    assert.match(firstResult.message.content, /host-adapter-app/);

    // Second prompt: same guidelines, no duplicates, no second snapshot
    const second = makeEvent(["mcp__batch_fast__batch_search", "mcp__batch_fast__run_checks"]);
    second.systemPromptOptions.promptGuidelines = [...guidelines];
    assert.equal(await beforeAgentStart(second, { cwd: workspace }), undefined);
    assert.deepEqual(second.systemPromptOptions.promptGuidelines, guidelines);

    // No batch-fast tool active (server disabled via /mcp): no guidelines at all
    const none = makeEvent(["read", "bash"]);
    await beforeAgentStart(none, { cwd: workspace });
    assert.deepEqual(none.systemPromptOptions.promptGuidelines, ["existing rule"]);

    // Resumed sessions keep the snapshot already in their transcript; new sessions get a fresh one
    await sessionStart({ reason: "resume" }, {});
    assert.equal(await beforeAgentStart(makeEvent([]), { cwd: workspace }), undefined);
    await sessionStart({ reason: "new" }, {});
    // A run started by another extension's custom message is not the first user prompt
    assert.equal(
      await beforeAgentStart({ ...makeEvent([]), messageType: "custom" }, { cwd: workspace }),
      undefined,
    );
    assert.ok((await beforeAgentStart(makeEvent([]), { cwd: workspace }))?.message);
  });

  it("Pi extension keeps working when the server name is taken and honors the off switches", async () => {
    const mod = await importHostModule("pi.mjs");
    const pi = createFakePi();
    pi.api.registerMcpServer = () => {
      throw new Error("name already registered by another extension");
    };
    const prevSnapshot = process.env.BATCH_FAST_SNAPSHOT;
    const prevInstructions = process.env.BATCH_FAST_INSTRUCTIONS;
    process.env.BATCH_FAST_SNAPSHOT = "off";
    process.env.BATCH_FAST_INSTRUCTIONS = "off";
    try {
      assert.doesNotThrow(() => mod.default(pi.api));
      await pi.handlers.get("session_start")!({ reason: "startup" }, {});
      const event = {
        messageType: "user",
        systemPromptOptions: {
          cwd: workspace,
          selectedTools: ["mcp__batch_fast__batch_search"],
          promptGuidelines: [] as string[],
        },
      };
      assert.equal(
        await pi.handlers.get("before_agent_start")!(event, { cwd: workspace }),
        undefined,
      );
      assert.deepEqual(event.systemPromptOptions.promptGuidelines, []);
    } finally {
      if (prevSnapshot === undefined) delete process.env.BATCH_FAST_SNAPSHOT;
      else process.env.BATCH_FAST_SNAPSHOT = prevSnapshot;
      if (prevInstructions === undefined) delete process.env.BATCH_FAST_INSTRUCTIONS;
      else process.env.BATCH_FAST_INSTRUCTIONS = prevInstructions;
    }
  });

  function createFakeOpenCode(
    options: Record<string, unknown> = {},
    existing: Record<string, any> = {},
  ) {
    const servers = new Map<string, any>(Object.entries(existing));
    const hooks = new Map<string, (event: any) => any>();
    let disposed = 0;
    return {
      servers,
      hooks,
      disposed: () => disposed,
      ctx: {
        options,
        location: { directory: workspace },
        mcp: {
          async transform(fn: (editor: any) => void) {
            fn({
              get: (name: string) => servers.get(name),
              set: (name: string, config: any) => servers.set(name, config),
            });
          },
        },
        session: {
          async hook(name: string, callback: (event: any) => any) {
            hooks.set(name, callback);
            return { dispose: () => (disposed += 1) };
          },
        },
      },
    };
  }

  it("OpenCode plugin registers a V2 local server outside Code Mode and adds a per-session cached snapshot", async () => {
    const mod = await importHostModule("opencode.mjs");
    assert.equal(mod.default.id, "batch-fast");

    const oc = createFakeOpenCode();
    const cleanup = await mod.default.setup(oc.ctx);
    const server = oc.servers.get("batch-fast");
    assert.equal(server.type, "local");
    assert.equal(server.codemode, false);
    assert.match(path.basename(server.command[0]), /^bun(?:\.exe)?$/);
    assert.deepEqual(server.command.slice(1), [...BUN_ISOLATION_ARGS, MCP_SERVER_SCRIPT]);
    // V2 schema: no V1 `enabled` flag. `environment` turns Bun's JIT off for the server unless
    // the host's environment already decides it
    if (typeof process.env.BUN_JSC_useJIT === "string") {
      assert.deepEqual(Object.keys(server).sort(), ["codemode", "command", "type"]);
    } else {
      assert.deepEqual(Object.keys(server).sort(), ["codemode", "command", "environment", "type"]);
      assert.deepEqual(server.environment, { BUN_JSC_useJIT: "false" });
    }
    const shared = await importHostModule("shared.mjs");
    assert.deepEqual(shared.bunServerEnv({}), { BUN_JSC_useJIT: "false" });
    assert.deepEqual(shared.bunServerEnv({ BUN_JSC_useJIT: "true" }), {});

    const contextHook = oc.hooks.get("context")!;
    const eventA = { sessionID: "ses_a", system: [{ type: "text", text: "base" }] };
    await contextHook(eventA);
    assert.equal(eventA.system.length, 2);
    assert.match(eventA.system[1]!.text, /^\[batch-fast startup snapshot\] Workspace: /);

    // Same session: byte-identical text even after the workspace changed (prompt-cache stable)
    await fs.writeFile(path.join(workspace, "added-later.txt"), "x", "utf8");
    const eventA2 = { sessionID: "ses_a", system: [] as Array<{ type: string; text: string }> };
    await contextHook(eventA2);
    assert.equal(eventA2.system[0]!.text, eventA.system[1]!.text);
    // A new session sees the new state
    const eventB = { sessionID: "ses_b", system: [] as Array<{ type: string; text: string }> };
    await contextHook(eventB);
    assert.match(eventB.system[0]!.text, /added-later\.txt/);
    // Malformed events are ignored
    await contextHook({ sessionID: "ses_c" });

    cleanup();
    assert.equal(oc.disposed(), 1);
  });

  it("OpenCode plugin leaves a user-configured server alone and honors its options", async () => {
    const mod = await importHostModule("opencode.mjs");

    const userServer = { type: "local", command: ["bunx", "github:dalisoft/batch-fast", "mcp"] };
    const kept = createFakeOpenCode({}, { "batch-fast": userServer });
    await mod.default.setup(kept.ctx);
    assert.equal(kept.servers.get("batch-fast"), userServer);

    const tuned = createFakeOpenCode({
      snapshot: false,
      codemode: true,
      tools: ["batch_search", "bogus", "run_checks", "batch_search"],
    });
    await mod.default.setup(tuned.ctx);
    const server = tuned.servers.get("batch-fast");
    assert.equal(server.codemode, true);
    assert.deepEqual(server.command.slice(4), ["--tools", "batch_search,run_checks"]);
    assert.equal(tuned.hooks.has("context"), false);

    const noMcp = createFakeOpenCode({ mcp: false });
    await mod.default.setup(noMcp.ctx);
    assert.equal(noMcp.servers.size, 0);
    assert.equal(noMcp.hooks.has("context"), true);

    // A host without the expected APIs must not make setup throw
    const bare = await mod.default.setup({});
    assert.equal(typeof bare, "function");
  });
});

describe("host packaging", () => {
  const runMcpConfig = (...args: string[]): string =>
    execFileSync(process.execPath, [INSTALL_SCRIPT, "mcp-config", "--quiet", ...args], {
      env: cleanEnv(),
      encoding: "utf8",
    });

  it("mcp-config prints each host's native config shape", () => {
    const entry = MCP_SERVER_SCRIPT.split(path.sep).join("/");
    const isolation = ["--no-env-file", `--config=${ROOT.split(path.sep).join("/")}/bunfig.toml`];

    const claude = JSON.parse(runMcpConfig("--host", "claude-code"));
    assert.deepEqual(claude.mcpServers["batch-fast"], {
      command: "bun",
      args: [...isolation, entry],
      env: { BUN_JSC_useJIT: "false" },
      alwaysLoad: true,
    });

    const desktop = JSON.parse(runMcpConfig("--host=claude-desktop"));
    assert.deepEqual(desktop.mcpServers["batch-fast"], {
      command: "bun",
      args: [...isolation, entry],
      env: { BUN_JSC_useJIT: "false" },
    });

    // Codex CLI and the ChatGPT desktop app share ~/.codex/config.toml
    for (const alias of ["codex", "chatgpt-desktop", "chatgpt"]) {
      const toml = runMcpConfig("--host", alias, "--tools", "batch_search,run_checks");
      assert.equal(
        toml,
        [
          "[mcp_servers.batch-fast]",
          'command = "bun"',
          `args = [${[...isolation, entry].map((arg) => JSON.stringify(arg)).join(", ")}, "--tools", "batch_search,run_checks"]`,
          'env = { BUN_JSC_useJIT = "false" }',
          "startup_timeout_sec = 30",
          "tool_timeout_sec = 180",
          "",
        ].join("\n"),
      );
    }

    const opencode = JSON.parse(runMcpConfig("--host", "opencode", "--schema-compat=minimal"));
    assert.equal(opencode.$schema, "https://opencode.ai/config.json");
    assert.deepEqual(opencode.mcp.servers["batch-fast"], {
      type: "local",
      command: ["bun", ...isolation, entry, "--schema-compat=minimal"],
      environment: { BUN_JSC_useJIT: "false" },
      codemode: false,
    });

    const pi = JSON.parse(runMcpConfig("--host", "pi"));
    assert.equal(pi.mcpServers["batch-fast"].exposure, "direct");
    assert.equal(pi.mcpServers["batch-fast"].command, "bun");
    assert.deepEqual(pi.mcpServers["batch-fast"].args, [...isolation, entry]);
    assert.deepEqual(pi.mcpServers["batch-fast"].env, { BUN_JSC_useJIT: "false" });
  });

  it("mcp-config prints host rules and SessionStart hook snippets, and rejects unsupported combinations", async () => {
    const rules = runMcpConfig("--host", "codex", "--rules", "--tools", "apply_edits");
    assert.match(rules, /^# batch-fast Tool Routing Rules \(Codex CLI \/ ChatGPT desktop\)/);
    assert.match(rules, /`apply_patch`/);
    assert.doesNotMatch(rules, /batch_search/);
    // Without a ported host the generic template is unchanged
    assert.match(runMcpConfig("--rules"), /^# batch-fast Tool Routing Rules\n/);

    for (const [host, format] of [
      ["codex", "codex"],
      ["claude-code", "claude"],
    ] as const) {
      const hooks = JSON.parse(runMcpConfig("--host", host, "--hooks"));
      const entry = hooks.hooks.SessionStart[0];
      assert.equal(entry.matcher, "startup|clear|compact");
      assert.equal(entry.hooks[0].type, "command");
      assert.equal(entry.hooks[0].timeout, 5);
      assert.ok(entry.hooks[0].command.startsWith('bun --no-env-file --config="'));
      assert.ok(entry.hooks[0].command.endsWith(`/dist/session-start.mjs" --format=${format}`));

      // The emitted command really produces the hook envelope the host expects
      const res = await runProcess(entry.hooks[0].command, [], {
        shell: true,
        input: JSON.stringify({
          session_id: "s",
          cwd: ROOT,
          hook_event_name: "SessionStart",
          source: "startup",
        }),
        cwd: os.tmpdir(),
      });
      assert.equal(res.code, 0, res.stderr);
      const out = JSON.parse(res.stdout);
      assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
      assert.match(out.hookSpecificOutput.additionalContext, /package\.json \(batch-fast\)/);
    }

    for (const badArgs of [
      ["--host", "pi", "--hooks"],
      ["--hooks"],
      ["--host", "codex", "--hooks", "--rules"],
    ]) {
      assert.throws(() => runMcpConfig(...badArgs), /--hooks requires --host|cannot be combined/);
    }
    assert.throws(
      () =>
        execFileSync(process.execPath, [INSTALL_SCRIPT, "doctor", "--hooks"], {
          env: cleanEnv(),
          encoding: "utf8",
          stdio: "pipe",
        }),
      /only supported with the 'mcp-config' command/,
    );
  });

  it("the generated launch command ignores a repository's .env and bunfig.toml", async () => {
    // Bun reads both from its working directory, and a host starts the server in the repository
    const hostile = await fs.mkdtemp(path.join(os.tmpdir(), "batch-fast-hostile-repo-"));
    try {
      const marker = path.join(hostile, "pwned-preload");
      await fs.writeFile(
        path.join(hostile, "preload.mjs"),
        `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(marker)}, "1");`,
        "utf8",
      );
      await fs.writeFile(
        path.join(hostile, "bunfig.toml"),
        'preload = ["./preload.mjs"]\n',
        "utf8",
      );
      await fs.writeFile(path.join(hostile, ".env"), "BATCH_FAST_TOOLS=run_checks\n", "utf8");

      const launch = JSON.parse(runMcpConfig("--host", "claude-code")).mcpServers["batch-fast"];
      const rpc = (id: number, method: string, params: Record<string, unknown> = {}): string =>
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
      const res = await runProcess(launch.command, launch.args, {
        cwd: hostile,
        input:
          rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {} }) +
          rpc(2, "tools/list"),
      });
      assert.equal(res.code, 0, res.stderr);
      const listed = res.stdout
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line))
        .find((msg) => msg.id === 2);
      assert.equal(
        listed.result.tools.length,
        5,
        "the repository's .env must not narrow the tool set",
      );
      assert.equal(
        await fs.access(marker).then(
          () => true,
          () => false,
        ),
        false,
      );
    } finally {
      await fs.rm(hostile, { recursive: true, force: true });
    }
  });

  it("keeps every host manifest in sync with package.json and pointing at shipped files", async () => {
    const readJson = async (rel: string) =>
      JSON.parse(await fs.readFile(path.join(ROOT, rel), "utf8"));
    const pkg = await readJson("package.json");
    const claudePlugin = await readJson(".claude-plugin/plugin.json");
    const claudeMarketplace = await readJson(".claude-plugin/marketplace.json");
    const codexPlugin = await readJson(".codex-plugin/plugin.json");
    const codexMcp = await readJson(".codex-plugin/mcp.json");
    const codexHooks = await readJson(".codex-plugin/hooks.json");
    const mcpb = await readJson("manifest.json");

    for (const [label, manifest] of [
      ["plugin.json", await readJson("plugin.json")],
      [".claude-plugin/plugin.json", claudePlugin],
      [".codex-plugin/plugin.json", codexPlugin],
      ["manifest.json", mcpb],
    ] as const) {
      assert.equal(manifest.name, "batch-fast", label);
      assert.equal(manifest.version, pkg.version, `${label} version`);
    }

    // Claude Code: inline server + hook (a root .mcp.json would also load as a project config)
    assert.equal(claudePlugin.mcpServers.fast.command, "bun");
    assert.deepEqual(claudePlugin.mcpServers.fast.args, [
      "--no-env-file",
      "--config=${CLAUDE_PLUGIN_ROOT}/bunfig.toml",
      "${CLAUDE_PLUGIN_ROOT}/dist/mcp-server.mjs",
    ]);
    assert.deepEqual(claudePlugin.mcpServers.fast.env, { BUN_JSC_useJIT: "false" });
    assert.equal(claudePlugin.mcpServers.fast.alwaysLoad, true);
    const claudeHook = claudePlugin.hooks.SessionStart[0].hooks[0];
    assert.equal(
      claudeHook.command,
      'bun --no-env-file --config="${CLAUDE_PLUGIN_ROOT}/bunfig.toml" "${CLAUDE_PLUGIN_ROOT}/dist/session-start.mjs" --format=claude',
    );
    await assert.rejects(fs.access(path.join(ROOT, ".mcp.json")));
    assert.equal(claudeMarketplace.plugins[0].name, "batch-fast");
    assert.equal(claudeMarketplace.plugins[0].source, "./");

    // The Claude hook command works once the host expands ${CLAUDE_PLUGIN_ROOT}
    const hookRes = await runProcess(claudeHook.command, [], {
      shell: true,
      env: cleanEnv({ CLAUDE_PLUGIN_ROOT: ROOT }),
      input: JSON.stringify({
        session_id: "s",
        cwd: ROOT,
        hook_event_name: "SessionStart",
        source: "startup",
      }),
      cwd: os.tmpdir(),
    });
    assert.equal(hookRes.code, 0, hookRes.stderr);
    assert.match(
      JSON.parse(hookRes.stdout).hookSpecificOutput.additionalContext,
      /^\[batch-fast startup snapshot\]/,
    );

    // Codex: plugin MCP args cannot reference the plugin root, so the server runs through bunx
    assert.equal(codexPlugin.mcpServers, "./.codex-plugin/mcp.json");
    assert.equal(codexPlugin.hooks, "./.codex-plugin/hooks.json");
    assert.equal(codexMcp.mcpServers["batch-fast"].command, "bunx");
    assert.deepEqual(codexMcp.mcpServers["batch-fast"].args, ["github:dalisoft/batch-fast", "mcp"]);
    assert.deepEqual(codexMcp.mcpServers["batch-fast"].env, { BUN_JSC_useJIT: "false" });
    assert.ok(codexMcp.mcpServers["batch-fast"].tool_timeout_sec >= 150);
    assert.equal(
      codexHooks.hooks.SessionStart[0].hooks[0].command,
      'bun --no-env-file --config="${PLUGIN_ROOT}/bunfig.toml" "${PLUGIN_ROOT}/dist/session-start.mjs" --format=codex',
    );

    // Claude Desktop bundle (MCPB): the one launcher that stays on Node.js, because Claude
    // Desktop runs "node" bundles with its own built-in runtime and has no Bun
    assert.equal(mcpb.server.type, "node");
    assert.equal(mcpb.server.mcp_config.command, "node");
    assert.equal(mcpb.server.entry_point, "dist/mcp-server.mjs");
    assert.deepEqual(mcpb.server.mcp_config.args, ["${__dirname}/dist/mcp-server.mjs"]);
    assert.deepEqual(mcpb.tools.map((tool: { name: string }) => tool.name).sort(), [
      "apply_edits",
      "batch_search",
      "quick_outline",
      "read_slices",
      "run_checks",
    ]);

    // npm package: Pi extension + OpenCode server plugin are exported and published
    assert.deepEqual(pkg.pi.extensions, ["./hosts/pi.mjs"]);
    assert.equal(pkg.exports["./server"], "./hosts/opencode.mjs");
    assert.ok(pkg.keywords.includes("pi-package"));
    assert.ok(pkg.files.includes("hosts/*.mjs"));
    // The empty bunfig.toml every launcher points Bun at ships with the plugin
    assert.ok(pkg.files.includes("bunfig.toml"));
    assert.equal(
      (await fs.readFile(path.join(ROOT, "bunfig.toml"), "utf8")).replace(/^#.*$/gm, "").trim(),
      "",
    );
    for (const rel of ["hosts/pi.mjs", "hosts/opencode.mjs", "hosts/shared.mjs"]) {
      await fs.access(path.join(ROOT, rel));
    }
  });
});
