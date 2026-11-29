# Supported agents

English · [简体中文](HOSTS.zh-CN.md) · [繁體中文](HOSTS.zh-TW.md)

`batch-fast` runs the same five tools (`batch_search`, `quick_outline`, `read_slices`, `apply_edits`, `run_checks`) in every agent it supports. Google Antigravity setup is covered in the [README](../README.md#quick-start); this page covers the others. Each host gets three things, delivered the way that host expects them:

| Host | Tools | Routing guidance | Workspace snapshot | Model sees tools as |
| :--- | :--- | :--- | :--- | :--- |
| **Claude Code** (CLI, IDE, Desktop *Code* tab) | plugin MCP server | MCP `instructions` | `SessionStart` hook | `mcp__plugin_batch-fast_fast__<tool>` (plugin) / `mcp__batch-fast__<tool>` (plain MCP) |
| **Claude Desktop** (Cowork / agent sessions, Chat) | MCPB bundle or `claude_desktop_config.json` | MCP `instructions` | – | `<tool>` under the `batch-fast` server |
| **Codex CLI / ChatGPT desktop** | plugin or `config.toml` | MCP `instructions` | `SessionStart` hook | `mcp__batch-fast__<tool>` |
| **OpenCode V2** | server plugin or `mcp.servers` | MCP `instructions` | plugin `context` hook | `batch-fast_<tool>` |
| **Pi** | extension or `mcp.json` | extension prompt guidelines | extension, before the first prompt | `mcp__batch_fast__<tool>` |

The guidance is host-specific: it names that host's own tools and keeps single small operations on them (`Read`/`Edit`/`Bash` in Claude Code, `exec_command`/`apply_patch` in Codex, `read`/`edit`/`shell` in OpenCode, `read`/`edit`/`bash` in Pi). batch-fast is for the cases where one call replaces several: two or more searches, slices, edits or checks.

The background auto-updater and the Antigravity compatibility notice only run inside Antigravity. In the other hosts, updates come from that host's own plugin manager or from `bunx`.

**Requirements:** [Bun](https://bun.com) >= 1.4.0 on `PATH` (tested with 1.4.5). `ripgrep` is optional. The Claude Desktop bundle (`.mcpb`) is the one exception: Claude Desktop runs it on its own built-in Node.js.

> [!NOTE]
> `batch-fast` is not published on npm. The commands below run it straight from GitHub (`bunx github:dalisoft/batch-fast …`, `pi install git:github.com/dalisoft/batch-fast`), which needs `git` on `PATH`. From a clone, use the *From a checkout* variants, or replace `bunx github:dalisoft/batch-fast` with `bun /path/to/batch-fast/scripts/install.mjs`.

> [!IMPORTANT]
> Bun reads `.env` and `bunfig.toml` from the directory it is started in, and a `bunfig.toml` can preload code. The plugins, the extensions and every config printed by `mcp-config` start the server as `bun --no-env-file --config=<plugin>/bunfig.toml <plugin>/dist/mcp-server.mjs`, with an empty `bunfig.toml` that ships with batch-fast, so the repository you work in cannot change how the server starts. `bunx github:dalisoft/batch-fast mcp` has no such protection: it runs in the repository's directory. In repositories you do not trust, use a plugin or the `mcp-config` output instead (the Codex plugin starts its server through `bunx`; for Codex use the `mcp-config --host codex` output).

---

## Claude Code

**Plugin (tools + routing guidance + snapshot hook):**

```bash
claude plugin marketplace add dalisoft/batch-fast
```

```bash
claude plugin install batch-fast@batch-fast
```

Inside a session the same two steps are `/plugin marketplace add dalisoft/batch-fast` and `/plugin install batch-fast@batch-fast`.

*From a checkout:* `claude --plugin-dir /path/to/batch-fast` loads it for one session; `claude plugin marketplace add /path/to/batch-fast` followed by the install command above keeps it.

The plugin sets `alwaysLoad: true` on its MCP server so the five tool schemas are listed up front instead of being deferred behind tool search.

**Plain MCP server (no plugin):**

```bash
claude mcp add batch-fast -e BUN_JSC_useJIT=false -- bunx github:dalisoft/batch-fast mcp
```

Routing guidance still arrives through MCP `instructions`. To add the snapshot, merge the output of this command into `.claude/settings.json` (project) or `~/.claude/settings.json` (user):

```bash
bunx github:dalisoft/batch-fast mcp-config --host claude-code --hooks
```

## Claude Desktop

Claude Desktop has three surfaces, and they are not the same client:

- **Code tab** runs Claude Code. Install the Claude Code plugin above; nothing else is needed.
- **Cowork / agent sessions** have Claude Code-style file tools (`Read`, `Edit`, `Bash`) and load servers from Desktop's own config.
- **Chat** has no file tools of its own, so batch-fast is the only way it can search, read, edit or run checks on local files.

For Cowork and Chat, either build and install the bundle:

```bash
bunx @anthropic-ai/mcpb pack . batch-fast.mcpb
```

then open **Settings → Extensions** and install `batch-fast.mcpb` (the bundle runs on Claude Desktop's built-in Node.js and needs no Bun), or add the server to `claude_desktop_config.json` (**Settings → Developer → Edit Config**):

```bash
bunx github:dalisoft/batch-fast mcp-config --host claude-desktop
```

The printed config starts `bun`. If Claude Desktop cannot find it, put the absolute path of the `bun` executable in `command`.

Desktop may not announce a workspace to the server, so the guidance for these surfaces asks the model to pass an absolute `cwd` on each call. There is no hook mechanism here, so there is no snapshot.

## Codex CLI / ChatGPT desktop

Both read `~/.codex/config.toml`, so one setup covers them.

**Plugin (tools + routing guidance + snapshot hook):**

```bash
codex plugin marketplace add dalisoft/batch-fast
```

```bash
codex plugin add batch-fast@batch-fast
```

*From a checkout:* `codex plugin marketplace add /path/to/batch-fast`, then the same `plugin add`.

Codex does not expand the plugin directory inside MCP server arguments, so the plugin starts the server with `bunx github:dalisoft/batch-fast mcp`.

**Plain MCP server:** append the output of this command to `~/.codex/config.toml`:

```bash
bunx github:dalisoft/batch-fast mcp-config --host codex
```

It sets `tool_timeout_sec = 180`. Codex's default is 60 seconds, shorter than the 150 seconds `run_checks` may use for a batch, so `codex mcp add` alone would cut long checks off.

To add the snapshot without the plugin, merge the output of this command into `~/.codex/hooks.json`:

```bash
bunx github:dalisoft/batch-fast mcp-config --host codex --hooks
```

## OpenCode V2

**Server plugin (tools + snapshot):**

Clone the repository, then point `opencode.json` / `opencode.jsonc` at the checkout:

```bash
git clone https://github.com/dalisoft/batch-fast.git
```

```json
{
  "plugins": ["/path/to/batch-fast"]
}
```

The plugin registers the server with `codemode: false`. Code Mode, the V2 default, only reaches MCP tools through `execute`; with it off the model calls `batch-fast_batch_search` and the others directly. A server you configured yourself under the name `batch-fast` is left alone.

Options, as `{ "package": "/path/to/batch-fast", "options": { … } }`:

| Option | Effect |
| :--- | :--- |
| `mcp: false` | Do not register the MCP server |
| `snapshot: false` | Do not add the workspace snapshot |
| `tools: ["batch_search", "run_checks"]` | Expose a subset of the tools |
| `codemode: true` | Keep the server in Code Mode |

**Plain MCP server:** merge the output of this command into your config:

```bash
bunx github:dalisoft/batch-fast mcp-config --host opencode
```

## Pi

**Extension (tools + routing guidelines + snapshot):**

```bash
pi install git:github.com/dalisoft/batch-fast
```

*From a checkout:* `pi install /path/to/batch-fast`, or `pi -e /path/to/batch-fast/hosts/pi.mjs` for one run.

The extension registers the server with `direct` exposure. Pi's default `codemode` exposure does not declare MCP tools to the model, and Pi does not show MCP `instructions` for directly exposed tools, so the extension adds one prompt guideline per active batch-fast tool instead. The snapshot is injected once, before the first prompt of a new session; resumed and forked sessions keep the one already in their transcript.

**Plain MCP server (tools only):**

```bash
pi mcp add batch-fast --exposure direct --env BUN_JSC_useJIT=false -- bunx github:dalisoft/batch-fast mcp
```

Without the extension, add the routing rules to your `AGENTS.md` yourself:

```bash
bunx github:dalisoft/batch-fast mcp-config --host pi --rules
```

---

## Switches

| Variable | Effect |
| :--- | :--- |
| `BATCH_FAST_HOST=<host>` | Override host detection (`claude-code`, `claude-desktop`, `codex`, `opencode`, `pi`, `generic`, `antigravity`). Detection normally uses the MCP client name. |
| `BATCH_FAST_INSTRUCTIONS=off` | Do not send MCP `instructions` / Pi prompt guidelines |
| `BATCH_FAST_SNAPSHOT=off` | Do not build the workspace snapshot |
| `BATCH_FAST_TOOLS=<list>` | Expose a subset of the tools (same as `--tools`) |
| `BATCH_FAST_DISABLE_VERIFY=1` | Reject `apply_edits` `verify` commands (same as `--disable-verify`) |
| `BATCH_FAST_INPROCESS_SEARCH=off` | Keep every `batch_search` text search on ripgrep (small ones are otherwise answered inside the server) |
| `BUN_JSC_useJIT=true` | Turn Bun's JIT compiler back on for the server. The launchers set `false`: about a third of the peak memory for about a third more CPU time (see [BENCHMARK.md](BENCHMARK.md#memory)). Set it in the server's `env`; for the Pi and OpenCode plugins, in the environment the agent is started from. The server does not pass the variable on to the commands it starts |
| `BATCH_FAST_ALLOW_CUSTOM_REPO=1` | Antigravity updater only: allow update URLs other than `https://github.com/<owner>/<repo>` |

`bunx github:dalisoft/batch-fast mcp-config --host <host> --rules` prints the routing rules for a host as Markdown, for hosts or setups where you would rather keep them in `AGENTS.md` / `CLAUDE.md`. Add `--tools <list>` to match a tool subset.

## Standalone binary (experimental)

`bun run build:bin` compiles batch-fast into one executable, for machines without Bun. It is not part of any release yet; build it from a checkout:

```bash
bun run build:bin
```

The result is `dist-bin/batch-fast-<platform>-<arch>`. What you get depends on the Bun that builds it:

| Bun | Build | Notes |
| :--- | :--- | :--- |
| with the ahead-of-time compiler (`bun build --compile --aot`, canary only at the time of writing) | `--aot --trim --disallow-code-generation-from-strings` | Machine code, no JIT, unused runtime APIs removed, `eval()` / `new Function()` throw. Builds for the current platform only. |
| any other, or with `--no-aot` / `--target <bun-target>` | `--minify --bytecode` | JIT executable with a bytecode cache. |

Pass `--bun /path/to/bun` to build with a Bun other than the one on `PATH`, and `--outfile <path>` to choose the output path.

The scripts under `dist/` become subcommands: `batch-fast mcp` (the default), `batch-fast session-start --format=claude|codex|text`, `batch-fast cli …`, `batch-fast host-rules <host>`. Wherever this page starts the server with `bunx github:dalisoft/batch-fast mcp`, use the absolute path of the executable instead:

```bash
claude mcp add batch-fast -- /path/to/batch-fast mcp
```

The executable does not read `.env` or `bunfig.toml` from the directory it is started in. It does not contain the installer (`mcp-config`, `install`, `doctor`) or the Antigravity auto-updater: replace the file to update it. The plugins and extensions above still start the server with the `bun` on `PATH`.
