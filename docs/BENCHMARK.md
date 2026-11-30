# Runtime & Single-Binary Benchmark (`agy-fast` vs. Bun Canary `--aot --trim`)

This document compares the original **`agy-fast` / `agy-port`** Node.js runtime
bundles (`dist/mcp-server.mjs`, `dist/session-start.mjs`) against
**`batch-fast`** compiled as a standalone zero-dependency binary with
**Bun `1.4.6` Canary** (`--compile --aot --minify --trim`).

## Environment

- **OS:** macOS (Apple Silicon)
- **Baseline:** Node.js `v26.13.1` running `dist/mcp-server.mjs` and
  `dist/session-start.mjs`
- **Optimized Binary:** Bun `1.4.6` Canary
  (`--compile --aot --minify --no-compile-autoload-dotenv --no-compile-autoload-bunfig --trim`)
  -> `bin-dist/batch-fast-aot` (**41.32 MB**, **15.5 MB trimmed**, zero external
  runtime dependencies)
- **Workspace:** `batch-fast` repository
- **Sampling:** Cold startup & `session-start` = median of 7 runs (after 1
  warmup); warm MCP `tools/call` = median of 9 calls (after 1 warmup); resource
  usage measured via `/usr/bin/time -l`.

---

## Latency Comparison

| Operation                                                     | Original `agy-fast` (Node `v26.13.1`) | Bun `1.4.6` AoT+trim (2-pass `rg`) | Bun `1.4.6` AoT+trim (1-pass `rg`) | Speedup vs. Original |
|---------------------------------------------------------------|--------------------------------------:|-----------------------------------:|-----------------------------------:|---------------------:|
| **Cold MCP startup** (`initialize` + `tools/list`)            |                               69.1 ms |                            11.8 ms |                        **12.3 ms** |      **5.6x faster** |
| **Cold `session-start` hook**                                 |                               87.1 ms |                            20.1 ms |                        **20.1 ms** |      **4.3x faster** |
| **`batch_search`: `text`** (`resolveHostCompat`)              |                               16.0 ms |                            13.4 ms |                         **7.7 ms** |      **2.1x faster** |
| **`batch_search`: `regex`** (`export function`)               |                               16.3 ms |                            13.4 ms |                         **7.9 ms** |      **2.1x faster** |
| **`batch_search`: `symbol`** (`extractSymbolsFromLines`)      |                               15.5 ms |                             6.6 ms |                         **6.6 ms** |      **2.3x faster** |
| **`batch_search`: `refs`** (`extractSymbolsFromLines`)        |                               14.7 ms |                             6.7 ms |                         **6.8 ms** |      **2.2x faster** |
| **`batch_search`: single-file `text`** (`mcp-server-core.ts`) |                                4.3 ms |                             0.2 ms |                         **0.2 ms** |     **21.7x faster** |
| **`batch_search`: mixed 4-query** (`text+regex+symbol+git`)   |                               37.8 ms |                            19.5 ms |                        **13.3 ms** |      **2.8x faster** |
| **`read_slices`** (2 files x 120 lines)                       |                                1.0 ms |                             0.4 ms |                         **0.4 ms** |      **2.5x faster** |
| **`quick_outline`** (3 files)                                 |                                7.8 ms |                             4.0 ms |                         **3.8 ms** |      **2.1x faster** |

---

## Memory & CPU Usage (`/usr/bin/time -l`)

- **Idle** measured on `initialize` + `tools/list` + EOF.
- **Load** measured across
  **20 consecutive `batch_search` `mixed 4-query` calls** (`text` + `regex` +
  `symbol` + `git`), including all spawned `rg` and `git` child processes.

| Metric                                                  | Original `agy-fast` (Node `v26.13.1`) | Bun `1.4.6` AoT+trim (2-pass `rg`) | Bun `1.4.6` AoT+trim (1-pass `rg`) | Change vs. Original |
|---------------------------------------------------------|--------------------------------------:|-----------------------------------:|-----------------------------------:|--------------------:|
| **Idle RSS** (`initialize` + `tools/list`)              |                               47.9 MB |                            29.0 MB |                        **28.8 MB** |          **-39.9%** |
| **Idle Peak Footprint**                                 |                               18.8 MB |                            15.1 MB |                        **14.8 MB** |          **-21.3%** |
| **Load Peak RSS** (20x `mixed 4-query`)                 |                              111.5 MB |                            75.0 MB |                        **69.8 MB** |          **-37.4%** |
| **Load Peak Footprint** (20x `mixed 4-query`)           |                               83.5 MB |                            57.6 MB |                        **52.9 MB** |          **-36.6%** |
| **Total CPU Time (`user + sys`)** (20x `mixed 4-query`) |               1520 ms (`820u + 700s`) |             990 ms (`470u + 520s`) |         **680 ms (`330u + 350s`)** |          **-55.3%** |
| **Wall Time** (20x `mixed 4-query`)                     |                                530 ms |                             210 ms |                         **170 ms** |     **3.1x faster** |

