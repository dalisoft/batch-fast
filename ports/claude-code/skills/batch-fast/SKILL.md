---
name: batch-fast
description: Batch code searches, symbol outlines, multi-file atomic edits, and concurrent build/test checks using the batch-fast MCP server to reduce tool-call latency and token usage.
---

# batch-fast Tool Routing Rules (Claude Code)

Batch `>=2` independent operations into one `batch-fast` MCP call whenever possible (output is hard-capped at `<=8.8 KB` UTF-8). Keep single lightweight reads/edits/commands on Claude Code's native `Read`, `Edit`, `Write`, `Grep`, `Glob`, and `Bash` tools.

| Task | Preferred Tool | Notes |
| :--- | :--- | :--- |
| Map symbol/section line ranges in unknown large files (`>800` lines, or `>=3` `>300`-line files; max 40) | `quick_outline` | Avoids blind full-file `Read` |
| Read multiple `<=120`-line ranges across files in one call | `read_slices` | `lineRanges: ["path:s-e"]`, `<=150` lines total |
| Run `>=2` `text`/`regex`/`glob`/`fuzzy`/read-only `git` queries (even cross-repo) | `batch_search` | `pattern` always required; `contextLines` `0..10` |
| Apply `>=2` non-contiguous hunks, multi-file edits, or edit + inline `verify` | `apply_edits` | `create` XOR `hunks`; omit bounds on unique blocks |
| Run `>=2` independent non-interactive shell commands concurrently | `run_checks` | Default `compact`; shared `150s` budget |

## Guidelines

- **Outline before reading**: For unknown files `>800` lines (or `>=3` `>300`-line files), call `quick_outline` first, then fetch targeted ranges via `Read` (`offset`/`limit`) or `read_slices`.
- **Batch searches**: Pack multiple queries into one `batch_search` using per-query `path`. Use `*`/`{a,b}` for `glob` (no `|`). For large `git diff`/`git show`, run `--stat` or path-scoped diffs first.
- **Safe multi-file edits**: Use `create` XOR `hunks` per entry; omit `startLine`/`endLine` on unique code blocks; pass `bestEffort: true` when touching `>=3` files; keep inline `verify` fast (`<=45s`).
- **Concurrent checks**: Use `run_checks` for `>=2` build/lint/test commands (or 1 command emitting `>10 KB` noisy logs). Default `outputMode: "compact"`.
- **Inspect spill files on demand**: If a truncated result ends with `Full output saved: <path>`, inspect it with targeted `Read` or `batch_search`.
