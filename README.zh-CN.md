<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-light.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-dark.svg" />
  <img src="assets/logo.svg" alt="batch-fast logo" width="80" />
</picture>

# batch-fast

**[agy-fast](https://github.com/INK-Q/agy-fast) 的多 Agent 分支：面向
Pi、OpenCode、Claude、Codex 与 Antigravity 的零依赖本地批量 MCP
工具与会话快照。**

[![版本](https://img.shields.io/github/v/tag/dalisoft/batch-fast?label=version&sort=semver&style=flat-square&color=38BDF8&labelColor=0F172A)](CHANGELOG.md)
[![GitHub Stars](https://img.shields.io/github/stars/dalisoft/batch-fast?style=flat-square&color=FACC15&labelColor=0F172A)](https://github.com/dalisoft/batch-fast/stargazers)
[![Bun >= 1.2](https://img.shields.io/badge/bun-%3E%3D1.2-F472B6?style=flat-square&logo=bun&logoColor=white&labelColor=0F172A)](#快速开始)
[![零运行期依赖](https://img.shields.io/badge/runtime%20deps-0-38BDF8?style=flat-square&labelColor=0F172A)](#工作原理)
[![支持平台](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-64748B?style=flat-square&labelColor=0F172A)](#快速开始)
[![MIT 协议](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square&labelColor=0F172A)](LICENSE)

[English](README.md) · 简体中文 · [繁體中文](README.zh-TW.md) ·
[快速开始](#快速开始) · [多宿主适配](docs/PORTS.md) · [实测数据](#实测数据) ·
[MCP 工具](#5-个核心-mcp-工具) · [性能分析报告](docs/ANALYSIS_REPORT.zh-CN.md) ·
[更新日志](CHANGELOG.md)

</div>

<br />

**`batch-fast`**
是一款面向**多个 AI Agent**（**Pi (`pi.dev`)**、**OpenCode V2**、**Claude Code & Claude Desktop**、**Codex CLI & ChatGPT Desktop**
以及 **Google Antigravity** CLI/Desktop/IDE）的零依赖本地
[MCP](https://modelcontextprotocol.io/)
与原生扩展加速插件。它通过将高频代码搜索、符号定义/引用检索、多语言大纲提取、跨文件原子编辑与并发构建/测试合并为单次本地调用，并在会话启动时一次性注入
`<50 ms` 的工作区快照，显著降低任务耗时、Token
额度与上传流量——同时**完全无侵入**，不影响宿主原生界面、Diff 视图或安全校验。

|                          每 10 操作模型轮次                          |                         综合折算 Token 额度                          |                   工具返回上传字节                   |                      溢盘与原生 UI 影响                       |
|:--------------------------------------------------------------------:|:--------------------------------------------------------------------:|:----------------------------------------------------:|:-------------------------------------------------------------:|
| **-33.7%**<br><sub>`≥150k` 长上下文 `-38.2%` · 子代理 `-58.8%`</sub> | **-31.5%**<br><sub>`≥150k` 长上下文 `-36.5%` · 子代理 `-54.0%`</sub> | **-39.7%**<br><sub>未命中缓存新增输入 `-53.7%`</sub> | **0**<br><sub>`≤8.8 KB` 硬上限 · 原生 Diff 与 UI 零影响</sub> |

<p align="center">
  <img src="assets/demo-before-after-zh.svg" alt="batch-fast 三方对比演示（基线 vs. agy-fast vs. batch-fast）：6 轮 48.2s 降至 2 轮（agy-fast 14.1s / batch-fast 13.9s，50ms 本地耗时，42.3 MB 峰值 RSS，支持 5 大 AI Agent）" width="100%" />
</p>

<details>
<summary>可选启用 <code>EXPERIMENTAL_BATCH_TUNING=1</code> 演示（比 <code>agy-fast</code> 快约 50%：重构从 2 轮降至 1 轮）</summary>

在 MCP 服务端设置 `EXPERIMENTAL_BATCH_TUNING=1` 即可启用
`apply_edits.patternEdits`（`[{ pattern, replacement, glob?, regex?, expectedMatches?, maxFiles? }]`），同时保持默认行为
100% 不变。确定性多文件重构可从
**2 轮合并为 1 轮（轮次 -50%、工具返回体积 -23.7%、CPU -33.3%）**，并保留原子
`expectedMatches` 校验与内联 `verify`。

<p align="center">
  <img src="assets/demo-experimental-tuning-zh.svg" alt="batch-fast EXPERIMENTAL_BATCH_TUNING=1 单轮重构演示：6 轮 48.2s 与 2 轮 14.1s 降至 1 轮 7.1s（轮次 -50%，返回 -23.7%，CPU -33.3%）" width="100%" />
</p>

</details>

## 快速开始

**环境要求：Bun >= 1.2**（无需执行 `bun install`，仓库已附带未混淆的零依赖单文件
ESM 产物 `dist/*.mjs`，或可通过 `bun run build:bin`
编译独立可执行文件）。可选安装
[`ripgrep` (`rg`)](https://github.com/BurntSushi/ripgrep)
进一步加速代码搜索（未安装时自动回退至进程内并发遍历）。

### 一行命令安装（推荐）

自动安装运行文件到 `~/.gemini/config/plugins/agy-fast`，若本机存在 `agy` CLI
则自动执行严格校验与启用，并完成 MCP 与 `SessionStart` 实时自检：

**macOS / Linux：**

```bash
curl -fsSL \
  https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.sh | sh
```

**Windows（PowerShell）：**

```powershell
irm https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.ps1 `
  | iex
```

**全平台通用（通过 Bun / `bunx`）：**

```bash
bunx batch-fast install
```

> [!TIP]
> **Desktop 2.0 / IDE 启用提示：** 打开 Antigravity 侧边栏的
> **Customizations → Installed**，确认 `agy-fast`
> 已处于开启状态，然后开启一个**新会话**即可激活启动快照钩子与 MCP 工具。
>
> **以无需审批模式启动 `agy` CLI（可选）：** 如果希望在 CLI 中连续调用
> `agy-fast` 等工具而不必每次手动确认审批，可使用官方参数启动：
>
> ```bash
> agy --dangerously-skip-permissions
> ```
>
> *（该参数会自动批准所有工具权限请求且不再弹窗询问，建议仅在受信任的代码仓库中使用，或配合
> `--sandbox` 一起启用。）*

<details>
<summary>更多安装方式（<code>npx</code> 独立 MCP 服务、本地克隆、直接克隆至插件目录、<code>agy</code> 官方 CLI、按项目团队共享、让 Antigravity 自动安装）</summary>

#### 独立纯 MCP 服务（任意标准 MCP 客户端）

`batch-fast` 以 Antigravity 为一等公民（完整插件含 `SessionStart`
钩子、`rules/AGENTS.md` 与自动更新）；其他标准 MCP 客户端也可通过 `npx`
直接挂载纯 MCP Stdio 服务：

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

可选参数：传入 `"--tools", "batch_search,quick_outline,run_checks"`
按需暴露工具子集，传入 `"--schema-compat=minimal"` 适配严格 JSON Schema
子集宿主，或运行 `npx -y batch-fast mcp-config --rules`
输出宿主无关的精简路由规则。

#### 本地克隆安装（全平台 / 多宿主通用）

```bash
git clone https://github.com/dalisoft/batch-fast.git
cd batch-fast
node scripts/install.mjs install --host pi              # Pi (pi.dev)
node scripts/install.mjs install --host opencode        # OpenCode V2
node scripts/install.mjs install --host claude-code     # Claude Code
node scripts/install.mjs install --host claude-desktop  # Claude Desktop
# Codex CLI / ChatGPT Desktop
node scripts/install.mjs install --host codex
node scripts/install.mjs install                        # Google Antigravity
```

#### 直接克隆到 Antigravity 插件目录（无需脚本）

Antigravity 会自动发现 `~/.gemini/config/plugins/` 下的插件：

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

#### 使用 `agy` 官方 CLI 安装

```bash
agy plugin install /path/to/agy-fast
agy plugin enable agy-fast
```

#### 按项目安装（适合团队仓库共享）

仅安装到指定代码仓库的 `.agents/plugins/agy-fast`：

```bash
node scripts/install.mjs install --project /path/to/your-repo
```

#### 直接让 Antigravity 自动安装

将以下指令直接发送给 Antigravity：

```text
请将 https://github.com/dalisoft/batch-fast.git 克隆到
~/.gemini/config/plugins/agy-fast，运行
`node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor`
验证可用性，并启用 agy-fast 插件。
```

</details>

## 工作原理

基于
**55 个真实 Antigravity 会话**（**8,446 轮模型调用**、**17,302 次工具调用**、**55.25 小时**纯单
Agent 活跃时间，详见脱敏报告
[docs/ANALYSIS_REPORT.zh-CN.md](docs/ANALYSIS_REPORT.zh-CN.md)）的定量分析，任务慢的根因通常并非模型解码速度，而是
4 项结构性开销：

| 实测性能瓶颈                 | 定量开销                                                                                                               | `batch-fast` 的解决方案                                                                                     |
|:-----------------------------|:-----------------------------------------------------------------------------------------------------------------------|:------------------------------------------------------------------------------------------------------------|
| **每轮固定首字等待（TTFT）** | 中位数 `~6.1 秒`（占中位数轮次约 `79%`；`68.1%` 轮次输出 `<700` tokens）                                               | 单次 MCP 调用平均打包 **4.89** 个逻辑操作（子代理达 **5.95×**），大幅削减无效往返轮次（每轮 `~6–8 秒`）     |
| **工具串行校验与细粒度拆分** | `52.5%` 的 `edit_file` 是同轮同文件拆分；`46.3%` 的 `run_command` 是只读搜索（中位数 `~2.0 秒` vs 本地 `rg` `2.1 ms`） | 在本地常驻 Stdio MCP 中一次合并最多 20 条搜索、50 个文件编辑 + `verify` 或 12 条并发检查命令                |
| **会话冷启动探索耗时**       | 前 3 轮平均花费 **49.2 秒**检查目录结构、git 状态与脚本                                                                | `SessionStart` 钩子仅在启动时运行一次（`~35–50 ms`），注入 `≤1.5 KB` 精简工作区快照                         |
| **上下文膨胀与缓存失效**     | `read_file` 占工具返回体积的 **81.9%**；`>60 秒` 间隔使缓存失效率从 `1.4%` 飙升至 `15.9%–93.8%`                        | 先提取符号大纲再并行精确读取、全工具死守 `≤8.8 KB` UTF-8 内联上限（杜绝 `output.txt` 溢盘）并隔离多模态截图 |

### 混合执行架构

`batch-fast` 不会取代原本就极快的内置读取，而是将“批量合并型操作”交给本地
MCP，同时把小文件与已知行段直接路由给本地白名单内置 `read_file`（`~7 ms`、单次
`46 KB` 内联、零远端校验）：

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-zh-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-zh-light.svg" />
    <img alt="batch-fast 混合执行架构图" src="assets/architecture-zh-light.svg" width="100%" />
  </picture>
</p>

<details>
<summary>可选启用 <code>EXPERIMENTAL_BATCH_TUNING=1</code> 架构（单轮原子 <code>patternEdits</code> 流水线）</summary>

设置 `EXPERIMENTAL_BATCH_TUNING=1` 后，`apply_edits` 在 `≤1280 B` Schema
预算内暴露 `patternEdits`，并复用同一套内存文件筛选、`expectedMatches`
守卫、两阶段原子落盘与内联 `verify` 流水线：

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-experimental-zh-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-experimental-zh-light.svg" />
    <img alt="batch-fast EXPERIMENTAL_BATCH_TUNING=1 架构图" src="assets/architecture-experimental-zh-light.svg" width="100%" />
  </picture>
</p>

</details>

### 插件组成

| 模块                   | 文件路径                                                                            | 作用                                                                                                                                    |
|:-----------------------|:------------------------------------------------------------------------------------|:----------------------------------------------------------------------------------------------------------------------------------------|
| **原生插件清单**       | [`plugin.json`](plugin.json)                                                        | 符合官方规范的元数据，通过 `agy plugin validate --strict` 零警告校验                                                                    |
| **本地常驻 MCP 服务**  | [`mcp_config.json`](mcp_config.json) → [`dist/mcp-server.mjs`](dist/mcp-server.mjs) | 常驻本地进程，在 `agy-fast_fast` 下以急加载（`"eager": true`）暴露 5 个强类型合并工具                                                   |
| **会话启动快照钩子**   | [`hooks.json`](hooks.json) → [`dist/session-start.mjs`](dist/session-start.mjs)     | 仅在 `SessionStart` 运行一次（`~35–50 ms`，内置 `250 ms` 扫描熔断与系统/用户目录黑名单），注入 `≤1.5 KB` 项目/Git/目录快照              |
| **工具路由与卫生规则** | [`rules/AGENTS.md`](rules/AGENTS.md)                                                | 约 `6.2 KB` 精简路由规则，内联参数签名（支持自定义 `rules/AGENTS.local.md`，需带 `trigger: always_on` frontmatter，更新与重装自动保留） |
| **后台自动更新器**     | [`dist/updater.mjs`](dist/updater.mjs)                                              | 4 小时分离式后台检查，先暂存执行 MCP 冒烟校验再原子替换                                                                                 |
| **离线基准测试工具**   | [`dist/benchmark.mjs`](dist/benchmark.mjs)                                          | 本地解析 `transcript.jsonl` 并输出单次指标或前后 A/B 对比                                                                               |

## 实测数据

基于连续 **10 天脱敏真实编码轨迹** 统计（**14 场基线主会话 / 5,771 轮** vs.
**7 场启用 `agy-fast` 主会话 / 901 轮**，以及
**104 场基线 vs. 4 场插件子代理会话**；已剥离全部仓库名、路径与会话标识），`agy-fast`
单次调用平均打包 **4.89 个逻辑操作**（子代理达 **5.95×**）：

| 核心指标 *（按“单位有效操作”归一化）*           |  主会话 · 基线 | 主会话 · `agy-fast` |        变化 | `≥150k` 长上下文主会话 |         子代理 |
|:------------------------------------------------|---------------:|--------------------:|------------:|-----------------------:|---------------:|
| **每 10 操作所需模型轮次**                      |        5.23 轮 |         **3.47 轮** |  **-33.7%** |             **-38.2%** |     **-58.8%** |
| **每 10 操作上行请求数** *（LLM + 远端校验）*   |        9.82 次 |         **6.05 次** |  **-38.4%** |             **-42.6%** |     **-62.0%** |
| **Prompt Cache 命中率** *（失效尖峰占比）*      | 89.6% *(7.5%)* |  **94.0%** *(4.8%)* | **+4.4 pp** |     **95.0%** *(3.3%)* | 92.4% *(2.8%)* |
| **每操作全价新增输入（未命中缓存）**            |     10,413 tok |       **4,822 tok** |  **-53.7%** |             **-61.5%** |     **-51.3%** |
| **每操作综合折算额度** *（权重 1 : 0.1 : 5）*   |      22,458 eq |       **15,387 eq** |  **-31.5%** |             **-36.5%** |     **-54.0%** |
| **每操作工具返回上传字节** *（本地实测）*       |        5.06 KB |         **3.05 KB** |  **-39.7%** |             **-42.6%** |     **-13.3%** |
| **每操作增量新增文本上传** *（增量同步口径）*   |        35.6 KB |         **16.5 KB** |  **-53.7%** |             **-61.6%** |     **-51.3%** |
| **每操作全量历史文本上传** *（无状态重传估算）* |       342.2 KB |        **276.2 KB** |  **-19.3%** |             **-21.9%** |     **-58.9%** |

**`v0.2.x` 生产实测亮点：**

- **连续 134 次 MCP 调用 `0` 次溢盘**：全工具死守 `≤8.8 KB` UTF-8
  内联硬上限，彻底消除输出落盘 `output.txt` 带来的二次读取损耗。
- **有效吞吐 `+75%`（`35.1 → 61.5 tok/s`），`>60s` 严重卡顿从 `31.2%` 降至
  `7.4%`**：在同一场跨版本长会话前后对照（99 轮 vs. 374
  轮）中，启用多模态隔离规则后主编码会话加载截图数降至 `0`，避开 `>180k`
  上下文多模态 TTFT 悬崖。
- **`0` 次懒加载 Schema 盲读**：在 [`rules/AGENTS.md`](rules/AGENTS.md) 内联紧凑
  Schema，跳过额外读取 `mcp/agy-fast_fast/*.json` 的轮次。

<details>
<summary>统计口径、多权重敏感性校验与固定 Prompt 开销说明</summary>

- **逻辑操作归一化**：1 次含 5 个查询的 `batch_search` 计 5 个操作，1 次含 6 处
  hunk + `verify` 的 `apply_edits` 计 7 个操作，内置
  `read_file`/`edit_file`/`run_command` 计 1
  个操作，确保按“同等实际工作量”公平对比。
- **多权重敏感性校验**：标准权重（未缓存输入 `1.0` : 缓存读 `0.1` : 输出
  `5.0`）下主会话省 **31.5%**（`≥150k` 长上下文省
  **36.5%**）；换用保守缓存折扣（`1 : 0.25 : 4` →
  **-25.8%**）或高输出权重（`1 : 0.1 : 8` → **-29.4%**）结论一致。
- **固定 Prompt 开销**：`rules/AGENTS.md` + `SessionStart` 快照每会话合计仅增加
  **~1.7k tokens**（第 2 轮起命中缓存，每轮约 `170` eq tokens）；只要省掉
  **1 次多余轮次**（`~44k` eq tokens）或 1 次大文件盲读即可回本 **20 倍以上**。

</details>

### 按 AI Agent 划分的 A/B/C 模拟 MCP 工作流基准（`bun run bench:abc`）

在完全相同的 **26 个编码操作**（12 次搜索、3 次大纲、3 份切片、3 文件 6
处编辑、2 条检查）上实测对比
**A（基线单操作）**、**B（原版 `agy-fast` Node `v26.13.1`）** 与
**C（`batch-fast` Bun `1.4.6` `--aot --trim`）**，并生成脱敏 `transcript.jsonl`
由 `bun dist/benchmark.mjs analyze` 评分（详情见
[docs/BENCHMARK.md](docs/BENCHMARK.md)）：

| AI Agent                        | 方案                               | 工具调用次数 |       单操作工具返回 | 冷启动钩子 + 工作流耗时 | 总 CPU (`user+sys`) |             峰值 RSS |
|:--------------------------------|:-----------------------------------|-------------:|---------------------:|------------------------:|--------------------:|---------------------:|
| **Google Antigravity**          | A: 基线（单操作）                  |           26 |              4.02 KB |       106 ms *(无钩子)* |                   — |                    — |
| **Google Antigravity**          | B: `agy-fast`（原版, Node 26）     |            6 |     1.14 KB (-71.6%) |                  160 ms |              370 ms |              71.1 MB |
| **Google Antigravity**          | C: **`batch-fast` (Bun AoT+trim)** |        **6** | **1.14 KB (-71.6%)** | **50 ms** (**快 3.2x**) | **140 ms (-62.2%)** | **42.3 MB (-40.5%)** |
| **Claude Code / Desktop**       | C: **`batch-fast` (Bun AoT+trim)** |        **6** | **1.14 KB (-71.6%)** |               **50 ms** |          **140 ms** |          **42.8 MB** |
| **Codex CLI / ChatGPT Desktop** | C: **`batch-fast` (Bun AoT+trim)** |        **6** | **1.14 KB (-71.6%)** |               **50 ms** |          **160 ms** |          **42.3 MB** |
| **Pi (`pi.dev`)**               | C: **`batch-fast` (Bun AoT+trim)** |        **6** | **1.14 KB (-71.6%)** |               **50 ms** |          **150 ms** |          **42.3 MB** |
| **OpenCode (V2)**               | C: **`batch-fast` (Bun AoT+trim)** |        **6** | **1.14 KB (-71.6%)** |               **50 ms** |          **150 ms** |          **42.2 MB** |

### 运行时与单文件二进制基准（Bun Canary `--aot --trim`）

使用 Bun `1.4.6`
Canary（`--compile --aot --minify --trim`）编译为零依赖单文件二进制（`41.32 MB`，已裁剪
`15.5 MB`），结合 Bun 原生 `spawn`/`which`/`file` 与单次 `rg` 优化，对比 Node
`v26.13.1` 原版 `agy-fast`（完整口径、资源指标与复现步骤见
[docs/BENCHMARK.md](docs/BENCHMARK.md)）：

| 实测项                                                    | 原版 `agy-fast` (Node `v26.13.1`) | `batch-fast` (Bun `1.4.6` `--aot --trim`) | 变化                     |
|:----------------------------------------------------------|----------------------------------:|------------------------------------------:|:-------------------------|
| **MCP 冷启动** (`initialize` + `tools/list`)              |                           69.1 ms |                               **12.3 ms** | **快 5.6x**              |
| **`session-start` 钩子冷启动**                            |                           87.1 ms |                               **20.1 ms** | **快 4.3x**              |
| **`batch_search`: `text` / `regex`**                      |                    16.0 / 16.3 ms |                          **7.7 / 7.9 ms** | **快 2.1x**              |
| **`batch_search`: `symbol` / `refs`**                     |                    15.5 / 14.7 ms |                          **6.6 / 6.8 ms** | **快 2.2x–2.3x**         |
| **`batch_search`: 单文件 `text`**                         |                            4.3 ms |                                **0.2 ms** | **快 21.7x**             |
| **`batch_search`: 混合 4 查询** (`text+regex+symbol+git`) |                           37.8 ms |                               **13.3 ms** | **快 2.8x**              |
| **`read_slices` / `quick_outline`**                       |                      1.0 / 7.8 ms |                          **0.4 / 3.8 ms** | **快 2.1x–2.5x**         |
| **空闲 / 负载峰值 RSS** (20x `mixed 4-query`)             |                   47.9 / 111.5 MB |                        **28.8 / 69.8 MB** | **-39.9% / -37.4%**      |
| **空闲 / 负载峰值内存占用** (20x `mixed 4-query`)         |                    18.8 / 83.5 MB |                        **14.8 / 52.9 MB** | **-21.3% / -36.6%**      |
| **总 CPU 时间** (20x `mixed 4-query`)                     |                          1,520 ms |                                **680 ms** | **-55.3% CPU**           |
| **11 场会话工作流重放** (151 次批量调用：耗时 / CPU)      |                  1,000 / 3,860 ms |                        **450 / 2,940 ms** | **快 2.2x** (-23.8% CPU) |
| **11 场会话工作流重放峰值 RSS** (151 次批量调用)          |                          144.6 MB |                               **78.0 MB** | **-46.1%**               |

### 本地离线验证你自己的日志（零数据上传）

```bash
# 统计本机全部 Antigravity 历史轨迹的基线指标
bun dist/benchmark.mjs analyze --local

# 仅分析最近修改的 10 个本地会话
bun dist/benchmark.mjs analyze --local --recent 10

# 按插件安装时间切分（兼容旧对话续聊），
# 对比“已用 vs 未用 batch-fast”
bun dist/benchmark.mjs analyze --local \
  --since 2026-11-19T12:51:00+08:00 --split-usage

# 对比同一任务启用插件前后的指标变化
bun dist/benchmark.mjs compare \
  --before ./before/transcript.jsonl \
  --after ./after/transcript.jsonl
```

## 5 个核心 MCP 工具

| 任务场景                                                         | 推荐工具                                       | 核心原因                                                        |
|:-----------------------------------------------------------------|:-----------------------------------------------|:----------------------------------------------------------------|
| 执行 ≥2 条文本、正则、Glob、模糊路径或只读 Git 查询              | **`batch_search`**                             | 1 次调用并发跑最多 20 条查询（本地 `<70 ms`）                   |
| 摸清未知大文件结构（单文件 `>800` 行，或 `≥3` 个 `>300` 行文件） | **`quick_outline`** *（或 **`read_slices`**）* | 扁平 `paths` 参数一次提取最多 40 个文件符号大纲，避免盲读整文件 |
| 读取 `1–2` 个文件（`<=800` 行）或已知行号区间                    | 内置 `read_file`                               | 本地白名单直放（`~7 ms`、单次 `46 KB / 800 行`、零安全校验）    |
| 同轮多处/跨文件编辑，或“编辑 + 校验”                             | **`apply_edits`**                              | 原子或 `bestEffort` 落盘 + 可选内联 `verify`                    |
| 执行 ≥2 条独立构建、检查、测试或诊断命令                         | **`run_checks`**                               | 受控并发执行，头尾折叠提取核心报错与测试汇总                    |

> [!NOTE]
> **Antigravity 急加载：** Antigravity 是一等插件目标——`batch-fast` 为其提供
> `hooks.json` 钩子、`rules/AGENTS.md`
> 规则、安装脚本与零延迟自动更新器。急加载模式下，宿主会为每次
> `mcp_agy-fast_fast_*` 调用注入必填参数 `toolSummary`（详见
> [`rules/AGENTS.md` Rule 1](rules/AGENTS.md)）；该注入是 Antigravity
> 急加载行为——懒加载 `call_mcp_tool` 调用与独立 MCP
> 宿主不受影响。请附带该参数（一段简短的调用目的说明），否则首轮调用会直接报
> `missing property 'toolSummary'`。
>
> **标准 MCP 宿主（Codex、Claude Code 等）：** 通过 `npx -y batch-fast mcp`（或
> `node <插件目录>/scripts/install.mjs mcp`）自助挂载同一服务，并通过
> `npx -y batch-fast mcp-config --rules`
> 输出宿主无关的路由规则（或参见「快速开始」中的独立 MCP 小节）——无需手动接线
> `dist/mcp-server.mjs`——并可选传 `--tools`（工具子集）与/或
> `--schema-compat=minimal`（适配严格 JSON Schema
> 子集宿主；运行时校验不受影响）。

### 1. `batch_search` — 并发代码检索、模糊路径与只读 Git 查询

- **单次最多 20 条混合查询**：支持 `text`、`regex`、`glob`、`fuzzy` 与只读
  `git`（`status`、`diff`、`log`、`show`、`branch`、`rev-parse`、`ls-files`、`blame`、`shortlog`、`describe`、`tag --list`、`remote -v`），并支持按条传入
  `path` 跨目录/跨仓库查询。
- **精细控制**：支持 `fileType`（如 `typescript`、`python`、`gdscript`）与
  `glob` 过滤、`outputMode`（`content` | `files_with_matches` |
  `count`）、跨行匹配 `multiline: true`（此时 `count`
  统计逐文件匹配次数）、`type: "fuzzy"` 忽略大小写模糊路径查找以及 `glob` 的
  `sortBy: "mtime"` 最新修改优先排序。
- **高容错与内联防溢盘**：优先调用 `rg`（缺失自动回退 Node.js），对常见 `glob`
  误传（正则 `|` 与裸关键词）自动容错恢复，默认死守 `≤8.8 KB` UTF-8 内联上限。

### 2. `apply_edits` — 原子多处/跨文件编辑 + 内联校验

- **单次最多 50 个文件**：默认全内存预校验后原子写入（任意失配或重叠均不改动磁盘）；大批量可传
  `bestEffort: true`
  按文件原子提交成功项，并对失败项自动返回最相近代码行与行号漂移提示，便于精准重试。
- **无损保留文件属性**：保留 CRLF/混合换行符、UTF-8 BOM、文件权限与软链接；支持
  `startLine`/`endLine`（全局唯一匹配且偏移 `≤50`
  行时自动纠偏）、`replaceAll`、`create`/`overwrite`、`dryRun` 与可选 `+-2`
  行紧凑差异输出 `diff: true`。
- **可选内联 `verify`**：落盘后直接执行构建/类型检查/测试命令，自动过滤
  Pino/Bunyan info JSON 与 Maven 尾注噪声，保留核心报错根因。

### 3. `quick_outline` — 极简多语言符号大纲提取

- **扁平参数，单次最多 40 个文件** *（推荐 10–20 个/批）*：仅需传入扁平
  `paths: string[]` 即可提取起止行号，覆盖 **TypeScript / JavaScript**
  *（含 Fastify/Express 路由与测试块）*、**HTML / Vue / Svelte**、**CSS / SCSS / Less**、**Python**、**Godot GDScript（`.gd`）**、**Go**、**Rust**、**Java / Kotlin / C# / Swift / C / C++**、**Shell**、**Markdown**
  与 **JSON / YAML**，配合并行内置 `read_file` 极简顺手。

### 4. `read_slices` — 符号大纲 + 精确行段切片

- **大纲与小切片合一**：支持同等 15
  种格式符号大纲（支持单文件广度优先水填充分配），并可在同一次请求中顺带读取少量小行段（总输出死守
  `≤8.8 KB` UTF-8 上限）；大段正文读取自动引导至并行内置 `read_file`。

### 5. `run_checks` — 并发构建、规范检查、测试与诊断执行器

- **单次最多 12 条命令**：在受控并发池（`concurrency: 1..8`）中并行执行独立非交互命令，支持单条超时强杀（`1..150 s`，单次调用共享
  `150 s` 预算以适配 Antigravity `180 s` MCP 上限）、ANSI 转义符清理，并在
  Windows 下自动透明解包针对白名单 CLI（`git`/`npm`/`node`/`rg`/`pytest`/`cargo`
  等）的冗余 `powershell -Command "..."` 包装，免去 PowerShell
  冷启动开销（PowerShell cmdlet、别名与管道完全原样保留）。
- **头尾折叠（Head-Tail）双输出模式**：默认 `compact` 模式将通过项折叠为 1
  行摘要、超长失败日志采用**头尾折叠**（同时保留首条根因报错与末尾测试汇总/堆栈尾部）；`full`
  模式在 `≤8.8 KB` 预算内保留标准输出，超限时同样采用头尾折叠。

<details>
<summary>批量 MCP 调用示例（JSON 参数）</summary>

**`batch_search` — 单次并发执行 3 类异构查询：**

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

**`apply_edits` — 跨文件编辑 + 内联类型检查一步完成：**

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

## 日常维护与更新

### 常用维护命令

| 操作                                                                                                                        | 命令                                                                                                                           |
|:----------------------------------------------------------------------------------------------------------------------------|:-------------------------------------------------------------------------------------------------------------------------------|
| **健康检查** *（Node 版本、`rg`、MCP 实时握手、`SessionStart` 延迟、严格清单校验、只读本地存储盘点）*                       | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor`                                                            |
| **仅检查更新** *（不修改文件）*                                                                                             | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs update --check`                                                    |
| **立即更新并自检** *（先暂存冒烟校验再替换）*                                                                               | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs update`                                                            |
| **交互式更新 / 跳过指定版本** *（`[y]es/[n]o/[s]kip`，传 `none` 清除）*                                                     | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs update --prompt` *（或 `update --skip-version <ver\|none>`）*      |
| **配置自动更新策略** *（`auto` \| `notify` \| `off`）*                                                                      | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs config --auto-update notify --interval 24`                         |
| **切换 MCP 加载模式 / 编辑参数格式** *（`--tool-loading eager\|lazy`、`--edits-format auto\|array\|string`，自动更新保留）* | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs config --tool-loading lazy` *（或 `config --edits-format array`）* |
| **CLI 直调模式** *（供 Swarm Worker 及无 MCP 环境通过 `run_command` 调用）*                                                 | `node ~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs --cli <search\|outline\|slice\|edit\|check>`                       |
| **独立 MCP Stdio 服务** *（供标准 MCP 客户端挂载；透传 `--tools`、`--schema-compat=minimal`、`--cli`）*                     | `npx -y batch-fast mcp` *（或 `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs mcp`）*                              |
| **生成 MCP 配置 / 通用规则** *（`--host mcp-only\|json\|generic\|antigravity`、`--tools`、`--rules`）*                      | `npx -y batch-fast mcp-config --rules` *（或 `node .../scripts/install.mjs mcp-config`）*                                      |
| **一键干净卸载**                                                                                                            | `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs uninstall`                                                         |

> 在本地克隆目录中，也可直接使用 `./install.sh <子命令>`（macOS/Linux）或
> `.\install.ps1 <子命令>`（Windows）执行相同的插件管理子命令（`doctor`、`update`、`config`、`uninstall`）。

### 零启动延迟的后台自动更新

- **0 ms 启动阻塞**：每 **4 小时**在 `SessionStart`
  吐出快照*之后*，异步拉起完全分离的后台更新进程（`dist/updater.mjs`）。
- **先验证、再原子替换**：优先通过 `git ls-remote --tags`（无 `git` 时回退
  GitHub Releases API）检测新版本，克隆至隔离暂存目录并完成
  **MCP 实时冒烟校验**后，再按文件原子替换；损坏版本会被自动拦截，且用户自定义的
  `rules/AGENTS.local.md`（需带 `---\ntrigger: always_on\n---` YAML frontmatter
  以便 Antigravity 加载，已加入
  `.gitignore`）在自动更新与手动重装时均会被完整保留。
- **安全保护**：常规复制安装与干净的直接 `git clone` 安装会自动更新；`--link`
  开发软链接与有未提交改动的仓库**绝不覆盖**（仅提示有新版本）。更新完成后将在下一次新会话开头展示一次性提示。

<details>
<summary>环境变量覆盖与更新生效说明</summary>

| 环境变量                           | 可选值 / 默认值                                                     | 说明                                                                                                                                                                                                                                                   |
|:-----------------------------------|:--------------------------------------------------------------------|:-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `BATCH_FAST_AUTO_UPDATE`           | `auto` *（默认）* \| `notify` \| `off`                              | 覆盖已保存的自动更新模式                                                                                                                                                                                                                               |
| `BATCH_FAST_UPDATE_INTERVAL_HOURS` | `4` *（默认；`0.01..720`；CLI `--interval` 为 `1..720`）*           | 后台检查间隔（小时）                                                                                                                                                                                                                                   |
| `BATCH_FAST_UPDATE_CHANNEL`        | `release` *（默认）* \| `main`                                      | 跟踪稳定发版标签或 `main` 分支                                                                                                                                                                                                                         |
| `BATCH_FAST_REPO`                  | Git 仓库地址                                                        | 自定义镜像或 Fork 仓库地址                                                                                                                                                                                                                             |
| `BATCH_FAST_TOOL_LOADING`          | `eager` *（默认）* \| `lazy`                                        | 覆盖安装/更新时写入 `mcp_config.json` 的 MCP 工具加载模式（亦支持 `config --tool-loading`）                                                                                                                                                            |
| `BATCH_FAST_CACHE_DIR`             | 目录路径 *（默认 `~/.gemini/cache/agy-fast`）*                      | 覆盖本地缓存目录（存放 `config.json`、更新状态、锁文件与超限 `spills/` 溢写文件）                                                                                                                                                                      |
| `BATCH_FAST_SPILL`                 | `1` *（默认）* \| `0` \| `off`                                      | 开启/关闭超限结果自动溢写到 `<cache>/spills/`（针对截断的 `run_checks` / `apply_edits(verify)` / `batch_search` 保存完整输出；单文件上限 2 MiB、最多保留 20 份 FIFO 轮转）                                                                             |
| `BATCH_FAST_EDITS_FORMAT`          | `auto` *（默认）* \| `array` \| `string`                            | 控制 `apply_edits.edits` 参数格式策略（`auto` 在支持 `"eager": true` 的 CLI ≥1.5.8、桌面端 2.0、IDE 与第三方客户端统一走省 token 的强类型原生数组，在旧版懒加载 CLI 1.5.0–1.5.7 自动切换为 JSON 数组字符串以防 `[]` 丢参；服务端始终同时兼容两种格式） |
| `BATCH_FAST_HOST`                  | 如 `cli@1.5.14`、`ide@2.7.0`、`desktop@2.34.0`                      | 手动覆盖自动探测到的 Antigravity 宿主端类型与版本                                                                                                                                                                                                      |
| `BATCH_FAST_TOOLS`                 | 逗号分隔工具名 *（默认全部 5 个）*                                  | 仅暴露指定的 MCP 工具子集（亦支持 `--tools <列表>`）                                                                                                                                                                                                   |
| `BATCH_FAST_SCHEMA_COMPAT`         | `standard` *（默认）* \| `minimal`                                  | 从 `tools/list` 剥离数值/数组范围约束关键字（`minimum`/`maximum`/`minItems`/`maxItems`），适配严格 JSON Schema 子集宿主（亦支持 `--schema-compat=minimal`，运行时校验不受影响）                                                                        |
| `BATCH_FAST_WORKSPACE_BOUNDARY`    | `auto` \| `strict` \| `off` *（默认 `off`；设置根目录后为 `auto`）* | 对工具路径强制执行工作区边界校验（亦支持 `--workspace-boundary`）                                                                                                                                                                                      |
| `BATCH_FAST_ALLOWED_ROOTS`         | 分隔符分隔的绝对路径                                                | 边界校验的可信工作区根目录（亦支持 `--allowed-roots`）                                                                                                                                                                                                 |
| `BATCH_FAST_DISABLE_VERIFY`        | `1` \| `true` \| `0` \| `false` *（默认关闭）*                      | 移除 `apply_edits.verify` 的 Shell 执行能力（亦支持 `--disable-verify`）                                                                                                                                                                               |
| `EXPERIMENTAL_BATCH_TUNING`        | `1` \| `true` \| `yes` \| `on` *（默认未设置）*                     | **可选启用：** 暴露 `apply_edits.patternEdits`（带 `expectedMatches` 守卫与内联 `verify` 的原子 glob/正则多文件编辑），将重构从 2 轮合并为 1 轮；默认行为保持 100% 不变                                                                                |

> 旧版 `AGY_FAST_*` 变量名仍作为向后兼容别名受支持；两者同时设置时
> `BATCH_FAST_*` 优先。

**更新生效提示：** 新版 `rules/AGENTS.md` 与 `dist/session-start.mjs`
在下一次开启新会话时自动生效；Antigravity Desktop 2.0 / IDE 若需立即刷新常驻 MCP
服务，重载窗口或重启一次即可。

</details>

## 合规与安全

- **严格遵守官方接口**：仅使用 Antigravity
  官方文档定义的插件扩展机制（`plugin.json`、`mcp_config.json`、`hooks.json`、`rules/AGENTS.md`）。
- **完全无侵入**：绝不影响 Antigravity
  本身的表现与原生行为，**Diff 差异对比窗口**、**文件修改列表**、检查点与内置工具均保持原样工作。
- **不篡改安全与程序文件**：不修改客户端程序文件，不绕过、不禁用任何内置安全评估机制或认证流程。
- **零每步阻塞钩子**：不注册
  `PreToolUse`、`PostToolUse`、`PreInvocation`、`PostInvocation` 或 `Stop`
  钩子。
- **失败放行启动钩子**：`SessionStart` 遇到不可读目录或异常输入时返回 `{}`
  并正常退出，绝不阻断会话启动。
- **本地优先且源码透明**：全部 MCP
  工具与基准测试均在本地离线执行，零代码或日志上传；预构建 `dist/*.mjs`
  产物不混淆，每一行执行代码均可直接审计。

## 常见问题

### 安装 `batch-fast` 会影响 Antigravity 的原生界面、Diff 窗口或文件修改列表吗？

不会。`batch-fast` 完全运行在官方本地 Stdio MCP 与 `SessionStart`
插件接口之上，不修改客户端程序，也不会干扰 Antigravity 原生的 Diff
差异对比窗口、文件修改列表、检查点、内置工具或安全校验。

### 除了提速，`batch-fast` 还能省 Token 额度和上传流量吗？

可以。在连续 10 天脱敏真实编码日志实测中，单次 MCP 调用平均打包约 4.9
个操作，使每 10 次操作的模型轮次降低 **33.7%**、综合折算 Token 额度降低
**31.5%**（`≥150k` 长上下文省 **36.5%**，子代理省
**54.0%**）、工具回传上传字节降低 **39.7%**，且 `>60s` 卡顿轮次从
**31.2% 降至 7.4%**。

### `batch-fast` 会替代 Antigravity 内置的 `read_file` 或 `edit_file` 吗？

不会，两者是互补的混合协作模式。Antigravity 内置 `read_file`
属于本地白名单放行（`~7 ms`、单次
`46 KB / 800 行`、零远端/安全校验），因此单文件 `<=800`
行与已知行段仍直接并行使用内置
`read_file`；而批量搜索、超大/多文件大纲提取、跨文件/多处原子编辑（含
`verify`）以及并发检查则交由 `batch-fast` 合并执行。

### `batch-fast` 会触发自定义 Agent 4x 扣额或增加后台安全复审开销吗？为什么极小任务没调用 MCP 工具？

- **不触发 4x 自定义 Agent 扣额**：`batch-fast`
  **不含任何自定义 Agent**（`agents 0`），仅提供 5 个 MCP 工具、零审查的
  `SessionStart` 钩子与路由规则。
- **把串行安全审查压成 `1/N`**：在 Antigravity `v2.35+` / `v2.36+`
  后台安全监控下，内置 `read_file` 属白名单放行（0 次审查），而 MCP 工具、原生
  `edit_file` / `write_file` 与 shell 命令每次都会串行触发 `sir_flash_lite`
  复核（约 `1.1–1.5 s`）。`batch-fast` 将 N 次编辑/检查合并为 1 次 `apply_edits`
  或 `run_checks`，同步把延迟、串行安全审查次数及误升 Stage 3 的概率降为 `1/N`。
- **小任务 vs 多文件任务**：在仅 1–2 个文件、5–6
  次工具调用的极小任务里，规则会主动保留在免审 `read_file`
  与原生单条工具上，主要靠 `SessionStart`
  快照与并行读取提速；多文件、多查询或跨处修改会话才会自动激活 MCP 批处理。

### 前端 / UI 开发者须知：`batch-fast` 会禁止主代理直接看截图或设计稿吗？

不会——Rule 3 采用的是**按上下文长度与场景分级**策略，而不是一刀切禁图：

- **中短会话（`<150k` tokens）与像素级 UI / 设计稿还原**：允许主代理**直接看 1–2 张界面截图或设计稿**，保证对齐、留白、色彩层次与视觉细节不因文字转述失真。完成视觉调整、准备转入长链路多文件编码前，建议顺手执行一次
  `/compact`（或新开会话）把历史图片剥离出上下文。
- **长会话（`>150k` tokens）与批量截图 / 多页 QA / 单据 OCR**：在超过 `150k`
  tokens 的长会话里直接塞入 `.png`/`.jpg`/`.webp` 会触发缓存失效与
  **3–7× TTFT 悬崖（`40–97 秒/轮`）**，因此这类场景会自动委派子代理只回传结构化**纯文本结论**（选择器、数值、具体待修项）。
- **视觉密集型项目的个人覆写**：如果你的前端工作流希望主代理始终无限制直接看图，只需在
  `<插件目录>/rules/AGENTS.local.md` 中添加个人覆盖规则（已加入
  `.gitignore`，自动更新与重装时永久保留）：

```markdown
---
trigger: always_on
---
Override Rule 3: Always allow direct image reads in the main session for
UI/design review.
```

### 支持哪些 Antigravity 客户端与操作系统？

同时支持 **Antigravity CLI（`agy`）**、**Antigravity Desktop 2.0** 与
**Antigravity IDE**，兼容 **macOS、Linux 与 Windows**。仅需 **Bun >= 1.2**
且零运行期依赖（可选安装 `ripgrep`/`rg`，缺失时自动回退进程内检索）。

### `batch-fast` 会向外部上传代码或会话日志吗？

不会。全部 5 个 MCP 工具、`SessionStart` 快照以及离线基准测试均 100%
在本机运行。唯一的可选外网动作是每 4 小时检查一次 GitHub 公开 Release
标签以支持自动更新，可随时通过 `config --auto-update off` 或
`BATCH_FAST_AUTO_UPDATE=off` 完全关闭。

### 如何验证本机加速效果或彻底卸载？

运行 `node dist/benchmark.mjs analyze --local --split-usage`
即可纯离线统计本机日志的前后对比。随时可执行
`node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs uninstall`
一键干净卸载。

### 为什么长思考或大代码轮次（`>60s–120s`）在代理环境下容易报 `unexpected EOF` / `broken pipe` / `stream interrupted`？

深度思考或跨文件编码轮次会让单条 SSE 连接持续 1–5
分钟；代理软件的自动测速切节点（`url-test` / `fallback`）、UDP/QUIC
静默丢包或过短的空闲读超时，都会在流式传输中途掐断连接（可通过 `benchmark.mjs`
的 `Network/SSE disconnect errors`
指标直接定位）。为守住隐私与零侵入边界，`batch-fast`
**不会**读取或改写第三方代理配置；推荐在你的代理客户端把以下 Antigravity API
域名固定分流到**手动选定的稳定 TCP 节点**并开启 TCP KeepAlive：

<details>
<summary>可直接复制的代理分流模板（Clash / Mihomo 合并覆写、Surge、sing-box）</summary>

**Clash / Mihomo（Clash Verge Rev / Mihomo Party 等 GUI 的 YAML
合并覆写请务必使用 `prepend-rules:`，切勿写顶层 `rules:`
以免覆盖订阅原有全部规则；若直接编辑独立 `mihomo` 核心主配置
`config.yaml`，请将这 4 条放到顶层 `rules:` 最上方，原生核心会静默忽略
`prepend-rules:`；请把 `Static-TCP-Node` 替换为你的手动稳定 TCP
节点或策略组名）：**

```yaml
keep-alive-idle: 15
keep-alive-interval: 15
prepend-rules:
  - DOMAIN,daily-cloudcode-pa.googleapis.com,Static-TCP-Node
  - DOMAIN,cloudcode-pa.googleapis.com,Static-TCP-Node
  - DOMAIN,oauth2.googleapis.com,Static-TCP-Node
  - DOMAIN,aicode.googleapis.com,Static-TCP-Node
```

**Surge（放在 `[Rule]` 靠前位置，高于通用 Google / `FINAL` 规则）：**

```ini
DOMAIN,daily-cloudcode-pa.googleapis.com,Static-TCP-Node
DOMAIN,cloudcode-pa.googleapis.com,Static-TCP-Node
DOMAIN,oauth2.googleapis.com,Static-TCP-Node
DOMAIN,aicode.googleapis.com,Static-TCP-Node
```

**sing-box（加入 `route.rules` 靠前位置，高于通用 Google / `final` 规则）：**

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

> 提示：自建节点或反代请将 `read_timeout` / `idle_timeout` 调至
> `≥ 300s–600s`，并配置稳定上游 DNS（DoH/DoT），避免 OAuth 刷新超时连带断流。

</details>

## 本地开发与测试

```bash
bun install
bun run typecheck   # TypeScript 严格类型检查
bun run build       # 使用 Bun.build 打包 src/*.ts -> dist/*.mjs
bun run build:bin   # 编译独立单文件二进制 -> bin-dist/
bun run test        # 单元、MCP 协议、Hook、基准与安装器测试
# 11 场景端到端压测与性能基准
# （--real-repo=<path> 启用第 12 实仓场景）
bun run bench:stress
bun run validate    # 运行 `agy plugin validate --strict .`
```

## Star History

<a href="https://www.star-history.com/#dalisoft/batch-fast&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date" />
  </picture>
</a>

## 开源协议

[MIT](LICENSE)

## 致谢与原项目

`batch-fast` 是 [**`INK-Q/agy-fast`**](https://github.com/INK-Q/agy-fast)
的多宿主分支，原项目由 [**`inkwhite`**](https://github.com/INK-Q) 创建。

感谢上游贡献者以及以下社区分支的功能灵感与实现：

- [**`INK-Q/agy-fast`**](https://github.com/INK-Q/agy-fast) — 原项目架构、MCP
  服务器、`SessionStart` 快照钩子与基准测试
- [**`kokoroX`**](https://github.com/kokoroX/agy-fast) — 溢盘可追溯性与分层
  `[header L1-LN]` 文件大纲
- [**`iazrael`**](https://github.com/iazrael/agy-fast) —
  可操作的批量编辑诊断与行号漂移自愈
- [**`haukist`**](https://github.com/haukist/agy-fast) —
  工作区边界校验（`--workspace-boundary`、`--allowed-roots`）与
  `--disable-verify`
- [**`NyeowsZ`**](https://github.com/NyeowsZ/agy-fast) —
  符号搜索（`symbol`/`def`/`refs`）、`*.tsbuildinfo` 排除、原子
  `delete`/`moveTo` 与锚点范围编辑