---

## De-Identified Local Session Replay (11 Sessions / 1,262 Ops)

Derived from `bun dist/benchmark.mjs analyze --local --json` across
**11 baseline coding sessions** (**1,045** LLM turns, **1,262** tool calls,
**0** identifiers/paths/repo names):

- **59** read-only search commands -> **15** `batch_search` calls (4 queries
  each)
- **183** file edits (**83** redundant same-turn edits) -> **100** batched
  `apply_edits` calls (`dryRun: true`)
- **16** multi-command check bursts -> **16** `run_checks` calls (2 commands
  each)
- **30** file inspections -> **10** `quick_outline` (3 files) + **10**
  `read_slices` (2 files x 120L)

Replaying all **151 batched MCP calls** end-to-end under `/usr/bin/time -l`:

| Metric (151 batched MCP calls)    | Original `agy-fast` (Node `v26.13.1`) | `batch-fast` (Bun `1.4.6` `--aot --trim`) |                    Delta |
|-----------------------------------|--------------------------------------:|------------------------------------------:|-------------------------:|
| **Wall Time**                     |                              1,000 ms |                                **450 ms** | **2.2x faster** (-55.0%) |
| **Total CPU Time (`user + sys`)** |          3,860 ms (`2,480u + 1,380s`) |          **2,940 ms (`1,920u + 1,020s`)** |               **-23.8%** |
| **Peak RSS**                      |                              144.6 MB |                               **78.0 MB** |               **-46.1%** |
| **Peak Footprint**                |                              118.7 MB |                               **60.4 MB** |               **-49.1%** |

---

## A/B/C Simulated MCP Workflow Benchmark by AI Agent (26 Ops)

Reproducible via `bun run bench:abc`
([scripts/bench-abc.mjs](../scripts/bench-abc.mjs)): executes the same
**26-operation coding workflow** (12 searches, 3 outlines, 3x120L slices, 6
hunks across 3 files in `dryRun`, 2 check commands) across
**A (`Baseline` single-op)**, **B (`agy-fast` original Node `v26.13.1`)**, and
**C (`batch-fast` Bun `1.4.6` `--aot --trim`)**, emits de-identified
`transcript.jsonl` files, scores them with `bun dist/benchmark.mjs analyze`, and
measures cold hook + MCP workflow wall time, CPU time, and Peak RSS via
`/usr/bin/time -l`:

| AI Agent                        | Variant                            | Tool Calls (Turns/10 ops) |     Tool-Return / op |   Cold Hook + Workflow Wall | Total CPU (`user+sys`) |             Peak RSS |
|:--------------------------------|:-----------------------------------|--------------------------:|---------------------:|----------------------------:|-----------------------:|---------------------:|
| **Google Antigravity**          | A: Baseline (single-op)            |              26 (`10.00`) |              4.02 KB |          106 ms *(no hook)* |                      — |                    — |
| **Google Antigravity**          | B: `agy-fast` (original, Node 26)  |                6 (`6.67`) |     1.14 KB (-71.6%) |                      160 ms |                 370 ms |              71.1 MB |
| **Google Antigravity**          | C: **`batch-fast` (Bun AoT+trim)** |            **6 (`6.67`)** | **1.14 KB (-71.6%)** | **50 ms** (**3.2x faster**) |    **140 ms (-62.2%)** | **42.3 MB (-40.5%)** |
| **Claude Code / Desktop**       | C: **`batch-fast` (Bun AoT+trim)** |            **6 (`6.67`)** | **1.14 KB (-71.6%)** |                   **50 ms** |             **140 ms** |          **42.8 MB** |
| **Codex CLI / ChatGPT Desktop** | C: **`batch-fast` (Bun AoT+trim)** |            **6 (`6.67`)** | **1.14 KB (-71.6%)** |                   **50 ms** |             **160 ms** |          **42.3 MB** |
| **Pi (`pi.dev`)**               | C: **`batch-fast` (Bun AoT+trim)** |            **6 (`6.67`)** | **1.14 KB (-71.6%)** |                   **50 ms** |             **150 ms** |          **42.3 MB** |
| **OpenCode (V2)**               | C: **`batch-fast` (Bun AoT+trim)** |            **6 (`6.67`)** | **1.14 KB (-71.6%)** |                   **50 ms** |             **150 ms** |          **42.2 MB** |

