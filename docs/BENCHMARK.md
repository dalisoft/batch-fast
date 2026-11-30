# Server Benchmark: `agy-fast` 0.3.3 vs `batch-fast`

English · [简体中文](BENCHMARK.zh-CN.md) · [繁體中文](BENCHMARK.zh-TW.md)

This page measures the MCP server itself: how long a tool call takes, how much CPU time it costs and how much memory the server holds. No model is involved. Every server gets the same JSON-RPC requests over stdio against the same files.

It does not replace the [Real-World Benchmarks](../README.md#real-world-benchmarks) in the README. Those count model turns, tokens and upload size in real coding sessions and were recorded with upstream `agy-fast`. `batch-fast` returns the same tool results (see [Result size](#result-size)), so this page covers what the fork changes: time, CPU and memory.

## Setup

| | |
| :--- | :--- |
| Machine | Apple M1 Max, 10 cores, 64 GB, macOS 15.8.3 (arm64). Other work was running on it (load average 12–14), so every server was measured in three passes in rotating order |
| `agy-fast` | upstream `dist/mcp-server.mjs` at tag `v0.3.3`, started with Node.js 26.13.1 (the only launcher upstream ships) |
| `batch-fast` | commit `2e09a53` of this repository, `dist/mcp-server.mjs` |
| Runtimes | Node.js 26.13.1 · Bun 1.4.5 · Bun canary `1.4.6-canary.1+618c2546e` (downloaded 2026-11-29) for the standalone executable |
| AoT binary | `bun scripts/build-bin.mjs --bun <canary>`, which runs `bun build --compile --aot --trim --disallow-code-generation-from-strings`: 42.2 MB, machine code, no JIT |
| Tools on `PATH` | ripgrep 16.0.0, git 2.56.1 |
| Files searched | this repository: 91 files, 4.2 MB outside `.gitignore` |

The five servers:

1. **`agy-fast` 0.3.3 · Node** — the baseline.
2. **`batch-fast` · Node** — same runtime as the baseline, so the difference is the code alone. Claude Desktop runs the bundle this way.
3. **`batch-fast` · Bun, JIT on** — `bun --no-env-file --config=<plugin>/bunfig.toml dist/mcp-server.mjs` with Bun's JIT compiler.
4. **`batch-fast` · Bun, JIT off (default)** — the same command with `BUN_JSC_useJIT=false` in the environment. **This is how the plugin packages start the server** (see [Memory](#memory)).
5. **`batch-fast` · AoT binary** — the standalone executable built with the Bun canary.

Method (`scripts/bench-compare.mjs`): each of the 11 calls below runs 40 times in a row on one server process; the first 5 runs are dropped and the median of the rest is reported. Start-up is the median of 5 launches up to the answer to `initialize`, after one launch that is not counted. CPU time is user + system time of the server **and the processes it starts** (ripgrep, git, the shell), as the operating system reports it when the server exits. Memory is the resident set size (RSS): read with `ps` while the server is idle, and the peak the operating system recorded for the process. Each number is the median of the three passes.

## Results

Time per call (median), and for all 440 calls together:

| Measure | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Start + handshake | 64.1 ms | 65.3 ms | 21.8 ms | 22.7 ms | 12.2 ms |
| 1 text query, one folder | 16.6 ms | 1.9 ms | 1.4 ms | 1.9 ms | 1.2 ms |
| 1 text query, whole repository | 17.1 ms | 4.0 ms | 3.0 ms | 3.9 ms | 2.6 ms |
| 1 case-insensitive text query, whole repository | 17.6 ms | 4.1 ms | 4.2 ms | 7.2 ms | 2.7 ms |
| 1 regex query, one folder | 20.2 ms | 7.9 ms | 7.4 ms | 7.2 ms | 7.1 ms |
| 6 text queries in one call | 22.6 ms | 7.8 ms | 5.4 ms | 10.3 ms | 4.6 ms |
| 3 text + 3 regex queries in one call | 24.1 ms | 10.1 ms | 8.5 ms | 9.6 ms | 8.3 ms |
| glob + `git status` in one call | 11.3 ms | 11.3 ms | 10.6 ms | 10.6 ms | 10.5 ms |
| `quick_outline`: 3 largest source files | 15.1 ms | 0.9 ms | 0.8 ms | 1.2 ms | 0.7 ms |
| `read_slices`: outline + 3 line ranges | 6.5 ms | 1.0 ms | 0.9 ms | 1.5 ms | 0.8 ms |
| `apply_edits`: 2 hunks in one file | 0.4 ms | 0.4 ms | 0.5 ms | 1.2 ms | 0.3 ms |
| `run_checks`: 2 shell commands | 3.5 ms | 3.5 ms | 3.0 ms | 3.1 ms | 2.9 ms |
| All 440 calls, wall time | 6.26 s | 2.23 s | 1.90 s | 2.51 s | 1.72 s |

CPU and memory for the same run:

| Measure | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| CPU time, user + system, including child processes | 11.06 s | 3.46 s | 2.98 s | 4.06 s | 2.50 s |
| CPU time per call | 25.1 ms | 7.9 ms | 6.8 ms | 9.2 ms | 5.7 ms |
| CPU time of a start + handshake | 66 ms | 67 ms | 23 ms | 24 ms | 9 ms |
| Memory idle after the handshake (RSS) | 46 MB | 47 MB | 26 MB | 24 MB | 29 MB |
| Memory idle after all calls (RSS) | 159 MB | 117 MB | 193 MB | 59 MB | 116 MB |
| Memory peak during the calls (RSS) | 162 MB | 117 MB | 193 MB | 59 MB | 116 MB |

Against the baseline, the AoT binary answers the 440 calls 3.6× faster (6.26 s → 1.72 s), uses 4.4× less CPU time (11.06 s → 2.50 s), starts 5.3× faster (64 ms → 12 ms) and holds 37% less memory when idle after start (46 MB → 29 MB) and 28% less at the peak (162 MB → 116 MB). On the same Node.js as the baseline, the code changes alone give 2.8× on time, 3.2× on CPU time and 28% less peak memory.

The default launcher (Bun, JIT off) answers the 440 calls 2.5× faster than the baseline (6.26 s → 2.51 s), uses 2.7× less CPU time (11.06 s → 4.06 s), starts 2.8× faster (64 ms → 23 ms) and holds the least memory of the five: 24 MB idle after start (−48%) and 59 MB at the peak (−64%).

### Where the time went

- **Text search of a small tree** (16.6 → 1.2–1.9 ms in one folder, 17.1 → 2.6–4.0 ms for the whole repository): `agy-fast` starts ripgrep twice for each query. `batch-fast` reads a tree of up to 400 files / 6 MiB itself, with the same `.gitignore` rules and the same result as ripgrep, and hands anything it cannot answer exactly back to ripgrep.
- **Regex search** (20.2 → 7.1–7.9 ms): still ripgrep, but one launch instead of two. What is left is the launch of the ripgrep process.
- **Outlines** (15.1 → 0.7–0.9 ms): the brace scanner skips word characters and blanks without a regular expression, and an outline is parsed once per file content. The 0.7–0.9 ms is a repeated outline of unchanged files. The first outline of the three files in a new server process took 39.8 ms on `agy-fast`, 24.7 ms on Node, 15.0 ms on Bun and 5.9 ms in the AoT binary (78.0 ms on Bun with the JIT off).
- **Start-up** (64 → 22 ms on Bun, 12 ms as the AoT binary): the runtime, not the code. `batch-fast` on Node starts as slowly as the baseline.

### Where `batch-fast` is not faster

- **`glob` + `git status`** (11.3 → 10.5–11.3 ms): the time is the start of the `git` process.
- **`apply_edits`** (0.4 ms) and **`run_checks`** (3.5 → 2.9–3.5 ms): unchanged code; the small difference is the runtime.
- **With the JIT off (the default launcher), work that is pure JavaScript is slower than with the JIT on**, and in two places slower than the baseline: `apply_edits` takes 1.2 ms instead of 0.4 ms, and the first outline of the three large files in a new server process takes 78.0 ms instead of 39.8 ms (repeated: 1.2 ms against 15.1 ms). A batch of six text searches takes 10.3 ms (5.4 ms with the JIT, 22.6 ms on the baseline).
- **Whole-repository text search of a larger tree**: above 400 files or 6 MiB the search goes to ripgrep as before. On a tree of 684 files / 26.8 MB (this repository plus 11 copies of its `src`, `test`, `scripts` and `docs` folders):

| Measure | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 1 text query, one folder | 15.8 ms | 1.7 ms | 1.4 ms | 1.6 ms | 1.2 ms |
| 1 text query, whole repository | 21.5 ms | 22.1 ms | 20.8 ms | 20.0 ms | 19.4 ms |
| 1 case-insensitive text query, whole repository | 22.2 ms | 22.0 ms | 20.5 ms | 20.7 ms | 20.5 ms |
| 1 regex query, one folder | 18.9 ms | 7.2 ms | 6.4 ms | 6.5 ms | 6.3 ms |
| 6 text queries in one call | 27.5 ms | 23.2 ms | 21.7 ms | 22.3 ms | 21.1 ms |
| 3 text + 3 regex queries in one call | 27.7 ms | 24.9 ms | 22.4 ms | 23.6 ms | 22.1 ms |
| All 440 calls, wall time | 7.16 s | 5.02 s | 4.61 s | 4.80 s | 4.47 s |
| CPU time, user + system, including child processes | 19.37 s | 13.77 s | 13.06 s | 12.74 s | 12.52 s |
| Memory peak during the calls (RSS) | 162 MB | 118 MB | 163 MB | 59 MB | 104 MB |

A whole-repository text search costs the same there as with `agy-fast` (about 20–22 ms, ripgrep's own time on 26.8 MB); searches of one folder and regex searches keep their gain.

## Memory

- **Idle after start:** 46 MB (`agy-fast`), 47 MB (`batch-fast` on Node), 26 MB (Bun with the JIT), 24 MB (Bun, JIT off), 29 MB (AoT binary).
- **After work:** none of the servers gives memory back. 40 seconds after the last call the RSS was within 2 MB of the peak for all five (158 / 118 / 192 / 60 / 109 MB in that run).
- **The plugin launchers turn Bun's JIT off, because Bun with its JIT peaks higher than the baseline** over the mixed run: 193 MB against 162 MB (+19%), although it starts with 20 MB less. Most of it is the JIT compiler: with `BUN_JSC_useJIT=false` the same server peaks at 59 MB. The price is CPU time: 4.06 s against 2.98 s for the 440 calls (still 2.7× less than the baseline), and the slower calls listed above. To turn the JIT back on, set `BUN_JSC_useJIT=true` in the `env` of the server entry (for the Pi and OpenCode plugins: in the environment the agent is started from). The server removes the variable from the environment of the commands it starts, so a `bun test` run by `run_checks` keeps its JIT. `--smol` did not lower the peak; `BUN_JSC_forceRAMSize=1073741824` lowered it to 149 MB in one run.
- **The AoT binary and `batch-fast` on Node stay below the baseline** (116 MB and 117 MB against 162 MB).
- **One kind of call peaks higher than the baseline: a case-insensitive text search of the whole tree.** To match ripgrep's case folding the in-process search decodes each file as Latin-1 text, which is short-lived garbage. Peak RSS of a server that only gets one kind of call, 40 times (one pass):

| Only this call | `agy-fast` 0.3.3 · Node | `batch-fast` · Node | `batch-fast` · Bun, JIT on | `batch-fast` · AoT binary |
| :--- | ---: | ---: | ---: | ---: |
| 1 text query, whole repository | 55 MB | 61 MB | 60 MB | 46 MB |
| 1 case-insensitive text query, whole repository | 55 MB | 68 MB | 87 MB | 65 MB |
| 6 text queries in one call | 76 MB | 75 MB | 73 MB | 57 MB |
| 3 text + 3 regex queries in one call | 76 MB | 79 MB | 89 MB | 67 MB |
| `quick_outline`: 3 largest source files | 135 MB | 73 MB | 66 MB | 56 MB |
| `read_slices`: outline + 3 line ranges | 108 MB | 71 MB | 68 MB | 55 MB |
| `run_checks`: 2 shell commands | 55 MB | 55 MB | 46 MB | 40 MB |

In exchange that call takes 2.7–4.2 ms instead of 17.6 ms and less than half the CPU time. `BATCH_FAST_INPROCESS_SEARCH=off` sends every text search to ripgrep again.

## Result size

The servers were asked the same 11 calls, and the answers have the same size: 8 of the 11 are byte-for-byte the same length, the other three differ by under 2% (for example 8,449 against 8,483 bytes for the outline). The tool list (`tools/list`) is 5,260 bytes against 5,223. So the token-side numbers of the README's Real-World Benchmarks should carry over to `batch-fast` unchanged, neither better nor worse. They have not been measured again with `batch-fast` sessions.

## Simulated sessions

The README's [Real-World Benchmarks](../README.md#real-world-benchmarks) were recorded by upstream in real Antigravity sessions. No such recordings exist for `batch-fast` or for the other agents. `bun run bench:sessions` gives an approximate answer without a model: it plays the same scripted tasks with and without a batching server and reports the same rows. The per-agent tables are in the README under [Simulated Sessions by Agent](../README.md#simulated-sessions-by-agent).

### What is played

Three scripted tasks on this repository at commit `f138486` (102 files, 2.6 MB, without `dist/`), 68 logical actions in 18 steps: 20 searches, 2 file listings, 9 outlines, 17 line-range reads, 12 edits and 8 check commands. The script derives them from the repository: the eight largest source files, names defined in them that occur 2 to 20 times, and lines that are unique in their file.

| Arm | How the 68 actions are sent | Tool calls | Model turns |
| :--- | :--- | ---: | ---: |
| Baseline | One built-in call per action, at most two per turn, edits before the command that checks them | 68 | 42 |
| `agy-fast` 0.3.3 (Node) | One server call per step: `batch_search`, `quick_outline` or `read_slices`, `apply_edits` with `verify`, `run_checks` | 18 | 21 |
| `batch-fast` (Bun, launcher default) | The same server calls | 18 | 21 |

Every task ends with one turn without tool calls (the answer).

### Measured and assumed

Measured: the result of every call. The servers are called over MCP stdio. The built-in tools are emulated on a copy of the repository: a read returns the lines with the agent's line-number prefix, searches and file listings run ripgrep, an edit returns one line, a command returns its output. The text a server adds to the prompt is measured too: its tool list (5,213 bytes for `agy-fast`, 5,250 for `batch-fast`), its guidance and its start snapshot.

Assumed, the same in every arm:

| Assumption | Value | Flag |
| :--- | :--- | :--- |
| Bytes per token | 3.42, from upstream's sessions (35.6 KB per 10,413 tokens) | |
| System prompt and built-in tool schemas | 12,000 tokens | `--base-tokens` |
| Tokens the model writes per turn besides its tool calls | 40, and 150 for the closing answer | `--think-tokens` |
| Built-in calls per turn in the baseline | 2 (upstream's baseline sessions had 1.9 actions per turn) | `--baseline-parallel` |
| Built-in read and search limits | 800 lines or 46 KB per read, 100 lines per search | |
| Prompt cache | Perfect: what an earlier turn sent is a cache read; the first turn has no cache | |
| Guidance | Antigravity: the plugin's rules file (6,236 and 6,419 bytes). Other agents: the server's MCP `instructions` (about 1.5 KB for `batch-fast`). `agy-fast` sends none and has no plugin for those agents, so its rules file is counted | |
| Start snapshot | `batch-fast`: every agent. `agy-fast`: Antigravity only | |
| Remote checks | Antigravity only: one per edit, shell command and server call | |

Between agents the simulation changes the names and argument shapes of the built-in tools, the line-number prefix of a read, the name a server tool appears under, and the client name the server receives.

### Results

| Agent | Baseline quota / action | `agy-fast` 0.3.3 | `batch-fast` | `batch-fast` vs `agy-fast` |
| :--- | ---: | ---: | ---: | ---: |
| Antigravity | 4,365 eq | 1,741 eq | 1,747 eq | +0.4% |
| Claude Code | 4,501 eq | 1,722 eq | 1,649 eq | -4.2% |
| Codex | 4,005 eq | 1,716 eq | 1,645 eq | -4.1% |
| OpenCode | 4,479 eq | 1,713 eq | 1,640 eq | -4.3% |
| Pi | 4,001 eq | 1,713 eq | 1,644 eq | -4.0% |

Both servers batch the same way, so turns (6.18 per 10 actions without a server, 3.09 with one) and result sizes (0.89 KB per action) are equal. The difference between them is the fixed text each adds to the prompt.

**The README's `Main Sessions (batch-fast)` column** is upstream's measured `agy-fast` value times the ratio between the two servers in the Antigravity simulation: 1.000 for turns and requests, 1.0033 for uncached input, 1.0036 for quota, 1.0009 for tool results, 1.0037 for the full context, and +0.01 pp for the cache hit rate. The simulated sessions are short, so the fixed text weighs more here than in upstream's long sessions; the real difference is at most this large.

**Tool time in a new session.** Every simulated session starts a new server, so each call is the first of its kind. Per action the server calls take 5.0 ms with `agy-fast` on Node and 6.9 ms with `batch-fast` on Bun with the launchers' JIT-off default, 0.34 s and 0.47 s over the 68 actions. This is the first-call cost of the JIT-off default described under [Where `batch-fast` is not faster](#where-batch-fast-is-not-faster); once a server has answered each kind of call, the per-call times under [Results](#results) apply. The emulated built-in tools take 3.2 ms per action, which says nothing about a real agent's tools.

### De-identified transcripts

Every session is written as `<out>/<agent>/<arm>/<task>/transcript.jsonl` in the format `batch-fast benchmark` reads. Identifiers are removed while a step is added to the transcript, not afterwards: file and folder names become numbered placeholders (`d1/f2.ts`), and every other text keeps only its shape (letters become `x`, digits `0`; line breaks, spacing, punctuation and the length in bytes stay). Tool names, argument names, numbers and the markers the analyzer looks for stay. Timestamps come from a clock that starts on 2000-01-01, so the analyzer's time rows do not apply to these files. The script stops if a transcript still contains the working directory or the home directory.

### Limits

- No model decides anything. The script batches everything a step allows; a model sometimes uses a built-in tool for a small step, repeats a call or splits a batch. The gains are an upper bound: the simulation gives -50% turns where upstream measured -33.7%.
- The cache hit rate is modelled with a perfect cache. It falls with fewer turns because the uncached first turn weighs more. Upstream measured the opposite in real sessions (+4.4 pp).
- Without a server the script reads a whole file where a server returns an outline. That is 9 of the 68 actions and most of the tool-result gap.
- The built-in tools are emulated; their real output formats and limits differ in details.
- One repository and three tasks.

## Limits of this benchmark

- One machine, macOS on Apple silicon. Linux and Windows were not measured; process start-up costs differ there, and the in-process text search is not used on Windows.
- No model in the loop: nothing here says how often an agent calls the tools.
- The servers answer one call after another without pauses. Real sessions have seconds between calls.
- The AoT compiler is only in Bun canary builds, and the standalone executable is experimental.
- Small numbers move with the load of the machine. Differences under about 10% between two `batch-fast` columns are not significant.

## Reproduce

```bash
git clone --depth 1 --branch v0.3.3 https://github.com/INK-Q/agy-fast.git /tmp/agy-fast-0.3.3
```

```bash
bun run build
```

```bash
bun scripts/build-bin.mjs --bun /path/to/bun-canary
```

```bash
bun run bench:compare --rounds 40 --passes 3 --markdown \
  "agy-fast 0.3.3 · Node::node::/tmp/agy-fast-0.3.3/dist/mcp-server.mjs" \
  "batch-fast · Node::node::dist/mcp-server.mjs" \
  "batch-fast · Bun, JIT on::bun::--no-env-file::--config=$PWD/bunfig.toml::dist/mcp-server.mjs" \
  "batch-fast · Bun, JIT off (default)::env::BUN_JSC_useJIT=false::bun::--no-env-file::--config=$PWD/bunfig.toml::dist/mcp-server.mjs" \
  "batch-fast · AoT binary::dist-bin/batch-fast-darwin-arm64"
```

`--repo <dir>` measures another repository (it needs TypeScript sources under `src/` for the outline calls), `--only <text>` runs only the calls whose name contains the text, and `--json <file>` writes every number, including the first-call times.

Simulated sessions (the per-agent tables and the factors for the README column):

```bash
bun run bench:sessions --markdown --json sessions.json --out sessions \
  "agy-fast 0.3.3::/tmp/agy-fast-0.3.3::node" "batch-fast::.::bun"
```
