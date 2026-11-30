# Multi-Host Ports Guide

`batch-fast` ships with **zero runtime dependencies** and supports
**multiple AI Agents** out of the box:

- **Pi (`pi.dev`)** — Native Pi extension (`dist/pi-extension.mjs`) + built-in
  stdio MCP (`pi mcp add`)
- **OpenCode (V2)** — `opencode.json` MCP server + V2
  `experimental.chat.system.transform` plugin (`dist/opencode-plugin.mjs`)
- **Claude Code & Claude Desktop** — `install --host claude-code` (`.mcp.json` /
  `~/.claude.json` + `SessionStart --format claude` in `settings.json`) and
  `claude_desktop_config.json`
- **Codex CLI & ChatGPT Desktop** — `~/.codex/config.toml`
  (`[mcp_servers.agy-fast]`) + `~/.codex/hooks.json`
  (`SessionStart --format codex`)
- **Google Antigravity** — Native `plugin.json`, `mcp_config.json`,
  `hooks.json`, `rules/AGENTS.md`

---

## 1. Pi (`pi.dev`)

### Option A: Native Pi Extension (Zero-Overhead, Built-in)

`batch-fast` provides a native Pi extension (`dist/pi-extension.mjs`) that
registers all 5 tools directly via `pi.registerTool()` and injects Pi-tailored
routing rules + the `<=1.5 KB` workspace snapshot on `before_agent_start`.

**Install globally (`~/.pi/agent/extensions/agy-fast.mjs`):**

```bash
node scripts/install.mjs install --host pi
```

**Install per-project (`<repo>/.pi/extensions/agy-fast.mjs`):**

```bash
node scripts/install.mjs install --host pi --project /path/to/repo
```

**Or install as a Pi package from npm / git:** `package.json` includes
`"pi": { "extensions": ["./dist/pi-extension.mjs"] }`, so Pi package managers
can load it directly.

### Option B: Built-in Pi Stdio MCP (Latest Pi)

Current Pi also supports stdio MCP servers natively
([Pi MCP docs](https://docs.pi.dev/latest/mcp)):

```bash
pi mcp add agy-fast -- npx -y batch-fast mcp
```

Or generate a `mcp.json` snippet:

```bash
node scripts/install.mjs mcp-config --host pi
```

**Uninstall:**

```bash
node scripts/install.mjs uninstall --host pi
```

---

## 2. OpenCode (V2)

OpenCode V2 uses `opencode.json` (`~/.config/opencode/opencode.json` globally or
`<repo>/opencode.json` per-project) with `"mcp"` and `"plugins"`.

**Install automatically:**

```bash
# Global (~/.config/opencode/opencode.json)
node scripts/install.mjs install --host opencode

# Project-local (./opencode.json)
node scripts/install.mjs install --host opencode --project /path/to/repo
```

**Print config snippet only:**

```bash
node scripts/install.mjs mcp-config --host opencode
node scripts/install.mjs mcp-config --rules --host opencode
```

This wires both:

- `mcp["agy-fast"]` (`type: "local"`,
  `command: ["node", ".../dist/mcp-server.mjs"]`, `enabled: true`)
- `plugins` entry pointing to `dist/opencode-plugin.mjs`, which injects OpenCode
  routing rules and the `<=1.5 KB` workspace snapshot via
  `experimental.chat.system.transform`.

**Uninstall:**

```bash
node scripts/install.mjs uninstall --host opencode
```

---

## 3. Claude Code & Claude Desktop

### Claude Code (Installer & CLI)

Configure Claude Code MCP + `SessionStart` (`--format claude`, emitting
`hookSpecificOutput.additionalContext`) directly:

```bash
# Global (~/.claude.json + ~/.claude/settings.json)
node scripts/install.mjs install --host claude-code

# Project-local (.mcp.json + .claude/settings.json)
node scripts/install.mjs install --host claude-code --project /path/to/repo
```

**Or add via Claude CLI:**

```bash
claude mcp add agy-fast -- node /path/to/agy-fast/dist/mcp-server.mjs
```

### Claude Desktop

**Install automatically** into your OS `claude_desktop_config.json` (macOS
`~/Library/Application Support/Claude/claude_desktop_config.json`, Windows
`%APPDATA%/Claude/claude_desktop_config.json`, Linux
`~/.config/Claude/claude_desktop_config.json`):

```bash
node scripts/install.mjs install --host claude-desktop
```

**Print snippet / rules:**

```bash
node scripts/install.mjs mcp-config --host claude-code
node scripts/install.mjs mcp-config --rules --host claude-code
```

**Uninstall:**

```bash
node scripts/install.mjs uninstall --host claude-code
node scripts/install.mjs uninstall --host claude-desktop
```

---

## 4. Codex CLI & ChatGPT Desktop

Codex CLI and ChatGPT Desktop share `~/.codex/config.toml` (or
`<repo>/.codex/config.toml`) and `~/.codex/hooks.json`.

**Install automatically:**

```bash
# Global (~/.codex/config.toml + ~/.codex/hooks.json)
node scripts/install.mjs install --host codex

# Project-local (.codex/config.toml + .codex/hooks.json)
node scripts/install.mjs install --host codex --project /path/to/repo

# ChatGPT Desktop alias
node scripts/install.mjs install --host chatgpt-desktop
```

**Or add via Codex CLI:**

```bash
codex mcp add agy-fast -- node /path/to/agy-fast/dist/mcp-server.mjs
```

**Print TOML snippet / rules:**

```bash
node scripts/install.mjs mcp-config --host codex
node scripts/install.mjs mcp-config --rules --host codex
```

**Uninstall:**

```bash
node scripts/install.mjs uninstall --host codex
```

---

## 5. Additional Capabilities & Security Flags

- **Tiered read header outlines (`quick_outline` / `read_slices`)**: Code
  outlines include `[header L1-LN]` when imports/top-level declarations precede
  the first symbol.
- **Symbol search (`batch_search`)**: `type: "def"`, `"refs"`, and `"symbol"`
  (with optional `includeBody: true` on `def`/`symbol`), plus automatic
  `*.tsbuildinfo` exclusion.
- **Atomic `delete`, `moveTo`, and guarded range edits (`apply_edits`)**: File
  entries support `delete: true` and `moveTo: "<dest>"` (with full rollback on
  batch failure), and hunks support `startLine` + `endLine` +
  `anchorStart`/`anchorEnd` without repeating large `target` blocks.
- **Workspace boundaries & verify policy (`batch-fast mcp` flags)**:
  - `--workspace-boundary <auto|strict|off>` (env
    `BATCH_FAST_WORKSPACE_BOUNDARY`, legacy alias `AGY_FAST_WORKSPACE_BOUNDARY`)
  - `--allowed-roots <path1:path2>` (env `BATCH_FAST_ALLOWED_ROOTS`, legacy
    alias `AGY_FAST_ALLOWED_ROOTS`)
  - `--disable-verify` (env `BATCH_FAST_DISABLE_VERIFY`, legacy alias
    `AGY_FAST_DISABLE_VERIFY`) — removes `apply_edits.verify` from tool schema
    and blocks it at runtime.

## Opt-in `EXPERIMENTAL_BATCH_TUNING`

Set `EXPERIMENTAL_BATCH_TUNING=1` in the MCP server environment of any host
(Pi, OpenCode, Claude, Codex, Antigravity) to expose `apply_edits.patternEdits`
for atomic glob/regex multi-file refactors with an `expectedMatches` guard and
inline `verify` (2 turns → 1 turn). Default behavior is unchanged when unset.
See [BENCHMARK.md](BENCHMARK.md) for measured results.
