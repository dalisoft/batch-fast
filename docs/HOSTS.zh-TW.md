# 支援的 Agent

[English](HOSTS.md) · [简体中文](HOSTS.zh-CN.md) · 繁體中文

`batch-fast` 在所有受支援的 Agent 中提供同樣的 5 個工具（`batch_search`、`quick_outline`、`read_slices`、`apply_edits`、`run_checks`）。Google Antigravity 的安裝方式見 [README](../README.zh-TW.md#快速開始)；本頁介紹其餘宿主。每個宿主都會以其自身約定的方式取得三樣內容：

| 宿主 | 工具 | 路由指引 | 工作區快照 | 模型看到的工具名稱 |
| :--- | :--- | :--- | :--- | :--- |
| **Claude Code**（CLI、IDE、桌面版 *Code* 分頁） | 外掛內建 MCP 服務 | MCP `instructions` | `SessionStart` 鉤子 | `mcp__plugin_batch-fast_fast__<tool>`（外掛）/ `mcp__batch-fast__<tool>`（純 MCP） |
| **Claude Desktop**（Cowork / Agent 工作階段、Chat） | MCPB 擴充套件或 `claude_desktop_config.json` | MCP `instructions` | – | `batch-fast` 服務下的 `<tool>` |
| **Codex CLI / ChatGPT 桌面版** | 外掛或 `config.toml` | MCP `instructions` | `SessionStart` 鉤子 | `mcp__batch-fast__<tool>` |
| **OpenCode V2** | 伺服端外掛或 `mcp.servers` | MCP `instructions` | 外掛 `context` 鉤子 | `batch-fast_<tool>` |
| **Pi** | 擴充或 `mcp.json` | 擴充注入的提示詞規則 | 擴充，在首條提示之前 | `mcp__batch_fast__<tool>` |

路由指引依宿主客製：它使用該宿主自己的工具名稱，並讓單次小操作繼續使用原生工具（Claude Code 的 `Read`/`Edit`/`Bash`、Codex 的 `exec_command`/`apply_patch`、OpenCode 的 `read`/`edit`/`shell`、Pi 的 `read`/`edit`/`bash`）。batch-fast 只用於一次呼叫能取代多次呼叫的情境：兩次以上的搜尋、切片讀取、編輯或檢查。

背景自動更新器與 Antigravity 相容性提示僅在 Antigravity 中執行。在其他宿主中，更新由該宿主內建的外掛管理器或 `bunx` 完成。

**環境要求：** `PATH` 中有 [Bun](https://bun.com) >= 1.4.0（已在 1.4.5 上測試）。`ripgrep` 為選用項目。唯一的例外是 Claude Desktop 擴充套件包（`.mcpb`）：它由 Claude Desktop 內建的 Node.js 執行。

> [!NOTE]
> `batch-fast` 未發佈到 npm。下方指令直接從 GitHub 執行（`bunx github:dalisoft/batch-fast …`、`pi install git:github.com/dalisoft/batch-fast`），需要 `PATH` 中有 `git`。若已複製儲存庫，請使用「從本機複本」的寫法，或將 `bunx github:dalisoft/batch-fast` 替換為 `bun /path/to/batch-fast/scripts/install.mjs`。

> [!IMPORTANT]
> Bun 會讀取啟動目錄中的 `.env` 與 `bunfig.toml`，而 `bunfig.toml` 可以預先載入程式碼。外掛、擴充以及 `mcp-config` 輸出的所有設定都以 `bun --no-env-file --config=<外掛目錄>/bunfig.toml <外掛目錄>/dist/mcp-server.mjs` 啟動服務，其中的 `bunfig.toml` 是隨 batch-fast 發佈的空檔案，因此你所在的儲存庫無法改變服務的啟動方式。`bunx github:dalisoft/batch-fast mcp` 沒有這層保護：它在儲存庫目錄中執行。在不受信任的儲存庫中，請改用外掛或 `mcp-config` 的輸出（Codex 外掛透過 `bunx` 啟動服務；Codex 請使用 `mcp-config --host codex` 的輸出）。

---

## Claude Code

**外掛（工具 + 路由指引 + 快照鉤子）：**

```bash
claude plugin marketplace add dalisoft/batch-fast
```

```bash
claude plugin install batch-fast@batch-fast
```

在工作階段內對應的兩步是 `/plugin marketplace add dalisoft/batch-fast` 與 `/plugin install batch-fast@batch-fast`。

*從本機複本：* `claude --plugin-dir /path/to/batch-fast` 僅對單次工作階段生效；先執行 `claude plugin marketplace add /path/to/batch-fast` 再執行上面的安裝指令則長期生效。

外掛為其 MCP 服務設定了 `alwaysLoad: true`，因此 5 個工具的 Schema 會直接列出，而不會被延後到工具搜尋之後。

**純 MCP 服務（不裝外掛）：**

```bash
claude mcp add batch-fast -e BUN_JSC_useJIT=false -- bunx github:dalisoft/batch-fast mcp
```

路由指引仍透過 MCP `instructions` 下發。如需快照，把以下指令的輸出合併到 `.claude/settings.json`（專案層級）或 `~/.claude/settings.json`（使用者層級）：

```bash
bunx github:dalisoft/batch-fast mcp-config --host claude-code --hooks
```

## Claude Desktop

Claude Desktop 有三個入口，它們並不是同一個用戶端：

- **Code 分頁**執行的就是 Claude Code。安裝上面的 Claude Code 外掛即可，無需其他操作。
- **Cowork / Agent 工作階段**擁有 Claude Code 風格的檔案工具（`Read`、`Edit`、`Bash`），並從 Desktop 自己的設定載入服務。
- **Chat** 本身沒有檔案工具，因此 batch-fast 是它搜尋、讀取、編輯本機檔案或執行檢查的唯一途徑。

對於 Cowork 與 Chat，可以建置並安裝擴充套件：

```bash
bunx @anthropic-ai/mcpb pack . batch-fast.mcpb
```

然後開啟 **Settings → Extensions** 安裝 `batch-fast.mcpb`（擴充套件包由 Claude Desktop 內建的 Node.js 執行，無需 Bun）；或者把服務寫入 `claude_desktop_config.json`（**Settings → Developer → Edit Config**）：

```bash
bunx github:dalisoft/batch-fast mcp-config --host claude-desktop
```

輸出的設定會啟動 `bun`。如果 Claude Desktop 找不到它，請在 `command` 中填寫 `bun` 可執行檔的絕對路徑。

Desktop 不一定會向服務宣告工作區，因此這些入口的指引會要求模型在每次呼叫時傳入絕對路徑的 `cwd`。這裡沒有鉤子機制，所以沒有快照。

## Codex CLI / ChatGPT 桌面版

兩者都讀取 `~/.codex/config.toml`，設定一次即可同時生效。

**外掛（工具 + 路由指引 + 快照鉤子）：**

```bash
codex plugin marketplace add dalisoft/batch-fast
```

```bash
codex plugin add batch-fast@batch-fast
```

*從本機複本：* `codex plugin marketplace add /path/to/batch-fast`，然後執行同樣的 `plugin add`。

Codex 不會在 MCP 服務參數中展開外掛目錄，因此外掛透過 `bunx github:dalisoft/batch-fast mcp` 啟動服務。

**純 MCP 服務：** 把以下指令的輸出附加到 `~/.codex/config.toml`：

```bash
bunx github:dalisoft/batch-fast mcp-config --host codex
```

它會設定 `tool_timeout_sec = 180`。Codex 的預設值是 60 秒，短於 `run_checks` 一批最多可用的 150 秒，所以單獨使用 `codex mcp add` 會截斷耗時較長的檢查。

不裝外掛時如需快照，把以下指令的輸出合併到 `~/.codex/hooks.json`：

```bash
bunx github:dalisoft/batch-fast mcp-config --host codex --hooks
```

## OpenCode V2

**伺服端外掛（工具 + 快照）：**

複製儲存庫，然後在 `opencode.json` / `opencode.jsonc` 中指向該目錄：

```bash
git clone https://github.com/dalisoft/batch-fast.git
```

```json
{
  "plugins": ["/path/to/batch-fast"]
}
```

外掛以 `codemode: false` 註冊服務。Code Mode 是 V2 的預設模式，只能透過 `execute` 間接呼叫 MCP 工具；關閉後模型可以直接呼叫 `batch-fast_batch_search` 等工具。如果你已自行設定了名為 `batch-fast` 的服務，外掛不會更動它。

選項寫法為 `{ "package": "/path/to/batch-fast", "options": { … } }`：

| 選項 | 作用 |
| :--- | :--- |
| `mcp: false` | 不註冊 MCP 服務 |
| `snapshot: false` | 不加入工作區快照 |
| `tools: ["batch_search", "run_checks"]` | 僅公開部分工具 |
| `codemode: true` | 讓服務保留在 Code Mode 中 |

**純 MCP 服務：** 把以下指令的輸出合併到你的設定：

```bash
bunx github:dalisoft/batch-fast mcp-config --host opencode
```

## Pi

**擴充（工具 + 路由規則 + 快照）：**

```bash
pi install git:github.com/dalisoft/batch-fast
```

*從本機複本：* `pi install /path/to/batch-fast`，或用 `pi -e /path/to/batch-fast/hosts/pi.mjs` 暫時載入一次。

擴充以 `direct` 方式公開服務。Pi 預設的 `codemode` 公開方式不會向模型宣告 MCP 工具，而且 Pi 不會為直接公開的工具顯示 MCP `instructions`，因此擴充會為每個已啟用的 batch-fast 工具加入一條提示詞規則。快照只在新工作階段的首條提示之前注入一次；恢復或分叉的工作階段沿用其記錄中已有的快照。

**純 MCP 服務（僅工具）：**

```bash
pi mcp add batch-fast --exposure direct --env BUN_JSC_useJIT=false -- bunx github:dalisoft/batch-fast mcp
```

不使用擴充時，請自行把路由規則加入 `AGENTS.md`：

```bash
bunx github:dalisoft/batch-fast mcp-config --host pi --rules
```

---

## 開關

| 變數 | 作用 |
| :--- | :--- |
| `BATCH_FAST_HOST=<host>` | 覆蓋宿主識別結果（`claude-code`、`claude-desktop`、`codex`、`opencode`、`pi`、`generic`、`antigravity`）。預設依據 MCP 用戶端名稱識別。 |
| `BATCH_FAST_INSTRUCTIONS=off` | 不下發 MCP `instructions` / Pi 提示詞規則 |
| `BATCH_FAST_SNAPSHOT=off` | 不產生工作區快照 |
| `BATCH_FAST_TOOLS=<list>` | 僅公開部分工具（等同 `--tools`） |
| `BATCH_FAST_DISABLE_VERIFY=1` | 拒絕 `apply_edits` 的 `verify` 指令（等同 `--disable-verify`） |
| `BATCH_FAST_INPROCESS_SEARCH=off` | `batch_search` 的文字搜尋全部交給 ripgrep（預設會在服務程序內直接回答小範圍搜尋） |
| `BUN_JSC_useJIT=true` | 為服務重新開啟 Bun 的 JIT 編譯器。啟動設定預設為 `false`：峰值記憶體約為原來的三分之一，CPU 時間約多三分之一（見 [BENCHMARK.zh-TW.md](BENCHMARK.zh-TW.md#記憶體)）。在服務設定的 `env` 中設定；Pi 與 OpenCode 外掛則在啟動 Agent 的環境中設定。服務不會把該變數傳給它啟動的指令 |
| `BATCH_FAST_ALLOW_CUSTOM_REPO=1` | 僅用於 Antigravity 更新器：允許使用 `https://github.com/<owner>/<repo>` 以外的更新位址 |

`bunx github:dalisoft/batch-fast mcp-config --host <host> --rules` 會以 Markdown 輸出指定宿主的路由規則，適用於希望把規則放在 `AGENTS.md` / `CLAUDE.md` 中的宿主或情境。加上 `--tools <list>` 可與工具子集保持一致。

## 獨立可執行檔（實驗性）

`bun run build:bin` 把 batch-fast 編譯為單一可執行檔，適用於沒有 Bun 的機器。它尚未包含在任何發行版本中，需要在複製的儲存庫裡自行建置：

```bash
bun run build:bin
```

產物為 `dist-bin/batch-fast-<platform>-<arch>`。實際的建置方式取決於所用的 Bun：

| Bun | 建置方式 | 說明 |
| :--- | :--- | :--- |
| 具備預先編譯器（`bun build --compile --aot`，撰寫本文時僅 canary 版提供） | `--aot --trim --disallow-code-generation-from-strings` | 機器碼、無 JIT、移除未使用的執行階段 API，`eval()` / `new Function()` 會擲出例外。只能為目前平台建置。 |
| 其他版本，或使用 `--no-aot` / `--target <bun-target>` | `--minify --bytecode` | 帶位元組碼快取的 JIT 可執行檔。 |

使用 `--bun /path/to/bun` 可指定 `PATH` 以外的 Bun，使用 `--outfile <path>` 可指定輸出路徑。

`dist/` 下的腳本變為子指令：`batch-fast mcp`（預設）、`batch-fast session-start --format=claude|codex|text`、`batch-fast cli …`、`batch-fast host-rules <host>`。本頁中凡是以 `bunx github:dalisoft/batch-fast mcp` 啟動服務的地方，都可以改用該可執行檔的絕對路徑：

```bash
claude mcp add batch-fast -- /path/to/batch-fast mcp
```

該可執行檔不會讀取啟動目錄中的 `.env` 或 `bunfig.toml`。它不包含安裝器（`mcp-config`、`install`、`doctor`）與 Antigravity 自動更新器：更新時替換檔案即可。上文的外掛與擴充仍然使用 `PATH` 中的 `bun` 啟動服務。
