<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-light.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-dark.svg" />
  <img src="assets/logo.svg" alt="batch-fast logo" width="80" />
</picture>

# batch-fast

**Fork of [agy-fast](https://github.com/INK-Q/agy-fast) that works across multiple AI agents: batched search, edits and checks over MCP for Antigravity, Claude Code, Claude Desktop, Codex, OpenCode and Pi.**

[![Version](https://img.shields.io/github/v/tag/dalisoft/batch-fast?label=version&sort=semver&style=flat-square&color=38BDF8&labelColor=0F172A)](CHANGELOG.md)
[![GitHub Stars](https://img.shields.io/github/stars/dalisoft/batch-fast?style=flat-square&color=FACC15&labelColor=0F172A)](https://github.com/dalisoft/batch-fast/stargazers)
[![Bun >= 1.4](https://img.shields.io/badge/bun-%3E%3D1.4-22C55E?style=flat-square&logo=bun&logoColor=white&labelColor=0F172A)](#quick-start)
[![Runtime Dependencies: 0](https://img.shields.io/badge/runtime%20deps-0-38BDF8?style=flat-square&labelColor=0F172A)](#how-it-works)
[![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-64748B?style=flat-square&labelColor=0F172A)](#quick-start)
[![MIT License](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square&labelColor=0F172A)](LICENSE)

English · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Quick Start](#quick-start) · [Benchmarks](#real-world-benchmarks) · [MCP Tools](#the-5-mcp-tools) · [Analysis Report](docs/ANALYSIS_REPORT.md) · [Changelog](CHANGELOG.md)

</div>

<br />

**`batch-fast`** is a zero-dependency, policy-compliant local [MCP](https://modelcontextprotocol.io/) plugin for **multiple AI agents**: Google Antigravity, Claude Code, Claude Desktop, Codex CLI / ChatGPT desktop, OpenCode V2 and Pi. It cuts agent wall-clock latency, billable token quota, and upload traffic by consolidating high-frequency searches, multi-language symbol outlines, atomic multi-file edits, and build/test checks into batched local calls—and injecting a sub-50 ms workspace snapshot once per session—without altering the agent's native UI, diff viewer, modified-files list, checkpoints, or safety checks. The figures below were measured in Antigravity sessions.

| LLM Turns / 10 Actions | Est. Billable Quota | Tool-Return Upload | Spills & Native UI Impact |
| :---: | :---: | :---: | :---: |
| **-33.7%**<br><sub>`-38.2%` ≥150k ctx · `-58.8%` subagents</sub> | **-31.5%**<br><sub>`-36.5%` ≥150k ctx · `-54.0%` subagents</sub> | **-39.7%**<br><sub>`-53.7%` uncached fresh input</sub> | **0**<br><sub>`≤8.8 KB` inline cap · Native diff & UI untouched</sub> |

<p align="center">
  <img src="assets/demo-three-way.svg" alt="The same multi-file task three ways: Antigravity built-in tools take 6 turns and 48.2s; agy-fast 0.3.3 and batch-fast both take 2 turns and 14.1s, and batch-fast starts its server in 23 ms instead of 64 ms, peaks at 59 MB instead of 162 MB and runs in 5 agents" width="100%" />
</p>

## Quick Start

**Requirements:** **[Bun](https://bun.com) >= 1.4.0** on `PATH` (tested with 1.4.5; no `bun install` needed — pre-built, unminified zero-dependency ESM bundles are included in `dist/`). Optional: [`ripgrep` (`rg`)](https://github.com/BurntSushi/ripgrep) for faster code search (automatically falls back to a built-in JavaScript search when absent). The one exception is the Claude Desktop bundle (`.mcpb`): Claude Desktop runs it on its own built-in Node.js, so it needs no Bun.

### Supported Agents

| Agent | Install |
| :--- | :--- |
| **Google Antigravity** (CLI `agy`, Desktop 2.0, IDE) | [One-command install](#antigravity-one-command-install) below |
| **Claude Code** (CLI, IDE, Desktop *Code* tab) | `claude plugin marketplace add dalisoft/batch-fast` then `claude plugin install batch-fast@batch-fast` |
| **Claude Desktop** (Cowork, Chat) | `bunx @anthropic-ai/mcpb pack . batch-fast.mcpb`, or `bunx github:dalisoft/batch-fast mcp-config --host claude-desktop` |
| **Codex CLI / ChatGPT desktop** | `codex plugin marketplace add dalisoft/batch-fast` then `codex plugin add batch-fast@batch-fast`, or `bunx github:dalisoft/batch-fast mcp-config --host codex` |
| **OpenCode V2** | `"plugins": ["/path/to/batch-fast"]` in `opencode.json` (after cloning), or `bunx github:dalisoft/batch-fast mcp-config --host opencode` |
| **Pi** | `pi install git:github.com/dalisoft/batch-fast`, or `bunx github:dalisoft/batch-fast mcp-config --host pi` |
| Any other MCP host | `bunx github:dalisoft/batch-fast mcp` (see *More installation options*) |

Every agent gets routing guidance written for its own tools (single small operations stay on the agent's native read/edit/shell tools), plus the workspace snapshot where the agent has a hook for it. Details and plain-MCP alternatives: **[docs/HOSTS.md](docs/HOSTS.md)**.

### Antigravity: One-Command Install

Installs runtime files to `~/.gemini/config/plugins/batch-fast`, runs `agy plugin validate --strict` and `agy plugin enable batch-fast` when `agy` is installed, and verifies both the MCP server and `SessionStart` hook live:

**macOS / Linux:**

```bash
curl -fsSL https://raw.githubusercontent.com/dalisoft/batch-fast/main/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/dalisoft/batch-fast/main/install.ps1 | iex
```

**Any OS (via `bunx`, straight from GitHub):**

```bash
bunx github:dalisoft/batch-fast install
```

> [!TIP]
> **Activating in Desktop 2.0 / IDE:** Open **Customizations → Installed** in Antigravity, confirm `batch-fast` is enabled, and start a **new session** to load the `SessionStart` hook and MCP tools.
>
> **Launching `agy` CLI without approval prompts (optional):** To auto-approve `batch-fast` MCP calls and tool permissions without prompting on every step, start the CLI with:
>
> ```bash
> agy --dangerously-skip-permissions
> ```
>
> *(Official `agy` flag that auto-approves all tool permission requests without prompting — use only in trusted repositories, or pair with `--sandbox`.)*

<details>
<summary>More installation options (standalone MCP via <code>bunx</code>, local clone, direct git clone, <code>agy</code> CLI, per-repo team install, or ask Antigravity)</summary>

#### Standalone Pure MCP Server (Any Standard MCP Host)

Hosts without a dedicated package in the table above can mount the pure MCP stdio server directly via `bunx` (zero host-specific setup):

```json
{
  "mcpServers": {
    "batch-fast": {
      "command": "bunx",
      "args": ["github:dalisoft/batch-fast", "mcp"],
      "env": { "BUN_JSC_useJIT": "false" }
    }
  }
}
```

Optional flags: pass `"--tools", "batch_search,quick_outline,run_checks"` to expose a subset, `"--schema-compat=minimal"` for strict JSON Schema subset hosts, or run `bunx github:dalisoft/batch-fast mcp-config --rules` to print host-agnostic routing rules.

> `bunx` runs in the directory the host starts it in, and Bun reads `.env` and `bunfig.toml` there. In repositories you do not trust, use the config printed by `bunx github:dalisoft/batch-fast mcp-config` instead; it starts Bun with `--no-env-file` and batch-fast's own empty `bunfig.toml` (see [docs/HOSTS.md](docs/HOSTS.md)).

#### Local Clone (Any OS)

```bash
git clone https://github.com/dalisoft/batch-fast.git
cd batch-fast
bun scripts/install.mjs install
```

#### Direct Clone into Antigravity Plugins Directory (No Script Needed)

Antigravity automatically discovers plugins placed in `~/.gemini/config/plugins/`:

```bash
# macOS / Linux
git clone https://github.com/dalisoft/batch-fast.git ~/.gemini/config/plugins/batch-fast
```

```powershell
# Windows (PowerShell)
git clone https://github.com/dalisoft/batch-fast.git "$env:USERPROFILE\.gemini\config\plugins\batch-fast"
```

#### Native Antigravity CLI (`agy`)

```bash
agy plugin install /path/to/batch-fast
agy plugin enable batch-fast
```

#### Per-Repository Installation (Team Sharing)

Install only for a single repository (writes to `<repo>/.agents/plugins/batch-fast`):

```bash
bun scripts/install.mjs install --project /path/to/your-repo
```

#### Ask Antigravity Directly

Paste this prompt into Antigravity:

```text
Clone https://github.com/dalisoft/batch-fast.git to ~/.gemini/config/plugins/batch-fast, run `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs doctor`, and enable the batch-fast plugin.
```

</details>

## How It Works

Empirical analysis of **55 real Antigravity sessions** (**8,446 LLM turns**, **17,302 tool calls**, **55.25 hours** of single-agent active time; see [docs/ANALYSIS_REPORT.md](docs/ANALYSIS_REPORT.md)) revealed that slow tasks are rarely limited by token generation speed. Instead, four structural bottlenecks dominate wall-clock time:

| Measured Bottleneck | Empirical Cost | How `batch-fast` Eliminates It |
| :--- | :--- | :--- |
| **Per-turn TTFT floor** | `~6.1 s` median TTFT (`79%` of a median turn; `68.1%` of turns emit `<700` tokens) | Batches an average of **4.89** logical actions per MCP call (`5.95×` in subagents), cutting unnecessary round-trip turns (`~6–8 s` each) |
| **Serial checks & fragmented ops** | `52.5%` of `edit_file` calls are same-file splits; `46.3%` of `run_command` calls are read-only searches (`~2.0 s` median vs `2.1 ms` local `rg`) | Consolidates up to 20 searches, 50 file edits + `verify`, or 12 build/test commands inside one persistent local Stdio MCP server |
| **Cold-start exploration** | First 3 turns average **49.2 seconds** inspecting directory layout, git state, and scripts | `SessionStart` hook injects a `≤1.5 KB` snapshot (git state, 2-level tree, multi-module scripts) once in `~35–50 ms` |
| **Context bloat & cache decay** | `read_file` accounts for **81.9%** of tool-returned bytes; `>60 s` gaps spike cache misses from `1.4%` to `15.9%–93.8%` | Symbol outlines first + parallel targeted `read_file`, hard `≤8.8 KB` UTF-8 inline cap (zero `output.txt` disk spills), and multimodal isolation rules |

### Hybrid Execution Architecture

`batch-fast` never replaces the agent's own fast reads. It combines batched local MCP tools with the agent's native read tool. The diagram shows Antigravity, where that is the locally allowlisted `read_file` (`~7 ms`, `46 KB/call` inline, zero remote check):

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-light.svg" />
    <img alt="batch-fast Hybrid Execution Architecture" src="assets/architecture-light.svg" width="100%" />
  </picture>
</p>

### Plugin Components

| Component | Path | Role |
| :--- | :--- | :--- |
| **Plugin Manifest** | [`plugin.json`](plugin.json) | Standard Antigravity manifest; passes `agy plugin validate --strict` |
| **Local Stdio MCP Server** | [`mcp_config.json`](mcp_config.json) → [`dist/mcp-server.mjs`](dist/mcp-server.mjs) | Persistent local process exposing 5 eagerly loaded composite tools (`"eager": true`) under `batch-fast_fast` |
| **Startup Snapshot Hook** | [`hooks.json`](hooks.json) → [`dist/session-start.mjs`](dist/session-start.mjs) | Runs once on `SessionStart` (`~35–50 ms`, `250 ms` scan circuit-breaker + OS/home-dir skip list), emitting a `≤1.5 KB` workspace snapshot |
| **Routing & Hygiene Rules** | [`rules/AGENTS.md`](rules/AGENTS.md) | Compact (`~6.2 KB`) routing guide with inlined schemas (supports user-owned `rules/AGENTS.local.md` with `trigger: always_on` frontmatter, preserved across updates) |
| **Background Auto-Updater** | [`dist/updater.mjs`](dist/updater.mjs) | Detached 4 h release checker with staged MCP smoke verification |
| **Offline Benchmark CLI** | [`dist/benchmark.mjs`](dist/benchmark.mjs) | Local `transcript.jsonl` analyzer and before/after A/B comparator |

## Real-World Benchmarks

These numbers were measured by upstream [`agy-fast`](https://github.com/INK-Q/agy-fast) in Google Antigravity, before the fork. Across **10 days of sanitized real coding transcripts** (**14 baseline main sessions / 5,771 turns** vs. **7 `agy-fast` main sessions / 901 turns**, plus **104 baseline vs. 4 `agy-fast` subagent sessions**; all repository names, paths, and identifiers stripped), each `agy-fast` call batched an average of **4.89 logical operations** (`5.95×` in subagents):

| Metric *(normalized per logical action)* | Main Sessions (Baseline) | Main Sessions (`agy-fast`) | Main Sessions (`batch-fast`) ¹ | Delta *(`agy-fast` vs. baseline)* | `≥150k` Long Context | Subagents |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **LLM turns / 10 actions** | 5.23 | **3.47** | *3.47* | **-33.7%** | **-38.2%** | **-58.8%** |
| **Upstream requests / 10 actions** *(LLM + remote checks)* | 9.82 | **6.05** | *6.05* | **-38.4%** | **-42.6%** | **-62.0%** |
| **Prompt Cache hit rate** *(miss spikes)* | 89.6% *(7.5%)* | **94.0%** *(4.8%)* | *94.0%* | **+4.4 pp** | **95.0%** *(3.3%)* | 92.4% *(2.8%)* |
| **Uncached fresh input / action** | 10,413 tok | **4,822 tok** | *4,838 tok* | **-53.7%** | **-61.5%** | **-51.3%** |
| **Est. billable quota / action** *(1 : 0.1 : 5)* | 22,458 eq | **15,387 eq** | *15,442 eq* | **-31.5%** | **-36.5%** | **-54.0%** |
| **Tool-return upload / action** *(actual local bytes)* | 5.06 KB | **3.05 KB** | *3.05 KB* | **-39.7%** | **-42.6%** | **-13.3%** |
| **Incremental text upload / action** *(fresh input est.)* | 35.6 KB | **16.5 KB** | *16.6 KB* | **-53.7%** | **-61.6%** | **-51.3%** |
| **Full-context text upload / action** *(stateless resend est.)* | 342.2 KB | **276.2 KB** | *277.2 KB* | **-19.3%** | **-21.9%** | **-58.9%** |

¹ **Projected, not measured.** No `batch-fast` coding sessions have been recorded. Each value is upstream's measured `agy-fast` value multiplied by the ratio between `batch-fast` and `agy-fast` 0.3.3 when both play the same scripted sessions as an Antigravity client (see [Simulated Sessions by Agent](#simulated-sessions-by-agent)). The two differ by less than 0.5%: turns and requests are identical, and `batch-fast` adds about 0.4% of input because its tool list, rules and start snapshot are slightly longer. On Antigravity `batch-fast` does not improve these numbers; what it changes is the server itself (see [Server Benchmark](#server-benchmark-agy-fast-033-vs-batch-fast)) and the agents it runs in.

**Production hardening highlights (`v0.2.x`):**

- **0 disk spills** across 134 consecutive `v0.2.x` MCP calls — strict `≤8.8 KB` UTF-8 inline cap prevents Antigravity's `output.txt` spill-to-disk extra turns.
- **+75% effective throughput (`35.1 → 61.5 tok/s`)** and **`>60s` stall turns reduced from `31.2% → 7.4%`** in a same-session before/after `v0.2.1` comparison (99 vs. 374 turns) once multimodal screenshots were isolated out of `>180k`-token main sessions (`0` screenshots loaded in main coding sessions post-upgrade).
- **0 lazy-load schema-read turns** — compact schemas are inlined directly in [`rules/AGENTS.md`](rules/AGENTS.md).

<details>
<summary>Methodology, quota sensitivity &amp; fixed prompt overhead</summary>

- **Logical action normalization:** One `batch_search` with 5 queries counts as 5 actions, one `apply_edits` touching 6 hunks + `verify` counts as 7 actions, and one built-in `read_file`/`edit_file`/`run_command` counts as 1 action—ensuring apples-to-apples comparison per unit of work rather than raw tool-call counts.
- **Quota weighting sensitivity:** Standard weighting (`1.0×` uncached input, `0.1×` cache read, `5.0×` output) yields **-31.5%** on main sessions (**-36.5%** on `≥150k` sessions). Results hold under conservative cache discounts (`1 : 0.25 : 4` → **-25.8%**) and high-output weighting (`1 : 0.1 : 8` → **-29.4%**).
- **Fixed prompt overhead:** `rules/AGENTS.md` + `SessionStart` snapshot add **~1.7k tokens** once per session (cached from turn 2 onward, `~170` eq tokens/turn). Avoiding a single redundant turn (`~44k` eq tokens) or blind full-file read pays back this overhead **>20×**.

</details>

### Simulated Sessions by Agent

To compare the three setups under the same conditions in every agent, `bun run bench:sessions` plays three scripted tasks (**68 logical actions** on this repository) three ways: with the agent's built-in tools only (at most two calls per turn), with one `agy-fast` 0.3.3 call per step, and with one `batch-fast` call per step. **No model takes part.** A fixed script decides the calls, the calls are really run, result sizes are measured and tokens are estimated from bytes. Every session is written as a `transcript.jsonl` that the offline analyzer reads, with paths, names and text replaced while it is built.

These are simulated numbers, not sessions with a model. The script batches everything a step allows, so the gains are an upper bound: where the simulation gives **-50%** turns, upstream measured **-33.7%** in real sessions. Method and assumptions: [docs/BENCHMARK.md](docs/BENCHMARK.md#simulated-sessions).

**Antigravity**

| Metric *(per logical action)* | Baseline | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **LLM turns / 10 actions** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Upstream requests / 10 actions (LLM + remote checks)** | 9.12 | **5.74** | **5.74** | -37.1% | -37.1% |
| **Prompt Cache hit rate (modelled)** | 90.7% | **83.8%** | **83.8%** | -6.9 pp | -6.9 pp |
| **Uncached fresh input / action** | 2,035 tok | **997 tok** | **1,000 tok** | -51.0% | -50.8% |
| **Est. billable quota / action (1 : 0.1 : 5)** | 4,365 eq | **1,741 eq** | **1,747 eq** | -60.1% | -60.0% |
| **Tool-return upload / action (actual bytes)** | 4.82 KB | **0.89 KB** | **0.89 KB** | -81.6% | -81.6% |
| **Incremental text upload / action** | 6.8 KB | **3.3 KB** | **3.3 KB** | -51.0% | -50.8% |
| **Full-context text upload / action** | 73.2 KB | **20.6 KB** | **20.7 KB** | -71.8% | -71.7% |

**Claude Code**

| Metric *(per logical action)* | Baseline | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **LLM turns / 10 actions** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache hit rate (modelled)** | 90.7% | **83.8%** | **83.7%** | -6.9 pp | -7.0 pp |
| **Uncached fresh input / action** | 2,114 tok | **983 tok** | **937 tok** | -53.5% | -55.7% |
| **Est. billable quota / action (1 : 0.1 : 5)** | 4,501 eq | **1,722 eq** | **1,649 eq** | -61.7% | -63.4% |
| **Tool-return upload / action (actual bytes)** | 5.09 KB | **0.89 KB** | **0.89 KB** | -82.5% | -82.5% |
| **Incremental text upload / action** | 7.1 KB | **3.3 KB** | **3.1 KB** | -53.5% | -55.7% |
| **Full-context text upload / action** | 75.7 KB | **20.3 KB** | **19.2 KB** | -73.2% | -74.6% |

**Codex**

| Metric *(per logical action)* | Baseline | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **LLM turns / 10 actions** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache hit rate (modelled)** | 90.8% | **83.8%** | **83.7%** | -7.0 pp | -7.1 pp |
| **Uncached fresh input / action** | 1,858 tok | **982 tok** | **937 tok** | -47.1% | -49.6% |
| **Est. billable quota / action (1 : 0.1 : 5)** | 4,005 eq | **1,716 eq** | **1,645 eq** | -57.2% | -58.9% |
| **Tool-return upload / action (actual bytes)** | 4.24 KB | **0.89 KB** | **0.89 KB** | -79.1% | -79.1% |
| **Incremental text upload / action** | 6.2 KB | **3.3 KB** | **3.1 KB** | -47.1% | -49.6% |
| **Full-context text upload / action** | 67.4 KB | **20.3 KB** | **19.2 KB** | -69.9% | -71.5% |

**OpenCode**

| Metric *(per logical action)* | Baseline | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **LLM turns / 10 actions** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache hit rate (modelled)** | 90.7% | **83.8%** | **83.7%** | -6.9 pp | -7.0 pp |
| **Uncached fresh input / action** | 2,111 tok | **982 tok** | **936 tok** | -53.5% | -55.7% |
| **Est. billable quota / action (1 : 0.1 : 5)** | 4,479 eq | **1,713 eq** | **1,640 eq** | -61.8% | -63.4% |
| **Tool-return upload / action (actual bytes)** | 5.09 KB | **0.89 KB** | **0.89 KB** | -82.5% | -82.5% |
| **Incremental text upload / action** | 7.0 KB | **3.3 KB** | **3.1 KB** | -53.5% | -55.7% |
| **Full-context text upload / action** | 75.6 KB | **20.3 KB** | **19.2 KB** | -73.2% | -74.6% |

**Pi**

| Metric *(per logical action)* | Baseline | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **LLM turns / 10 actions** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache hit rate (modelled)** | 90.8% | **83.8%** | **83.7%** | -7.0 pp | -7.1 pp |
| **Uncached fresh input / action** | 1,857 tok | **982 tok** | **938 tok** | -47.1% | -49.5% |
| **Est. billable quota / action (1 : 0.1 : 5)** | 4,001 eq | **1,713 eq** | **1,644 eq** | -57.2% | -58.9% |
| **Tool-return upload / action (actual bytes)** | 4.24 KB | **0.89 KB** | **0.89 KB** | -79.1% | -79.1% |
| **Incremental text upload / action** | 6.2 KB | **3.3 KB** | **3.1 KB** | -47.1% | -49.5% |
| **Full-context text upload / action** | 67.4 KB | **20.3 KB** | **19.2 KB** | -69.9% | -71.4% |

- **`batch-fast` and `agy-fast` batch the same way**, so turns and result sizes are equal. The 4–5% less input outside Antigravity comes from guidance: `batch-fast` sends about 1.5 KB of routing guidance through MCP, while `agy-fast` supports Antigravity only and is counted here with its 6.2 KB rules file.
- **Most of the tool-return gap is outlines.** Without a server the script reads the whole file (up to 800 lines) where a server returns an outline; that is 9 of the 68 actions.
- **The cache hit rate is modelled, and it points the other way from the real measurement.** The model assumes a perfect cache, so fewer turns make the uncached first turn weigh more. Upstream measured **+4.4 pp** in real sessions.
- **Upstream requests** appear for Antigravity only: it checks edits, shell commands and server calls remotely before running them.

### Server Benchmark: `agy-fast` 0.3.3 vs `batch-fast`

The table above counts model turns and tokens. This one measures the MCP server itself, with no model: the same 11 tool calls, 40 times each, against this repository (91 files, 4.2 MB) on an Apple M1 Max. `agy-fast` 0.3.3 runs on Node.js 26.13.1 as upstream ships it; `batch-fast` runs on Bun 1.4.5 as the plugin packages start it (JIT off), and as the standalone executable built with Bun canary `1.4.6-canary.1+618c2546e` (`--aot --trim`).

| Measure | `agy-fast` 0.3.3 · Node | `batch-fast` · Bun | `batch-fast` · Bun AoT binary |
| :--- | ---: | ---: | ---: |
| Start + handshake | 64.1 ms | 22.7 ms | **12.2 ms** |
| 1 text query, one folder | 16.6 ms | 1.9 ms | **1.2 ms** |
| 1 text query, whole repository | 17.1 ms | 3.9 ms | **2.6 ms** |
| 1 regex query, one folder | 20.2 ms | 7.2 ms | **7.1 ms** |
| 6 text queries in one call | 22.6 ms | 10.3 ms | **4.6 ms** |
| `glob` + `git status` in one call | 11.3 ms | 10.6 ms | 10.5 ms |
| `quick_outline`: 3 largest source files *(repeated)* | 15.1 ms | 1.2 ms | **0.7 ms** |
| `run_checks`: 2 shell commands | 3.5 ms | 3.1 ms | 2.9 ms |
| **All 440 calls, wall time** | 6.26 s | 2.51 s | **1.72 s** |
| **CPU time**, user + system, incl. child processes | 11.06 s | 4.06 s | **2.50 s** |
| **Memory idle** after start (RSS) | 46 MB | **24 MB** | 29 MB |
| **Memory peak** during the calls (RSS) | 162 MB | **59 MB** | 116 MB |

Where it is not better: `glob` + `git status` and `run_checks` are bound by the processes they start; a whole-repository text search of a tree above 400 files or 6 MiB goes to ripgrep and costs the same as with `agy-fast`. The plugin launchers start Bun **without its JIT compiler** (`BUN_JSC_useJIT=false`): with the JIT, Bun answers the 440 calls in 1.90 s with 2.98 s of CPU time but peaks at 193 MB, 19% above the baseline. Without it, two things are slower than the baseline: `apply_edits` (1.2 ms against 0.4 ms) and the first outline of large files in a new server process (78 ms against 40 ms). One machine, macOS arm64; Linux and Windows were not measured.

Setup, method, all five configurations, the per-call memory table and the command to reproduce it: [docs/BENCHMARK.md](docs/BENCHMARK.md).

### Verify on Your Own Transcripts (100% Offline)

Measure your own Antigravity sessions locally — nothing ever leaves your machine:

```bash
# Summarize all local Antigravity transcripts
node dist/benchmark.mjs analyze --local

# Analyze only the 10 most recently modified local transcripts
node dist/benchmark.mjs analyze --local --recent 10

# Slice sessions since install time and compare With vs. Without batch-fast
node dist/benchmark.mjs analyze --local --since 2026-11-19T12:51:00+08:00 --split-usage

# Compare two task runs (before vs. after)
node dist/benchmark.mjs compare --before ./run-before/transcript.jsonl --after ./run-after/transcript.jsonl
```

## The 5 MCP Tools

| Scenario | Preferred Tool | Why |
| :--- | :--- | :--- |
| Run ≥2 text, regex, glob, fuzzy, or read-only git queries | **`batch_search`** | 1 call for up to 20 concurrent queries (`<70 ms` local) |
| Map unknown large files (`>800` lines, or `≥3` `>300`-line files) | **`quick_outline`** *(or **`read_slices`**)* | Flat `paths`-only symbol outlines across up to 40 files without full-file dumps |
| Read `1–2` files (`<=800` lines) or known line ranges | Built-in `read_file` | Locally allowlisted (`~7 ms`, `46 KB / 800 lines`, 0 safety check) |
| Edit ≥2 hunks/files in one turn, or edit + verify | **`apply_edits`** | Atomic or `bestEffort` multi-file edits + optional inline `verify` |
| Run ≥2 independent build, lint, test, or diagnostic commands | **`run_checks`** | Concurrent execution with head-tail folded error-focused output |

> [!NOTE]
> **Antigravity eager loading:** For Antigravity, `batch-fast` ships `hooks.json` hooks, `rules/AGENTS.md` rules, the installer, and a zero-latency auto-updater. Under eager loading, the host injects a required `toolSummary` argument into every `mcp_batch-fast_fast_*` call (see [`rules/AGENTS.md` Rule 1](rules/AGENTS.md)); this injection is an Antigravity eager-loading behavior — it does not apply to lazy `call_mcp_tool` calls or standalone MCP hosts. Include it (a short summary of what the call does) or the first call fails with `missing property 'toolSummary'`.
>
> **Other agents (Claude Code, Claude Desktop, Codex CLI / ChatGPT desktop, OpenCode V2, Pi):** each has its own package and receives routing guidance written for its native tools — see [Supported Agents](#supported-agents) and [docs/HOSTS.md](docs/HOSTS.md). Any other standard MCP host can mount the same server via `bunx github:dalisoft/batch-fast mcp` (or `bun <plugin-dir>/scripts/install.mjs mcp`) and print host-agnostic routing rules with `bunx github:dalisoft/batch-fast mcp-config --rules`, optionally passing `--tools` (tool subset) and/or `--schema-compat=minimal` (strict JSON Schema subset hosts; runtime validation stays unchanged).

### 1. `batch_search` — Concurrent Code, Path & Read-Only Git Search

- **Up to 20 mixed queries per call:** `text`, `regex`, `glob`, `fuzzy`, and read-only `git` (`status`, `diff`, `log`, `show`, `branch`, `rev-parse`, `ls-files`, `blame`, `shortlog`, `describe`, `tag --list`, `remote -v`), including cross-repo lookups via per-query `path`.
- **Symbol queries:** `type: "def"` finds where a symbol (`name` or `Type.member`) is declared and inlines bodies of up to 40 lines; `type: "refs"` lists its uses, tagged with the enclosing symbol. Both work with `rg` and with the built-in JavaScript fallback.
- **Precision controls:** Filter by `fileType` (e.g., `typescript`, `python`, `gdscript`) or `glob`, switch `outputMode` (`content` | `files_with_matches` | `count`), enable cross-line `multiline: true` (where `count` reports occurrences per file), use `type: "fuzzy"` for case-insensitive path matching, or pass `sortBy: "mtime"` on `glob` queries for newest-first results.
- **Resilient & inline-safe:** Uses `rg` when installed with an automatic built-in fallback, auto-recovers common LLM `glob` mistakes (`|` alternation and bare keywords), and enforces the `≤8.8 KB` UTF-8 cap.

### 2. `apply_edits` — Atomic Multi-Hunk & Multi-File Edits + Verify

- **Up to 50 files per call:** Validates every hunk and overlap in memory before touching disk (`0` files modified on error), or pass `bestEffort: true` on larger batches so valid files commit atomically per file while failed files return closest-line / drifted-line snippets for targeted retry.
- **Faithful file handling:** Preserves CRLF/mixed line endings, UTF-8 BOM, file permissions, and symlinks; supports `startLine`/`endLine` (with automatic recovery for globally unique drifts `<=50` lines), `replaceAll`, `create`/`overwrite`, `dryRun`, and optional compact `+-2`-line `diff: true` output.
- **Guarded range edits & indent-tolerant fallback:** A hunk without `target` replaces `startLine..endLine` when the edge lines start with `anchorStart` / `anchorEnd`. A target that misses only because of indentation is applied when its trimmed-line match is unique, with the replacement re-indented (`indent-normalized at Lx-Ly`).
- **Inline `verify`:** Optionally runs a build/typecheck/test command right after writing, stripping noisy logs (e.g., Pino/Bunyan info JSON, Maven footers) so root causes stay within budget.
- **`verify` can be switched off:** `--disable-verify` / `BATCH_FAST_DISABLE_VERIFY=1` removes `verify` from the schema and rejects calls that still pass it, for setups where edits must not run a shell command.

### 3. `quick_outline` — Flat Multi-Language Symbol Outlines

- **Up to 40 files per call** *(10–20 recommended per batch)*: Takes a flat `paths: string[]` array to extract exact `[startLine, endLine]` symbol/section maps for **TypeScript / JavaScript** *(incl. Fastify/Express routes & test blocks)*, **HTML / Vue / Svelte**, **CSS / SCSS / Less**, **Python**, **Godot GDScript (`.gd`)**, **Go**, **Rust**, **Java / Kotlin / C# / Swift / C / C++**, **Shell**, **Markdown**, and **JSON / YAML**—making outline-first exploration effortless before parallel built-in `read_file`.
- **Header range:** the outline heading carries `[header L1-L<end>]` for the import/header block before the first symbol, so a follow-up read can fetch exactly that range.

### 4. `read_slices` — Symbol Outlines + Targeted Line Slices

- **Outlines + piggybacked slices:** Supports the same 15-format outlines (with breadth-first water-filling per file) plus optional tiny `[startLine, endLine]` slices in one call under the `≤8.8 KB` UTF-8 budget, while steering bulk range reads (`>150` lines) to parallel built-in `read_file`.

### 5. `run_checks` — Concurrent Build, Lint, Test & Diagnostic Runner

- **Up to 12 commands per call:** Executes independent non-interactive shell commands in a bounded worker pool (`concurrency: 1..8`) with per-command timeouts (`1..150 s`, sharing a `150 s` call budget under Antigravity's `180 s` MCP limit), ANSI escape stripping, and transparent Windows unwrapping of trivial `powershell -Command "..."` wrappers around allowlisted binaries (`git`, `npm`, `node`, `rg`, `pytest`, `cargo`, etc.) to skip PowerShell cold-start overhead while leaving PowerShell cmdlets/aliases untouched.
- **Head-Tail adaptive output modes:** `compact` (default) collapses passing commands to 1-line summaries and uses **Head-Tail folding** on large failures so both initial root-cause errors and final summary/stack tails survive the `≤8.8 KB` inline cap; `full` preserves stdout for diagnostic or audit scripts with Head-Tail folding when capped.
- **Failure folding:** long failing output folds runs of dependency stack frames and repeated compiler errors of the same code, so the first real failure stays inside the inline budget.

<details>
<summary>Example batched MCP calls (JSON payloads)</summary>

**`batch_search` — 3 heterogeneous queries in one call:**

```json
{
  "queries": [
    { "type": "regex", "pattern": "export (async )?function", "fileType": "typescript", "outputMode": "files_with_matches" },
    { "type": "fuzzy", "pattern": "mcp server" },
    { "type": "git", "pattern": "status --short" }
  ]
}
```

**`apply_edits` — Multi-file edit + inline typecheck in one call:**

```json
{
  "edits": [
    { "path": "src/a.ts", "hunks": [{ "target": "oldCall()", "replacement": "newCall()" }] },
    { "path": "src/b.ts", "hunks": [{ "target": "v1", "replacement": "v2", "startLine": 10, "endLine": 25 }] }
  ],
  "bestEffort": true,
  "verify": "npm run typecheck"
}
```

</details>

## Updates, Diagnostics, and Uninstall

> [!NOTE]
> This section covers the Antigravity install. The background auto-updater runs only there; in Claude Code, Codex, OpenCode and Pi, update through that agent's own plugin or extension manager.

### Day-to-Day CLI Reference

| Task | Command |
| :--- | :--- |
| **Health check** *(Bun, `rg`, live MCP handshake, `SessionStart` latency, manifest validation, read-only local storage health)* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs doctor` |
| **Check for updates** *(read-only)* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update --check` |
| **Update now** *(stages & runs MCP smoke test before swapping)* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update` |
| **Interactive update / skip a version** *(`[y]es/[n]o/[s]kip`, or `none` to clear)* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update --prompt` *(or `update --skip-version <ver\|none>`)* |
| **Configure auto-update** *(`auto` \| `notify` \| `off`)* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs config --auto-update notify --interval 24` |
| **Switch MCP tool loading / edits format** *(`--tool-loading eager\|lazy`, `--edits-format auto\|array\|string`; preserved across updates)* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs config --tool-loading lazy` *(or `config --edits-format array`)* |
| **Direct CLI mode** *(for Swarm workers & non-MCP scripts)* | `bun ~/.gemini/config/plugins/batch-fast/dist/mcp-server.mjs --cli <search\|outline\|slice\|edit\|check>` |
| **Standalone MCP stdio server** *(standard MCP hosts; forwards `--tools`, `--schema-compat=minimal`, `--cli`)* | `bunx github:dalisoft/batch-fast mcp` *(or `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs mcp`)* |
| **Generate MCP config / generic rules** *(`--host mcp-only\|json\|generic\|antigravity\|claude-code\|claude-desktop\|codex\|opencode\|pi`, `--tools`, `--rules`, `--hooks`)* | `bunx github:dalisoft/batch-fast mcp-config --rules` *(or `bun .../scripts/install.mjs mcp-config`)* |
| **Uninstall cleanly** | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs uninstall` |

> From a local repository clone, `./install.sh <command>` (macOS/Linux) and `.\install.ps1 <command>` (Windows) accept the same subcommands (`doctor`, `update`, `config`, `uninstall`).

### Zero-Latency Background Auto-Updater

- **0 ms session startup cost:** Every **4 hours**, `SessionStart` spawns a detached background process (`dist/updater.mjs`) *after* emitting the workspace snapshot.
- **Verified before swap:** Checks GitHub release tags (`git ls-remote --tags` with GitHub Releases API fallback), clones into an isolated staging directory, runs a **live MCP smoke test**, and atomically replaces runtime files—automatically rejecting broken releases while preserving any user-created `rules/AGENTS.local.md` (add `---\ntrigger: always_on\n---` YAML frontmatter so Antigravity loads it; gitignored for `git clone` installs).
- **Safe by design:** Standard copied installs and clean direct `git clone` installs auto-update automatically; `--link` dev symlinks and dirty git repos are **never overwritten** (notify-only). A one-time notice appears in the next new session when an update is applied or available.

<details>
<summary>Environment variable overrides &amp; applying updates</summary>

| Environment Variable | Values / Default | Purpose |
| :--- | :--- | :--- |
| `BATCH_FAST_AUTO_UPDATE` | `auto` *(default)* \| `notify` \| `off` | Overrides saved auto-update mode |
| `BATCH_FAST_UPDATE_INTERVAL_HOURS` | `4` *(default; `0.01..720`; CLI `--interval`: `1..720`)* | Background check interval in hours |
| `BATCH_FAST_UPDATE_CHANNEL` | `release` *(default)* \| `main` | Track stable semver release tags or `main` |
| `BATCH_FAST_REPO` | Git URL | Use a custom mirror or fork |
| `BATCH_FAST_TOOL_LOADING` | `eager` *(default)* \| `lazy` | Overrides the MCP tool loading mode written to `mcp_config.json` during install/update (also `config --tool-loading`) |
| `BATCH_FAST_CACHE_DIR` | Directory path *(default: `~/.gemini/cache/batch-fast`)* | Overrides the local cache directory for `config.json`, update state, lock files, and overflow `spills/` |
| `BATCH_FAST_SPILL` | `1` *(default)* \| `0` \| `off` | Enables/disables zero-dep spill-on-overflow saving full output of truncated `run_checks` / `apply_edits(verify)` / `batch_search` calls under `<cache>/spills/` (capped at 2 MiB/file, 20-file FIFO rotation) |
| `BATCH_FAST_EDITS_FORMAT` | `auto` *(default)* \| `array` \| `string` | Controls `apply_edits.edits` schema (`auto` uses token-saving native arrays on eager-capable CLI ≥1.5.8, Desktop 2.0, IDE, and third-party hosts, and switches to JSON array strings on pre-eager CLI 1.5.0–1.5.7; server always accepts both) |
| `BATCH_FAST_HOST` | e.g. `cli@1.5.14`, `ide@2.7.0`, `desktop@2.34.0`, or `claude-code` \| `claude-desktop` \| `codex` \| `opencode` \| `pi` \| `generic` | Overrides the auto-detected Antigravity host surface & version, or forces the routing-guidance profile of another agent (normally detected from the MCP client name) |
| `BATCH_FAST_TOOLS` | Comma-separated tool names *(default: all 5)* | Exposes only the specified MCP tool subset (also `--tools <list>`) |
| `BATCH_FAST_SCHEMA_COMPAT` | `standard` *(default)* \| `minimal` | Strips numeric/array range keywords (`minimum`/`maximum`/`minItems`/`maxItems`) from `tools/list` for strict JSON Schema subset hosts (also `--schema-compat=minimal`; runtime validation stays unchanged) |
| `BATCH_FAST_INSTRUCTIONS` | `on` *(default)* \| `off` | Disables the host-specific routing guidance sent as MCP `instructions` (and the Pi prompt guidelines) |
| `BATCH_FAST_SNAPSHOT` | `on` *(default)* \| `off` | Disables the session-start workspace snapshot |
| `BATCH_FAST_DISABLE_VERIFY` | `0` *(default)* \| `1` | Removes and rejects `apply_edits` `verify` (also `--disable-verify`) |
| `BATCH_FAST_INPROCESS_SEARCH` | `on` *(default)* \| `off` | Keeps every `batch_search` text search on ripgrep instead of answering small ones inside the server |
| `BUN_JSC_useJIT` | `false` *(set by the launchers)* \| `true` | Bun's own switch for its JIT compiler. The launchers turn the JIT off for the server: about a third of the peak memory for about a third more CPU time ([docs/BENCHMARK.md](docs/BENCHMARK.md#memory)). Set `true` in the server's `env` (for the Pi and OpenCode plugins: in the environment the agent is started from) to turn it back on. The server does not pass the variable on to the commands it starts |
| `BATCH_FAST_ALLOW_CUSTOM_REPO` | `0` *(default)* \| `1` | Lets the Antigravity updater use a repository URL other than `https://github.com/<owner>/<repo>` |

**Applying updates:** Updated `rules/AGENTS.md` and `dist/session-start.mjs` take effect automatically on the next new session. In Antigravity Desktop 2.0 / IDE, reload or restart the window once to refresh the resident MCP server process.

</details>

## Policy Compliance and Safety

- **Official interfaces only:** Built exclusively on each agent's documented extension points: Antigravity plugins (`plugin.json`, `mcp_config.json`, `hooks.json`, `rules/AGENTS.md`), Claude Code and Codex plugins, the Claude Desktop MCPB bundle, OpenCode server plugins, Pi extensions, and standard MCP.
- **Non-invasive by design:** Never alters or interferes with the agent's native UI, **diff viewer/window**, **modified-files list**, checkpoints, or built-in tools.
- **No safety or binary tampering:** Does not patch client binaries, alter authentication, or bypass any agent's built-in safety evaluations or permission prompts.
- **Zero per-step blocking hooks:** Registers no `PreToolUse`, `PostToolUse`, `PreInvocation`, `PostInvocation`, or `Stop` hooks.
- **Fail-open startup hook:** On unreadable directories or malformed stdin, `SessionStart` returns `{}` and exits cleanly—never blocking a session.
- **Local-first & auditable:** All 5 MCP tools and the benchmark CLI run 100% locally with zero code or transcript uploads; shipped `dist/*.mjs` bundles are unminified ESM so every executed line is directly auditable.

## FAQ

### Does `batch-fast` affect the agent's native UI, diff viewer, or modified-files list?

No. `batch-fast` runs strictly as a standard local Stdio MCP server, plus a session-start hook where the agent offers one. It never patches the client (Antigravity, Claude Code, Codex, OpenCode or Pi) or interferes with the native diff viewer/window, modified-files list, checkpoints, built-in tools, or safety checks.

### Does `batch-fast` save token quota and upload bandwidth in addition to reducing latency?

Yes. Across 10 days of sanitized real coding transcripts, batching ~4.9 operations per MCP call reduced LLM turns by **33.7%**, estimated billable token quota by **31.5%** (**36.5%** in `≥150k`-token sessions; **54.0%** in subagents), tool-return upload bytes by **39.7%**, and `>60s` stall turns from **31.2% → 7.4%**.

### Does `batch-fast` replace the agent's built-in read or edit tools?

No — it complements them in a hybrid workflow. In every agent, single small operations stay on the native tools (`Read`/`Edit`/`Bash` in Claude Code, `exec_command`/`apply_patch` in Codex, `read`/`edit`/`shell` in OpenCode, `read`/`edit`/`bash` in Pi). In Antigravity, built-in `read_file` is locally allowlisted (`~7 ms`, `46 KB / 800 lines/call`, zero remote/safety check), so `batch-fast` routes single files `<=800` lines and known line ranges straight to parallel built-in `read_file`, while handling multi-query searches, large-file outlines, multi-hunk/multi-file edits with inline `verify`, and concurrent checks via MCP.

### Does `batch-fast` trigger custom-agent 4x quota billing or extra safety-review overhead (and why weren't MCP tools used on a tiny task)?

- **No 4x custom-agent multiplier**: `batch-fast` ships **zero custom agents** (`agents 0`)—only 5 MCP tools, a zero-check `SessionStart` hook, and routing rules.
- **Cuts serial safety reviews to `1/N`**: Under Antigravity `v2.35+` / `v2.36+` background safety monitoring, built-in `read_file` is allowlisted (`0` checks), whereas MCP calls, `edit_file`, `write_file`, and shell commands each trigger serial `sir_flash_lite` review (`~1.1–1.5 s`). Merging N edits/checks into one `apply_edits` or `run_checks` call reduces both latency and safety-review count (plus Stage 3 escalation risk) to `1/N`.
- **Small vs. multi-file tasks**: On tiny 1–2 file tasks (5–6 tool calls), the rules intentionally stay on zero-check `read_file` and single native tools so gains come from the `SessionStart` snapshot and parallel reads; MCP batching activates automatically on multi-file, multi-query, or multi-hunk sessions.

### Note for frontend & UI developers: does `batch-fast` stop the main agent from viewing screenshots or design specs?

No — Rule 3 uses **tiered image hygiene** rather than a blanket ban:

- **Short/medium sessions (`<150k` tokens) & pixel-level UI work**: Direct image reads in the main session are **allowed** for 1–2 UI screenshots or design mockups where exact spacing, alignment, visual hierarchy, or styling fidelity matters. Once the visual polish step is done and before moving into long multi-file coding, run `/compact` (or start a fresh session) so old image payloads do not carry into a long session.
- **Long sessions (`>150k` tokens) & bulk screenshot/QA/OCR audits**: Loading `.png`/`.jpg`/`.webp` directly into a `>150k`-token session invalidates prompt cache and triggers a **3–7× TTFT cliff (`40–97 s/turn`)**; in those cases, Rule 3 delegates visual checks to a subagent returning structured **text-only** findings (selectors, pixel values, layout issues).
- **Custom override for design-heavy workflows**: If you want the main agent to always view images directly without restriction, add a personal override in `<plugin-dir>/rules/AGENTS.local.md` (gitignored and preserved automatically across `batch-fast` updates):

```markdown
---
trigger: always_on
---
Override Rule 3: Always allow direct image reads in the main session for UI/design review.
```

### Which agents and operating systems are supported?

`batch-fast` supports **Google Antigravity** (CLI `agy`, Desktop 2.0, IDE), **Claude Code**, **Claude Desktop**, **Codex CLI / ChatGPT desktop**, **OpenCode V2** and **Pi** (see [Supported Agents](#supported-agents)) across **macOS, Linux, and Windows**. It requires **Bun >= 1.4.0** with zero runtime dependencies (optional `ripgrep`/`rg` with an automatic built-in fallback).

### Does `batch-fast` send any code or transcript data to external servers?

No. All MCP tools, the `SessionStart` snapshot hook, and the transcript benchmark CLI operate 100% locally. The only optional network request is the background update checker checking public GitHub release tags once every 4 hours, which can be switched to `notify` or disabled completely via `config --auto-update off` or `BATCH_FAST_AUTO_UPDATE=off`.

### How do I verify the speedup or uninstall `batch-fast` cleanly?

Run `bun dist/benchmark.mjs analyze --local --split-usage` to benchmark your own local transcripts completely offline. To remove `batch-fast` at any time, run `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs uninstall`.

### Why do long turns (`>60s–120s`) hit `unexpected EOF` / `broken pipe` / `stream interrupted` behind a proxy?

Long thinking or multi-file coding turns keep a single SSE stream open for 1–5 minutes. Auto-switching proxy groups (`url-test` / `fallback`), UDP/QUIC idle drops, or short proxy read timeouts frequently cut those streams mid-flight (`benchmark.mjs` surfaces these under `Network/SSE disconnect errors`). `batch-fast` never reads or modifies third-party proxy configs; instead, pin the Antigravity API domains to a **static, low-loss TCP node** (not `url-test`) and enable TCP KeepAlive in your proxy client:

<details>
<summary>Copyable proxy routing templates (Clash / Mihomo Merge Override, Surge, sing-box)</summary>

**Clash / Mihomo (GUI YAML Merge Override such as Clash Verge Rev / Mihomo Party — use `prepend-rules:` so you do NOT overwrite existing subscription rules; for standalone `mihomo` core `config.yaml`, place these 4 lines at the top of `rules:` because native `mihomo` ignores `prepend-rules:`; replace `Static-TCP-Node` with your manual TCP node or group name):**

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

> Tip: For self-hosted proxies/reverse proxies, raise `read_timeout` / `idle_timeout` to `>= 300s–600s` and use stable DNS (DoH/DoT) so OAuth refreshes do not fail mid-session.

</details>

## Development

```bash
bun install
bun run typecheck   # Strict TypeScript check
bun run build       # Bundle src/*.ts -> dist/*.mjs with Bun's bundler
bun run test        # Run unit, MCP protocol, hook, benchmark, and installer tests
bun run lint        # Biome (code, JSON), rumdl (Markdown) and ls-lint (file names)
bun run lint:fix    # Apply their safe fixes
bun run build:demo  # Rebuild the animated README demo (assets/demo-three-way*.svg)
bun run bench:stress # Run 11-scenario end-to-end stress & performance benchmark (+ optional --real-repo=<path> scenario 12)
bun run bench:compare "<name>::<command>[::<arg>...]" ...  # Compare servers on time, CPU and memory (docs/BENCHMARK.md)
bun run bench:sessions "<name>::<plugin dir>::<runtime>" ...  # Simulate sessions with and without a batching server, per agent (docs/BENCHMARK.md)
bun run validate    # Run `agy plugin validate --strict .`
```

> `bun test` (without `run`) starts Bun's own test runner directly: it skips the build and the longer per-test timeout that `scripts/test.mjs` sets. Use `bun run test`.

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

## Credits

`batch-fast` is a fork of **[agy-fast](https://github.com/INK-Q/agy-fast)** by [inkwhite (@INK-Q)](https://github.com/INK-Q) and the agy-fast contributors. The five MCP tools, the Antigravity plugin, the benchmarks and every release up to `0.3.3` in the [changelog](CHANGELOG.md) are their work, under the same [MIT license](LICENSE).

This fork renames the project and adds the ports for Claude Code, Claude Desktop, Codex CLI / ChatGPT desktop, OpenCode V2 and Pi. It also carries ideas from other agy-fast forks:

- [@haukist](https://github.com/haukist/agy-fast): strict update repository URLs, hardened `SessionStart` plugin resolution, the `--disable-verify` switch and the `git --no-index` block.
- [@NyeowsZ](https://github.com/NyeowsZ/agy-fast): the indent-tolerant edit fallback, guarded range edits, symbol search and failure-output folding.
- [@kokoroX](https://github.com/kokoroX/agy-fast): header ranges in outlines.
