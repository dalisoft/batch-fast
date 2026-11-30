<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-light.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/logo-dark.svg" />
  <img src="assets/logo.svg" alt="batch-fast logo" width="80" />
</picture>

# batch-fast

**[agy-fast](https://github.com/INK-Q/agy-fast) 的分支，適用於多種 AI Agent：透過 MCP 為 Antigravity、Claude Code、Claude Desktop、Codex、OpenCode 與 Pi 提供批次搜尋、編輯與檢查。**

[![版本](https://img.shields.io/github/v/tag/dalisoft/batch-fast?label=version&sort=semver&style=flat-square&color=38BDF8&labelColor=0F172A)](CHANGELOG.md)
[![GitHub Stars](https://img.shields.io/github/stars/dalisoft/batch-fast?style=flat-square&color=FACC15&labelColor=0F172A)](https://github.com/dalisoft/batch-fast/stargazers)
[![Bun >= 1.4](https://img.shields.io/badge/bun-%3E%3D1.4-22C55E?style=flat-square&logo=bun&logoColor=white&labelColor=0F172A)](#快速開始)
[![零執行階段依賴](https://img.shields.io/badge/runtime%20deps-0-38BDF8?style=flat-square&labelColor=0F172A)](#工作原理)
[![支援平台](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-64748B?style=flat-square&labelColor=0F172A)](#快速開始)
[![MIT 協議](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square&labelColor=0F172A)](LICENSE)

[English](README.md) · [簡體中文](README.zh-CN.md) · 繁體中文 · [快速開始](#快速開始) · [實測資料](#實測資料) · [MCP 工具](#5-個核心-mcp-工具) · [效能分析報告](docs/ANALYSIS_REPORT.zh-CN.md) · [更新日誌](CHANGELOG.md)

</div>

<br />

**`batch-fast`** 是一款面向**多種 AI Agent**（Google Antigravity、Claude Code、Claude Desktop、Codex CLI / ChatGPT 桌面版、OpenCode V2 與 Pi）的零依賴、合規本機 [MCP](https://modelcontextprotocol.io/) 加速外掛。它透過單次本機呼叫合併高頻程式碼搜尋、多語言符號大綱擷取、跨檔案原子編輯與並行建置／測試，並在工作階段啟動時注入 `<50 ms` 的工作區快照，顯著降低任務耗時、Token 折算額度與上傳流量——同時**完全無侵入**，不影響 Agent 原生介面、Diff 差異比較視窗、檔案修改列表、檢查點或安全驗證。下方數據均在 Antigravity 工作階段中實測。

| 每 10 次操作所需的模型回合數 | 綜合折算 Token 額度 | 工具回傳的上傳位元組 | 磁碟寫入溢出與原生 UI 影響 |
| :---: | :---: | :---: | :---: |
| **-33.7%**<br><sub>`≥150k` 長上下文 `-38.2%` · 子代理 `-58.8%`</sub> | **-31.5%**<br><sub>`≥150k` 長上下文 `-36.5%` · 子代理 `-54.0%`</sub> | **-39.7%**<br><sub>未命中快取新增輸入 `-53.7%`</sub> | **0**<br><sub>`≤8.8 KB` 硬上限 · 原生 Diff 與 UI 零影響</sub> |

<p align="center">
  <img src="assets/demo-three-way-zh-tw.svg" alt="同一多檔案任務的三種設定：Antigravity 內建工具需要 6 輪、48.2s；agy-fast 0.3.3 與 batch-fast 都只需 2 輪、14.1s，batch-fast 的伺服器啟動 23 ms（agy-fast 64 ms）、峰值記憶體 59 MB（162 MB），並可在 5 個代理中執行" width="100%" />
</p>

## 快速開始

**環境要求：`PATH` 中有 [Bun](https://bun.com) >= 1.4.0**（已在 1.4.5 上測試；無需執行 `bun install`，儲存庫已附帶未混淆的零依賴單一檔案 ESM 產物 `dist/*.mjs`）。可選安裝 [`ripgrep` (`rg`)](https://github.com/BurntSushi/ripgrep) 進一步加速程式碼搜尋（未安裝時自動回退至內建的純 JavaScript 並行遍歷）。唯一的例外是 Claude Desktop 擴充套件包（`.mcpb`）：它由 Claude Desktop 內建的 Node.js 執行，無需安裝 Bun。

### 支援的 AI Agent

| Agent | 安裝方式 |
| :--- | :--- |
| **Google Antigravity**（CLI `agy`、Desktop 2.0、IDE） | 見下方[一行指令安裝](#antigravity一行指令安裝) |
| **Claude Code**（CLI、IDE、桌面版 *Code* 分頁） | `claude plugin marketplace add dalisoft/batch-fast`，然後 `claude plugin install batch-fast@batch-fast` |
| **Claude Desktop**（Cowork、Chat） | `bunx @anthropic-ai/mcpb pack . batch-fast.mcpb`，或 `bunx github:dalisoft/batch-fast mcp-config --host claude-desktop` |
| **Codex CLI / ChatGPT 桌面版** | `codex plugin marketplace add dalisoft/batch-fast`，然後 `codex plugin add batch-fast@batch-fast`，或 `bunx github:dalisoft/batch-fast mcp-config --host codex` |
| **OpenCode V2** | 複製儲存庫後在 `opencode.json` 中設定 `"plugins": ["/path/to/batch-fast"]`，或 `bunx github:dalisoft/batch-fast mcp-config --host opencode` |
| **Pi** | `pi install git:github.com/dalisoft/batch-fast`，或 `bunx github:dalisoft/batch-fast mcp-config --host pi` |
| 其他 MCP 宿主 | `bunx github:dalisoft/batch-fast mcp`（見「更多安裝方式」） |

每個 Agent 都會取得針對其原生工具撰寫的路由指引（單次小操作仍使用 Agent 內建的讀取／編輯／Shell 工具），並在支援鉤子的宿主中注入工作區快照。詳情與純 MCP 方案見 **[docs/HOSTS.zh-TW.md](docs/HOSTS.zh-TW.md)**。

### Antigravity：一行指令安裝

自動將必要執行檔案安裝至 `~/.gemini/config/plugins/batch-fast`，若本機存在 `agy` CLI 則自動執行嚴格驗證與啟用，並完成 MCP 與 `SessionStart` 即時自檢：

**macOS / Linux：**

```bash
curl -fsSL https://raw.githubusercontent.com/dalisoft/batch-fast/main/install.sh | sh
```

**Windows（PowerShell）：**

```powershell
irm https://raw.githubusercontent.com/dalisoft/batch-fast/main/install.ps1 | iex
```

**跨平台通用（透過 `bunx` 直接從 GitHub 執行）：**

```bash
bunx github:dalisoft/batch-fast install
```

> [!TIP]
> **Desktop 2.0 / IDE 啟用提示：** 開啟 Antigravity 側邊欄的 **Customizations → Installed**，確認 `batch-fast` 已處於開啟狀態，然後開啟一個**新工作階段**即可啟用啟動快照鉤子與 MCP 工具。
>
> **以無需審批模式啟動 `agy` CLI（可選）：** 如果希望在 CLI 中連續呼叫 `batch-fast` 等工具而不必每次手動確認審批，可使用官方參數啟動：
>
> ```bash
> agy --dangerously-skip-permissions
> ```
>
> *（該參數會自動批准所有工具權限請求且不再彈窗詢問，建議僅在受信任的程式碼儲存庫中使用，或配合 `--sandbox` 一起啟用。）*

<details>
<summary>更多安裝方式（<code>bunx</code> 獨立 MCP 服務、本機複製、直接複製至外掛目錄、<code>agy</code> 官方 CLI、按專案團隊共享、讓 Antigravity 自動安裝）</summary>

#### 獨立純 MCP 服務（任意標準 MCP 用戶端）

上表未提供專用安裝套件的宿主，可透過 `bunx` 直接掛載純 MCP Stdio 服務：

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

可選參數：傳入 `"--tools", "batch_search,quick_outline,run_checks"` 按需暴露工具子集，傳入 `"--schema-compat=minimal"` 配合嚴格 JSON Schema 子集宿主，或執行 `bunx github:dalisoft/batch-fast mcp-config --rules` 輸出宿主無關的精簡路由規則。

> `bunx` 在宿主啟動它的目錄中執行，而 Bun 會讀取該目錄中的 `.env` 與 `bunfig.toml`。在不受信任的儲存庫中，請改用 `bunx github:dalisoft/batch-fast mcp-config` 輸出的設定；它以 `--no-env-file` 和 batch-fast 內建的空 `bunfig.toml` 啟動 Bun（詳見 [docs/HOSTS.zh-TW.md](docs/HOSTS.zh-TW.md)）。

#### 本機複製安裝（跨平台通用）

```bash
git clone https://github.com/dalisoft/batch-fast.git
cd batch-fast
bun scripts/install.mjs install
```

#### 直接複製到 Antigravity 外掛目錄（無需腳本）

Antigravity 會自動發現 `~/.gemini/config/plugins/` 下的外掛：

```bash
# macOS / Linux
git clone https://github.com/dalisoft/batch-fast.git ~/.gemini/config/plugins/batch-fast
```

```powershell
# Windows (PowerShell)
git clone https://github.com/dalisoft/batch-fast.git "$env:USERPROFILE\.gemini\config\plugins\batch-fast"
```

#### 使用 `agy` 官方 CLI 安裝

```bash
agy plugin install /path/to/batch-fast
agy plugin enable batch-fast
```

#### 按專案安裝（適合團隊儲存庫共享）

僅安裝到指定程式碼儲存庫的 `.agents/plugins/batch-fast`：

```bash
bun scripts/install.mjs install --project /path/to/your-repo
```

#### 直接讓 Antigravity 自動安裝

將以下指令直接傳送給 Antigravity：

```text
請將 https://github.com/dalisoft/batch-fast.git 複製到 ~/.gemini/config/plugins/batch-fast，執行 `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs doctor` 驗證可用性，並啟用 batch-fast 外掛。
```

</details>

## 工作原理

基於 **55 個真實 Antigravity 工作階段**（**8,446 輪模型呼叫**、**17,302 次工具呼叫**、**55.25 小時**純單 Agent 活躍時間，詳見脫敏報告 [docs/ANALYSIS_REPORT.zh-CN.md](docs/ANALYSIS_REPORT.zh-CN.md)）的定量分析，任務慢的根因通常並非模型解碼速度，而是 4 項結構性開銷：

| 實測效能瓶頸 | 定量開銷 | `batch-fast` 的解決方案 |
| :--- | :--- | :--- |
| **每輪固定首字等待（TTFT）** | 中位數 `~6.1 秒`（佔中位數輪次約 `79%`；`68.1%` 輪次輸出 `<700` tokens） | 單次 MCP 呼叫平均打包 **4.89** 個邏輯操作（子代理達 **5.95×**），大幅削減無效往返輪次（每輪 `~6–8 秒`） |
| **工具序列驗證與細粒度拆分** | `52.5%` 的 `edit_file` 是同輪同檔案拆分；`46.3%` 的 `run_command` 是唯讀搜尋（中位數 `~2.0 秒` vs 本機 `rg` `2.1 ms`） | 在本機常駐 Stdio MCP 中一次合併最多 20 條搜尋、50 個檔案編輯 + `verify` 或 12 條並行檢查指令 |
| **工作階段冷啟動探索耗時** | 前 3 輪平均花費 **49.2 秒**檢查目錄結構、git 狀態與腳本 | `SessionStart` 鉤子僅在啟動時執行一次（`~35–50 ms`），注入 `≤1.5 KB` 精簡工作區快照 |
| **上下文膨脹與快取失效** | `read_file` 佔工具回傳體積的 **81.9%**；`>60 秒` 間隔使快取失效比例從 `1.4%` 飆升至 `15.9%–93.8%` | 先擷取符號大綱再並行精確讀取、全工具維持 `≤8.8 KB` UTF-8 內聯上限（杜絕 `output.txt` 磁碟溢寫）並隔離多模態截圖 |

### 混合執行架構

`batch-fast` 不會取代 Agent 原本就極快的原生讀取，而是將「批次合併型操作」交給本機 MCP，同時把小檔案與已知行段直接路由給 Agent 的原生讀取工具。下圖以 Antigravity 為例，即本機白名單內建 `read_file`（`~7 ms`、單次 `46 KB` 內聯、無需遠端驗證）：

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-zh-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-zh-light.svg" />
    <img alt="batch-fast 混合執行架構圖" src="assets/architecture-zh-light.svg" width="100%" />
  </picture>
</p>

### 外掛組成

| 模組 | 檔案路徑 | 作用 |
| :--- | :--- | :--- |
| **原生外掛清單** | [`plugin.json`](plugin.json) | 符合官方規範的中繼資料，通過 `agy plugin validate --strict` 零警告驗證 |
| **本機常駐 MCP 服務** | [`mcp_config.json`](mcp_config.json) → [`dist/mcp-server.mjs`](dist/mcp-server.mjs) | 在本機常駐執行，在 `batch-fast_fast` 下以急載入（`"eager": true`）暴露 5 個強型別合併工具 |
| **工作階段啟動快照鉤子** | [`hooks.json`](hooks.json) → [`dist/session-start.mjs`](dist/session-start.mjs) | 僅在 `SessionStart` 執行一次（`~35–50 ms`，內建 `250 ms` 掃描熔斷與系統/使用者目錄黑名單），注入 `≤1.5 KB` 專案/Git/目錄快照 |
| **工具路由與衛生規則** | [`rules/AGENTS.md`](rules/AGENTS.md) | 約 `6.2 KB` 精簡路由規則，內聯參數簽名（支援自訂 `rules/AGENTS.local.md`，需帶 `trigger: always_on` frontmatter，更新與重新安裝自動保留） |
| **背景自動更新器** | [`dist/updater.mjs`](dist/updater.mjs) | 4 小時分離式背景檢查，先暫存執行 MCP 冒煙驗證再原子替換 |
| **離線基準測試工具** | [`dist/benchmark.mjs`](dist/benchmark.mjs) | 本機解析 `transcript.jsonl` 並輸出單次指標或前後 A/B 比較 |

## 實測資料

以下資料由上游 [`agy-fast`](https://github.com/INK-Q/agy-fast) 在分支之前於 Google Antigravity 中蒐集。基於連續 **10 天脫敏真實編碼軌跡** 統計（**14 場基線主工作階段 / 5,771 輪** vs. **7 場啟用 `agy-fast` 主工作階段 / 901 輪**，以及 **104 場基線 vs. 4 場外掛子代理工作階段**；已剝離全部儲存庫名、路徑與工作階段標識），`agy-fast` 單次呼叫平均打包 **4.89 個邏輯操作**（子代理達 **5.95×**）：

| 核心指標 *（按「單位有效操作」正規化）* | 主工作階段 · 基線 | 主工作階段 · `agy-fast` | 主工作階段 · `batch-fast` ¹ | 變化 *（`agy-fast` 對比基線）* | `≥150k` 長上下文主工作階段 | 子代理 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型輪次** | 5.23 輪 | **3.47 輪** | *3.47 輪* | **-33.7%** | **-38.2%** | **-58.8%** |
| **每 10 操作上行請求數** *（LLM + 遠端驗證）* | 9.82 次 | **6.05 次** | *6.05 次* | **-38.4%** | **-42.6%** | **-62.0%** |
| **Prompt Cache 命中率** *（失效尖峰佔比）* | 89.6% *(7.5%)* | **94.0%** *(4.8%)* | *94.0%* | **+4.4 pp** | **95.0%** *(3.3%)* | 92.4% *(2.8%)* |
| **每操作全價新增輸入（未命中快取）** | 10,413 tok | **4,822 tok** | *4,838 tok* | **-53.7%** | **-61.5%** | **-51.3%** |
| **每操作綜合折算額度** *（權重 1 : 0.1 : 5）* | 22,458 eq | **15,387 eq** | *15,442 eq* | **-31.5%** | **-36.5%** | **-54.0%** |
| **每操作工具回傳的上傳位元組** *（本機實測）* | 5.06 KB | **3.05 KB** | *3.05 KB* | **-39.7%** | **-42.6%** | **-13.3%** |
| **每操作增量新增文字上傳** *（增量同步口徑）* | 35.6 KB | **16.5 KB** | *16.6 KB* | **-53.7%** | **-61.6%** | **-51.3%** |
| **每操作全量歷史文字上傳** *（無狀態重傳估算）* | 342.2 KB | **276.2 KB** | *277.2 KB* | **-19.3%** | **-21.9%** | **-58.9%** |

¹ **推算值，並非實測。** 目前沒有記錄過 `batch-fast` 的編碼工作階段。每個數值都是上游實測的 `agy-fast` 數值，乘以 `batch-fast` 與 `agy-fast` 0.3.3 以 Antigravity 用戶端身分執行同一組腳本工作階段時的比值（見[依代理劃分的模擬工作階段](#依代理劃分的模擬工作階段)）。兩者相差不到 0.5%：輪次與請求數完全相同，`batch-fast` 因工具清單、規則和啟動快照略長而多出約 0.4% 的輸入。在 Antigravity 上 `batch-fast` 並不會改善這些數字；它改變的是伺服器本身（見[伺服器基準測試](#伺服器基準測試agy-fast-033-與-batch-fast)）以及可執行的代理範圍。

**`v0.2.x` 生產實測亮點：**

- **連續 134 次 MCP 呼叫 `0` 次磁碟溢寫**：所有工具輸出均限制在 `≤8.8 KB` UTF-8 內嵌上限內，徹底消除輸出寫入檔案 `output.txt` 帶來的二次讀取損耗。
- **有效吞吐 `+75%`（`35.1 → 61.5 tok/s`），`>60s` 嚴重卡頓從 `31.2%` 降至 `7.4%`**：在同一場跨版本長工作階段前後對照（99 輪 vs. 374 輪）中，啟用多模態隔離規則後主編碼工作階段載入截圖數降至 `0`，避開 `>180k` 上下文多模態 TTFT 懸崖。
- **`0` 次懶載入 Schema 盲讀**：在 [`rules/AGENTS.md`](rules/AGENTS.md) 內聯緊湊 Schema，跳過額外讀取 `mcp/batch-fast_fast/*.json` 的輪次。

<details>
<summary>統計口徑、多權重敏感性驗證與固定 Prompt 開銷說明</summary>

- **邏輯操作正規化**：1 次含 5 個查詢的 `batch_search` 計 5 個操作，1 次含 6 處 hunk + `verify` 的 `apply_edits` 計 7 個操作，內建 `read_file`/`edit_file`/`run_command` 計 1 個操作，確保按「同等實際工作量」公平比較。
- **多權重敏感性驗證**：標準權重（未快取輸入 `1.0` : 快取讀 `0.1` : 輸出 `5.0`）下主工作階段省 **31.5%**（`≥150k` 長上下文省 **36.5%**）；換用保守快取折扣（`1 : 0.25 : 4` → **-25.8%**）或高輸出權重（`1 : 0.1 : 8` → **-29.4%**）結論一致。
- **固定 Prompt 開銷**：`rules/AGENTS.md` + `SessionStart` 快照每工作階段合計僅增加 **~1.7k tokens**（第 2 輪起命中快取，每輪約 `170` eq tokens）；只要省掉 **1 次多餘輪次**（`~44k` eq tokens）或 1 次大檔案盲讀即可回本 **20 倍以上**。

</details>

### 依代理劃分的模擬工作階段

為了在每個代理中以相同條件比較三種設定，`bun run bench:sessions` 把三個腳本任務（本儲存庫上的 **68 個邏輯操作**）各執行三遍：僅用代理的內建工具（每輪最多兩次呼叫）、每一步一次 `agy-fast` 0.3.3 呼叫、每一步一次 `batch-fast` 呼叫。**全程沒有模型參與。** 呼叫由固定腳本決定並實際執行，結果大小為實測，Token 由位元組數估算。每場工作階段都寫成離線分析器可讀取的 `transcript.jsonl`，路徑、名稱與文字在產生時即被替換。

這些是模擬數字，不是帶模型的真實工作階段。腳本會把每一步允許的操作全部打包，因此收益是上限：模擬給出輪次 **-50%**，而上游在真實工作階段中測得 **-33.7%**。方法與假設見 [docs/BENCHMARK.zh-TW.md](docs/BENCHMARK.zh-TW.md#模擬工作階段)。

**Antigravity**

| 核心指標 *（按「單位有效操作」正規化）* | 基線 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型輪次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **每 10 操作上行請求數（LLM + 遠端驗證）** | 9.12 | **5.74** | **5.74** | -37.1% | -37.1% |
| **Prompt Cache 命中率（模型估算）** | 90.7% | **83.8%** | **83.8%** | -6.9 pp | -6.9 pp |
| **每操作全價新增輸入（未命中快取）** | 2,035 tok | **997 tok** | **1,000 tok** | -51.0% | -50.8% |
| **每操作綜合折算額度（權重 1 : 0.1 : 5）** | 4,365 eq | **1,741 eq** | **1,747 eq** | -60.1% | -60.0% |
| **每操作工具回傳的上傳位元組（實測）** | 4.82 KB | **0.89 KB** | **0.89 KB** | -81.6% | -81.6% |
| **每操作增量新增文字上傳** | 6.8 KB | **3.3 KB** | **3.3 KB** | -51.0% | -50.8% |
| **每操作全量歷史文字上傳** | 73.2 KB | **20.6 KB** | **20.7 KB** | -71.8% | -71.7% |

**Claude Code**

| 核心指標 *（按「單位有效操作」正規化）* | 基線 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型輪次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache 命中率（模型估算）** | 90.7% | **83.8%** | **83.7%** | -6.9 pp | -7.0 pp |
| **每操作全價新增輸入（未命中快取）** | 2,114 tok | **983 tok** | **937 tok** | -53.5% | -55.7% |
| **每操作綜合折算額度（權重 1 : 0.1 : 5）** | 4,501 eq | **1,722 eq** | **1,649 eq** | -61.7% | -63.4% |
| **每操作工具回傳的上傳位元組（實測）** | 5.09 KB | **0.89 KB** | **0.89 KB** | -82.5% | -82.5% |
| **每操作增量新增文字上傳** | 7.1 KB | **3.3 KB** | **3.1 KB** | -53.5% | -55.7% |
| **每操作全量歷史文字上傳** | 75.7 KB | **20.3 KB** | **19.2 KB** | -73.2% | -74.6% |

**Codex**

| 核心指標 *（按「單位有效操作」正規化）* | 基線 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型輪次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache 命中率（模型估算）** | 90.8% | **83.8%** | **83.7%** | -7.0 pp | -7.1 pp |
| **每操作全價新增輸入（未命中快取）** | 1,858 tok | **982 tok** | **937 tok** | -47.1% | -49.6% |
| **每操作綜合折算額度（權重 1 : 0.1 : 5）** | 4,005 eq | **1,716 eq** | **1,645 eq** | -57.2% | -58.9% |
| **每操作工具回傳的上傳位元組（實測）** | 4.24 KB | **0.89 KB** | **0.89 KB** | -79.1% | -79.1% |
| **每操作增量新增文字上傳** | 6.2 KB | **3.3 KB** | **3.1 KB** | -47.1% | -49.6% |
| **每操作全量歷史文字上傳** | 67.4 KB | **20.3 KB** | **19.2 KB** | -69.9% | -71.5% |

**OpenCode**

| 核心指標 *（按「單位有效操作」正規化）* | 基線 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型輪次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache 命中率（模型估算）** | 90.7% | **83.8%** | **83.7%** | -6.9 pp | -7.0 pp |
| **每操作全價新增輸入（未命中快取）** | 2,111 tok | **982 tok** | **936 tok** | -53.5% | -55.7% |
| **每操作綜合折算額度（權重 1 : 0.1 : 5）** | 4,479 eq | **1,713 eq** | **1,640 eq** | -61.8% | -63.4% |
| **每操作工具回傳的上傳位元組（實測）** | 5.09 KB | **0.89 KB** | **0.89 KB** | -82.5% | -82.5% |
| **每操作增量新增文字上傳** | 7.0 KB | **3.3 KB** | **3.1 KB** | -53.5% | -55.7% |
| **每操作全量歷史文字上傳** | 75.6 KB | **20.3 KB** | **19.2 KB** | -73.2% | -74.6% |

**Pi**

| 核心指標 *（按「單位有效操作」正規化）* | 基線 | `agy-fast` 0.3.3 | `batch-fast` | Δ `agy-fast` 0.3.3 | Δ `batch-fast` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **每 10 操作所需模型輪次** | 6.18 | **3.09** | **3.09** | -50.0% | -50.0% |
| **Prompt Cache 命中率（模型估算）** | 90.8% | **83.8%** | **83.7%** | -7.0 pp | -7.1 pp |
| **每操作全價新增輸入（未命中快取）** | 1,857 tok | **982 tok** | **938 tok** | -47.1% | -49.5% |
| **每操作綜合折算額度（權重 1 : 0.1 : 5）** | 4,001 eq | **1,713 eq** | **1,644 eq** | -57.2% | -58.9% |
| **每操作工具回傳的上傳位元組（實測）** | 4.24 KB | **0.89 KB** | **0.89 KB** | -79.1% | -79.1% |
| **每操作增量新增文字上傳** | 6.2 KB | **3.3 KB** | **3.1 KB** | -47.1% | -49.5% |
| **每操作全量歷史文字上傳** | 67.4 KB | **20.3 KB** | **19.2 KB** | -69.9% | -71.4% |

- **`batch-fast` 與 `agy-fast` 的打包方式相同**，所以輪次與結果大小一致。在 Antigravity 之外輸入少 4–5%，原因在於引導文字：`batch-fast` 透過 MCP 傳送約 1.5 KB 的路由引導，而 `agy-fast` 只支援 Antigravity，這裡按其 6.2 KB 的規則檔計入。
- **工具回傳量的差距大部分來自大綱。** 沒有伺服器時腳本讀取整個檔案（最多 800 行），而伺服器回傳的是大綱；這佔 68 個操作中的 9 個。
- **快取命中率是模型估算值，方向與真實測量相反。** 模型假設快取完美命中，輪次越少，未快取的首輪佔比越大。上游在真實工作階段中測得 **+4.4 pp**。
- **上行請求數**只出現在 Antigravity 中：它在執行前會對編輯、Shell 命令和伺服器呼叫做遠端驗證。

### 伺服器基準測試：`agy-fast` 0.3.3 與 `batch-fast`

上表統計的是模型輪次與 Token。這裡測量的是 MCP 伺服器本身，不涉及模型：相同的 11 種工具呼叫各執行 40 次，對象是本儲存庫（91 個檔案，4.2 MB），機器為 Apple M1 Max。`agy-fast` 0.3.3 依上游的方式執行在 Node.js 26.13.1 上；`batch-fast` 依各外掛套件的啟動方式（關閉 JIT）執行在 Bun 1.4.5 上，以及作為以 Bun canary `1.4.6-canary.1+618c2546e`（`--aot --trim`）建置的獨立執行檔執行。

| 指標 | `agy-fast` 0.3.3 · Node | `batch-fast` · Bun | `batch-fast` · Bun AoT 執行檔 |
| :--- | ---: | ---: | ---: |
| 啟動 + 交握 | 64.1 ms | 22.7 ms | **12.2 ms** |
| 1 個文字查詢，單一目錄 | 16.6 ms | 1.9 ms | **1.2 ms** |
| 1 個文字查詢，整個儲存庫 | 17.1 ms | 3.9 ms | **2.6 ms** |
| 1 個正規表示式查詢，單一目錄 | 20.2 ms | 7.2 ms | **7.1 ms** |
| 一次呼叫 6 個文字查詢 | 22.6 ms | 10.3 ms | **4.6 ms** |
| 一次呼叫 `glob` + `git status` | 11.3 ms | 10.6 ms | 10.5 ms |
| `quick_outline`：最大的 3 個原始檔*（重複呼叫）* | 15.1 ms | 1.2 ms | **0.7 ms** |
| `run_checks`：2 條 Shell 指令 | 3.5 ms | 3.1 ms | 2.9 ms |
| **全部 440 次呼叫的總耗時** | 6.26 s | 2.51 s | **1.72 s** |
| **CPU 時間**（使用者態 + 核心態，含子行程） | 11.06 s | 4.06 s | **2.50 s** |
| 啟動後**閒置記憶體**（RSS） | 46 MB | **24 MB** | 29 MB |
| 呼叫期間**記憶體峰值**（RSS） | 162 MB | **59 MB** | 116 MB |

沒有更好的地方：`glob` + `git status` 與 `run_checks` 受限於它們啟動的行程；超過 400 個檔案或 6 MiB 的目錄樹的全儲存庫文字搜尋會交給 ripgrep，耗時與 `agy-fast` 相同。外掛的啟動設定**關閉了 Bun 的 JIT 編譯器**（`BUN_JSC_useJIT=false`）：開啟 JIT 時，Bun 完成 440 次呼叫只需 1.90 s、CPU 時間 2.98 s，但峰值達 193 MB，比基準線高 19%。關閉 JIT 後有兩處比基準線慢：`apply_edits`（1.2 ms 對 0.4 ms），以及新啟動的伺服器行程中大型檔案的首次大綱（78 ms 對 40 ms）。僅一台機器，macOS arm64；未測量 Linux 與 Windows。

測試環境、方法、全部五種設定、依呼叫類型的記憶體表以及重現指令見 [docs/BENCHMARK.zh-TW.md](docs/BENCHMARK.zh-TW.md)。

### 本機離線驗證你自己的日誌（零資料上傳）

```bash
# 統計本機全部 Antigravity 歷史軌跡的基線指標
node dist/benchmark.mjs analyze --local

# 僅分析最近修改的 10 個本機工作階段
node dist/benchmark.mjs analyze --local --recent 10

# 按外掛安裝時間切分（相容舊對話續聊），比較「已用 vs 未用 batch-fast」
node dist/benchmark.mjs analyze --local --since 2026-11-19T12:51:00+08:00 --split-usage

# 比較同一任務啟用外掛前後的指標變化
node dist/benchmark.mjs compare --before ./before/transcript.jsonl --after ./after/transcript.jsonl
```

## 5 個核心 MCP 工具

| 任務場景 | 推薦工具 | 核心原因 |
| :--- | :--- | :--- |
| 執行 ≥2 條文字、正則、Glob、模糊路徑或唯讀 Git 查詢 | **`batch_search`** | 1 次呼叫並行跑最多 20 條查詢（本機 `<70 ms`） |
| 摸清未知大檔案結構（單檔案 `>800` 行，或 `≥3` 個 `>300` 行檔案） | **`quick_outline`** *（或 **`read_slices`**）* | 扁平 `paths` 參數一次擷取最多 40 個檔案符號大綱，避免盲讀整檔案 |
| 讀取 `1–2` 個檔案（`<=800` 行）或已知行號區間 | 內建 `read_file` | 本機白名單直放（`~7 ms`、單次 `46 KB / 800 行`、無需安全驗證） |
| 同輪多處/跨檔案編輯，或「編輯 + 驗證」 | **`apply_edits`** | 原子或 `bestEffort` 寫入檔案 + 可選內聯 `verify` |
| 執行 ≥2 條獨立建置、檢查、測試或診斷指令 | **`run_checks`** | 受控並行執行，頭尾折疊擷取核心報錯與測試彙總 |

> [!NOTE]
> **Antigravity 急載入：** 在 Antigravity 中，`batch-fast` 提供 `hooks.json` 鉤子、`rules/AGENTS.md` 規則、安裝腳本與零延遲自動更新器。急載入模式下，宿主會為每次 `mcp_batch-fast_fast_*` 呼叫注入必填參數 `toolSummary`（詳見 [`rules/AGENTS.md` Rule 1](rules/AGENTS.md)）；該注入是 Antigravity 急載入行為——懶載入 `call_mcp_tool` 呼叫與獨立 MCP 宿主不受影響。請附帶該參數（一段簡短的呼叫目的說明），否則首輪呼叫會直接報 `missing property 'toolSummary'`。
>
> **其他 Agent（Claude Code、Claude Desktop、Codex CLI / ChatGPT 桌面版、OpenCode V2、Pi）：** 各自提供專用安裝套件，並取得針對其原生工具撰寫的路由指引，詳見[支援的 AI Agent](#支援的-ai-agent)與 [docs/HOSTS.zh-TW.md](docs/HOSTS.zh-TW.md)。其他標準 MCP 宿主可透過 `bunx github:dalisoft/batch-fast mcp`（或 `bun <外掛目錄>/scripts/install.mjs mcp`）掛載同一服務，並透過 `bunx github:dalisoft/batch-fast mcp-config --rules` 輸出宿主無關的路由規則，可選傳 `--tools`（工具子集）與/或 `--schema-compat=minimal`（配合嚴格 JSON Schema 子集宿主；執行階段驗證不受影響）。

### 1. `batch_search` — 並行程式碼檢索、模糊路徑與唯讀 Git 查詢

- **單次最多 20 條混合查詢**：支援 `text`、`regex`、`glob`、`fuzzy` 與唯讀 `git`（`status`、`diff`、`log`、`show`、`branch`、`rev-parse`、`ls-files`、`blame`、`shortlog`、`describe`、`tag --list`、`remote -v`），並支援按條傳入 `path` 跨目錄/跨儲存庫查詢。
- **符號查詢**：`type: "def"` 定位符號（`name` 或 `Type.member`）的宣告位置，並內聯不超過 40 行的函式本體；`type: "refs"` 列出其引用並標註所在的外層符號。兩者在 `rg` 與內建的純 JavaScript 回退路徑下均可用。
- **精細控制**：支援 `fileType`（如 `typescript`、`python`、`gdscript`）與 `glob` 過濾、`outputMode`（`content` | `files_with_matches` | `count`）、跨行匹配 `multiline: true`（此時 `count` 統計各檔案的匹配次數）、`type: "fuzzy"` 忽略大小寫模糊路徑查詢以及 `glob` 的 `sortBy: "mtime"` 最新修改優先排序。
- **高容錯與內聯防磁碟溢寫**：優先呼叫 `rg`（缺失自動回退內建搜尋），對常見 `glob` 誤傳（正則 `|` 與裸關鍵詞）自動修正並恢復，預設維持 `≤8.8 KB` UTF-8 內聯上限。

### 2. `apply_edits` — 原子多處/跨檔案編輯 + 內聯驗證

- **單次最多 50 個檔案**：預設全記憶體預驗證後原子寫入（任意失配或重疊均不改動磁碟）；大批次可傳 `bestEffort: true` 按檔案原子提交成功項，並對失敗項自動回傳最相近程式碼行與行號漂移提示，便於精準重試。
- **無損保留檔案屬性**：保留 CRLF/混合換行符、UTF-8 BOM、檔案權限與軟連結；支援 `startLine`/`endLine`（全檔案唯一匹配且偏移 `≤50` 行時自動糾偏）、`replaceAll`、`create`/`overwrite`、`dryRun` 與可選 `+-2` 行緊湊差異輸出 `diff: true`。
- **帶錨點的行範圍編輯與縮排容錯回退**：不傳 `target` 的 hunk 會在首尾行分別以 `anchorStart` / `anchorEnd` 開頭時替換 `startLine..endLine`。僅因縮排不同而未命中的 `target`，在去除首尾空白後的整行匹配唯一時自動套用，並重新對齊替換內容的縮排（提示 `indent-normalized at Lx-Ly`）。
- **可選內聯 `verify`**：寫入檔案後直接執行建置/型別檢查/測試指令，自動過濾 Pino/Bunyan info JSON 與 Maven 尾註噪聲，保留核心報錯根因。
- **可關閉 `verify`**：`--disable-verify` / `BATCH_FAST_DISABLE_VERIFY=1` 會從 Schema 中移除 `verify` 並拒絕仍然傳入它的呼叫，適用於編輯後不允許執行 Shell 指令的環境。

### 3. `quick_outline` — 極簡多語言符號大綱擷取

- **扁平參數，單次最多 40 個檔案** *（推薦 10–20 個/批）*：僅需傳入扁平 `paths: string[]` 即可擷取起止行號，覆蓋 **TypeScript / JavaScript** *（含 Fastify/Express 路由與測試塊）*、**HTML / Vue / Svelte**、**CSS / SCSS / Less**、**Python**、**Godot GDScript（`.gd`）**、**Go**、**Rust**、**Java / Kotlin / C# / Swift / C / C++**、**Shell**、**Markdown** 與 **JSON / YAML**，搭配並行呼叫的內建 `read_file` 使用。
- **檔頭範圍**：大綱標題附帶 `[header L1-L<end>]`，標出首個符號之前的匯入／檔頭區間，便於後續精確讀取該範圍。

### 4. `read_slices` — 符號大綱 + 精確行段切片

- **大綱與小切片合一**：支援同等 15 種格式符號大綱（支援單檔案廣度優先水填充分配），並可在同一次請求中順帶讀取少量小行段（總輸出維持 `≤8.8 KB` UTF-8 上限）；大段正文讀取自動引導至並行內建 `read_file`。

### 5. `run_checks` — 並行建置、規範檢查、測試與診斷執行器

- **單次最多 12 條指令**：在受控的並行工作池（`concurrency: 1..8`）中並行執行獨立非互動指令，支援單條逾時強制終止（`1..150 s`，單次呼叫共享 `150 s` 預算以適配 Antigravity `180 s` MCP 上限）、ANSI 跳脫字元清理，並在 Windows 下自動透明解包針對白名單 CLI（`git`/`npm`/`node`/`rg`/`pytest`/`cargo` 等）的冗餘 `powershell -Command "..."` 包裝，免去 PowerShell 冷啟動開銷（PowerShell cmdlet、別名與管線完全原樣保留）。
- **頭尾折疊（Head-Tail）雙輸出模式**：預設 `compact` 模式將通過項折疊為 1 行摘要、超長失敗日誌採用**頭尾折疊**（同時保留第一個根因錯誤與末尾測試彙總/堆疊尾部）；`full` 模式在 `≤8.8 KB` 預算內保留標準輸出，超限時同樣採用頭尾折疊。
- **失敗輸出摺疊**：較長的失敗輸出會摺疊連續的相依套件堆疊幀以及同一檔案中重複的同類編譯錯誤，讓首個真實錯誤保留在內聯預算內。

<details>
<summary>批次 MCP 呼叫示例（JSON 參數）</summary>

**`batch_search` — 單次並行執行 3 類異構查詢：**

```json
{
  "queries": [
    { "type": "regex", "pattern": "export (async )?function", "fileType": "typescript", "outputMode": "files_with_matches" },
    { "type": "fuzzy", "pattern": "mcp server" },
    { "type": "git", "pattern": "status --short" }
  ]
}
```

**`apply_edits` — 跨檔案編輯 + 內聯型別檢查一步完成：**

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

## 日常維護與更新

> [!NOTE]
> 本節針對 Antigravity 安裝方式。背景自動更新器僅在 Antigravity 中執行；在 Claude Code、Codex、OpenCode 與 Pi 中，請透過各 Agent 內建的外掛／擴充管理器更新。

### 常用維護指令

| 操作 | 指令 |
| :--- | :--- |
| **健康檢查** *（Bun 版本、`rg`、MCP 即時握手、`SessionStart` 延遲、嚴格清單驗證、唯讀本機儲存盤點）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs doctor` |
| **僅檢查更新** *（不修改檔案）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update --check` |
| **立即更新並自檢** *（先暫存冒煙驗證再替換）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update` |
| **互動式更新 / 略過指定版本** *（`[y]es/[n]o/[s]kip`，傳 `none` 清除）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs update --prompt` *（或 `update --skip-version <ver\|none>`）* |
| **設定自動更新策略** *（`auto` \| `notify` \| `off`）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs config --auto-update notify --interval 24` |
| **切換 MCP 載入模式 / 編輯參數格式** *（`--tool-loading eager\|lazy`、`--edits-format auto\|array\|string`，自動更新保留）* | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs config --tool-loading lazy` *（或 `config --edits-format array`）* |
| **CLI 直調模式** *（供 Swarm Worker 及無 MCP 環境透過 `run_command` 呼叫）* | `bun ~/.gemini/config/plugins/batch-fast/dist/mcp-server.mjs --cli <search\|outline\|slice\|edit\|check>` |
| **獨立 MCP Stdio 服務** *（供標準 MCP 用戶端掛載；透傳 `--tools`、`--schema-compat=minimal`、`--cli`）* | `bunx github:dalisoft/batch-fast mcp` *（或 `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs mcp`）* |
| **產生 MCP 設定 / 通用規則** *（`--host mcp-only\|json\|generic\|antigravity\|claude-code\|claude-desktop\|codex\|opencode\|pi`、`--tools`、`--rules`、`--hooks`）* | `bunx github:dalisoft/batch-fast mcp-config --rules` *（或 `bun .../scripts/install.mjs mcp-config`）* |
| **一鍵乾淨解除安裝** | `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs uninstall` |

> 在本機複製目錄中，也可直接使用 `./install.sh <子指令>`（macOS/Linux）或 `.\install.ps1 <子指令>`（Windows）執行相同的外掛管理子指令（`doctor`、`update`、`config`、`uninstall`）。

### 零啟動延遲的背景自動更新

- **0 ms 啟動阻塞**：每 **4 小時**在 `SessionStart` 輸出快照*之後*，非同步拉起完全分離的背景更新行程（`dist/updater.mjs`）。
- **先驗證、再原子替換**：優先透過 `git ls-remote --tags`（無 `git` 時回退 GitHub Releases API）偵測新版本，複製至隔離暫存目錄並完成 **MCP 即時冒煙驗證**後，再按檔案原子替換；損壞版本會被自動攔截，且使用者自訂的 `rules/AGENTS.local.md`（需帶 `---\ntrigger: always_on\n---` YAML frontmatter 以便 Antigravity 載入，已加入 `.gitignore`）在自動更新與手動重新安裝時均會被完整保留。
- **安全保護**：常規複製安裝與乾淨的直接 `git clone` 安裝會自動更新；`--link` 開發軟連結與有未提交改動的儲存庫**絕不覆蓋**（僅提示有新版本）。更新完成後將在下一次新工作階段開頭展示一次性提示。

<details>
<summary>環境變數覆蓋與更新生效說明</summary>

| 環境變數 | 可選值 / 預設值 | 說明 |
| :--- | :--- | :--- |
| `BATCH_FAST_AUTO_UPDATE` | `auto` *（預設）* \| `notify` \| `off` | 覆蓋已儲存的自動更新模式 |
| `BATCH_FAST_UPDATE_INTERVAL_HOURS` | `4` *（預設；`0.01..720`；CLI `--interval` 為 `1..720`）* | 背景檢查間隔（小時） |
| `BATCH_FAST_UPDATE_CHANNEL` | `release` *（預設）* \| `main` | 跟蹤穩定發版標籤或 `main` 分支 |
| `BATCH_FAST_REPO` | Git 儲存庫網址 | 自訂鏡像或 Fork 儲存庫網址 |
| `BATCH_FAST_TOOL_LOADING` | `eager` *（預設）* \| `lazy` | 覆蓋安裝/更新時寫入 `mcp_config.json` 的 MCP 工具載入模式（亦支援 `config --tool-loading`） |
| `BATCH_FAST_CACHE_DIR` | 目錄路徑 *（預設 `~/.gemini/cache/batch-fast`）* | 覆蓋本機快取目錄（存放 `config.json`、更新狀態、鎖檔與超限 `spills/` 溢寫檔案） |
| `BATCH_FAST_SPILL` | `1` *（預設）* \| `0` \| `off` | 開啟/關閉超限結果自動溢寫至 `<cache>/spills/`（針對截斷的 `run_checks` / `apply_edits(verify)` / `batch_search` 保存完整輸出；單檔上限 2 MiB、最多保留 20 份 FIFO 輪替） |
| `BATCH_FAST_EDITS_FORMAT` | `auto` *（預設）* \| `array` \| `string` | 控制 `apply_edits.edits` 參數格式策略（`auto` 在支援 `"eager": true` 的 CLI ≥1.5.8、桌面版 2.0、IDE 與第三方用戶端統一走省 token 的強型別原生陣列，在舊版懶載入 CLI 1.5.0–1.5.7 自動切換為 JSON 陣列字串以防 `[]` 丟參；伺服器端一律相容兩種格式） |
| `BATCH_FAST_HOST` | 如 `cli@1.5.14`、`ide@2.7.0`、`desktop@2.34.0`，或 `claude-code` \| `claude-desktop` \| `codex` \| `opencode` \| `pi` \| `generic` | 手動覆蓋自動探測到的 Antigravity 宿主端型別與版本，或強制使用其他 Agent 的路由指引設定（預設依據 MCP 用戶端名稱自動識別） |
| `BATCH_FAST_TOOLS` | 逗號分隔工具名 *（預設全部 5 個）* | 僅暴露指定的 MCP 工具子集（亦支援 `--tools <列表>`） |
| `BATCH_FAST_SCHEMA_COMPAT` | `standard` *（預設）* \| `minimal` | 從 `tools/list` 剝離數值/陣列範圍約束關鍵字（`minimum`/`maximum`/`minItems`/`maxItems`），配合嚴格 JSON Schema 子集宿主（亦支援 `--schema-compat=minimal`，執行階段驗證不受影響） |
| `BATCH_FAST_INSTRUCTIONS` | `on` *（預設）* \| `off` | 關閉透過 MCP `instructions` 下發的宿主專屬路由指引（以及 Pi 的提示詞規則） |
| `BATCH_FAST_SNAPSHOT` | `on` *（預設）* \| `off` | 關閉工作階段啟動時的工作區快照 |
| `BATCH_FAST_DISABLE_VERIFY` | `0` *（預設）* \| `1` | 移除並拒絕 `apply_edits` 的 `verify`（亦支援 `--disable-verify`） |
| `BATCH_FAST_INPROCESS_SEARCH` | `on` *（預設）* \| `off` | 讓 `batch_search` 的文字搜尋全部交給 ripgrep，不再於服務程序內直接回答小範圍搜尋 |
| `BUN_JSC_useJIT` | `false` *（由啟動設定設置）* \| `true` | Bun 本身的 JIT 編譯器開關。啟動設定為服務關閉 JIT：峰值記憶體約為原來的三分之一，CPU 時間約多三分之一（[docs/BENCHMARK.zh-TW.md](docs/BENCHMARK.zh-TW.md#記憶體)）。在服務設定的 `env` 中設為 `true`（Pi 與 OpenCode 外掛：在啟動 Agent 的環境中設定）即可重新開啟。服務不會把該變數傳給它啟動的指令 |
| `BATCH_FAST_ALLOW_CUSTOM_REPO` | `0` *（預設）* \| `1` | 允許 Antigravity 更新器使用 `https://github.com/<owner>/<repo>` 以外的儲存庫位址 |

**更新生效提示：** 新版 `rules/AGENTS.md` 與 `dist/session-start.mjs` 在下一次開啟新工作階段時自動生效；Antigravity Desktop 2.0 / IDE 若需立即重新整理常駐 MCP 伺服器，重新載入視窗或重啟一次即可。

</details>

## 合規與安全

- **嚴格遵守官方介面**：僅使用各 Agent 官方文件定義的擴充機制：Antigravity 外掛（`plugin.json`、`mcp_config.json`、`hooks.json`、`rules/AGENTS.md`）、Claude Code 與 Codex 外掛、Claude Desktop MCPB 擴充套件、OpenCode 伺服端外掛、Pi 擴充以及標準 MCP。
- **完全無侵入**：絕不影響 Agent 本身的表現與原生行為，**Diff 差異比較視窗**、**檔案修改列表**、檢查點與內建工具均保持原樣工作。
- **不篡改安全與程式檔案**：不修改用戶端程式檔案，不繞過、不停用任何 Agent 的內建安全評估機制、權限確認或認證流程。
- **零每步阻塞鉤子**：不註冊 `PreToolUse`、`PostToolUse`、`PreInvocation`、`PostInvocation` 或 `Stop` 鉤子。
- **失敗放行啟動鉤子**：`SessionStart` 遇到不可讀目錄或異常輸入時回傳 `{}` 並正常退出，絕不阻斷工作階段啟動。
- **本機優先且原始碼透明**：全部 MCP 工具與基準測試均在本機離線執行，零程式碼或日誌上傳；預建置 `dist/*.mjs` 產物不混淆，每一行執行程式碼均可直接審計。

## 常見問題

### 安裝 `batch-fast` 會影響 Agent 的原生介面、Diff 視窗或檔案修改列表嗎？

不會。`batch-fast` 完全執行在標準本機 Stdio MCP 之上，並僅在 Agent 提供工作階段啟動鉤子時使用該鉤子；不修改任何用戶端程式（Antigravity、Claude Code、Codex、OpenCode 或 Pi），也不會干擾原生的 Diff 差異比較視窗、檔案修改列表、檢查點、內建工具或安全驗證。

### 除了提速，`batch-fast` 還能省 Token 額度和上傳流量嗎？

可以。在連續 10 天脫敏真實編碼日誌實測中，單次 MCP 呼叫平均打包約 4.9 個操作，使每 10 次操作的模型輪次降低 **33.7%**、綜合折算 Token 額度降低 **31.5%**（`≥150k` 長上下文省 **36.5%**，子代理省 **54.0%**）、工具回傳的上傳位元組降低 **39.7%**，且 `>60s` 卡頓輪次從 **31.2% 降至 7.4%**。

### `batch-fast` 會替代 Agent 內建的讀取或編輯工具嗎？

不會，兩者是互補的混合協作模式。在所有 Agent 中，單次小操作仍使用其原生工具（Claude Code 的 `Read`/`Edit`/`Bash`、Codex 的 `exec_command`/`apply_patch`、OpenCode 的 `read`/`edit`/`shell`、Pi 的 `read`/`edit`/`bash`）。在 Antigravity 中，內建 `read_file` 屬於本機白名單放行（`~7 ms`、單次 `46 KB / 800 行`、無需遠端/安全驗證），因此單檔案 `<=800` 行與已知行段仍直接並行使用內建 `read_file`；而批次搜尋、超大/多檔案大綱擷取、跨檔案/多處原子編輯（含 `verify`）以及並行檢查則交由 `batch-fast` 合併執行。

### `batch-fast` 會觸發自訂 Agent 4x 扣額或增加背景安全複審開銷嗎？為什麼極小任務沒呼叫 MCP 工具？

- **不觸發 4x 自訂 Agent 扣額**：`batch-fast` **不含任何自訂 Agent**（`agents 0`），僅提供 5 個 MCP 工具、零審查的 `SessionStart` 鉤子與路由規則。
- **將序列安全審查壓成 `1/N`**：在 Antigravity `v2.35+` / `v2.36+` 背景安全監控下，內建 `read_file` 屬白名單放行（0 次審查），而 MCP 工具、原生 `edit_file` / `write_file` 與 shell 指令每次都會序列觸發 `sir_flash_lite` 複核（約 `1.1–1.5 s`）。`batch-fast` 將 N 次編輯/檢查合併為 1 次 `apply_edits` 或 `run_checks`，同步將延遲、序列安全審查次數及誤升 Stage 3 的機率降為 `1/N`。
- **小任務 vs 多檔案任務**：在僅 1–2 個檔案、5–6 次工具呼叫的極小任務裡，規則會主動留在免審 `read_file` 與原生單條工具上，主要靠 `SessionStart` 快照與並行讀取提速；多檔案、多查詢或跨處修改工作階段才會自動啟動 MCP 批次處理。

### 前端 / UI 開發者須知：`batch-fast` 會禁止主代理直接看截圖或設計稿嗎？

不會——Rule 3 採用的是**按上下文長度與場景分級**策略，而非一刀切禁圖：

- **中短工作階段（`<150k` tokens）與像素級 UI / 設計稿還原**：允許主代理**直接檢視 1–2 張介面截圖或設計稿**，確保對齊、留白、色彩層次與視覺細節不因純文字轉述而失真。完成視覺微調、準備轉入長鏈路多檔案編碼前，建議順手執行一次 `/compact`（或新開工作階段）將歷史圖片從上下文中剝離。
- **長工作階段（`>150k` tokens）與批次截圖 / 多頁 QA / 單據 OCR**：在超過 `150k` tokens 的長工作階段中直接載入 `.png`/`.jpg`/`.webp` 會觸發快取失效與 **3–7× TTFT 懸崖（`40–97 秒/輪`）**，因此這類場景會自動委派子代理僅回傳結構化**純文字結論**（選擇器、數值、具體待修項目）。
- **視覺密集型專案的個人覆寫**：如果你的前端工作流希望主代理始終無限制直接看圖，只需在 `<外掛目錄>/rules/AGENTS.local.md` 加入個人覆寫規則（已加入 `.gitignore`，自動更新與重新安裝時永久保留）：

```markdown
---
trigger: always_on
---
Override Rule 3: Always allow direct image reads in the main session for UI/design review.
```

### 支援哪些 Agent 與作業系統？

同時支援 **Google Antigravity**（CLI `agy`、Desktop 2.0、IDE）、**Claude Code**、**Claude Desktop**、**Codex CLI / ChatGPT 桌面版**、**OpenCode V2** 與 **Pi**（見[支援的 AI Agent](#支援的-ai-agent)），相容 **macOS、Linux 與 Windows**。僅需 **Bun >= 1.4.0** 且零執行階段依賴（可選安裝 `ripgrep`/`rg`，缺失時自動回退內建搜尋）。

### `batch-fast` 會向外部上傳程式碼或工作階段日誌嗎？

不會。全部 5 個 MCP 工具、`SessionStart` 快照以及離線基準測試均 100% 在本機執行。唯一的可選外網動作是每 4 小時檢查一次 GitHub 公開 Release 標籤以支援自動更新，可隨時透過 `config --auto-update off` 或 `BATCH_FAST_AUTO_UPDATE=off` 完全關閉。

### 如何驗證本機加速效果或徹底解除安裝？

執行 `bun dist/benchmark.mjs analyze --local --split-usage` 即可純離線統計本機日誌的前後比較。隨時可執行 `bun ~/.gemini/config/plugins/batch-fast/scripts/install.mjs uninstall` 一鍵乾淨解除安裝。

### 為什麼長思考或大程式碼輪次（`>60s–120s`）在代理環境下容易報 `unexpected EOF` / `broken pipe` / `stream interrupted`？

深度思考或跨檔案編碼輪次會讓單條 SSE 連線持續 1–5 分鐘；代理軟體的自動測速切節點（`url-test` / `fallback`）、UDP/QUIC 靜默封包遺失或過短的閒置讀取逾時，都會在串流中途切斷連線（可透過 `benchmark.mjs` 的 `Network/SSE disconnect errors` 指標直接定位）。為守住隱私與零侵入邊界，`batch-fast` **不會**讀取或改寫第三方代理設定；建議在你的代理用戶端將以下 Antigravity API 網域固定分流到**手動選定的穩定 TCP 節點**並開啟 TCP KeepAlive：

<details>
<summary>可直接複製的代理分流範本（Clash / Mihomo 合併覆寫、Surge、sing-box）</summary>

**Clash / Mihomo（Clash Verge Rev / Mihomo Party 等 GUI 的 YAML 合併覆寫請務必使用 `prepend-rules:`，切勿寫頂層 `rules:` 以免覆蓋訂閱原有全部規則；若直接編輯獨立 `mihomo` 核心主設定 `config.yaml`，請將這 4 條放到頂層 `rules:` 最上方，原生核心會靜默忽略 `prepend-rules:`；請將 `Static-TCP-Node` 替換為你的手動穩定 TCP 節點或策略組名稱）：**

```yaml
keep-alive-idle: 15
keep-alive-interval: 15
prepend-rules:
  - DOMAIN,daily-cloudcode-pa.googleapis.com,Static-TCP-Node
  - DOMAIN,cloudcode-pa.googleapis.com,Static-TCP-Node
  - DOMAIN,oauth2.googleapis.com,Static-TCP-Node
  - DOMAIN,aicode.googleapis.com,Static-TCP-Node
```

**Surge（放在 `[Rule]` 靠前位置，高於通用 Google / `FINAL` 規則）：**

```ini
DOMAIN,daily-cloudcode-pa.googleapis.com,Static-TCP-Node
DOMAIN,cloudcode-pa.googleapis.com,Static-TCP-Node
DOMAIN,oauth2.googleapis.com,Static-TCP-Node
DOMAIN,aicode.googleapis.com,Static-TCP-Node
```

**sing-box（加入 `route.rules` 靠前位置，高於通用 Google / `final` 規則）：**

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

> 提示：自建節點或反向代理請將 `read_timeout` / `idle_timeout` 調至 `≥ 300s–600s`，並設定穩定上游 DNS（DoH/DoT），避免 OAuth 重新整理逾時連帶斷流。

</details>

## 本機開發與測試

```bash
bun install
bun run typecheck   # TypeScript 嚴格型別檢查
bun run build       # 使用 Bun 打包器打包 src/*.ts -> dist/*.mjs
bun run test        # 執行單元測試、MCP 協議測試、Hook 測試、基準測試與安裝器測試
bun run lint        # Biome（程式碼、JSON）、rumdl（Markdown）與 ls-lint（檔名）檢查
bun run lint:fix    # 套用它們的安全修正
bun run build:demo  # 重新產生 README 動畫示範（assets/demo-three-way*.svg）
bun run bench:stress # 執行 11 場景端對端壓測與效能基準套件（傳入 --real-repo=<path> 可啟用第 12 實倉場景）
bun run bench:compare "<name>::<command>[::<arg>...]" ...  # 比較多個伺服器的耗時、CPU 與記憶體（docs/BENCHMARK.zh-TW.md）
bun run bench:sessions "<name>::<plugin dir>::<runtime>" ...  # 依代理模擬有、無打包伺服器的工作階段（docs/BENCHMARK.zh-TW.md）
bun run validate    # 執行 `agy plugin validate --strict .`
```

> `bun test`（不帶 `run`）會直接啟動 Bun 內建的測試執行器：它會跳過建置，也不會套用 `scripts/test.mjs` 設定的更長的單一測試逾時。請使用 `bun run test`。

## Star History

<a href="https://www.star-history.com/#dalisoft/batch-fast&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=dalisoft/batch-fast&type=Date" />
  </picture>
</a>

## 開源協議

[MIT](LICENSE)

## 致謝

`batch-fast` 是 **[agy-fast](https://github.com/INK-Q/agy-fast)** 的分支（fork），原專案由 [inkwhite (@INK-Q)](https://github.com/INK-Q) 及 agy-fast 貢獻者開發。5 個 MCP 工具、Antigravity 外掛、基準測試以及[更新日誌](CHANGELOG.md)中 `0.3.3` 及之前的全部版本均為原專案成果，沿用同一 [MIT 協議](LICENSE)。

本分支更改了專案名稱，並新增對 Claude Code、Claude Desktop、Codex CLI / ChatGPT 桌面版、OpenCode V2 與 Pi 的移植，同時吸收了其他 agy-fast 分支的思路：

- [@haukist](https://github.com/haukist/agy-fast)：嚴格的更新倉庫 URL 驗證、加固的 `SessionStart` 外掛解析、`--disable-verify` 開關與 `git --no-index` 攔截。
- [@NyeowsZ](https://github.com/NyeowsZ/agy-fast)：容忍縮排差異的編輯回退、帶錨點的行範圍編輯、符號搜尋與失敗輸出摺疊。
- [@kokoroX](https://github.com/kokoroX/agy-fast)：大綱中的檔頭範圍標註。
