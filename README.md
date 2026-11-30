<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-light.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-dark.svg" />
  <img src="assets/logo.svg" alt="batch-fast logo" width="80" />
</picture>

# batch-fast

**Multi-agent fork of [agy-fast](https://github.com/INK-Q/agy-fast):
zero-dependency batched local MCP tools and session snapshots for Pi, OpenCode,
Claude, Codex, and Antigravity.**

[![Version](https://img.shields.io/github/v/tag/dalisoft/batch-fast?label=version&sort=semver&style=flat-square&color=38BDF8&labelColor=0F172A)](CHANGELOG.md)
[![GitHub Stars](https://img.shields.io/github/stars/dalisoft/batch-fast?style=flat-square&color=FACC15&labelColor=0F172A)](https://github.com/dalisoft/batch-fast/stargazers)
[![Bun >= 1.2](https://img.shields.io/badge/bun-%3E%3D1.2-F472B6?style=flat-square&logo=bun&logoColor=white&labelColor=0F172A)](#quick-start)
[![Runtime Dependencies: 0](https://img.shields.io/badge/runtime%20deps-0-38BDF8?style=flat-square&labelColor=0F172A)](#how-it-works)
[![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-64748B?style=flat-square&labelColor=0F172A)](#quick-start)
[![MIT License](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square&labelColor=0F172A)](LICENSE)

English · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) ·
[Quick Start](#quick-start) · [Multi-Host Ports](docs/PORTS.md) ·
[Benchmarks](#real-world-benchmarks) · [MCP Tools](#the-5-mcp-tools) ·
[Analysis Report](docs/ANALYSIS_REPORT.md) · [Changelog](CHANGELOG.md)

</div>

<br />

**`batch-fast`** is a zero-dependency, policy-compliant local
[MCP](https://modelcontextprotocol.io/) and native extension accelerator for
**multiple AI Agents** — **Pi (`pi.dev`)**, **OpenCode (V2)**,
**Claude Code & Claude Desktop**, **Codex CLI & ChatGPT Desktop**, and
**Google Antigravity** (CLI `agy`, Desktop 2.0, and IDE). It cuts agent
wall-clock latency, billable token quota, and upload traffic by consolidating
high-frequency searches, symbol lookups, multi-language outlines, atomic
multi-file edits, and build/test checks into batched local calls—and injecting a
sub-50 ms workspace snapshot once per session—without altering your host's
native UI, diff viewer, or safety checks.

|                      LLM Turns / 10 Actions                      |                       Est. Billable Quota                        |                   Tool-Return Upload                   |                       Spills & Native UI Impact                       |
|:----------------------------------------------------------------:|:----------------------------------------------------------------:|:------------------------------------------------------:|:---------------------------------------------------------------------:|
| **-33.7%**<br><sub>`-38.2%` ≥150k ctx · `-58.8%` subagents</sub> | **-31.5%**<br><sub>`-36.5%` ≥150k ctx · `-54.0%` subagents</sub> | **-39.7%**<br><sub>`-53.7%` uncached fresh input</sub> | **0**<br><sub>`≤8.8 KB` inline cap · Native diff & UI untouched</sub> |

<p align="center">
  <img src="assets/demo-before-after.svg" alt="batch-fast 3-way comparison (Baseline vs. agy-fast vs. batch-fast): 6 turns (48.2s) reduced to 2 turns (14.1s agy-fast / 13.9s batch-fast, 50ms local wall, 42.3 MB RSS, 5 AI Agents)" width="100%" />
</p>

<details>
<summary>Opt-in <code>EXPERIMENTAL_BATCH_TUNING=1</code> demo (~50% faster than <code>agy-fast</code>: 2 turns → 1 turn on refactors)</summary>

Set `EXPERIMENTAL_BATCH_TUNING=1` on the MCP server to enable
`apply_edits.patternEdits` (`[{ pattern, replacement, glob?, regex?,
expectedMatches?, maxFiles? }]`) while keeping default behavior 100% unchanged.
Deterministic multi-file refactors collapse from **2 turns → 1 turn (-50%
turns, -23.7% tool-return bytes, -33.3% CPU)** with atomic `expectedMatches`
guards and inline `verify`.

<p align="center">
  <img src="assets/demo-experimental-tuning.svg" alt="batch-fast EXPERIMENTAL_BATCH_TUNING=1 1-turn refactor demo: 6 turns (48.2s) and 2 turns (14.1s) reduced to 1 turn (7.1s, -50% turns, -23.7% return, -33.3% CPU)" width="100%" />
</p>

</details>

## Quick Start

**Requirements:** **Bun >= 1.2** (no `bun install` needed — pre-built,
unminified zero-dependency ESM bundles are included in `dist/`, or build a
standalone binary with `bun run build:bin`). Optional:
[`ripgrep` (`rg`)](https://github.com/BurntSushi/ripgrep) for faster code search
(automatically falls back to in-process search when absent).

### One-Command Install (Recommended — Standalone AoT Binary + AI Agent MCP)

Downloads the prebuilt, SHA-256-verified Bun AoT (`--aot --trim`) binary for
your OS/arch into `~/.local/bin/batch-fast` (zero Bun / Node / git required) and
lets you interactively select or deselect which AI agents to configure as MCP
(`claude`, `antigravity`, `codex`, `opencode`, `cursor`, `windsurf`, `zed`,
`pi`) — or pass `--agent` non-interactively: (OpenCode entries are written under
`mcp.servers` with `"disabled": false`; Pi entries go to `~/.pi/agent/mcp.json`
as standard `mcpServers`, read by Pi's MCP adapter extension)

**macOS / Linux:**

```bash
# Interactive agent checklist
curl -fsSL \
  https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.sh | sh

# Non-interactive with explicit agents (or --no-agent for binary only)
curl -fsSL \
  https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.sh \
  | sh -s -- --agent claude,antigravity,codex,opencode
```

**Windows (PowerShell):**

```powershell
# Interactive agent checklist
irm https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.ps1 `
  | iex

# Non-interactive with explicit agents (or -NoAgent for binary only)
& ([scriptblock]::Create((irm `
  https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.ps1)))`
  -Agent claude,antigravity,codex,opencode
```

**Any OS (Antigravity Plugin + `SessionStart` Hook via Bun / `bunx`):**

```bash
bunx batch-fast install
```

> [!TIP]
> **Activating in Desktop 2.0 / IDE:** Open **Customizations → Installed** in
> Antigravity, confirm `agy-fast` is enabled, and start a **new session** to
> load the `SessionStart` hook and MCP tools.
>
> **Launching `agy` CLI without approval prompts (optional):** To auto-approve
> `agy-fast` MCP calls and tool permissions without prompting on every step,
> start the CLI with:
>
> ```bash
> agy --dangerously-skip-permissions
> ```
>
> *(Official `agy` flag that auto-approves all tool permission requests without
> prompting — use only in trusted repositories, or pair with `--sandbox`.)*

<details>
<summary>More installation options (standalone MCP via <code>npx</code>, local clone, direct git clone, <code>agy</code> CLI, per-repo team install, or ask Antigravity)</summary>

#### Standalone Pure MCP Server (Any Standard MCP Host)

`batch-fast` is built Antigravity-first (full plugin with `SessionStart` hook,
`rules/AGENTS.md`, and auto-updater). Standard third-party MCP hosts can also
mount the pure MCP stdio server directly via `npx` (zero host-specific setup):

```json
{
  "mcpServers": {
    "batch-fast": {
      "command": "npx",
      "args": ["-y", "batch-fast", "mcp"]
    }
  }
}
```

Optional flags: pass `"--tools", "batch_search,quick_outline,run_checks"` to
expose a subset, `"--schema-compat=minimal"` for strict JSON Schema subset
hosts, or run `npx -y batch-fast mcp-config --rules` to print host-agnostic
routing rules.

#### Local Clone (Any OS / Any Host)

```bash
git clone https://github.com/dalisoft/batch-fast.git
cd batch-fast
# Install for your AI agent host:
node scripts/install.mjs install --host pi              # Pi (pi.dev)
node scripts/install.mjs install --host opencode        # OpenCode V2
node scripts/install.mjs install --host claude-code     # Claude Code
node scripts/install.mjs install --host claude-desktop  # Claude Desktop
# Codex CLI / ChatGPT Desktop
node scripts/install.mjs install --host codex
node scripts/install.mjs install                        # Google Antigravity
```

#### Direct Clone into Antigravity Plugins Directory (No Script Needed)

Antigravity automatically discovers plugins placed in
`~/.gemini/config/plugins/`:

```bash
# macOS / Linux
git clone https://github.com/dalisoft/batch-fast.git \
  ~/.gemini/config/plugins/agy-fast
```

```powershell
# Windows (PowerShell)
git clone https://github.com/dalisoft/batch-fast.git `
  "$env:USERPROFILE\.gemini\config\plugins\agy-fast"
```

#### Native Antigravity CLI (`agy`)

```bash
agy plugin install /path/to/agy-fast
agy plugin enable agy-fast
```

#### Per-Repository Installation (Team Sharing)

Install only for a single repository (writes to
`<repo>/.agents/plugins/agy-fast`):

```bash
node scripts/install.mjs install --project /path/to/your-repo
```

#### Ask Antigravity Directly

Paste this prompt into Antigravity:

```text
Clone https://github.com/dalisoft/batch-fast.git to
~/.gemini/config/plugins/agy-fast, and run
`node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor`, and enable
the agy-fast plugin.
```

</details>

## How It Works

Empirical analysis of **55 real Antigravity sessions** (**8,446 LLM turns**,
**17,302 tool calls**, **55.25 hours** of single-agent active time; see
[docs/ANALYSIS_REPORT.md](docs/ANALYSIS_REPORT.md)) revealed that slow tasks are
rarely limited by token generation speed. Instead, four structural bottlenecks
dominate wall-clock time:

| Measured Bottleneck                | Empirical Cost                                                                                                                                    | How `batch-fast` Eliminates It                                                                                                                         |
|:-----------------------------------|:--------------------------------------------------------------------------------------------------------------------------------------------------|:-------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Per-turn TTFT floor**            | `~6.1 s` median TTFT (`79%` of a median turn; `68.1%` of turns emit `<700` tokens)                                                                | Batches an average of **4.89** logical actions per MCP call (`5.95×` in subagents), cutting unnecessary round-trip turns (`~6–8 s` each)               |
| **Serial checks & fragmented ops** | `52.5%` of `edit_file` calls are same-file splits; `46.3%` of `run_command` calls are read-only searches (`~2.0 s` median vs `2.1 ms` local `rg`) | Consolidates up to 20 searches, 50 file edits + `verify`, or 12 build/test commands inside one persistent local Stdio MCP server                       |
| **Cold-start exploration**         | First 3 turns average **49.2 seconds** inspecting directory layout, git state, and scripts                                                        | `SessionStart` hook injects a `≤1.5 KB` snapshot (git state, 2-level tree, multi-module scripts) once in `~35–50 ms`                                   |
| **Context bloat & cache decay**    | `read_file` accounts for **81.9%** of tool-returned bytes; `>60 s` gaps spike cache misses from `1.4%` to `15.9%–93.8%`                           | Symbol outlines first + parallel targeted `read_file`, hard `≤8.8 KB` UTF-8 inline cap (zero `output.txt` disk spills), and multimodal isolation rules |

### Hybrid Execution Architecture

`batch-fast` never replaces fast native reads. It combines batched local MCP
tools with Antigravity's locally allowlisted `read_file` (`~7 ms`, `46 KB/call`
inline, zero remote check):

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-light.svg" />
    <img alt="batch-fast Hybrid Execution Architecture" src="assets/architecture-light.svg" width="100%" />
  </picture>
</p>

<details>
<summary>Opt-in <code>EXPERIMENTAL_BATCH_TUNING=1</code> architecture (1-turn atomic <code>patternEdits</code> pipeline)</summary>

When `EXPERIMENTAL_BATCH_TUNING=1` is set on the MCP server, `apply_edits`
exposes `patternEdits` inside the `≤1280 B` schema budget and routes matches
through the same in-memory discovery, `expectedMatches` guard, Phase 1/2 atomic
writer, and inline `verify` pipeline:

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-experimental-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-experimental-light.svg" />
    <img alt="batch-fast EXPERIMENTAL_BATCH_TUNING=1 Architecture" src="assets/architecture-experimental-light.svg" width="100%" />
  </picture>
</p>

</details>

### Plugin Components

| Component                   | Path                                                                                | Role                                                                                                                                                                 |
|:----------------------------|:------------------------------------------------------------------------------------|:---------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Plugin Manifest**         | [`plugin.json`](plugin.json)                                                        | Standard Antigravity manifest; passes `agy plugin validate --strict`                                                                                                 |
| **Local Stdio MCP Server**  | [`mcp_config.json`](mcp_config.json) → [`dist/mcp-server.mjs`](dist/mcp-server.mjs) | Persistent local process exposing 5 eagerly loaded composite tools (`"eager": true`) under `agy-fast_fast`                                                           |
| **Startup Snapshot Hook**   | [`hooks.json`](hooks.json) → [`dist/session-start.mjs`](dist/session-start.mjs)     | Runs once on `SessionStart` (`~35–50 ms`, `250 ms` scan circuit-breaker + OS/home-dir skip list), emitting a `≤1.5 KB` workspace snapshot                            |
| **Routing & Hygiene Rules** | [`rules/AGENTS.md`](rules/AGENTS.md)                                                | Compact (`~6.2 KB`) routing guide with inlined schemas (supports user-owned `rules/AGENTS.local.md` with `trigger: always_on` frontmatter, preserved across updates) |
| **Background Auto-Updater** | [`dist/updater.mjs`](dist/updater.mjs)                                              | Detached 4 h release checker with staged MCP smoke verification                                                                                                      |
| **Offline Benchmark CLI**   | [`dist/benchmark.mjs`](dist/benchmark.mjs)                                          | Local `transcript.jsonl` analyzer and before/after A/B comparator                                                                                                    |

## Real-World Benchmarks

Across **10 days of sanitized real coding transcripts**
(**14 baseline main sessions / 5,771 turns** vs.
**7 `agy-fast` main sessions / 901 turns**, plus
**104 baseline vs. 4 `agy-fast` subagent sessions**; all repository names,
paths, and identifiers stripped), each `agy-fast` call batched an average of
**4.89 logical operations** (`5.95×` in subagents):

| Metric *(normalized per logical action)*                        | Main Sessions (Baseline) | Main Sessions (`agy-fast`) |       Delta | `≥150k` Long Context |      Subagents |
|:----------------------------------------------------------------|-------------------------:|---------------------------:|------------:|---------------------:|---------------:|
| **LLM turns / 10 actions**                                      |                     5.23 |                   **3.47** |  **-33.7%** |           **-38.2%** |     **-58.8%** |
| **Upstream requests / 10 actions** *(LLM + remote checks)*      |                     9.82 |                   **6.05** |  **-38.4%** |           **-42.6%** |     **-62.0%** |
| **Prompt Cache hit rate** *(miss spikes)*                       |           89.6% *(7.5%)* |         **94.0%** *(4.8%)* | **+4.4 pp** |   **95.0%** *(3.3%)* | 92.4% *(2.8%)* |
| **Uncached fresh input / action**                               |               10,413 tok |              **4,822 tok** |  **-53.7%** |           **-61.5%** |     **-51.3%** |
| **Est. billable quota / action** *(1 : 0.1 : 5)*                |                22,458 eq |              **15,387 eq** |  **-31.5%** |           **-36.5%** |     **-54.0%** |
| **Tool-return upload / action** *(actual local bytes)*          |                  5.06 KB |                **3.05 KB** |  **-39.7%** |           **-42.6%** |     **-13.3%** |
| **Incremental text upload / action** *(fresh input est.)*       |                  35.6 KB |                **16.5 KB** |  **-53.7%** |           **-61.6%** |     **-51.3%** |
| **Full-context text upload / action** *(stateless resend est.)* |                 342.2 KB |               **276.2 KB** |  **-19.3%** |           **-21.9%** |     **-58.9%** |

**Production hardening highlights (`v0.2.x`):**

- **0 disk spills** across 134 consecutive `v0.2.x` MCP calls — strict `≤8.8 KB`
  UTF-8 inline cap prevents Antigravity's `output.txt` spill-to-disk extra
  turns.
- **+75% effective throughput (`35.1 → 61.5 tok/s`)** and
  **`>60s` stall turns reduced from `31.2% → 7.4%`** in a same-session
  before/after `v0.2.1` comparison (99 vs. 374 turns) once multimodal
  screenshots were isolated out of `>180k`-token main sessions (`0` screenshots
  loaded in main coding sessions post-upgrade).
- **0 lazy-load schema-read turns** — compact schemas are inlined directly in
  [`rules/AGENTS.md`](rules/AGENTS.md).

<details>
<summary>Methodology, quota sensitivity &amp; fixed prompt overhead</summary>

- **Logical action normalization:** One `batch_search` with 5 queries counts as
  5 actions, one `apply_edits` touching 6 hunks + `verify` counts as 7 actions,
  and one built-in `read_file`/`edit_file`/`run_command` counts as 1
  action—ensuring apples-to-apples comparison per unit of work rather than raw
  tool-call counts.
- **Quota weighting sensitivity:** Standard weighting (`1.0×` uncached input,
  `0.1×` cache read, `5.0×` output) yields **-31.5%** on main sessions
  (**-36.5%** on `≥150k` sessions). Results hold under conservative cache
  discounts (`1 : 0.25 : 4` → **-25.8%**) and high-output weighting
  (`1 : 0.1 : 8` → **-29.4%**).
- **Fixed prompt overhead:** `rules/AGENTS.md` + `SessionStart` snapshot add
  **~1.7k tokens** once per session (cached from turn 2 onward, `~170` eq
  tokens/turn). Avoiding a single redundant turn (`~44k` eq tokens) or blind
  full-file read pays back this overhead **>20×**.

</details>

### A/B/C Simulated MCP Workflow by AI Agent (`bun run bench:abc`)

Reproducible same-workload benchmark (**26 coding operations**: 12 searches, 3
outlines, 3 slices, 6 hunks across 3 files, 2 checks) executed live across
**A (`Baseline` single-op)**, **B (`agy-fast` original Node `v26.13.1`)**, and
**C (`batch-fast` Bun `1.4.6` `--aot --trim`)**, scored with
`bun dist/benchmark.mjs analyze` on de-identified `transcript.jsonl` files (see
[docs/BENCHMARK.md](docs/BENCHMARK.md)):

| AI Agent                        | Variant                            | Tool Calls |     Tool-Return / op |   Cold Hook + Workflow Wall |    CPU (`user+sys`) |             Peak RSS |
|:--------------------------------|:-----------------------------------|-----------:|---------------------:|----------------------------:|--------------------:|---------------------:|
| **Google Antigravity**          | A: Baseline (single-op)            |         26 |              4.02 KB |          106 ms *(no hook)* |                   — |                    — |
| **Google Antigravity**          | B: `agy-fast` (original, Node 26)  |          6 |     1.14 KB (-71.6%) |                      160 ms |              370 ms |              71.1 MB |
| **Google Antigravity**          | C: **`batch-fast` (Bun AoT+trim)** |      **6** | **1.14 KB (-71.6%)** | **50 ms** (**3.2x faster**) | **140 ms (-62.2%)** | **42.3 MB (-40.5%)** |
| **Claude Code / Desktop**       | C: **`batch-fast` (Bun AoT+trim)** |      **6** | **1.14 KB (-71.6%)** |                   **50 ms** |          **140 ms** |          **42.8 MB** |
| **Codex CLI / ChatGPT Desktop** | C: **`batch-fast` (Bun AoT+trim)** |      **6** | **1.14 KB (-71.6%)** |                   **50 ms** |          **160 ms** |          **42.3 MB** |
| **Pi (`pi.dev`)**               | C: **`batch-fast` (Bun AoT+trim)** |      **6** | **1.14 KB (-71.6%)** |                   **50 ms** |          **150 ms** |          **42.3 MB** |
| **OpenCode (V2)**               | C: **`batch-fast` (Bun AoT+trim)** |      **6** | **1.14 KB (-71.6%)** |                   **50 ms** |          **150 ms** |          **42.2 MB** |

> [!TIP]
> **Opt-in `EXPERIMENTAL_BATCH_TUNING=1`:** Set `EXPERIMENTAL_BATCH_TUNING=1` on
> the MCP server to enable `apply_edits.patternEdits` (atomic glob/regex
> multi-file edits with `expectedMatches` guard + inline `verify`), collapsing
> deterministic refactors from **2 turns → 1 turn (-50% turns, -23.7%
> tool-return bytes, -33.3% CPU)** while keeping default behavior 100%
> unchanged (see [docs/BENCHMARK.md](docs/BENCHMARK.md)).

### Runtime & Single-Binary Benchmarks (Bun Canary `--aot --trim`)

Compiled as a standalone zero-dependency binary (`41.32 MB`, `15.5 MB` trimmed)
with Bun `1.4.6` Canary (`--compile --aot --minify --trim`) and Bun-native
`spawn`/`which`/`file` + single-pass `rg` optimizations, compared against
original `agy-fast` on Node `v26.13.1` (see
[docs/BENCHMARK.md](docs/BENCHMARK.md) for full methodology, resource metrics,
and reproduction steps):

| Operation                                                      | Original `agy-fast` (Node `v26.13.1`) | `batch-fast` (Bun `1.4.6` `--aot --trim`) | Delta                        |
|:---------------------------------------------------------------|--------------------------------------:|------------------------------------------:|:-----------------------------|
| **Cold MCP startup** (`initialize` + `tools/list`)             |                               69.1 ms |                               **12.3 ms** | **5.6x faster**              |
| **Cold `session-start` hook**                                  |                               87.1 ms |                               **20.1 ms** | **4.3x faster**              |
| **`batch_search`: `text` / `regex`**                           |                        16.0 / 16.3 ms |                          **7.7 / 7.9 ms** | **2.1x faster**              |
| **`batch_search`: `symbol` / `refs`**                          |                        15.5 / 14.7 ms |                          **6.6 / 6.8 ms** | **2.2x–2.3x faster**         |
| **`batch_search`: single-file `text`**                         |                                4.3 ms |                                **0.2 ms** | **21.7x faster**             |
| **`batch_search`: mixed 4-query** (`text+regex+symbol+git`)    |                               37.8 ms |                               **13.3 ms** | **2.8x faster**              |
| **`read_slices` / `quick_outline`**                            |                          1.0 / 7.8 ms |                          **0.4 / 3.8 ms** | **2.1x–2.5x faster**         |
| **Idle / Load Peak RSS** (20x `mixed 4-query`)                 |                       47.9 / 111.5 MB |                        **28.8 / 69.8 MB** | **-39.9% / -37.4%**          |
| **Idle / Load Peak Footprint** (20x `mixed 4-query`)           |                        18.8 / 83.5 MB |                        **14.8 / 52.9 MB** | **-21.3% / -36.6%**          |
| **Total CPU time** (20x `mixed 4-query`)                       |                              1,520 ms |                                **680 ms** | **-55.3% CPU**               |
| **11-session workflow replay** (151 batched calls: wall / CPU) |                      1,000 / 3,860 ms |                        **450 / 2,940 ms** | **2.2x faster** (-23.8% CPU) |
| **11-session workflow replay Peak RSS** (151 batched calls)    |                              144.6 MB |                               **78.0 MB** | **-46.1%**                   |

### Verify on Your Own Transcripts (100% Offline)

Measure your own Antigravity sessions locally — nothing ever leaves your
machine:

```bash
# Summarize all local Antigravity transcripts
bun dist/benchmark.mjs analyze --local

# Analyze only the 10 most recently modified local transcripts
bun dist/benchmark.mjs analyze --local --recent 10

# Slice sessions since install time and compare With vs. Without batch-fast
bun dist/benchmark.mjs analyze --local \
  --since 2026-11-19T12:51:00+08:00 --split-usage

# Compare two task runs (before vs. after)
bun dist/benchmark.mjs compare \
  --before ./run-before/transcript.jsonl \
  --after ./run-after/transcript.jsonl
```

## The 5 MCP Tools

| Scenario                                                          | Preferred Tool                               | Why                                                                             |
|:------------------------------------------------------------------|:---------------------------------------------|:--------------------------------------------------------------------------------|
| Run ≥2 text, regex, glob, fuzzy, or read-only git queries         | **`batch_search`**                           | 1 call for up to 20 concurrent queries (`<70 ms` local)                         |
| Map unknown large files (`>800` lines, or `≥3` `>300`-line files) | **`quick_outline`** *(or **`read_slices`**)* | Flat `paths`-only symbol outlines across up to 40 files without full-file dumps |
| Read `1–2` files (`<=800` lines) or known line ranges             | Built-in `read_file`                         | Locally allowlisted (`~7 ms`, `46 KB / 800 lines`, 0 safety check)              |
| Edit ≥2 hunks/files in one turn, or edit + verify                 | **`apply_edits`**                            | Atomic or `bestEffort` multi-file edits + optional inline `verify`              |
| Run ≥2 independent build, lint, test, or diagnostic commands      | **`run_checks`**                             | Concurrent execution with head-tail folded error-focused output                 |

> [!NOTE]
> **Antigravity eager loading:** Antigravity is the first-class plugin target —
> `batch-fast` ships its `hooks.json` hooks, `rules/AGENTS.md` rules, installer,
> and zero-latency auto-updater for it. Under eager loading, the host injects a
> required `toolSummary` argument into every `mcp_agy-fast_fast_*` call (see
> [`rules/AGENTS.md` Rule 1](rules/AGENTS.md)); this injection is an Antigravity
> eager-loading behavior — it does not apply to lazy `call_mcp_tool` calls or
> standalone MCP hosts. Include it (a short summary of what the call does) or
> the first call fails with `missing property 'toolSummary'`.
>
> **Multi-host ports (Pi, OpenCode V2, Claude Code / Desktop, Codex CLI /
> ChatGPT Desktop):** See [docs/PORTS.md](docs/PORTS.md) or run:
>
> | Host                            | Install Command                                          | Config / Rules Snippet                                      |
> |:--------------------------------|:---------------------------------------------------------|:------------------------------------------------------------|
> | **Pi (`pi.dev`)**               | `node scripts/install.mjs install --host pi`             | `node scripts/install.mjs mcp-config --host pi`             |
> | **OpenCode (V2)**               | `node scripts/install.mjs install --host opencode`       | `node scripts/install.mjs mcp-config --host opencode`       |
> | **Claude Code**                 | `node scripts/install.mjs install --host claude-code`    | `node scripts/install.mjs mcp-config --host claude-code`    |
> | **Claude Desktop**              | `node scripts/install.mjs install --host claude-desktop` | `node scripts/install.mjs mcp-config --host claude-desktop` |
> | **Codex CLI / ChatGPT Desktop** | `node scripts/install.mjs install --host codex`          | `node scripts/install.mjs mcp-config --host codex`          |
>
> Standard MCP hosts can also mount `npx -y batch-fast mcp` directly and print
> host-agnostic routing rules with `npx -y batch-fast mcp-config --rules`,
> optionally passing `--tools` (tool subset) and/or `--schema-compat=minimal`
> (strict JSON Schema subset hosts; runtime validation stays unchanged).

### 1. `batch_search` — Concurrent Code, Path & Read-Only Git Search

- **Up to 20 mixed queries per call:** `text`, `regex`, `glob`, `fuzzy`, and
  read-only `git` (`status`, `diff`, `log`, `show`, `branch`, `rev-parse`,
  `ls-files`, `blame`, `shortlog`, `describe`, `tag --list`, `remote -v`),
  including cross-repo lookups via per-query `path`.
- **Precision controls:** Filter by `fileType` (e.g., `typescript`, `python`,
  `gdscript`) or `glob`, switch `outputMode` (`content` | `files_with_matches` |
  `count`), enable cross-line `multiline: true` (where `count` reports
  occurrences per file), use `type: "fuzzy"` for case-insensitive path matching,
  or pass `sortBy: "mtime"` on `glob` queries for newest-first results.
- **Resilient & inline-safe:** Uses `rg` when installed with automatic Node.js
  fallback, auto-recovers common LLM `glob` mistakes (`|` alternation and bare
  keywords), and enforces the `≤8.8 KB` UTF-8 cap.

### 2. `apply_edits` — Atomic Multi-Hunk & Multi-File Edits + Verify

- **Up to 50 files per call:** Validates every hunk and overlap in memory before
  touching disk (`0` files modified on error), or pass `bestEffort: true` on
  larger batches so valid files commit atomically per file while failed files
  return closest-line / drifted-line snippets for targeted retry.
- **Faithful file handling:** Preserves CRLF/mixed line endings, UTF-8 BOM, file
  permissions, and symlinks; supports `startLine`/`endLine` (with automatic
  recovery for globally unique drifts `<=50` lines), `replaceAll`,
  `create`/`overwrite`, `dryRun`, and optional compact `+-2`-line `diff: true`
  output.
- **Inline `verify`:** Optionally runs a build/typecheck/test command right
  after writing, stripping noisy logs (e.g., Pino/Bunyan info JSON, Maven
  footers) so root causes stay within budget.

### 3. `quick_outline` — Flat Multi-Language Symbol Outlines

- **Up to 40 files per call** *(10–20 recommended per batch)*: Takes a flat
  `paths: string[]` array to extract exact `[startLine, endLine]` symbol/section
  maps for **TypeScript / JavaScript**
  *(incl. Fastify/Express routes & test blocks)*, **HTML / Vue / Svelte**,
  **CSS / SCSS / Less**, **Python**, **Godot GDScript (`.gd`)**, **Go**,
  **Rust**, **Java / Kotlin / C# / Swift / C / C++**, **Shell**, **Markdown**,
  and **JSON / YAML**—making outline-first exploration effortless before
  parallel built-in `read_file`.

### 4. `read_slices` — Symbol Outlines + Targeted Line Slices

- **Outlines + piggybacked slices:** Supports the same 15-format outlines (with
  breadth-first water-filling per file) plus optional tiny
  `[startLine, endLine]` slices in one call under the `≤8.8 KB` UTF-8 budget,
  while steering bulk range reads (`>150` lines) to parallel built-in
  `read_file`.

### 5. `run_checks` — Concurrent Build, Lint, Test & Diagnostic Runner

- **Up to 12 commands per call:** Executes independent non-interactive shell
  commands in a bounded worker pool (`concurrency: 1..8`) with per-command
  timeouts (`1..150 s`, sharing a `150 s` call budget under Antigravity's
  `180 s` MCP limit), ANSI escape stripping, and transparent Windows unwrapping
  of trivial `powershell -Command "..."` wrappers around allowlisted binaries
  (`git`, `npm`, `node`, `rg`, `pytest`, `cargo`, etc.) to skip PowerShell
  cold-start overhead while leaving PowerShell cmdlets/aliases untouched.
- **Head-Tail adaptive output modes:** `compact` (default) collapses passing
  commands to 1-line summaries and uses **Head-Tail folding** on large failures
  so both initial root-cause errors and final summary/stack tails survive the
  `≤8.8 KB` inline cap; `full` preserves stdout for diagnostic or audit scripts
  with Head-Tail folding when capped.

<details>
<summary>Example batched MCP calls (JSON payloads)</summary>

**`batch_search` — 3 heterogeneous queries in one call:**

```json
{
  "queries": [
    {
      "type": "regex",
      "pattern": "export (async )?function",
      "fileType": "typescript",
      "outputMode": "files_with_matches"
    },
    { "type": "fuzzy", "pattern": "mcp server" },
    { "type": "git", "pattern": "status --short" }
  ]
}
```

**`apply_edits` — Multi-file edit + inline typecheck in one call:**

```json
{
  "edits": [
    {
      "path": "src/a.ts",
      "hunks": [{ "target": "oldCall()", "replacement": "newCall()" }]
    },
    {
      "path": "src/b.ts",
      "hunks": [
        {
          "target": "v1",
          "replacement": "v2",
          "startLine": 10,
          "endLine": 25
        }
      ]
    }
  ],
  "bestEffort": true,
  "verify": "bun run typecheck"
}
```

</details>

## Updates, Diagnostics, and Uninstall

### Day-to-Day CLI Reference

| Task                                                                                                                                        | Command                                                                                                                      |
|:--------------------------------------------------------------------------------------------------------------------------------------------|:-----------------------------------------------------------------------------------------------------------------------------|
| **Health check** *(Node, `rg`, live MCP handshake, `SessionStart` latency, manifest validation, read-only local storage health)*            | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor`                                                          |
| **Check for updates** *(read-only)*                                                                                                         | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs update --check`                                                  |
| **Update now** *(stages & runs MCP smoke test before swapping)*                                                                             | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs update`                                                          |
| **Interactive update / skip a version** *(`[y]es/[n]o/[s]kip`, or `none` to clear)*                                                         | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs update --prompt` *(or `update --skip-version <ver\|none>`)*      |
| **Configure auto-update** *(`auto` \| `notify` \| `off`)*                                                                                   | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs config --auto-update notify --interval 24`                       |
| **Switch MCP tool loading / edits format** *(`--tool-loading eager\|lazy`, `--edits-format auto\|array\|string`; preserved across updates)* | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs config --tool-loading lazy` *(or `config --edits-format array`)* |
| **Direct CLI mode** *(for Swarm workers & non-MCP scripts)*                                                                                 | `node ~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs --cli <search\|outline\|slice\|edit\|check>`                     |
| **Standalone MCP stdio server** *(standard MCP hosts; forwards `--tools`, `--schema-compat=minimal`, `--cli`)*                              | `npx -y batch-fast mcp` *(or `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs mcp`)*                              |
| **Generate MCP config / generic rules** *(`--host mcp-only\|json\|generic\|antigravity`, `--tools`, `--rules`)*                             | `npx -y batch-fast mcp-config --rules` *(or `node .../scripts/install.mjs mcp-config`)*                                      |
| **Uninstall cleanly**                                                                                                                       | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs uninstall`                                                       |

> From a local repository clone, `./install.sh <command>` (macOS/Linux) and
> `.\install.ps1 <command>` (Windows) accept the same subcommands (`doctor`,
> `update`, `config`, `uninstall`).

### Zero-Latency Background Auto-Updater

- **0 ms session startup cost:** Every **4 hours**, `SessionStart` spawns a
  detached background process (`dist/updater.mjs`) *after* emitting the
  workspace snapshot.
- **Verified before swap:** Checks GitHub release tags (`git ls-remote --tags`
  with GitHub Releases API fallback), clones into an isolated staging directory,
  runs a **live MCP smoke test**, and atomically replaces runtime
  files—automatically rejecting broken releases while preserving any
  user-created `rules/AGENTS.local.md` (add `---\ntrigger: always_on\n---` YAML
  frontmatter so Antigravity loads it; gitignored for `git clone` installs).
- **Safe by design:** Standard copied installs and clean direct `git clone`
  installs auto-update automatically; `--link` dev symlinks and dirty git repos
  are **never overwritten** (notify-only). A one-time notice appears in the next
  new session when an update is applied or available.

<details>
<summary>Environment variable overrides &amp; applying updates</summary>

| Environment Variable               | Values / Default                                                             | Purpose                                                                                                                                                                                                                                        |
|:-----------------------------------|:-----------------------------------------------------------------------------|:-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `BATCH_FAST_AUTO_UPDATE`           | `auto` *(default)* \| `notify` \| `off`                                      | Overrides saved auto-update mode                                                                                                                                                                                                               |
| `BATCH_FAST_UPDATE_INTERVAL_HOURS` | `4` *(default; `0.01..720`; CLI `--interval`: `1..720`)*                     | Background check interval in hours                                                                                                                                                                                                             |
| `BATCH_FAST_UPDATE_CHANNEL`        | `release` *(default)* \| `main`                                              | Track stable semver release tags or `main`                                                                                                                                                                                                     |
| `BATCH_FAST_REPO`                  | Git URL                                                                      | Use a custom mirror or fork                                                                                                                                                                                                                    |
| `BATCH_FAST_TOOL_LOADING`          | `eager` *(default)* \| `lazy`                                                | Overrides the MCP tool loading mode written to `mcp_config.json` during install/update (also `config --tool-loading`)                                                                                                                          |
| `BATCH_FAST_CACHE_DIR`             | Directory path *(default: `~/.gemini/cache/agy-fast`)*                       | Overrides the local cache directory for `config.json`, update state, lock files, and overflow `spills/`                                                                                                                                        |
| `BATCH_FAST_SPILL`                 | `1` *(default)* \| `0` \| `off`                                              | Enables/disables zero-dep spill-on-overflow saving full output of truncated `run_checks` / `apply_edits(verify)` / `batch_search` calls under `<cache>/spills/` (capped at 2 MiB/file, 20-file FIFO rotation)                                  |
| `BATCH_FAST_EDITS_FORMAT`          | `auto` *(default)* \| `array` \| `string`                                    | Controls `apply_edits.edits` schema (`auto` uses token-saving native arrays on eager-capable CLI ≥1.5.8, Desktop 2.0, IDE, and third-party hosts, and switches to JSON array strings on pre-eager CLI 1.5.0–1.5.7; server always accepts both) |
| `BATCH_FAST_HOST`                  | e.g. `cli@1.5.14`, `ide@2.7.0`, `desktop@2.34.0`                             | Overrides auto-detected Antigravity host surface & version                                                                                                                                                                                     |
| `BATCH_FAST_TOOLS`                 | Comma-separated tool names *(default: all 5)*                                | Exposes only the specified MCP tool subset (also `--tools <list>`)                                                                                                                                                                             |
| `BATCH_FAST_SCHEMA_COMPAT`         | `standard` *(default)* \| `minimal`                                          | Strips numeric/array range keywords (`minimum`/`maximum`/`minItems`/`maxItems`) from `tools/list` for strict JSON Schema subset hosts (also `--schema-compat=minimal`; runtime validation stays unchanged)                                     |
| `BATCH_FAST_WORKSPACE_BOUNDARY`    | `auto` \| `strict` \| `off` *(default: `off`, or `auto` when roots are set)* | Enforces workspace boundary checks on tool paths (also `--workspace-boundary`)                                                                                                                                                                 |
| `BATCH_FAST_ALLOWED_ROOTS`         | Delimiter-separated absolute paths                                           | Trusted workspace roots for boundary checks (also `--allowed-roots`)                                                                                                                                                                           |
| `BATCH_FAST_DISABLE_VERIFY`        | `1` \| `true` \| `0` \| `false` *(default: off)*                             | Removes `apply_edits.verify` shell execution (also `--disable-verify`)                                                                                                                                                                         |
| `EXPERIMENTAL_BATCH_TUNING`        | `1` \| `true` \| `yes` \| `on` *(default: unset)*                            | **Opt-in:** exposes `apply_edits.patternEdits` (atomic glob/regex multi-file edits with `expectedMatches` guard + inline `verify`) to collapse refactors from 2 turns to 1; default behavior stays 100% unchanged                              |

> Legacy `AGY_FAST_*` names remain supported as backwards-compatible aliases;
> `BATCH_FAST_*` takes precedence when both are set.

**Applying updates:** Updated `rules/AGENTS.md` and `dist/session-start.mjs`
take effect automatically on the next new session. In Antigravity Desktop 2.0 /
IDE, reload or restart the window once to refresh the resident MCP server
process.

</details>

## Policy Compliance and Safety

- **Official interfaces only:** Built exclusively on documented Antigravity
  extension APIs (`plugin.json`, `mcp_config.json`, `hooks.json`,
  `rules/AGENTS.md`).
- **Non-invasive by design:** Never alters or interferes with Antigravity's
  native UI, **diff viewer/window**, **modified-files list**, checkpoints, or
  built-in tools.
- **No safety or binary tampering:** Does not patch client binaries, alter
  authentication, or bypass Antigravity's built-in safety evaluations.
- **Zero per-step blocking hooks:** Registers no `PreToolUse`, `PostToolUse`,
  `PreInvocation`, `PostInvocation`, or `Stop` hooks.
- **Fail-open startup hook:** On unreadable directories or malformed stdin,
  `SessionStart` returns `{}` and exits cleanly—never blocking a session.
- **Local-first & auditable:** All 5 MCP tools and the benchmark CLI run 100%
  locally with zero code or transcript uploads; shipped `dist/*.mjs` bundles are
  unminified ESM so every executed line is directly auditable.

## FAQ

### Does `batch-fast` affect Antigravity's native UI, diff viewer, or modified-files list?

No. `batch-fast` runs strictly as a standard local Stdio MCP plugin with a
`SessionStart` hook. It never patches the Antigravity client or interferes with
the native diff viewer/window, modified-files list, checkpoints, built-in tools,
or safety checks.

### Does `batch-fast` save token quota and upload bandwidth in addition to reducing latency?

Yes. Across 10 days of sanitized real coding transcripts, batching ~4.9
operations per MCP call reduced LLM turns by **33.7%**, estimated billable token
quota by **31.5%** (**36.5%** in `≥150k`-token sessions; **54.0%** in
subagents), tool-return upload bytes by **39.7%**, and `>60s` stall turns from
**31.2% → 7.4%**.

### Does `batch-fast` replace Antigravity's built-in `read_file` or `edit_file` tools?

No — it complements them in a hybrid workflow. Built-in `read_file` is locally
allowlisted (`~7 ms`, `46 KB / 800 lines/call`, zero remote/safety check), so
`batch-fast` routes single files `<=800` lines and known line ranges straight to
parallel built-in `read_file`, while handling multi-query searches, large-file
outlines, multi-hunk/multi-file edits with inline `verify`, and concurrent
checks via MCP.

### Does `batch-fast` cause 4x custom-agent billing or safety reviews? Why no MCP on tiny tasks?

- **No 4x custom-agent multiplier**: `batch-fast` ships **zero custom agents**
  (`agents 0`)—only 5 MCP tools, a zero-check `SessionStart` hook, and routing
  rules.
- **Cuts serial safety reviews to `1/N`**: Under Antigravity `v2.35+` / `v2.36+`
  background safety monitoring, built-in `read_file` is allowlisted (`0`
  checks), whereas MCP calls, `edit_file`, `write_file`, and shell commands each
  trigger serial `sir_flash_lite` review (`~1.1–1.5 s`). Merging N edits/checks
  into one `apply_edits` or `run_checks` call reduces both latency and
  safety-review count (plus Stage 3 escalation risk) to `1/N`.
- **Small vs. multi-file tasks**: On tiny 1–2 file tasks (5–6 tool calls), the
  rules intentionally stay on zero-check `read_file` and single native tools so
  gains come from the `SessionStart` snapshot and parallel reads; MCP batching
  activates automatically on multi-file, multi-query, or multi-hunk sessions.

### Frontend & UI: does `batch-fast` stop the main agent from viewing screenshots or design specs?

No — Rule 3 uses **tiered image hygiene** rather than a blanket ban:

- **Short/medium sessions (`<150k` tokens) & pixel-level UI work**: Direct image
  reads in the main session are **allowed** for 1–2 UI screenshots or design
  mockups where exact spacing, alignment, visual hierarchy, or styling fidelity
  matters. Once the visual polish step is done and before moving into long
  multi-file coding, run `/compact` (or start a fresh session) so old image
  payloads do not carry into a long session.
- **Long sessions (`>150k` tokens) & bulk screenshot/QA/OCR audits**: Loading
  `.png`/`.jpg`/`.webp` directly into a `>150k`-token session invalidates prompt
  cache and triggers a **3–7× TTFT cliff (`40–97 s/turn`)**; in those cases,
  Rule 3 delegates visual checks to a subagent returning structured
  **text-only** findings (selectors, pixel values, layout issues).
- **Custom override for design-heavy workflows**: If you want the main agent to
  always view images directly without restriction, add a personal override in
  `<plugin-dir>/rules/AGENTS.local.md` (gitignored and preserved automatically
  across `batch-fast` updates):

```markdown
---
trigger: always_on
---
Override Rule 3: Always allow direct image reads in the main session for
UI/design review.
```

### Which AI agents and operating systems are supported?

`batch-fast` supports **Pi (`pi.dev`)**, **OpenCode (V2)**,
**Claude Code & Claude Desktop**, **Codex CLI & ChatGPT Desktop**, and
**Google Antigravity** (CLI `agy`, Desktop 2.0, IDE) across
**macOS, Linux, and Windows**. It requires **Bun >= 1.2** with zero runtime
dependencies (optional `ripgrep`/`rg` with automatic in-process fallback).

### Does `batch-fast` send any code or transcript data to external servers?

No. All MCP tools, host extensions, the `SessionStart` snapshot hook, and the
transcript benchmark CLI operate 100% locally. The only optional network request
is the background update checker checking public GitHub release tags once every
4 hours, which can be switched to `notify` or disabled completely via
`config --auto-update off` or `BATCH_FAST_AUTO_UPDATE=off`.

### How do I verify the speedup or uninstall `batch-fast` cleanly?

Run `bun dist/benchmark.mjs analyze --local --split-usage` to benchmark your own
local transcripts completely offline. To remove `batch-fast` at any time, run
`bun scripts/install.mjs uninstall --host <host>` (or
`bun ~/.gemini/config/plugins/agy-fast/scripts/install.mjs uninstall` for
Antigravity).

### Why do long turns (`>60s–120s`) hit `unexpected EOF` / `broken pipe` / `stream interrupted` behind a proxy?

Long thinking or multi-file coding turns keep a single SSE stream open for 1–5
minutes. Auto-switching proxy groups (`url-test` / `fallback`), UDP/QUIC idle
drops, or short proxy read timeouts frequently cut those streams mid-flight
(`benchmark.mjs` surfaces these under `Network/SSE disconnect errors`).
`batch-fast` never reads or modifies third-party proxy configs; instead, pin the
Antigravity API domains to a **static, low-loss TCP node** (not `url-test`) and
enable TCP KeepAlive in your proxy client:

<details>
<summary>Copyable proxy routing templates (Clash / Mihomo Merge Override, Surge, sing-box)</summary>

**Clash / Mihomo (GUI YAML Merge Override such as Clash Verge Rev / Mihomo Party
— use `prepend-rules:` so you do NOT overwrite existing subscription rules; for
standalone `mihomo` core `config.yaml`, place these 4 lines at the top of
`rules:` because native `mihomo` ignores `prepend-rules:`; replace
`Static-TCP-Node` with your manual TCP node or group name):**

```yaml
keep-alive-idle: 15
keep-alive-interval: 15
prepend-rules:
  - DOMAIN,daily-cloudcode-pa.googleapis.com,Static-TCP-Node
  - DOMAIN,cloudcode-pa.googleapis.com,Static-TCP-Node
  - DOMAIN,oauth2.googleapis.com,Static-TCP-Node
  - DOMAIN,aicode.googleapis.com,Static-TCP-Node
```

**Surge (`[Rule]` — place above generic Google / `FINAL` rules):**

```ini
DOMAIN,daily-cloudcode-pa.googleapis.com,Static-TCP-Node
DOMAIN,cloudcode-pa.googleapis.com,Static-TCP-Node
DOMAIN,oauth2.googleapis.com,Static-TCP-Node
DOMAIN,aicode.googleapis.com,Static-TCP-Node
```

**sing-box (`route.rules` — place before generic Google / `final` rules):**

```json
{
  "domain": [
    "daily-cloudcode-pa.googleapis.com",
    "cloudcode-pa.googleapis.com",
    "oauth2.googleapis.com",
    "aicode.googleapis.com"
  ],
  "outbound": "Static-TCP-Node"
}
```

> Tip: For self-hosted proxies/reverse proxies, raise `read_timeout` /
> `idle_timeout` to `>= 300s–600s` and use stable DNS (DoH/DoT) so OAuth
> refreshes do not fail mid-session.

</details>

## Development

```bash
bun install
bun run typecheck   # Strict TypeScript check
bun run build       # Bundle src/*.ts -> dist/*.mjs with Bun.build
bun run build:bin   # Compile standalone single-binary executable -> bin-dist/
bun run test        # Unit, MCP protocol, hook, benchmark & installer tests
# 11-scenario stress & performance benchmark (+ --real-repo=<path> scenario 12)
bun run bench:stress
bun run validate    # Run `agy plugin validate --strict .`
```

## Star History

<a href="https://www.star-history.com/#dalisoft/batch-fast&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date" />
  </picture>
</a>

## License

[MIT](LICENSE)

## Credits & Original Project

`batch-fast` is a multi-host fork of
[**`INK-Q/agy-fast`**](https://github.com/INK-Q/agy-fast), originally created by
[**`inkwhite`**](https://github.com/INK-Q).

Special thanks to the upstream contributors and community forks whose ideas and
features were integrated:

- [**`INK-Q/agy-fast`**](https://github.com/INK-Q/agy-fast) — Original
  architecture, MCP server, `SessionStart` snapshot hook, and benchmarks
- [**`kokoroX`**](https://github.com/kokoroX/agy-fast) — Spill-to-file
  traceability and tiered `[header L1-LN]` read outlines
- [**`iazrael`**](https://github.com/iazrael/agy-fast) — Actionable batch-edit
  diagnostics and drift recovery
- [**`haukist`**](https://github.com/haukist/agy-fast) — Workspace boundary
  enforcement (`--workspace-boundary`, `--allowed-roots`) and `--disable-verify`
- [**`NyeowsZ`**](https://github.com/NyeowsZ/agy-fast) — Symbol search
  (`symbol`/`def`/`refs`), `*.tsbuildinfo` exclusion, atomic `delete`/`moveTo`,
  and guarded range edits
