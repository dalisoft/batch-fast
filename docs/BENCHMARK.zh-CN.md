# 服务端基准测试：`agy-fast` 0.3.3 与 `batch-fast`

[English](BENCHMARK.md) · 简体中文 · [繁體中文](BENCHMARK.zh-TW.md)

本页测量的是 MCP 服务本身：一次工具调用耗时多少、消耗多少 CPU 时间、服务占用多少内存。不涉及任何模型。每个服务都通过 stdio 收到相同的 JSON-RPC 请求，面对相同的文件。

它不能替代 README 中的[实测数据](../README.zh-CN.md#实测数据)。那部分统计的是真实编码会话中的模型轮次、Token 和上传量，数据由上游 `agy-fast` 采集。`batch-fast` 返回的工具结果相同（见[结果大小](#结果大小)），因此本页只覆盖这个分支改变的部分：耗时、CPU 和内存。

## 测试环境

| | |
| :--- | :--- |
| 机器 | Apple M1 Max，10 核，64 GB，macOS 15.8.3（arm64）。测试时机器上还有其他任务在运行（平均负载 12–14），因此每个服务都按轮换顺序测量了三遍 |
| `agy-fast` | 上游 `v0.3.3` 标签的 `dist/mcp-server.mjs`，用 Node.js 26.13.1 启动（上游只提供这一种启动方式） |
| `batch-fast` | 本仓库提交 `2e09a53` 的 `dist/mcp-server.mjs` |
| 运行时 | Node.js 26.13.1 · Bun 1.4.5 · 用于构建独立可执行文件的 Bun canary `1.4.6-canary.1+618c2546e`（2026-11-29 下载） |
| AoT 可执行文件 | `bun scripts/build-bin.mjs --bun <canary>`，即 `bun build --compile --aot --trim --disallow-code-generation-from-strings`：42.2 MB，机器码，无 JIT |
| `PATH` 中的工具 | ripgrep 16.0.0、git 2.56.1 |
| 被搜索的文件 | 本仓库：91 个文件，`.gitignore` 之外共 4.2 MB |

五个服务：

1. **`agy-fast` 0.3.3 · Node**：基线。
2. **`batch-fast` · Node**：与基线使用同一运行时，差异只来自代码。Claude Desktop 以这种方式运行。
3. **`batch-fast` · Bun，开启 JIT**：`bun --no-env-file --config=<plugin>/bunfig.toml dist/mcp-server.mjs`，使用 Bun 的 JIT 编译器。
4. **`batch-fast` · Bun，关闭 JIT（默认）**：同一命令，并在环境变量中设置 `BUN_JSC_useJIT=false`。**各插件包就是这样启动服务的**（见[内存](#内存)）。
5. **`batch-fast` · AoT 可执行文件**：用 Bun canary 构建的独立可执行文件。

方法（`scripts/bench-compare.mjs`）：下面 11 种调用各在同一个服务进程上连续执行 40 次，丢弃前 5 次，取其余的中位数。启动时间是 5 次启动（到 `initialize` 应答为止）的中位数，此前有一次不计入的启动。CPU 时间是服务**及其启动的子进程**（ripgrep、git、Shell）的用户态 + 内核态时间，由操作系统在服务退出时给出。内存是常驻内存（RSS）：空闲时用 `ps` 读取，峰值为操作系统为该进程记录的最大值。每个数字是三遍测量的中位数。

## 结果

每次调用的耗时（中位数），以及全部 440 次调用的总耗时：

| 指标 | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 启动 + 握手 | 64.1 ms | 65.3 ms | 21.8 ms | 22.7 ms | 12.2 ms |
| 1 个文本查询，单个目录 | 16.6 ms | 1.9 ms | 1.4 ms | 1.9 ms | 1.2 ms |
| 1 个文本查询，整个仓库 | 17.1 ms | 4.0 ms | 3.0 ms | 3.9 ms | 2.6 ms |
| 1 个不区分大小写的文本查询，整个仓库 | 17.6 ms | 4.1 ms | 4.2 ms | 7.2 ms | 2.7 ms |
| 1 个正则查询，单个目录 | 20.2 ms | 7.9 ms | 7.4 ms | 7.2 ms | 7.1 ms |
| 一次调用 6 个文本查询 | 22.6 ms | 7.8 ms | 5.4 ms | 10.3 ms | 4.6 ms |
| 一次调用 3 个文本 + 3 个正则查询 | 24.1 ms | 10.1 ms | 8.5 ms | 9.6 ms | 8.3 ms |
| 一次调用 glob + `git status` | 11.3 ms | 11.3 ms | 10.6 ms | 10.6 ms | 10.5 ms |
| `quick_outline`：最大的 3 个源文件 | 15.1 ms | 0.9 ms | 0.8 ms | 1.2 ms | 0.7 ms |
| `read_slices`：大纲 + 3 个行范围 | 6.5 ms | 1.0 ms | 0.9 ms | 1.5 ms | 0.8 ms |
| `apply_edits`：同一文件 2 处修改 | 0.4 ms | 0.4 ms | 0.5 ms | 1.2 ms | 0.3 ms |
| `run_checks`：2 条 Shell 命令 | 3.5 ms | 3.5 ms | 3.0 ms | 3.1 ms | 2.9 ms |
| 全部 440 次调用的总耗时 | 6.26 s | 2.23 s | 1.90 s | 2.51 s | 1.72 s |

同一次运行的 CPU 与内存：

| 指标 | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| CPU 时间（用户态 + 内核态，含子进程） | 11.06 s | 3.46 s | 2.98 s | 4.06 s | 2.50 s |
| 每次调用的 CPU 时间 | 25.1 ms | 7.9 ms | 6.8 ms | 9.2 ms | 5.7 ms |
| 一次启动 + 握手的 CPU 时间 | 66 ms | 67 ms | 23 ms | 24 ms | 9 ms |
| 握手后空闲内存（RSS） | 46 MB | 47 MB | 26 MB | 24 MB | 29 MB |
| 全部调用结束后空闲内存（RSS） | 159 MB | 117 MB | 193 MB | 59 MB | 116 MB |
| 调用期间内存峰值（RSS） | 162 MB | 117 MB | 193 MB | 59 MB | 116 MB |

与基线相比，AoT 可执行文件完成 440 次调用快 3.6 倍（6.26 s → 1.72 s），CPU 时间少 4.4 倍（11.06 s → 2.50 s），启动快 5.3 倍（64 ms → 12 ms），启动后空闲内存少 37%（46 MB → 29 MB），峰值内存少 28%（162 MB → 116 MB）。在与基线相同的 Node.js 上，仅代码改动就带来 2.8 倍的耗时提升、3.2 倍的 CPU 时间节省和 28% 的峰值内存下降。

默认启动方式（Bun，关闭 JIT）完成 440 次调用比基线快 2.5 倍（6.26 s → 2.51 s），CPU 时间少 2.7 倍（11.06 s → 4.06 s），启动快 2.8 倍（64 ms → 23 ms），并且是五者中内存占用最低的：启动后空闲 24 MB（−48%），峰值 59 MB（−64%）。

### 时间省在哪里

- **小目录树的文本搜索**（单个目录 16.6 → 1.2–1.9 ms，整个仓库 17.1 → 2.6–4.0 ms）：`agy-fast` 每个查询启动两次 ripgrep。`batch-fast` 对不超过 400 个文件 / 6 MiB 的目录树自己读取文件，遵循相同的 `.gitignore` 规则，结果与 ripgrep 一致；凡是无法精确给出相同结果的情况都交还给 ripgrep。
- **正则搜索**（20.2 → 7.1–7.9 ms）：仍由 ripgrep 完成，但只启动一次而不是两次。剩下的时间是 ripgrep 进程的启动。
- **大纲**（15.1 → 0.7–0.9 ms）：括号扫描器跳过单词字符和空白时不再使用正则表达式，并且同一文件内容只解析一次。0.7–0.9 ms 是对未变更文件重复取大纲的时间。在新启动的服务进程中，这三个文件的首次大纲在 `agy-fast` 上为 39.8 ms，Node 上 24.7 ms，Bun 上 15.0 ms，AoT 可执行文件 5.9 ms（Bun 关闭 JIT 时为 78.0 ms）。
- **启动**（64 → Bun 22 ms，AoT 可执行文件 12 ms）：来自运行时而非代码。`batch-fast` 在 Node 上的启动与基线一样慢。

### `batch-fast` 没有更快的地方

- **`glob` + `git status`**（11.3 → 10.5–11.3 ms）：时间花在 `git` 进程的启动上。
- **`apply_edits`**（0.4 ms）与 **`run_checks`**（3.5 → 2.9–3.5 ms）：代码未变，微小差异来自运行时。
- **关闭 JIT（默认启动方式）时，纯 JavaScript 的工作比开启 JIT 时慢**，有两处比基线还慢：`apply_edits` 为 1.2 ms 而不是 0.4 ms；在新启动的服务进程中，三个大文件的首次大纲为 78.0 ms 而不是 39.8 ms（重复调用：1.2 ms 对 15.1 ms）。一次 6 个文本查询为 10.3 ms（开启 JIT 时 5.4 ms，基线 22.6 ms）。
- **较大目录树的全仓库文本搜索**：超过 400 个文件或 6 MiB 时，搜索和以前一样交给 ripgrep。在 684 个文件 / 26.8 MB 的目录树上（本仓库加上其 `src`、`test`、`scripts`、`docs` 目录的 11 份副本）：

| 指标 | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 1 个文本查询，单个目录 | 15.8 ms | 1.7 ms | 1.4 ms | 1.6 ms | 1.2 ms |
| 1 个文本查询，整个仓库 | 21.5 ms | 22.1 ms | 20.8 ms | 20.0 ms | 19.4 ms |
| 1 个不区分大小写的文本查询，整个仓库 | 22.2 ms | 22.0 ms | 20.5 ms | 20.7 ms | 20.5 ms |
| 1 个正则查询，单个目录 | 18.9 ms | 7.2 ms | 6.4 ms | 6.5 ms | 6.3 ms |
| 一次调用 6 个文本查询 | 27.5 ms | 23.2 ms | 21.7 ms | 22.3 ms | 21.1 ms |
| 一次调用 3 个文本 + 3 个正则查询 | 27.7 ms | 24.9 ms | 22.4 ms | 23.6 ms | 22.1 ms |
| 全部 440 次调用的总耗时 | 7.16 s | 5.02 s | 4.61 s | 4.80 s | 4.47 s |
| CPU 时间（用户态 + 内核态，含子进程） | 19.37 s | 13.77 s | 13.06 s | 12.74 s | 12.52 s |
| 调用期间内存峰值（RSS） | 162 MB | 118 MB | 163 MB | 59 MB | 104 MB |

在这种目录树上，全仓库文本搜索的耗时与 `agy-fast` 相同（约 20–22 ms，即 ripgrep 处理 26.8 MB 自身的时间）；单目录搜索和正则搜索仍保有优势。

## 内存

- **启动后空闲：** 46 MB（`agy-fast`）、47 MB（`batch-fast` · Node）、26 MB（Bun，开启 JIT）、24 MB（Bun，关闭 JIT）、29 MB（AoT 可执行文件）。
- **工作之后：** 没有任何一个服务把内存还给系统。最后一次调用 40 秒后，五个服务的 RSS 与峰值相差都在 2 MB 以内（该次运行为 158 / 118 / 192 / 60 / 109 MB）。
- **插件的启动配置关闭了 Bun 的 JIT，因为开启 JIT 的 Bun 在混合负载下峰值高于基线**：193 MB 对 162 MB（+19%），尽管它启动时少用 20 MB。其中大部分来自 JIT 编译器：设置 `BUN_JSC_useJIT=false` 后同一服务的峰值为 59 MB。代价是 CPU 时间：440 次调用 4.06 s 对 2.98 s（仍比基线少 2.7 倍），以及上面列出的变慢的调用。要重新开启 JIT，在服务配置的 `env` 中设置 `BUN_JSC_useJIT=true`（Pi 与 OpenCode 插件：在启动 Agent 的环境中设置）。服务会把该变量从它启动的命令的环境中移除，因此 `run_checks` 运行的 `bun test` 仍保有 JIT。`--smol` 没有降低峰值；`BUN_JSC_forceRAMSize=1073741824` 在一次运行中将其降到 149 MB。
- **AoT 可执行文件和 Node 上的 `batch-fast` 低于基线**（116 MB 和 117 MB 对 162 MB）。
- **有一种调用的峰值高于基线：对整个目录树做不区分大小写的文本搜索。** 为了与 ripgrep 的大小写折叠规则一致，进程内搜索会把每个文件解码为 Latin-1 文本，这是短命的垃圾对象。只接收一种调用（40 次）的服务的 RSS 峰值（单遍测量）：

| 只执行这种调用 | `agy-fast` 0.3.3 · Node | `batch-fast` · Node | `batch-fast` · Bun，开启 JIT | `batch-fast` · AoT 可执行文件 |
| :--- | ---: | ---: | ---: | ---: |
| 1 个文本查询，整个仓库 | 55 MB | 61 MB | 60 MB | 46 MB |
| 1 个不区分大小写的文本查询，整个仓库 | 55 MB | 68 MB | 87 MB | 65 MB |
| 一次调用 6 个文本查询 | 76 MB | 75 MB | 73 MB | 57 MB |
| 一次调用 3 个文本 + 3 个正则查询 | 76 MB | 79 MB | 89 MB | 67 MB |
| `quick_outline`：最大的 3 个源文件 | 135 MB | 73 MB | 66 MB | 56 MB |
| `read_slices`：大纲 + 3 个行范围 | 108 MB | 71 MB | 68 MB | 55 MB |
| `run_checks`：2 条 Shell 命令 | 55 MB | 55 MB | 46 MB | 40 MB |

作为交换，这种调用耗时 2.7–4.2 ms 而不是 17.6 ms，CPU 时间不到一半。设置 `BATCH_FAST_INPROCESS_SEARCH=off` 可让所有文本搜索重新交给 ripgrep。

## 结果大小

各服务收到相同的 11 种调用，返回结果的大小也相同：11 种中有 8 种字节数完全一致，其余 3 种相差不到 2%（例如大纲为 8,449 字节对 8,483 字节）。工具列表（`tools/list`）为 5,260 字节对 5,223 字节。因此 README 实测数据中与 Token 相关的数字应当原样适用于 `batch-fast`，既不更好也不更差。这些数字尚未用 `batch-fast` 会话重新测量。

## 本基准的局限

- 只有一台机器，Apple 芯片上的 macOS。未测量 Linux 和 Windows；那里的进程启动开销不同，并且 Windows 上不使用进程内文本搜索。
- 没有模型参与：这里的数据不能说明 Agent 调用这些工具的频率。
- 服务连续应答调用，中间没有停顿。真实会话中两次调用之间有数秒间隔。
- AoT 编译器只存在于 Bun canary 构建中，独立可执行文件仍属实验性质。
- 小数字会随机器负载波动。两个 `batch-fast` 列之间约 10% 以内的差异不具显著性。

## 复现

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

`--repo <dir>` 用于测量另一个仓库（大纲调用需要 `src/` 下有 TypeScript 源码），`--only <text>` 只运行名称包含该文本的调用，`--json <file>` 写出全部数字，包括首次调用的耗时。