*(Original `agy-fast` targets Antigravity natively; `batch-fast` adds native
`session-start` hook formats and MCP handshakes for Claude, Codex/ChatGPT, Pi,
and OpenCode.)*

### Opt-In `EXPERIMENTAL_BATCH_TUNING=1` (1-Turn Pattern Refactor + Verify)

When `EXPERIMENTAL_BATCH_TUNING=1` is set in the MCP server environment,
`apply_edits` exposes an opt-in `patternEdits` parameter
(`[{ pattern, replacement, glob?, regex?, caseSensitive?, expectedMatches?, maxFiles? }]`)
inside the `≤1280 B` schema budget. Default behavior
(`EXPERIMENTAL_BATCH_TUNING` unset) is 100% unchanged.

Measured on a 3-file symbol refactor + inline `verify` (`bun run bench:abc`):

| Variant                                                          | MCP Calls (Turns) |  Tool-Return Bytes | Wall Time |   CPU (`user+sys`) |    Peak RSS |
|:-----------------------------------------------------------------|------------------:|-------------------:|----------:|-------------------:|------------:|
| `agy-fast` (Node 26, `batch_search` + `apply_edits`)             |                 2 |              434 B |     60 ms |              60 ms |     31.2 MB |
| `batch-fast` default (Bun, `batch_search` + `apply_edits`)       |                 2 |              434 B |     50 ms |              60 ms |     31.6 MB |
| **`batch-fast` (`EXPERIMENTAL_BATCH_TUNING=1`, `patternEdits`)** |      **1 (-50%)** | **331 B (-23.7%)** | **50 ms** | **40 ms (-33.3%)** | **31.0 MB** |

Collapsing `search → edit → verify` from 2 LLM turns to 1 turn saves an entire
LLM TTFT/streaming round-trip (~6.5s) on deterministic refactors while
preserving `expectedMatches`, binary/`.git` protection, CRLF/BOM handling, and
inline `verify`.

---

## Key Optimizations

1. **Static unified binary (`src/bin.ts`) + Bun AoT & `--trim`:** Zero `eval`,
   zero `new Function`, and zero dynamic `import()`, allowing Bun Canary's
   `--aot --trim` to compile hot paths ahead of time and strip **15.5 MB** of
   unused runtime APIs.
2. **Bun-native runtime fast paths (`src/utils/bun-runtime.ts`,
   `src/utils/exec-utils.ts`, `src/utils/fs-utils.ts`):** Runtime-guarded
   `Bun.spawn`, `Bun.which`, and `Bun.file` bypass Node compatibility stream/fs
   wrappers while keeping full Node.js >= 20 compatibility.
3. **Optimistic single-pass `rg --json` + `abortOnTruncate` 2-pass fallback
   (`src/tools/batch-search.ts`):** Directory `text`/`regex` queries run 1
   `rg --json` pass instead of 2 (`--count` -> `--json`) and pre-filter NDJSON
   lines before `JSON.parse`. If stdout hits the 2 MiB cap,
   `abortOnTruncate: true` immediately terminates the `rg` process and falls
   back to deterministic 2-pass `--count` -> `--json`.
4. **Single-pass `symbol`/`refs` + in-process single-file search:** Eliminates
   redundant `rg` spawns for `symbol`/`refs` and short-circuits small
   single-file `text`/`regex` queries in-process.
5. **Cached binary paths (`getRipgrepBinary`, `getGitBinary`):** Avoids repeated
   `PATH` scans across `batch_search` calls.

---

## Reproducing the Binary Build

```bash
# Standard Bun (bytecode single binary -> bin-dist/batch-fast)
bun run build:bin

# Bun Canary with --aot --trim (single binary -> bin-dist/batch-fast-aot)
BUN_BIN=/path/to/bun-canary bun scripts/build-bin.mjs --outfile=batch-fast-aot
```
