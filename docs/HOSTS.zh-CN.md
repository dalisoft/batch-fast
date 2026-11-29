# 支持的 Agent

[English](HOSTS.md) · 简体中文 · [繁體中文](HOSTS.zh-TW.md)

`batch-fast` 在所有受支持的 Agent 中提供同样的 5 个工具（`batch_search`、`quick_outline`、`read_slices`、`apply_edits`、`run_checks`）。Google Antigravity 的安装方式见 [README](../README.zh-CN.md#快速开始)；本页介绍其余宿主。每个宿主都会以其自身约定的方式获得三样内容：

| 宿主 | 工具 | 路由指引 | 工作区快照 | 模型看到的工具名 |
| :--- | :--- | :--- | :--- | :--- |
| **Claude Code**（CLI、IDE、桌面版 *Code* 标签页） | 插件内置 MCP 服务 | MCP `instructions` | `SessionStart` 钩子 | `mcp__plugin_batch-fast_fast__<tool>`（插件）/ `mcp__batch-fast__<tool>`（纯 MCP） |
| **Claude Desktop**（Cowork / Agent 会话、Chat） | MCPB 扩展包或 `claude_desktop_config.json` | MCP `instructions` | – | `batch-fast` 服务下的 `<tool>` |
| **Codex CLI / ChatGPT 桌面版** | 插件或 `config.toml` | MCP `instructions` | `SessionStart` 钩子 | `mcp__batch-fast__<tool>` |
| **OpenCode V2** | 服务端插件或 `mcp.servers` | MCP `instructions` | 插件 `context` 钩子 | `batch-fast_<tool>` |
| **Pi** | 扩展或 `mcp.json` | 扩展注入的提示词规则 | 扩展，在首条提示之前 | `mcp__batch_fast__<tool>` |

路由指引按宿主定制：它使用该宿主自己的工具名，并让单次小操作继续走原生工具（Claude Code 的 `Read`/`Edit`/`Bash`、Codex 的 `exec_command`/`apply_patch`、OpenCode 的 `read`/`edit`/`shell`、Pi 的 `read`/`edit`/`bash`）。batch-fast 只用于一次调用能替代多次调用的场景：两次及以上的搜索、切片读取、编辑或检查。

后台自动更新器与 Antigravity 兼容性提示仅在 Antigravity 中运行。在其他宿主中，更新由该宿主自带的插件管理器或 `bunx` 完成。

**环境要求：** `PATH` 中有 [Bun](https://bun.com) >= 1.4.0（已在 1.4.5 上测试）。`ripgrep` 为可选项。唯一的例外是 Claude Desktop 扩展包（`.mcpb`）：它由 Claude Desktop 内置的 Node.js 运行。

> [!NOTE]
> `batch-fast` 未发布到 npm。下方命令直接从 GitHub 运行（`bunx github:dalisoft/batch-fast …`、`pi install git:github.com/dalisoft/batch-fast`），需要 `PATH` 中有 `git`。若已克隆仓库，请使用「从本地克隆」的写法，或将 `bunx github:dalisoft/batch-fast` 替换为 `bun /path/to/batch-fast/scripts/install.mjs`。

> [!IMPORTANT]
> Bun 会读取启动目录中的 `.env` 与 `bunfig.toml`，而 `bunfig.toml` 可以预加载代码。插件、扩展以及 `mcp-config` 输出的所有配置都以 `bun --no-env-file --config=<插件目录>/bunfig.toml <插件目录>/dist/mcp-server.mjs` 启动服务，其中的 `bunfig.toml` 是随 batch-fast 分发的空文件，因此你所在的仓库无法改变服务的启动方式。`bunx github:dalisoft/batch-fast mcp` 没有这层保护：它在仓库目录中运行。在不受信任的仓库中，请改用插件或 `mcp-config` 的输出（Codex 插件通过 `bunx` 启动服务；Codex 请使用 `mcp-config --host codex` 的输出）。

---

## Claude Code

**插件（工具 + 路由指引 + 快照钩子）：**

```bash
claude plugin marketplace add dalisoft/batch-fast
```

```bash
claude plugin install batch-fast@batch-fast
```

在会话内对应的两步是 `/plugin marketplace add dalisoft/batch-fast` 与 `/plugin install batch-fast@batch-fast`。

*从本地克隆：* `claude --plugin-dir /path/to/batch-fast` 仅对单次会话生效；先执行 `claude plugin marketplace add /path/to/batch-fast` 再执行上面的安装命令则长期生效。

插件为其 MCP 服务设置了 `alwaysLoad: true`，因此 5 个工具的 Schema 会直接列出，而不会被延迟到工具搜索之后。

**纯 MCP 服务（不装插件）：**

```bash
claude mcp add batch-fast -e BUN_JSC_useJIT=false -- bunx github:dalisoft/batch-fast mcp
```

路由指引仍通过 MCP `instructions` 下发。如需快照，把以下命令的输出合并到 `.claude/settings.json`（项目级）或 `~/.claude/settings.json`（用户级）：

```bash
bunx github:dalisoft/batch-fast mcp-config --host claude-code --hooks
```

## Claude Desktop

Claude Desktop 有三个入口，它们并不是同一个客户端：

- **Code 标签页**运行的就是 Claude Code。安装上面的 Claude Code 插件即可，无需其他操作。
- **Cowork / Agent 会话**拥有 Claude Code 风格的文件工具（`Read`、`Edit`、`Bash`），并从 Desktop 自己的配置加载服务。
- **Chat** 自身没有文件工具，因此 batch-fast 是它搜索、读取、编辑本地文件或运行检查的唯一途径。

对于 Cowork 与 Chat，可以构建并安装扩展包：

```bash
bunx @anthropic-ai/mcpb pack . batch-fast.mcpb
```

然后打开 **Settings → Extensions** 安装 `batch-fast.mcpb`（扩展包由 Claude Desktop 内置的 Node.js 运行，无需 Bun）；或者把服务写入 `claude_desktop_config.json`（**Settings → Developer → Edit Config**）：

```bash
bunx github:dalisoft/batch-fast mcp-config --host claude-desktop
```

输出的配置会启动 `bun`。如果 Claude Desktop 找不到它，请在 `command` 中填写 `bun` 可执行文件的绝对路径。

Desktop 不一定会向服务声明工作区，因此这些入口的指引会要求模型在每次调用时传入绝对路径的 `cwd`。这里没有钩子机制，所以没有快照。

## Codex CLI / ChatGPT 桌面版

两者都读取 `~/.codex/config.toml`，配置一次即可同时生效。

**插件（工具 + 路由指引 + 快照钩子）：**

```bash
codex plugin marketplace add dalisoft/batch-fast
```

```bash
codex plugin add batch-fast@batch-fast
```

*从本地克隆：* `codex plugin marketplace add /path/to/batch-fast`，然后执行同样的 `plugin add`。

Codex 不会在 MCP 服务参数中展开插件目录，因此插件通过 `bunx github:dalisoft/batch-fast mcp` 启动服务。

**纯 MCP 服务：** 把以下命令的输出追加到 `~/.codex/config.toml`：

```bash
bunx github:dalisoft/batch-fast mcp-config --host codex
```

它会设置 `tool_timeout_sec = 180`。Codex 的默认值是 60 秒，短于 `run_checks` 一批最多可用的 150 秒，所以单独使用 `codex mcp add` 会截断耗时较长的检查。

不装插件时如需快照，把以下命令的输出合并到 `~/.codex/hooks.json`：

```bash
bunx github:dalisoft/batch-fast mcp-config --host codex --hooks
```

## OpenCode V2

**服务端插件（工具 + 快照）：**

克隆仓库，然后在 `opencode.json` / `opencode.jsonc` 中指向该目录：

```bash
git clone https://github.com/dalisoft/batch-fast.git
```

```json
{
  "plugins": ["/path/to/batch-fast"]
}
```

插件以 `codemode: false` 注册服务。Code Mode 是 V2 的默认模式，只能通过 `execute` 间接调用 MCP 工具；关闭后模型可以直接调用 `batch-fast_batch_search` 等工具。如果你已自行配置了名为 `batch-fast` 的服务，插件不会改动它。

选项写法为 `{ "package": "/path/to/batch-fast", "options": { … } }`：

| 选项 | 作用 |
| :--- | :--- |
| `mcp: false` | 不注册 MCP 服务 |
| `snapshot: false` | 不添加工作区快照 |
| `tools: ["batch_search", "run_checks"]` | 仅暴露部分工具 |
| `codemode: true` | 让服务保留在 Code Mode 中 |

**纯 MCP 服务：** 把以下命令的输出合并到你的配置：

```bash
bunx github:dalisoft/batch-fast mcp-config --host opencode
```

## Pi

**扩展（工具 + 路由规则 + 快照）：**

```bash
pi install git:github.com/dalisoft/batch-fast
```

*从本地克隆：* `pi install /path/to/batch-fast`，或用 `pi -e /path/to/batch-fast/hosts/pi.mjs` 临时加载一次。

扩展以 `direct` 方式暴露服务。Pi 默认的 `codemode` 暴露方式不会向模型声明 MCP 工具，而且 Pi 不会为直接暴露的工具显示 MCP `instructions`，因此扩展会为每个已启用的 batch-fast 工具添加一条提示词规则。快照只在新会话的首条提示之前注入一次；恢复或分叉的会话沿用其记录中已有的快照。

**纯 MCP 服务（仅工具）：**

```bash
pi mcp add batch-fast --exposure direct --env BUN_JSC_useJIT=false -- bunx github:dalisoft/batch-fast mcp
```

不使用扩展时，请自行把路由规则加入 `AGENTS.md`：

```bash
bunx github:dalisoft/batch-fast mcp-config --host pi --rules
```

---

## 开关

| 变量 | 作用 |
| :--- | :--- |
| `BATCH_FAST_HOST=<host>` | 覆盖宿主识别结果（`claude-code`、`claude-desktop`、`codex`、`opencode`、`pi`、`generic`、`antigravity`）。默认依据 MCP 客户端名称识别。 |
| `BATCH_FAST_INSTRUCTIONS=off` | 不下发 MCP `instructions` / Pi 提示词规则 |
| `BATCH_FAST_SNAPSHOT=off` | 不生成工作区快照 |
| `BATCH_FAST_TOOLS=<list>` | 仅暴露部分工具（等同 `--tools`） |
| `BATCH_FAST_DISABLE_VERIFY=1` | 拒绝 `apply_edits` 的 `verify` 命令（等同 `--disable-verify`） |
| `BATCH_FAST_INPROCESS_SEARCH=off` | `batch_search` 的文本搜索全部交给 ripgrep（默认会在服务进程内直接回答小范围搜索） |
| `BUN_JSC_useJIT=true` | 为服务重新开启 Bun 的 JIT 编译器。启动配置默认设为 `false`：峰值内存约为原来的三分之一，CPU 时间约多三分之一（见 [BENCHMARK.zh-CN.md](BENCHMARK.zh-CN.md#内存)）。在服务配置的 `env` 中设置；Pi 与 OpenCode 插件则在启动 Agent 的环境中设置。服务不会把该变量传给它启动的命令 |
| `BATCH_FAST_ALLOW_CUSTOM_REPO=1` | 仅用于 Antigravity 更新器：允许使用 `https://github.com/<owner>/<repo>` 以外的更新地址 |

`bunx github:dalisoft/batch-fast mcp-config --host <host> --rules` 会以 Markdown 输出指定宿主的路由规则，适用于希望把规则放在 `AGENTS.md` / `CLAUDE.md` 中的宿主或场景。加上 `--tools <list>` 可与工具子集保持一致。

## 独立可执行文件（实验性）

`bun run build:bin` 把 batch-fast 编译为单个可执行文件，适用于没有 Bun 的机器。它尚未包含在任何发布版本中，需要在克隆的仓库里自行构建：

```bash
bun run build:bin
```

产物为 `dist-bin/batch-fast-<platform>-<arch>`。具体的构建方式取决于所用的 Bun：

| Bun | 构建方式 | 说明 |
| :--- | :--- | :--- |
| 带有预先编译器（`bun build --compile --aot`，撰写本文时仅 canary 版提供） | `--aot --trim --disallow-code-generation-from-strings` | 机器码、无 JIT、移除未使用的运行时 API，`eval()` / `new Function()` 会抛出异常。只能为当前平台构建。 |
| 其他版本，或使用 `--no-aot` / `--target <bun-target>` | `--minify --bytecode` | 带字节码缓存的 JIT 可执行文件。 |

使用 `--bun /path/to/bun` 可指定 `PATH` 之外的 Bun，使用 `--outfile <path>` 可指定输出路径。

`dist/` 下的脚本变为子命令：`batch-fast mcp`（默认）、`batch-fast session-start --format=claude|codex|text`、`batch-fast cli …`、`batch-fast host-rules <host>`。本页中凡是用 `bunx github:dalisoft/batch-fast mcp` 启动服务的地方，都可以改用该可执行文件的绝对路径：

```bash
claude mcp add batch-fast -- /path/to/batch-fast mcp
```

该可执行文件不会读取启动目录中的 `.env` 或 `bunfig.toml`。它不包含安装器（`mcp-config`、`install`、`doctor`）和 Antigravity 自动更新器：更新时替换文件即可。上文的插件与扩展仍然使用 `PATH` 中的 `bun` 启动服务。
