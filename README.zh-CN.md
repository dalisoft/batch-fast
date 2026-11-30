<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-light.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-dark.svg" />
  <img src="assets/logo.svg" alt="batch-fast logo" width="80" />
</picture>

# batch-fast

**[agy-fast](https://github.com/INK-Q/agy-fast) 的分支，适用于多种 AI Agent：通过 MCP 为 Antigravity、Claude Code、Claude Desktop、Codex、OpenCode 与 Pi 提供批量搜索、编辑与检查。**

[![版本](https://img.shields.io/github/v/tag/dalisoft/batch-fast?label=version&sort=semver&style=flat-square&color=38BDF8&labelColor=0F172A)](CHANGELOG.md)
[![GitHub Stars](https://img.shields.io/github/stars/dalisoft/batch-fast?style=flat-square&color=FACC15&labelColor=0F172A)](https://github.com/dalisoft/batch-fast/stargazers)
[![Bun >= 1.4](https://img.shields.io/badge/bun-%3E%3D1.4-22C55E?style=flat-square&logo=bun&logoColor=white&labelColor=0F172A)](#快速开始)
[![零运行期依赖](https://img.shields.io/badge/runtime%20deps-0-38BDF8?style=flat-square&labelColor=0F172A)](#工作原理)
[![支持平台](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-64748B?style=flat-square&labelColor=0F172A)](#快速开始)
[![MIT 协议](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square&labelColor=0F172A)](LICENSE)

[English](README.md) · 简体中文 · [繁體中文](README.zh-TW.md) · [快速开始](#快速开始) · [实测数据](#实测数据) · [MCP 工具](#5-个核心-mcp-工具) · [性能分析报告](docs/ANALYSIS_REPORT.zh-CN.md) · [更新日志](CHANGELOG.md)

</div>

<br />

**`batch-fast`** 是一款面向**多种 AI Agent**（Google Antigravity、Claude Code、Claude Desktop、Codex CLI / ChatGPT 桌面版、OpenCode V2 与 Pi）的零依赖、合规本地 [MCP](https://modelcontextprotocol.io/) 加速插件。它通过将高频代码搜索、多语言符号大纲提取、跨文件原子编辑与并发构建/测试合并为单次本地调用，并在会话启动时一次性注入 `<50 ms` 的工作区快照，显著降低任务耗时、Token 折算额度与上传流量——同时**完全无侵入**，不影响 Agent 原生界面、Diff 差异对比窗口、文件修改列表、检查点或安全校验。下方数据均在 Antigravity 会话中实测。

| 每 10 操作模型轮次 | 综合折算 Token 额度 | 工具返回上传字节 | 溢盘与原生 UI 影响 |
| :---: | :---: | :---: | :---: |
| **-33.7%**<br><sub>`≥150k` 长上下文 `-38.2%` · 子代理 `-58.8%`</sub> | **-31.5%**<br><sub>`≥150k` 长上下文 `-36.5%` · 子代理 `-54.0%`</sub> | **-39.7%**<br><sub>未命中缓存新增输入 `-53.7%`</sub> | **0**<br><sub>`≤8.8 KB` 硬上限 · 原生 Diff 与 UI 零影响</sub> |

<p align="center">
  <img src="assets/demo-three-way-zh-cn.svg" alt="同一多文件任务的三种配置：Antigravity 内置工具需要 6 轮、48.2s；agy-fast 0.3.3 与 batch-fast 都只需 2 轮、14.1s，batch-fast 的服务启动 23 ms（agy-fast 64 ms）、峰值内存 59 MB（162 MB），并可在 5 个智能体中运行" width="100%" />
</p>

## 快速开始

**环境要求：`PATH` 中有 [Bun](https://bun.com) >= 1.4.0**（已在 1.4.5 上测试；无需执行 `bun install`，仓库已附带未混淆的零依赖单文件 ESM 产物 `dist/*.mjs`）。可选安装 [`ripgrep` (`rg`)](https://github.com/BurntSushi/ripgrep) 进一步加速代码搜索（未安装时自动回退至内置的纯 JavaScript 并发遍历）。唯一的例外是 Claude Desktop 扩展包（`.mcpb`）：它由 Claude Desktop 内置的 Node.js 运行，无需安装 Bun。

### 支持的 AI Agent

| Agent | 安装方式 |
| :--- | :--- |
| **Google Antigravity**（CLI `agy`、Desktop 2.0、IDE） | 见下方[一行命令安装](#antigravity一行命令安装) |
| **Claude Code**（CLI、IDE、桌面版 *Code* 标签页） | `claude plugin marketplace add dalisoft/batch-fast`，然后 `claude plugin install batch-fast@batch-fast` |
| **Claude Desktop**（Cowork、Chat） | `bunx @anthropic-ai/mcpb pack . batch-fast.mcpb`，或 `bunx github:dalisoft/batch-fast mcp-config --host claude-desktop` |
| **Codex CLI / ChatGPT 桌面版** | `codex plugin marketplace add dalisoft/batch-fast`，然后 `codex plugin add batch-fast@batch-fast`，或 `bunx github:dalisoft/batch-fast mcp-config --host codex` |
| **OpenCode V2** | 克隆仓库后在 `opencode.json` 中配置 `"plugins": ["/path/to/batch-fast"]`，或 `bunx github:dalisoft/batch-fast mcp-config --host opencode` |
| **Pi** | `pi install git:github.com/dalisoft/batch-fast`，或 `bunx github:dalisoft/batch-fast mcp-config --host pi` |
| 其他 MCP 宿主 | `bunx github:dalisoft/batch-fast mcp`（见「更多安装方式」） |

每个 Agent 都会获得针对其原生工具编写的路由指引（单次小操作仍使用 Agent 自带的读取/编辑/Shell 工具），并在支持钩子的宿主中注入工作区快照。详情与纯 MCP 方案见 **[docs/HOSTS.zh-CN.md](docs/HOSTS.zh-CN.md)**。

### Antigravity：一行命令安装

自动安装运行文件到 `~/.gemini/config/plugins/batch-fast`，若本机存在 `agy` CLI 则自动执行严格校验与启用，并完成 MCP 与 `SessionStart` 实时自检：

**macOS / Linux：**

```bash
curl -fsSL https://raw.githubusercontent.com/dalisoft/batch-fast/main/install.sh | sh
```

**Windows（PowerShell）：**

```powershell
irm https://raw.githubusercontent.com/dalisoft/batch-fast/main/install.ps1 | iex
```

**全平台通用（通过 `bunx` 直接从 GitHub 运行）：**

```bash
bunx github:dalisoft/batch-fast install
```

> [!TIP]
> **Desktop 2.0 / IDE 启用提示：** 打开 Antigravity 侧边栏的 **Customizations → Installed**，确认 `batch-fast` 已处于开启状态，然后开启一个**新会话**即可激活启动快照钩子与 MCP 工具。
>
> **以无需审批模式启动 `agy` CLI（可选）：** 如果希望在 CLI 中连续调用 `batch-fast` 等工具而不必每次手动确认审批，可使用官方参数启动：
>
> ```bash
> agy --dangerously-skip-permissions
> ```
>
> *（该参数会自动批准所有工具权限请求且不再弹窗询问，建议仅在受信任的代码仓库中使用，或配合 `--sandbox` 一起启用。）*

<details>
<summary>更多安装方式（<code>bunx</code> 独立 MCP 服务、本地克隆、直接克隆至插件目录、<code>agy</code> 官方 CLI、按项目团队共享、让 Antigravity 自动安装）</summary>

#### 独立纯 MCP 服务（任意标准 MCP 客户端）

上表未提供专用安装包的宿主，可通过 `bunx` 直接挂载纯 MCP Stdio 服务：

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

可选参数：传入 `"--tools", "batch_search,quick_outline,run_checks"` 按需暴露工具子集，传入 `"--schema-compat=minimal"` 适配严格 JSON Schema 子集宿主，或运行 `bunx github:dalisoft/batch-fast mcp-config --rules` 输出宿主无关的精简路由规则。

> `bunx` 在宿主启动它的目录中运行，而 Bun 会读取该目录中的 `.env` 与 `bunfig.toml`。在不受信任的仓库中，请改用 `bunx github:dalisoft/batch-fast mcp-config` 输出的配置；它以 `--no-env-file` 和 batch-fast 自带的空 `bunfig.toml` 启动 Bun（详见 [docs/HOSTS.zh-CN.md](docs/HOSTS.zh-CN.md)）。

#### 本地克隆安装（全平台通用）

```bash
git clone https://github.com/dalisoft/batch-fast.git
cd batch-fast
bun scripts/install.mjs install
```

#### 直接克隆到 Antigravity 插件目录（无需脚本）

Antigravity 会自动发现 `~/.gemini/config/plugins/` 下的插件：

```bash
# macOS / Linux
git clone https://github.com/dalisoft/batch-fast.git ~/.gemini/config/plugins/batch-fast
```

```powershell
# Windows (PowerShell)
git clone https://github.com/dalisoft/batch-fast.git "$env:USERPROFILE\.gemini\config\plugins\batch-fast"
```

#### 使用 `agy` 官方 CLI 安装

```bash
agy plugin install /path/to/batch-fast
agy plugin enable batch-fast
```

#### 按项目安装（适合团队仓库共享）

仅安装到指定代码仓库的 `.agents/plugins/batch-fast`：

```bash
bun scripts/install.mjs install --project /path/to/your-repo
```

#### 直接让 Antigravity 自动安装

将以下指令直接发送给 Antigravity：

```text
请将 https://github.com/dalisoft/batch-fast.git 克隆到 ~/.gemini/config/plugins/batch-fast，运行 `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs doctor` 验证可用性，并启用 batch-fast 插件。
```

</details>

## 工作原理

基于 **55 个真实 Antigravity 会话**（**8,446 轮模型调用**、**17,302 次工具调用**、**55.25 小时**纯单 Agent 活跃时间，详见脱敏报告 [docs/ANALYSIS_REPORT.zh-CN.md](docs/ANALYSIS_REPORT.zh-CN.md)）的定量分析，任务慢的根因通常并非模型解码速度，而是 4 项结构性开销：

| 实测性能瓶颈 | 定量开销 | `batch-fast` 的解决方案 |
| :--- | :--- | :--- |
| **每轮固定首字等待（TTFT）** | 中位数 `~6.1 秒`（占中位数轮次约 `79%`；`68.1%` 轮次输出 `<700` tokens） | 单次 MCP 调用平均打包 **4.89** 个逻辑操作（子代理达 **5.95×**），大幅削减无效往返轮次（每轮 `~6–8 秒`） |
| **工具串行校验与细粒度拆分** | `52.5%` 的 `edit_file` 是同轮同文件拆分；`46.3%` 的 `run_command` 是只读搜索（中位数 `~2.0 秒` vs 本地 `rg` `2.1 ms`） | 在本地常驻 Stdio MCP 中一次合并最多 20 条搜索、50 个文件编辑 + `verify` 或 12 条并发检查命令 |
| **会话冷启动探索耗时** | 前 3 轮平均花费 **49.2 秒**检查目录结构、git 状态与脚本 | `SessionStart` 钩子仅在启动时运行一次（`~35–50 ms`），注入 `≤1.5 KB` 精简工作区快照 |
| **上下文膨胀与缓存失效** | `read_file` 占工具返回体积的 **81.9%**；`>60 秒` 间隔使缓存失效率从 `1.4%` 飙升至 `15.9%–93.8%` | 先提取符号大纲再并行精确读取、全工具死守 `≤8.8 KB` UTF-8 内联上限（杜绝 `output.txt` 溢盘）并隔离多模态截图 |

### 混合执行架构

`batch-fast` 不会取代 Agent 原本就极快的原生读取，而是将“批量合并型操作”交给本地 MCP，同时把小文件与已知行段直接路由给 Agent 的原生读取工具。下图以 Antigravity 为例，即本地白名单内置 `read_file`（`~7 ms`、单次 `46 KB` 内联、零远端校验）：

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-zh-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-zh-light.svg" />
    <img alt="batch-fast 混合执行架构图" src="assets/architecture-zh-light.svg" width="100%" />
  </picture>
</p>

### 插件组成

| 模块 | 文件路径 | 作用 |
| :--- | :--- | :--- |
| **原生插件清单** | [`plugin.json`](plugin.json) | 符合官方规范的元数据，通过 `agy plugin validate --strict` 零警告校验 |
| **本地常驻 MCP 服务** | [`mcp_config.json`](mcp_config.json) → [`dist/mcp-server.mjs`](dist/mcp-server.mjs) | 常驻本地进程，在 `batch-fast_fast` 下以急加载（`"eager": true`）暴露 5 个强类型合并工具 |
| **会话启动快照钩子** | [`hooks.json`](hooks.json) → [`dist/session-start.mjs`](dist/session-start.mjs) | 仅在 `SessionStart` 运行一次（`~35–50 ms`，内置 `250 ms` 扫描熔断与系统/用户目录黑名单），注入 `≤1.5 KB` 项目/Git/目录快照 |
| **工具路由与卫生规则** | [`rules/AGENTS.md`](rules/AGENTS.md) | 约 `6.2 KB` 精简路由规则，内联参数签名（支持自定义 `rules/AGENTS.local.md`，需带 `trigger: always_on` frontmatter，更新与重装自动保留） |
| **后台自动更新器** | [`dist/updater.mjs`](dist/updater.mjs) | 4 小时分离式后台检查，先暂存执行 MCP 冒烟校验再原子替换 |
| **离线基准测试工具** | [`dist/benchmark.mjs`](dist/benchmark.mjs) | 本地解析 `transcript.jsonl` 并输出单次指标或前后 A/B 对比 |

## 实测数据

以下数据由上游 [`agy-fast`](https://github.com/INK-Q/agy-fast) 在分支之前于 Google Antigravity 中采集。基于连续 **10 天脱敏真实编码轨迹** 统计（**14 场基线主会话 / 5,771 轮** vs. **7 场启用 `agy-fast` 主会话 / 901 轮**，以及 **104 场基线 vs. 4 场插件子代理会话**；已剥离全部仓库名、路径与会话标识），`agy-fast` 单次调用平均打包 **4.89 个逻辑操作**（子代理达 **5.95×**）：

| 核心指标 *（按“单位有效操作”归一化）* | 主会话 · 基线 | 主会话 · `agy-fast` | 主会话 · `batch-fast` ¹ | 变化 *（`agy-fast` 对比基线）* | `≥150k` 长上下文主会话 | 子代理 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型轮次** | 5.23 轮 | **3.47 轮** | *3.47 轮* | **-33.7%** | **-38.2%** | **-58.8%** |
| **每 10 操作上行请求数** *（LLM + 远端校验）* | 9.82 次 | **6.05 次** | *6.05 次* | **-38.4%** | **-42.6%** | **-62.0%** |
| **Prompt Cache 命中率** *（失效尖峰占比）* | 89.6% *(7.5%)* | **94.0%** *(4.8%)* | *94.0%* | **+4.4 pp** | **95.0%** *(3.3%)* | 92.4% *(2.8%)* |
| **每操作全价新增输入（未命中缓存）** | 10,413 tok | **4,822 tok** | *4,838 tok* | **-53.7%** | **-61.5%** | **-51.3%** |
| **每操作综合折算额度** *（权重 1 : 0.1 : 5）* | 22,458 eq | **15,387 eq** | *15,442 eq* | **-31.5%** | **-36.5%** | **-54.0%** |
| **每操作工具返回上传字节** *（本地实测）* | 5.06 KB | **3.05 KB** | *3.05 KB* | **-39.7%** | **-42.6%** | **-13.3%** |
| **每操作增量新增文本上传** *（增量同步口径）* | 35.6 KB | **16.5 KB** | *16.6 KB* | **-53.7%** | **-61.6%** | **-51.3%** |
| **每操作全量历史文本上传** *（无状态重传估算）* | 342.2 KB | **276.2 KB** | *277.2 KB* | **-19.3%** | **-21.9%** | **-58.9%** |

¹ **推算值，并非实测。** 目前没有记录过 `batch-fast` 的编码会话。每个数值都是上游实测的 `agy-fast` 数值，乘以 `batch-fast` 与 `agy-fast` 0.3.3 以 Antigravity 客户端身份执行同一组脚本会话时的比值（见[按智能体划分的模拟会话](#按智能体划分的模拟会话)）。两者相差不到 0.5%：轮次与请求数完全相同，`batch-fast` 因工具列表、规则和启动快照略长而多出约 0.4% 的输入。在 Antigravity 上 `batch-fast` 并不会改善这些数字；它改变的是服务本身（见[服务端基准测试](#服务端基准测试agy-fast-033-与-batch-fast)）以及可运行的智能体范围。

**`v0.2.x` 生产实测亮点：**

- **连续 134 次 MCP 调用 `0` 次溢盘**：全工具死守 `≤8.8 KB` UTF-8 内联硬上限，彻底消除输出落盘 `output.txt` 带来的二次读取损耗。
- **有效吞吐 `+75%`（`35.1 → 61.5 tok/s`），`>60s` 严重卡顿从 `31.2%` 降至 `7.4%`**：在同一场跨版本长会话前后对照（99 轮 vs. 374 轮）中，启用多模态隔离规则后主编码会话加载截图数降至 `0`，避开 `>180k` 上下文多模态 TTFT 悬崖。
- **`0` 次懒加载 Schema 盲读**：在 [`rules/AGENTS.md`](rules/AGENTS.md) 内联紧凑 Schema，跳过额外读取 `mcp/batch-fast_fast/*.json` 的轮次。

<details>
<summary>统计口径、多权重敏感性校验与固定 Prompt 开销说明</summary>

- **逻辑操作归一化**：1 次含 5 个查询的 `batch_search` 计 5 个操作，1 次含 6 处 hunk + `verify` 的 `apply_edits` 计 7 个操作，内置 `read_file`/`edit_file`/`run_command` 计 1 个操作，确保按“同等实际工作量”公平对比。
- **多权重敏感性校验**：标准权重（未缓存输入 `1.0` : 缓存读 `0.1` : 输出 `5.0`）下主会话省 **31.5%**（`≥150k` 长上下文省 **36.5%**）；换用保守缓存折扣（`1 : 0.25 : 4` → **-25.8%**）或高输出权重（`1 : 0.1 : 8` → **-29.4%**）结论一致。
- **固定 Prompt 开销**：`rules/AGENTS.md` + `SessionStart` 快照每会话合计仅增加 **~1.7k tokens**（第 2 轮起命中缓存，每轮约 `170` eq tokens）；只要省掉 **1 次多余轮次**（`~44k` eq tokens）或 1 次大文件盲读即可回本 **20 倍以上**。

</details>

### 按智能体划分的模拟会话

为了在每个智能体中以相同条件比较三种配置，`bun run bench:sessions` 把三个脚本任务（本仓库上的 **68 个逻辑操作**）各执行三遍：仅用智能体的内置工具（每轮最多两次调用）、每一步一次 `agy-fast` 0.3.3 调用、每一步一次 `batch-fast` 调用。**全程没有模型参与。** 调用由固定脚本决定并真实执行，结果大小为实测，Token 由字节数估算。每场会话都写成离线分析器可读取的 `transcript.jsonl`，路径、名称与文本在生成时即被替换。

这些是模拟数字，不是带模型的真实会话。脚本会把每一步允许的操作全部打包，因此收益是上限：模拟给出轮次 **-50%**，而上游在真实会话中测得 **-33.7%**。方法与假设见 [docs/BENCHMARK.zh-CN.md](docs/BENCHMARK.zh-CN.md#模拟会话)。

**Antigravity**

| 核心指标 *（按“单位有效操作”归一化）* | 基线 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型轮次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **每 10 操作上行请求数（LLM + 远端校验）** | 9.12 | **5.74** | **5.74** | -37.1% | -37.1% |
| **Prompt Cache 命中率（模型估算）** | 90.7% | **83.8%** | **83.8%** | -6.9 pp | -6.9 pp |
| **每操作全价新增输入（未命中缓存）** | 2,035 tok | **997 tok** | **1,000 tok** | -51.0% | -50.8% |
| **每操作综合折算额度（权重 1 : 0.1 : 5）** | 4,365 eq | **1,741 eq** | **1,747 eq** | -60.1% | -60.0% |
| **每操作工具返回上传字节（实测）** | 4.82 KB | **0.89 KB** | **0.89 KB** | -81.6% | -81.6% |
| **每操作增量新增文本上传** | 6.8 KB | **3.3 KB** | **3.3 KB** | -51.0% | -50.8% |
| **每操作全量历史文本上传** | 73.2 KB | **20.6 KB** | **20.7 KB** | -71.8% | -71.7% |

**Claude Code**

| 核心指标 *（按“单位有效操作”归一化）* | 基线 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型轮次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache 命中率（模型估算）** | 90.7% | **83.8%** | **83.7%** | -6.9 pp | -7.0 pp |
| **每操作全价新增输入（未命中缓存）** | 2,114 tok | **983 tok** | **937 tok** | -53.5% | -55.7% |
| **每操作综合折算额度（权重 1 : 0.1 : 5）** | 4,501 eq | **1,722 eq** | **1,649 eq** | -61.7% | -63.4% |
| **每操作工具返回上传字节（实测）** | 5.09 KB | **0.89 KB** | **0.89 KB** | -82.5% | -82.5% |
| **每操作增量新增文本上传** | 7.1 KB | **3.3 KB** | **3.1 KB** | -53.5% | -55.7% |
| **每操作全量历史文本上传** | 75.7 KB | **20.3 KB** | **19.2 KB** | -73.2% | -74.6% |

**Codex**

| 核心指标 *（按“单位有效操作”归一化）* | 基线 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型轮次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache 命中率（模型估算）** | 90.8% | **83.8%** | **83.7%** | -7.0 pp | -7.1 pp |
| **每操作全价新增输入（未命中缓存）** | 1,858 tok | **982 tok** | **937 tok** | -47.1% | -49.6% |
| **每操作综合折算额度（权重 1 : 0.1 : 5）** | 4,005 eq | **1,716 eq** | **1,645 eq** | -57.2% | -58.9% |
| **每操作工具返回上传字节（实测）** | 4.24 KB | **0.89 KB** | **0.89 KB** | -79.1% | -79.1% |
| **每操作增量新增文本上传** | 6.2 KB | **3.3 KB** | **3.1 KB** | -47.1% | -49.6% |
| **每操作全量历史文本上传** | 67.4 KB | **20.3 KB** | **19.2 KB** | -69.9% | -71.5% |

**OpenCode**

| 核心指标 *（按“单位有效操作”归一化）* | 基线 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型轮次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache 命中率（模型估算）** | 90.7% | **83.8%** | **83.7%** | -6.9 pp | -7.0 pp |
| **每操作全价新增输入（未命中缓存）** | 2,111 tok | **982 tok** | **936 tok** | -53.5% | -55.7% |
| **每操作综合折算额度（权重 1 : 0.1 : 5）** | 4,479 eq | **1,713 eq** | **1,640 eq** | -61.8% | -63.4% |
| **每操作工具返回上传字节（实测）** | 5.09 KB | **0.89 KB** | **0.89 KB** | -82.5% | -82.5% |
| **每操作增量新增文本上传** | 7.0 KB | **3.3 KB** | **3.1 KB** | -53.5% | -55.7% |
| **每操作全量历史文本上传** | 75.6 KB | **20.3 KB** | **19.2 KB** | -73.2% | -74.6% |

**Pi**

| 核心指标 *（按“单位有效操作”归一化）* | 基线 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型轮次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache 命中率（模型估算）** | 90.8% | **83.8%** | **83.7%** | -7.0 pp | -7.1 pp |
| **每操作全价新增输入（未命中缓存）** | 1,857 tok | **982 tok** | **938 tok** | -47.1% | -49.5% |
| **每操作综合折算额度（权重 1 : 0.1 : 5）** | 4,001 eq | **1,713 eq** | **1,644 eq** | -57.2% | -58.9% |
| **每操作工具返回上传字节（实测）** | 4.24 KB | **0.89 KB** | **0.89 KB** | -79.1% | -79.1% |
| **每操作增量新增文本上传** | 6.2 KB | **3.3 KB** | **3.1 KB** | -47.1% | -49.5% |
| **每操作全量历史文本上传** | 67.4 KB | **20.3 KB** | **19.2 KB** | -69.9% | -71.4% |

- **`batch-fast` 与 `agy-fast` 的打包方式相同**，所以轮次与结果大小一致。在 Antigravity 之外输入少 4–5%，原因在于引导文本：`batch-fast` 通过 MCP 发送约 1.5 KB 的路由引导，而 `agy-fast` 只支持 Antigravity，这里按其 6.2 KB 的规则文件计入。
- **工具返回量的差距大部分来自大纲。** 没有服务时脚本读取整个文件（最多 800 行），而服务返回的是大纲；这占 68 个操作中的 9 个。
- **缓存命中率是模型估算值，方向与真实测量相反。** 模型假设缓存完美命中，轮次越少，未缓存的首轮占比越大。上游在真实会话中测得 **+4.4 pp**。
- **上行请求数**只出现在 Antigravity 中：它在执行前会对编辑、Shell 命令和服务调用做远端校验。

### 服务端基准测试：`agy-fast` 0.3.3 与 `batch-fast`

上表统计的是模型轮次与 Token。这里测量的是 MCP 服务本身，不涉及模型：相同的 11 种工具调用各执行 40 次，对象是本仓库（91 个文件，4.2 MB），机器为 Apple M1 Max。`agy-fast` 0.3.3 按上游的方式运行在 Node.js 26.13.1 上；`batch-fast` 按各插件包的启动方式（关闭 JIT）运行在 Bun 1.4.5 上，以及作为用 Bun canary `1.4.6-canary.1+618c2546e`（`--aot --trim`）构建的独立可执行文件运行。

| 指标 | `agy-fast` 0.3.3 · Node | `batch-fast` · Bun | `batch-fast` · Bun AoT 可执行文件 |
| :--- | ---: | ---: | ---: |
| 启动 + 握手 | 64.1 ms | 22.7 ms | **12.2 ms** |
| 1 个文本查询，单个目录 | 16.6 ms | 1.9 ms | **1.2 ms** |
| 1 个文本查询，整个仓库 | 17.1 ms | 3.9 ms | **2.6 ms** |
| 1 个正则查询，单个目录 | 20.2 ms | 7.2 ms | **7.1 ms** |
| 一次调用 6 个文本查询 | 22.6 ms | 10.3 ms | **4.6 ms** |
| 一次调用 `glob` + `git status` | 11.3 ms | 10.6 ms | 10.5 ms |
| `quick_outline`：最大的 3 个源文件*（重复调用）* | 15.1 ms | 1.2 ms | **0.7 ms** |
| `run_checks`：2 条 Shell 命令 | 3.5 ms | 3.1 ms | 2.9 ms |
| **全部 440 次调用的总耗时** | 6.26 s | 2.51 s | **1.72 s** |
| **CPU 时间**（用户态 + 内核态，含子进程） | 11.06 s | 4.06 s | **2.50 s** |
| 启动后**空闲内存**（RSS） | 46 MB | **24 MB** | 29 MB |
| 调用期间**内存峰值**（RSS） | 162 MB | **59 MB** | 116 MB |

没有更好的地方：`glob` + `git status` 和 `run_checks` 受限于它们启动的进程；超过 400 个文件或 6 MiB 的目录树的全仓库文本搜索会交给 ripgrep，耗时与 `agy-fast` 相同。插件的启动配置**关闭了 Bun 的 JIT 编译器**（`BUN_JSC_useJIT=false`）：开启 JIT 时，Bun 完成 440 次调用只需 1.90 s、CPU 时间 2.98 s，但峰值达 193 MB，比基线高 19%。关闭 JIT 后有两处比基线慢：`apply_edits`（1.2 ms 对 0.4 ms），以及新启动的服务进程中大文件的首次大纲（78 ms 对 40 ms）。仅一台机器，macOS arm64；未测量 Linux 和 Windows。

测试环境、方法、全部五种配置、按调用类型的内存表以及复现命令见 [docs/BENCHMARK.zh-CN.md](docs/BENCHMARK.zh-CN.md)。

### 本地离线验证你自己的日志（零数据上传）

```bash
# 统计本机全部 Antigravity 历史轨迹的基线指标
node dist/benchmark.mjs analyze --local

# 仅分析最近修改的 10 个本地会话
node dist/benchmark.mjs analyze --local --recent 10

# 按插件安装时间切分（兼容旧对话续聊），对比“已用 vs 未用 batch-fast”
node dist/benchmark.mjs analyze --local --since 2026-11-19T12:51:00+08:00 --split-usage

# 对比同一任务启用插件前后的指标变化
node dist/benchmark.mjs compare --before ./before/transcript.jsonl --after ./after/transcript.jsonl
```

## 5 个核心 MCP 工具

| 任务场景 | 推荐工具 | 核心原因 |
| :--- | :--- | :--- |
| 执行 ≥2 条文本、正则、Glob、模糊路径或只读 Git 查询 | **`batch_search`** | 1 次调用并发跑最多 20 条查询（本地 `<70 ms`） |
| 摸清未知大文件结构（单文件 `>800` 行，或 `≥3` 个 `>300` 行文件） | **`quick_outline`** *（或 **`read_slices`**）* | 扁平 `paths` 参数一次提取最多 40 个文件符号大纲，避免盲读整文件 |
| 读取 `1–2` 个文件（`<=800` 行）或已知行号区间 | 内置 `read_file` | 本地白名单直放（`~7 ms`、单次 `46 KB / 800 行`、零安全校验） |
| 同轮多处/跨文件编辑，或“编辑 + 校验” | **`apply_edits`** | 原子或 `bestEffort` 落盘 + 可选内联 `verify` |
| 执行 ≥2 条独立构建、检查、测试或诊断命令 | **`run_checks`** | 受控并发执行，头尾折叠提取核心报错与测试汇总 |

> [!NOTE]
> **Antigravity 急加载：** 在 Antigravity 中，`batch-fast` 提供 `hooks.json` 钩子、`rules/AGENTS.md` 规则、安装脚本与零延迟自动更新器。急加载模式下，宿主会为每次 `mcp_batch-fast_fast_*` 调用注入必填参数 `toolSummary`（详见 [`rules/AGENTS.md` Rule 1](rules/AGENTS.md)）；该注入是 Antigravity 急加载行为——懒加载 `call_mcp_tool` 调用与独立 MCP 宿主不受影响。请附带该参数（一段简短的调用目的说明），否则首轮调用会直接报 `missing property 'toolSummary'`。
>
> **其他 Agent（Claude Code、Claude Desktop、Codex CLI / ChatGPT 桌面版、OpenCode V2、Pi）：** 各自提供专用安装包，并获得针对其原生工具编写的路由指引，详见[支持的 AI Agent](#支持的-ai-agent)与 [docs/HOSTS.zh-CN.md](docs/HOSTS.zh-CN.md)。其他标准 MCP 宿主可通过 `bunx github:dalisoft/batch-fast mcp`（或 `bun <插件目录>/scripts/install.mjs mcp`）挂载同一服务，并通过 `bunx github:dalisoft/batch-fast mcp-config --rules` 输出宿主无关的路由规则，可选传 `--tools`（工具子集）与/或 `--schema-compat=minimal`（适配严格 JSON Schema 子集宿主；运行时校验不受影响）。

### 1. `batch_search` — 并发代码检索、模糊路径与只读 Git 查询

- **单次最多 20 条混合查询**：支持 `text`、`regex`、`glob`、`fuzzy` 与只读 `git`（`status`、`diff`、`log`、`show`、`branch`、`rev-parse`、`ls-files`、`blame`、`shortlog`、`describe`、`tag --list`、`remote -v`），并支持按条传入 `path` 跨目录/跨仓库查询。
- **符号查询**：`type: "def"` 定位符号（`name` 或 `Type.member`）的声明位置，并内联不超过 40 行的函数体；`type: "refs"` 列出其引用并标注所在的外层符号。两者在 `rg` 与内置的纯 JavaScript 回退路径下均可用。
- **精细控制**：支持 `fileType`（如 `typescript`、`python`、`gdscript`）与 `glob` 过滤、`outputMode`（`content` | `files_with_matches` | `count`）、跨行匹配 `multiline: true`（此时 `count` 统计逐文件匹配次数）、`type: "fuzzy"` 忽略大小写模糊路径查找以及 `glob` 的 `sortBy: "mtime"` 最新修改优先排序。
- **高容错与内联防溢盘**：优先调用 `rg`（缺失自动回退内置搜索），对常见 `glob` 误传（正则 `|` 与裸关键词）自动容错恢复，默认死守 `≤8.8 KB` UTF-8 内联上限。

### 2. `apply_edits` — 原子多处/跨文件编辑 + 内联校验

- **单次最多 50 个文件**：默认全内存预校验后原子写入（任意失配或重叠均不改动磁盘）；大批量可传 `bestEffort: true` 按文件原子提交成功项，并对失败项自动返回最相近代码行与行号漂移提示，便于精准重试。
- **无损保留文件属性**：保留 CRLF/混合换行符、UTF-8 BOM、文件权限与软链接；支持 `startLine`/`endLine`（全局唯一匹配且偏移 `≤50` 行时自动纠偏）、`replaceAll`、`create`/`overwrite`、`dryRun` 与可选 `+-2` 行紧凑差异输出 `diff: true`。
- **带锚点的行范围编辑与缩进容错回退**：不传 `target` 的 hunk 会在首尾行分别以 `anchorStart` / `anchorEnd` 开头时替换 `startLine..endLine`。仅因缩进不同而未命中的 `target`，在去除首尾空白后的整行匹配唯一时自动应用，并重新对齐替换内容的缩进（提示 `indent-normalized at Lx-Ly`）。
- **可选内联 `verify`**：落盘后直接执行构建/类型检查/测试命令，自动过滤 Pino/Bunyan info JSON 与 Maven 尾注噪声，保留核心报错根因。
- **可关闭 `verify`**：`--disable-verify` / `BATCH_FAST_DISABLE_VERIFY=1` 会从 Schema 中移除 `verify` 并拒绝仍然传入它的调用，适用于编辑后不允许执行 Shell 命令的环境。

### 3. `quick_outline` — 极简多语言符号大纲提取

- **扁平参数，单次最多 40 个文件** *（推荐 10–20 个/批）*：仅需传入扁平 `paths: string[]` 即可提取起止行号，覆盖 **TypeScript / JavaScript** *（含 Fastify/Express 路由与测试块）*、**HTML / Vue / Svelte**、**CSS / SCSS / Less**、**Python**、**Godot GDScript（`.gd`）**、**Go**、**Rust**、**Java / Kotlin / C# / Swift / C / C++**、**Shell**、**Markdown** 与 **JSON / YAML**，配合并行内置 `read_file` 极简顺手。
- **文件头范围**：大纲标题附带 `[header L1-L<end>]`，标出首个符号之前的导入/文件头区间，便于后续精确读取该范围。

### 4. `read_slices` — 符号大纲 + 精确行段切片

- **大纲与小切片合一**：支持同等 15 种格式符号大纲（支持单文件广度优先水填充分配），并可在同一次请求中顺带读取少量小行段（总输出死守 `≤8.8 KB` UTF-8 上限）；大段正文读取自动引导至并行内置 `read_file`。

### 5. `run_checks` — 并发构建、规范检查、测试与诊断执行器

- **单次最多 12 条命令**：在受控并发池（`concurrency: 1..8`）中并行执行独立非交互命令，支持单条超时强杀（`1..150 s`，单次调用共享 `150 s` 预算以适配 Antigravity `180 s` MCP 上限）、ANSI 转义符清理，并在 Windows 下自动透明解包针对白名单 CLI（`git`/`npm`/`node`/`rg`/`pytest`/`cargo` 等）的冗余 `powershell -Command "..."` 包装，免去 PowerShell 冷启动开销（PowerShell cmdlet、别名与管道完全原样保留）。
- **头尾折叠（Head-Tail）双输出模式**：默认 `compact` 模式将通过项折叠为 1 行摘要、超长失败日志采用**头尾折叠**（同时保留首条根因报错与末尾测试汇总/堆栈尾部）；`full` 模式在 `≤8.8 KB` 预算内保留标准输出，超限时同样采用头尾折叠。
- **失败输出折叠**：较长的失败输出会折叠连续的依赖库堆栈帧以及同一文件中重复的同类编译错误，让首个真实错误保留在内联预算内。

<details>
<summary>批量 MCP 调用示例（JSON 参数）</summary>

**`batch_search` — 单次并发执行 3 类异构查询：**

```json
{
  "queries": [
    { "type": "regex", "pattern": "export (async )?function", "fileType": "typescript", "outputMode": "files_with_matches" },
    { "type": "fuzzy", "pattern": "mcp server" },
    { "type": "git", "pattern": "status --short" }
  ]
}
```

**`apply_edits` — 跨文件编辑 + 内联类型检查一步完成：**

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

## 日常维护与更新

> [!NOTE]
> 本节针对 Antigravity 安装方式。后台自动更新器仅在 Antigravity 中运行；在 Claude Code、Codex、OpenCode 与 Pi 中，请通过各 Agent 自带的插件/扩展管理器更新。

### 常用维护命令

| 操作 | 命令 |
| :--- | :--- |
| **健康检查** *（Bun 版本、`rg`、MCP 实时握手、`SessionStart` 延迟、严格清单校验、只读本地存储盘点）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs doctor` |
| **仅检查更新** *（不修改文件）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update --check` |
| **立即更新并自检** *（先暂存冒烟校验再替换）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update` |
| **交互式更新 / 跳过指定版本** *（`[y]es/[n]o/[s]kip`，传 `none` 清除）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update --prompt` *（或 `update --skip-version <ver\|none>`）* |
| **配置自动更新策略** *（`auto` \| `notify` \| `off`）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs config --auto-update notify --interval 24` |
| **切换 MCP 加载模式 / 编辑参数格式** *（`--tool-loading eager\|lazy`、`--edits-format auto\|array\|string`，自动更新保留）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs config --tool-loading lazy` *（或 `config --edits-format array`）* |
| **CLI 直调模式** *（供 Swarm Worker 及无 MCP 环境通过 `run_command` 调用）* | `bun ~/.gemini/config/plugins/batch-fast/dist/mcp-server.mjs --cli <search\|outline\|slice\|edit\|check>` |
| **独立 MCP Stdio 服务** *（供标准 MCP 客户端挂载；透传 `--tools`、`--schema-compat=minimal`、`--cli`）* | `bunx github:dalisoft/batch-fast mcp` *（或 `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs mcp`）* |
| **生成 MCP 配置 / 通用规则** *（`--host mcp-only\|json\|generic\|antigravity\|claude-code\|claude-desktop\|codex\|opencode\|pi`、`--tools`、`--rules`、`--hooks`）* | `bunx github:dalisoft/batch-fast mcp-config --rules` *（或 `bun .../scripts/install.mjs mcp-config`）* |
| **一键干净卸载** | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs uninstall` |

> 在本地克隆目录中，也可直接使用 `./install.sh <子命令>`（macOS/Linux）或 `.\install.ps1 <子命令>`（Windows）执行相同的插件管理子命令（`doctor`、`update`、`config`、`uninstall`）。

### 零启动延迟的后台自动更新

- **0 ms 启动阻塞**：每 **4 小时**在 `SessionStart` 吐出快照*之后*，异步拉起完全分离的后台更新进程（`dist/updater.mjs`）。
- **先验证、再原子替换**：优先通过 `git ls-remote --tags`（无 `git` 时回退 GitHub Releases API）检测新版本，克隆至隔离暂存目录并完成 **MCP 实时冒烟校验**后，再按文件原子替换；损坏版本会被自动拦截，且用户自定义的 `rules/AGENTS.local.md`（需带 `---\ntrigger: always_on\n---` YAML frontmatter 以便 Antigravity 加载，已加入 `.gitignore`）在自动更新与手动重装时均会被完整保留。
- **安全保护**：常规复制安装与干净的直接 `git clone` 安装会自动更新；`--link` 开发软链接与有未提交改动的仓库**绝不覆盖**（仅提示有新版本）。更新完成后将在下一次新会话开头展示一次性提示。

<details>
<summary>环境变量覆盖与更新生效说明</summary>

| 环境变量 | 可选值 / 默认值 | 说明 |
| :--- | :--- | :--- |
| `BATCH_FAST_AUTO_UPDATE` | `auto` *（默认）* \| `notify` \| `off` | 覆盖已保存的自动更新模式 |
| `BATCH_FAST_UPDATE_INTERVAL_HOURS` | `4` *（默认；`0.01..720`；CLI `--interval` 为 `1..720`）* | 后台检查间隔（小时） |
| `BATCH_FAST_UPDATE_CHANNEL` | `release` *（默认）* \| `main` | 跟踪稳定发版标签或 `main` 分支 |
| `BATCH_FAST_REPO` | Git 仓库地址 | 自定义镜像或 Fork 仓库地址 |
| `BATCH_FAST_TOOL_LOADING` | `eager` *（默认）* \| `lazy` | 覆盖安装/更新时写入 `mcp_config.json` 的 MCP 工具加载模式（亦支持 `config --tool-loading`） |
| `BATCH_FAST_CACHE_DIR` | 目录路径 *（默认 `~/.gemini/cache/batch-fast`）* | 覆盖本地缓存目录（存放 `config.json`、更新状态、锁文件与超限 `spills/` 溢写文件） |
| `BATCH_FAST_SPILL` | `1` *（默认）* \| `0` \| `off` | 开启/关闭超限结果自动溢写到 `<cache>/spills/`（针对截断的 `run_checks` / `apply_edits(verify)` / `batch_search` 保存完整输出；单文件上限 2 MiB、最多保留 20 份 FIFO 轮转） |
| `BATCH_FAST_EDITS_FORMAT` | `auto` *（默认）* \| `array` \| `string` | 控制 `apply_edits.edits` 参数格式策略（`auto` 在支持 `"eager": true` 的 CLI ≥1.5.8、桌面端 2.0、IDE 与第三方客户端统一走省 token 的强类型原生数组，在旧版懒加载 CLI 1.5.0–1.5.7 自动切换为 JSON 数组字符串以防 `[]` 丢参；服务端始终同时兼容两种格式） |
| `BATCH_FAST_HOST` | 如 `cli@1.5.14`、`ide@2.7.0`、`desktop@2.34.0`，或 `claude-code` \| `claude-desktop` \| `codex` \| `opencode` \| `pi` \| `generic` | 手动覆盖自动探测到的 Antigravity 宿主端类型与版本，或强制使用其他 Agent 的路由指引配置（默认依据 MCP 客户端名称自动识别） |
| `BATCH_FAST_TOOLS` | 逗号分隔工具名 *（默认全部 5 个）* | 仅暴露指定的 MCP 工具子集（亦支持 `--tools <列表>`） |
| `BATCH_FAST_SCHEMA_COMPAT` | `standard` *（默认）* \| `minimal` | 从 `tools/list` 剥离数值/数组范围约束关键字（`minimum`/`maximum`/`minItems`/`maxItems`），适配严格 JSON Schema 子集宿主（亦支持 `--schema-compat=minimal`，运行时校验不受影响） |
| `BATCH_FAST_INSTRUCTIONS` | `on` *（默认）* \| `off` | 关闭通过 MCP `instructions` 下发的宿主专属路由指引（以及 Pi 的提示词规则） |
| `BATCH_FAST_SNAPSHOT` | `on` *（默认）* \| `off` | 关闭会话启动时的工作区快照 |
| `BATCH_FAST_DISABLE_VERIFY` | `0` *（默认）* \| `1` | 移除并拒绝 `apply_edits` 的 `verify`（亦支持 `--disable-verify`） |
| `BATCH_FAST_INPROCESS_SEARCH` | `on` *（默认）* \| `off` | 让 `batch_search` 的文本搜索全部交给 ripgrep，不再在服务进程内直接回答小范围搜索 |
| `BUN_JSC_useJIT` | `false` *（由启动配置设置）* \| `true` | Bun 自身的 JIT 编译器开关。启动配置为服务关闭 JIT：峰值内存约为原来的三分之一，CPU 时间约多三分之一（[docs/BENCHMARK.zh-CN.md](docs/BENCHMARK.zh-CN.md#内存)）。在服务配置的 `env` 中设为 `true`（Pi 与 OpenCode 插件：在启动 Agent 的环境中设置）即可重新开启。服务不会把该变量传给它启动的命令 |
| `BATCH_FAST_ALLOW_CUSTOM_REPO` | `0` *（默认）* \| `1` | 允许 Antigravity 更新器使用 `https://github.com/<owner>/<repo>` 以外的仓库地址 |

**更新生效提示：** 新版 `rules/AGENTS.md` 与 `dist/session-start.mjs` 在下一次开启新会话时自动生效；Antigravity Desktop 2.0 / IDE 若需立即刷新常驻 MCP 服务，重载窗口或重启一次即可。

</details>

## 合规与安全

- **严格遵守官方接口**：仅使用各 Agent 官方文档定义的扩展机制：Antigravity 插件（`plugin.json`、`mcp_config.json`、`hooks.json`、`rules/AGENTS.md`）、Claude Code 与 Codex 插件、Claude Desktop MCPB 扩展包、OpenCode 服务端插件、Pi 扩展以及标准 MCP。
- **完全无侵入**：绝不影响 Agent 本身的表现与原生行为，**Diff 差异对比窗口**、**文件修改列表**、检查点与内置工具均保持原样工作。
- **不篡改安全与程序文件**：不修改客户端程序文件，不绕过、不禁用任何 Agent 的内置安全评估机制、权限确认或认证流程。
- **零每步阻塞钩子**：不注册 `PreToolUse`、`PostToolUse`、`PreInvocation`、`PostInvocation` 或 `Stop` 钩子。
- **失败放行启动钩子**：`SessionStart` 遇到不可读目录或异常输入时返回 `{}` 并正常退出，绝不阻断会话启动。
- **本地优先且源码透明**：全部 MCP 工具与基准测试均在本地离线执行，零代码或日志上传；预构建 `dist/*.mjs` 产物不混淆，每一行执行代码均可直接审计。

## 常见问题

### 安装 `batch-fast` 会影响 Agent 的原生界面、Diff 窗口或文件修改列表吗？

不会。`batch-fast` 完全运行在标准本地 Stdio MCP 之上，并仅在 Agent 提供会话启动钩子时使用该钩子；不修改任何客户端程序（Antigravity、Claude Code、Codex、OpenCode 或 Pi），也不会干扰原生的 Diff 差异对比窗口、文件修改列表、检查点、内置工具或安全校验。

### 除了提速，`batch-fast` 还能省 Token 额度和上传流量吗？

可以。在连续 10 天脱敏真实编码日志实测中，单次 MCP 调用平均打包约 4.9 个操作，使每 10 次操作的模型轮次降低 **33.7%**、综合折算 Token 额度降低 **31.5%**（`≥150k` 长上下文省 **36.5%**，子代理省 **54.0%**）、工具回传上传字节降低 **39.7%**，且 `>60s` 卡顿轮次从 **31.2% 降至 7.4%**。

### `batch-fast` 会替代 Agent 内置的读取或编辑工具吗？

不会，两者是互补的混合协作模式。在所有 Agent 中，单次小操作仍使用其原生工具（Claude Code 的 `Read`/`Edit`/`Bash`、Codex 的 `exec_command`/`apply_patch`、OpenCode 的 `read`/`edit`/`shell`、Pi 的 `read`/`edit`/`bash`）。在 Antigravity 中，内置 `read_file` 属于本地白名单放行（`~7 ms`、单次 `46 KB / 800 行`、零远端/安全校验），因此单文件 `<=800` 行与已知行段仍直接并行使用内置 `read_file`；而批量搜索、超大/多文件大纲提取、跨文件/多处原子编辑（含 `verify`）以及并发检查则交由 `batch-fast` 合并执行。

### `batch-fast` 会触发自定义 Agent 4x 扣额或增加后台安全复审开销吗？为什么极小任务没调用 MCP 工具？

- **不触发 4x 自定义 Agent 扣额**：`batch-fast` **不含任何自定义 Agent**（`agents 0`），仅提供 5 个 MCP 工具、零审查的 `SessionStart` 钩子与路由规则。
- **把串行安全审查压成 `1/N`**：在 Antigravity `v2.35+` / `v2.36+` 后台安全监控下，内置 `read_file` 属白名单放行（0 次审查），而 MCP 工具、原生 `edit_file` / `write_file` 与 shell 命令每次都会串行触发 `sir_flash_lite` 复核（约 `1.1–1.5 s`）。`batch-fast` 将 N 次编辑/检查合并为 1 次 `apply_edits` 或 `run_checks`，同步把延迟、串行安全审查次数及误升 Stage 3 的概率降为 `1/N`。
- **小任务 vs 多文件任务**：在仅 1–2 个文件、5–6 次工具调用的极小任务里，规则会主动保留在免审 `read_file` 与原生单条工具上，主要靠 `SessionStart` 快照与并行读取提速；多文件、多查询或跨处修改会话才会自动激活 MCP 批处理。

### 前端 / UI 开发者须知：`batch-fast` 会禁止主代理直接看截图或设计稿吗？

不会——Rule 3 采用的是**按上下文长度与场景分级**策略，而不是一刀切禁图：

- **中短会话（`<150k` tokens）与像素级 UI / 设计稿还原**：允许主代理**直接看 1–2 张界面截图或设计稿**，保证对齐、留白、色彩层次与视觉细节不因文字转述失真。完成视觉调整、准备转入长链路多文件编码前，建议顺手执行一次 `/compact`（或新开会话）把历史图片剥离出上下文。
- **长会话（`>150k` tokens）与批量截图 / 多页 QA / 单据 OCR**：在超过 `150k` tokens 的长会话里直接塞入 `.png`/`.jpg`/`.webp` 会触发缓存失效与 **3–7× TTFT 悬崖（`40–97 秒/轮`）**，因此这类场景会自动委派子代理只回传结构化**纯文本结论**（选择器、数值、具体待修项）。
- **视觉密集型项目的个人覆写**：如果你的前端工作流希望主代理始终无限制直接看图，只需在 `<插件目录>/rules/AGENTS.local.md` 中添加个人覆盖规则（已加入 `.gitignore`，自动更新与重装时永久保留）：

```markdown
---
trigger: always_on
---
Override Rule 3: Always allow direct image reads in the main session for UI/design review.
```

### 支持哪些 Agent 与操作系统？

同时支持 **Google Antigravity**（CLI `agy`、Desktop 2.0、IDE）、**Claude Code**、**Claude Desktop**、**Codex CLI / ChatGPT 桌面版**、**OpenCode V2** 与 **Pi**（见[支持的 AI Agent](#支持的-ai-agent)），兼容 **macOS、Linux 与 Windows**。仅需 **Bun >= 1.4.0** 且零运行期依赖（可选安装 `ripgrep`/`rg`，缺失时自动回退内置搜索）。

### `batch-fast` 会向外部上传代码或会话日志吗？

不会。全部 5 个 MCP 工具、`SessionStart` 快照以及离线基准测试均 100% 在本机运行。唯一的可选外网动作是每 4 小时检查一次 GitHub 公开 Release 标签以支持自动更新，可随时通过 `config --auto-update off` 或 `BATCH_FAST_AUTO_UPDATE=off` 完全关闭。

### 如何验证本机加速效果或彻底卸载？

运行 `bun dist/benchmark.mjs analyze --local --split-usage` 即可纯离线统计本机日志的前后对比。随时可执行 `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs uninstall` 一键干净卸载。

### 为什么长思考或大代码轮次（`>60s–120s`）在代理环境下容易报 `unexpected EOF` / `broken pipe` / `stream interrupted`？

深度思考或跨文件编码轮次会让单条 SSE 连接持续 1–5 分钟；代理软件的自动测速切节点（`url-test` / `fallback`）、UDP/QUIC 静默丢包或过短的空闲读超时，都会在流式传输中途掐断连接（可通过 `benchmark.mjs` 的 `Network/SSE disconnect errors` 指标直接定位）。为守住隐私与零侵入边界，`batch-fast` **不会**读取或改写第三方代理配置；推荐在你的代理客户端把以下 Antigravity API 域名固定分流到**手动选定的稳定 TCP 节点**并开启 TCP KeepAlive：

<details>
<summary>可直接复制的代理分流模板（Clash / Mihomo 合并覆写、Surge、sing-box）</summary>

**Clash / Mihomo（Clash Verge Rev / Mihomo Party 等 GUI 的 YAML 合并覆写请务必使用 `prepend-rules:`，切勿写顶层 `rules:` 以免覆盖订阅原有全部规则；若直接编辑独立 `mihomo` 核心主配置 `config.yaml`，请将这 4 条放到顶层 `rules:` 最上方，原生核心会静默忽略 `prepend-rules:`；请把 `Static-TCP-Node` 替换为你的手动稳定 TCP 节点或策略组名）：**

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

> 提示：自建节点或反代请将 `read_timeout` / `idle_timeout` 调至 `≥ 300s–600s`，并配置稳定上游 DNS（DoH/DoT），避免 OAuth 刷新超时连带断流。

</details>

## 本地开发与测试

```bash
bun install
bun run typecheck   # TypeScript 严格类型检查
bun run build       # 使用 Bun 打包器打包 src/*.ts -> dist/*.mjs
bun run test        # 运行单元测试、MCP 协议测试、Hook 测试、基准测试与安装器测试
bun run lint        # Biome（代码、JSON）、rumdl（Markdown）与 ls-lint（文件名）检查
bun run lint:fix    # 应用它们的安全修复
bun run build:demo  # 重新生成 README 动画演示（assets/demo-three-way*.svg）
bun run bench:stress # 运行 11 场景端到端压测与性能基准套件（传 --real-repo=<path> 可启用第 12 实仓场景）
bun run bench:compare "<name>::<command>[::<arg>...]" ...  # 对比多个服务的耗时、CPU 与内存（docs/BENCHMARK.zh-CN.md）
bun run bench:sessions "<name>::<plugin dir>::<runtime>" ...  # 按智能体模拟有、无打包服务的会话（docs/BENCHMARK.zh-CN.md）
bun run validate    # 运行 `agy plugin validate --strict .`
```

> `bun test`（不带 `run`）会直接启动 Bun 自带的测试运行器：它会跳过构建，也不会应用 `scripts/test.mjs` 设置的更长的单测超时。请使用 `bun run test`。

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

## 致谢

`batch-fast` 是 **[agy-fast](https://github.com/INK-Q/agy-fast)** 的分支（fork），原项目由 [inkwhite (@INK-Q)](https://github.com/INK-Q) 及 agy-fast 贡献者开发。5 个 MCP 工具、Antigravity 插件、基准测试以及[更新日志](CHANGELOG.md)中 `0.3.3` 及之前的全部版本均为原项目成果，沿用同一 [MIT 协议](LICENSE)。

本分支更改了项目名称，并新增对 Claude Code、Claude Desktop、Codex CLI / ChatGPT 桌面版、OpenCode V2 与 Pi 的移植，同时吸收了其他 agy-fast 分支的思路：

- [@haukist](https://github.com/haukist/agy-fast)：严格的更新仓库 URL 校验、加固的 `SessionStart` 插件解析、`--disable-verify` 开关与 `git --no-index` 拦截。
- [@NyeowsZ](https://github.com/NyeowsZ/agy-fast)：容忍缩进差异的编辑回退、带锚点的行范围编辑、符号搜索与失败输出折叠。
- [@kokoroX](https://github.com/kokoroX/agy-fast)：大纲中的文件头范围标注。
