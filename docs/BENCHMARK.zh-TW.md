# 伺服器基準測試：`agy-fast` 0.3.3 與 `batch-fast`

[English](BENCHMARK.md) · [简体中文](BENCHMARK.zh-CN.md) · 繁體中文

本頁測量的是 MCP 伺服器本身：一次工具呼叫耗時多少、消耗多少 CPU 時間、伺服器佔用多少記憶體。不涉及任何模型。每個伺服器都透過 stdio 收到相同的 JSON-RPC 請求，面對相同的檔案。

它不能取代 README 中的[實測資料](../README.zh-TW.md#實測資料)。那部分統計的是真實程式開發工作階段中的模型輪次、Token 與上傳量，資料由上游 `agy-fast` 蒐集。`batch-fast` 回傳的工具結果相同（見[結果大小](#結果大小)），因此本頁只涵蓋這個分支改變的部分：耗時、CPU 與記憶體。

## 測試環境

| | |
| :--- | :--- |
| 機器 | Apple M1 Max，10 核心，64 GB，macOS 15.8.3（arm64）。測試時機器上還有其他工作在執行（平均負載 12–14），因此每個伺服器都依輪換順序測量了三遍 |
| `agy-fast` | 上游 `v0.3.3` 標籤的 `dist/mcp-server.mjs`，以 Node.js 26.13.1 啟動（上游只提供這一種啟動方式） |
| `batch-fast` | 本儲存庫提交 `2e09a53` 的 `dist/mcp-server.mjs` |
| 執行環境 | Node.js 26.13.1 · Bun 1.4.5 · 用於建置獨立執行檔的 Bun canary `1.4.6-canary.1+618c2546e`（2026-11-29 下載） |
| AoT 執行檔 | `bun scripts/build-bin.mjs --bun <canary>`，即 `bun build --compile --aot --trim --disallow-code-generation-from-strings`：42.2 MB，機器碼，無 JIT |
| `PATH` 中的工具 | ripgrep 16.0.0、git 2.56.1 |
| 被搜尋的檔案 | 本儲存庫：91 個檔案，`.gitignore` 之外共 4.2 MB |

五個伺服器：

1. **`agy-fast` 0.3.3 · Node**：基準線。
2. **`batch-fast` · Node**：與基準線使用同一執行環境，差異只來自程式碼。Claude Desktop 以這種方式執行。
3. **`batch-fast` · Bun，開啟 JIT**：`bun --no-env-file --config=<plugin>/bunfig.toml dist/mcp-server.mjs`，使用 Bun 的 JIT 編譯器。
4. **`batch-fast` · Bun，關閉 JIT（預設）**：同一指令，並在環境變數中設定 `BUN_JSC_useJIT=false`。**各外掛套件就是這樣啟動伺服器的**（見[記憶體](#記憶體)）。
5. **`batch-fast` · AoT 執行檔**：以 Bun canary 建置的獨立執行檔。

方法（`scripts/bench-compare.mjs`）：下面 11 種呼叫各在同一個伺服器行程上連續執行 40 次，捨棄前 5 次，取其餘的中位數。啟動時間是 5 次啟動（到 `initialize` 回應為止）的中位數，此前有一次不計入的啟動。CPU 時間是伺服器**及其啟動的子行程**（ripgrep、git、Shell）的使用者態 + 核心態時間，由作業系統在伺服器結束時提供。記憶體是常駐記憶體（RSS）：閒置時以 `ps` 讀取，峰值為作業系統為該行程記錄的最大值。每個數字是三遍測量的中位數。

## 結果

每次呼叫的耗時（中位數），以及全部 440 次呼叫的總耗時：

| 指標 | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 啟動 + 交握 | 64.1 ms | 65.3 ms | 21.8 ms | 22.7 ms | 12.2 ms |
| 1 個文字查詢，單一目錄 | 16.6 ms | 1.9 ms | 1.4 ms | 1.9 ms | 1.2 ms |
| 1 個文字查詢，整個儲存庫 | 17.1 ms | 4.0 ms | 3.0 ms | 3.9 ms | 2.6 ms |
| 1 個不區分大小寫的文字查詢，整個儲存庫 | 17.6 ms | 4.1 ms | 4.2 ms | 7.2 ms | 2.7 ms |
| 1 個正規表示式查詢，單一目錄 | 20.2 ms | 7.9 ms | 7.4 ms | 7.2 ms | 7.1 ms |
| 一次呼叫 6 個文字查詢 | 22.6 ms | 7.8 ms | 5.4 ms | 10.3 ms | 4.6 ms |
| 一次呼叫 3 個文字 + 3 個正規表示式查詢 | 24.1 ms | 10.1 ms | 8.5 ms | 9.6 ms | 8.3 ms |
| 一次呼叫 glob + `git status` | 11.3 ms | 11.3 ms | 10.6 ms | 10.6 ms | 10.5 ms |
| `quick_outline`：最大的 3 個原始檔 | 15.1 ms | 0.9 ms | 0.8 ms | 1.2 ms | 0.7 ms |
| `read_slices`：大綱 + 3 個行範圍 | 6.5 ms | 1.0 ms | 0.9 ms | 1.5 ms | 0.8 ms |
| `apply_edits`：同一檔案 2 處修改 | 0.4 ms | 0.4 ms | 0.5 ms | 1.2 ms | 0.3 ms |
| `run_checks`：2 條 Shell 指令 | 3.5 ms | 3.5 ms | 3.0 ms | 3.1 ms | 2.9 ms |
| 全部 440 次呼叫的總耗時 | 6.26 s | 2.23 s | 1.90 s | 2.51 s | 1.72 s |

同一次執行的 CPU 與記憶體：

| 指標 | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| CPU 時間（使用者態 + 核心態，含子行程） | 11.06 s | 3.46 s | 2.98 s | 4.06 s | 2.50 s |
| 每次呼叫的 CPU 時間 | 25.1 ms | 7.9 ms | 6.8 ms | 9.2 ms | 5.7 ms |
| 一次啟動 + 交握的 CPU 時間 | 66 ms | 67 ms | 23 ms | 24 ms | 9 ms |
| 交握後閒置記憶體（RSS） | 46 MB | 47 MB | 26 MB | 24 MB | 29 MB |
| 全部呼叫結束後閒置記憶體（RSS） | 159 MB | 117 MB | 193 MB | 59 MB | 116 MB |
| 呼叫期間記憶體峰值（RSS） | 162 MB | 117 MB | 193 MB | 59 MB | 116 MB |

與基準線相比，AoT 執行檔完成 440 次呼叫快 3.6 倍（6.26 s → 1.72 s），CPU 時間少 4.4 倍（11.06 s → 2.50 s），啟動快 5.3 倍（64 ms → 12 ms），啟動後閒置記憶體少 37%（46 MB → 29 MB），峰值記憶體少 28%（162 MB → 116 MB）。在與基準線相同的 Node.js 上，僅程式碼改動就帶來 2.8 倍的耗時提升、3.2 倍的 CPU 時間節省與 28% 的峰值記憶體下降。

預設啟動方式（Bun，關閉 JIT）完成 440 次呼叫比基準線快 2.5 倍（6.26 s → 2.51 s），CPU 時間少 2.7 倍（11.06 s → 4.06 s），啟動快 2.8 倍（64 ms → 23 ms），而且是五者中記憶體用量最低的：啟動後閒置 24 MB（−48%），峰值 59 MB（−64%）。

### 時間省在哪裡

- **小型目錄樹的文字搜尋**（單一目錄 16.6 → 1.2–1.9 ms，整個儲存庫 17.1 → 2.6–4.0 ms）：`agy-fast` 每個查詢啟動兩次 ripgrep。`batch-fast` 對不超過 400 個檔案 / 6 MiB 的目錄樹自行讀取檔案，遵循相同的 `.gitignore` 規則，結果與 ripgrep 一致；凡是無法精確給出相同結果的情況都交還給 ripgrep。
- **正規表示式搜尋**（20.2 → 7.1–7.9 ms）：仍由 ripgrep 完成，但只啟動一次而不是兩次。剩下的時間是 ripgrep 行程的啟動。
- **大綱**（15.1 → 0.7–0.9 ms）：括號掃描器跳過單字字元與空白時不再使用正規表示式，而且同一檔案內容只解析一次。0.7–0.9 ms 是對未變更檔案重複取大綱的時間。在新啟動的伺服器行程中，這三個檔案的首次大綱在 `agy-fast` 上為 39.8 ms，Node 上 24.7 ms，Bun 上 15.0 ms，AoT 執行檔 5.9 ms（Bun 關閉 JIT 時為 78.0 ms）。
- **啟動**（64 → Bun 22 ms，AoT 執行檔 12 ms）：來自執行環境而非程式碼。`batch-fast` 在 Node 上的啟動與基準線一樣慢。

### `batch-fast` 沒有更快的地方

- **`glob` + `git status`**（11.3 → 10.5–11.3 ms）：時間花在 `git` 行程的啟動上。
- **`apply_edits`**（0.4 ms）與 **`run_checks`**（3.5 → 2.9–3.5 ms）：程式碼未變，微小差異來自執行環境。
- **關閉 JIT（預設啟動方式）時，純 JavaScript 的工作比開啟 JIT 時慢**，有兩處比基準線還慢：`apply_edits` 為 1.2 ms 而不是 0.4 ms；在新啟動的伺服器行程中，三個大型檔案的首次大綱為 78.0 ms 而不是 39.8 ms（重複呼叫：1.2 ms 對 15.1 ms）。一次 6 個文字查詢為 10.3 ms（開啟 JIT 時 5.4 ms，基準線 22.6 ms）。
- **較大目錄樹的全儲存庫文字搜尋**：超過 400 個檔案或 6 MiB 時，搜尋和以前一樣交給 ripgrep。在 684 個檔案 / 26.8 MB 的目錄樹上（本儲存庫加上其 `src`、`test`、`scripts`、`docs` 目錄的 11 份副本）：

| 指標 | agy-fast 0.3.3 · Node | batch-fast · Node | batch-fast · Bun, JIT on | batch-fast · Bun, JIT off (default) | batch-fast · AoT binary |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 1 個文字查詢，單一目錄 | 15.8 ms | 1.7 ms | 1.4 ms | 1.6 ms | 1.2 ms |
| 1 個文字查詢，整個儲存庫 | 21.5 ms | 22.1 ms | 20.8 ms | 20.0 ms | 19.4 ms |
| 1 個不區分大小寫的文字查詢，整個儲存庫 | 22.2 ms | 22.0 ms | 20.5 ms | 20.7 ms | 20.5 ms |
| 1 個正規表示式查詢，單一目錄 | 18.9 ms | 7.2 ms | 6.4 ms | 6.5 ms | 6.3 ms |
| 一次呼叫 6 個文字查詢 | 27.5 ms | 23.2 ms | 21.7 ms | 22.3 ms | 21.1 ms |
| 一次呼叫 3 個文字 + 3 個正規表示式查詢 | 27.7 ms | 24.9 ms | 22.4 ms | 23.6 ms | 22.1 ms |
| 全部 440 次呼叫的總耗時 | 7.16 s | 5.02 s | 4.61 s | 4.80 s | 4.47 s |
| CPU 時間（使用者態 + 核心態，含子行程） | 19.37 s | 13.77 s | 13.06 s | 12.74 s | 12.52 s |
| 呼叫期間記憶體峰值（RSS） | 162 MB | 118 MB | 163 MB | 59 MB | 104 MB |

在這種目錄樹上，全儲存庫文字搜尋的耗時與 `agy-fast` 相同（約 20–22 ms，即 ripgrep 處理 26.8 MB 本身的時間）；單一目錄搜尋與正規表示式搜尋仍保有優勢。

## 記憶體

- **啟動後閒置：** 46 MB（`agy-fast`）、47 MB（`batch-fast` · Node）、26 MB（Bun，開啟 JIT）、24 MB（Bun，關閉 JIT）、29 MB（AoT 執行檔）。
- **工作之後：** 沒有任何一個伺服器把記憶體還給系統。最後一次呼叫 40 秒後，五個伺服器的 RSS 與峰值相差都在 2 MB 以內（該次執行為 158 / 118 / 192 / 60 / 109 MB）。
- **外掛的啟動設定關閉了 Bun 的 JIT，因為開啟 JIT 的 Bun 在混合負載下峰值高於基準線**：193 MB 對 162 MB（+19%），儘管它啟動時少用 20 MB。其中大部分來自 JIT 編譯器：設定 `BUN_JSC_useJIT=false` 後同一伺服器的峰值為 59 MB。代價是 CPU 時間：440 次呼叫 4.06 s 對 2.98 s（仍比基準線少 2.7 倍），以及上面列出的變慢的呼叫。要重新開啟 JIT，在伺服器設定的 `env` 中設定 `BUN_JSC_useJIT=true`（Pi 與 OpenCode 外掛：在啟動 Agent 的環境中設定）。伺服器會把該變數從它啟動的指令的環境中移除，因此 `run_checks` 執行的 `bun test` 仍保有 JIT。`--smol` 沒有降低峰值；`BUN_JSC_forceRAMSize=1073741824` 在一次執行中將其降到 149 MB。
- **AoT 執行檔與 Node 上的 `batch-fast` 低於基準線**（116 MB 與 117 MB 對 162 MB）。
- **有一種呼叫的峰值高於基準線：對整個目錄樹做不區分大小寫的文字搜尋。** 為了與 ripgrep 的大小寫摺疊規則一致，行程內搜尋會把每個檔案解碼為 Latin-1 文字，這是短命的垃圾物件。只接收一種呼叫（40 次）的伺服器的 RSS 峰值（單遍測量）：

| 只執行這種呼叫 | `agy-fast` 0.3.3 · Node | `batch-fast` · Node | `batch-fast` · Bun，開啟 JIT | `batch-fast` · AoT 執行檔 |
| :--- | ---: | ---: | ---: | ---: |
| 1 個文字查詢，整個儲存庫 | 55 MB | 61 MB | 60 MB | 46 MB |
| 1 個不區分大小寫的文字查詢，整個儲存庫 | 55 MB | 68 MB | 87 MB | 65 MB |
| 一次呼叫 6 個文字查詢 | 76 MB | 75 MB | 73 MB | 57 MB |
| 一次呼叫 3 個文字 + 3 個正規表示式查詢 | 76 MB | 79 MB | 89 MB | 67 MB |
| `quick_outline`：最大的 3 個原始檔 | 135 MB | 73 MB | 66 MB | 56 MB |
| `read_slices`：大綱 + 3 個行範圍 | 108 MB | 71 MB | 68 MB | 55 MB |
| `run_checks`：2 條 Shell 指令 | 55 MB | 55 MB | 46 MB | 40 MB |

作為交換，這種呼叫耗時 2.7–4.2 ms 而不是 17.6 ms，CPU 時間不到一半。設定 `BATCH_FAST_INPROCESS_SEARCH=off` 可讓所有文字搜尋重新交給 ripgrep。

## 結果大小

各伺服器收到相同的 11 種呼叫，回傳結果的大小也相同：11 種中有 8 種位元組數完全一致，其餘 3 種相差不到 2%（例如大綱為 8,449 位元組對 8,483 位元組）。工具清單（`tools/list`）為 5,260 位元組對 5,223 位元組。因此 README 實測資料中與 Token 相關的數字應當原樣適用於 `batch-fast`，既不更好也不更差。這些數字尚未以 `batch-fast` 工作階段重新測量。

## 模擬工作階段

README 中的[實測資料](../README.zh-TW.md#實測資料)由上游在真實的 Antigravity 工作階段中蒐集。`batch-fast` 以及其他代理都沒有這樣的記錄。`bun run bench:sessions` 在沒有模型的情況下給出近似答案：它在有、無打包伺服器的情況下執行同一組腳本任務，並輸出相同的指標列。各代理的表格見 README 的[依代理劃分的模擬工作階段](../README.zh-TW.md#依代理劃分的模擬工作階段)。

### 執行內容

在本儲存庫提交 `f138486`（102 個檔案，2.6 MB，不含 `dist/`）上執行三個腳本任務，共 18 步、68 個邏輯操作：20 次搜尋、2 次檔案列舉、9 次大綱、17 次按行範圍讀取、12 次編輯和 8 條檢查命令。腳本從儲存庫中推導出這些操作：最大的八個原始檔、其中定義且出現 2 到 20 次的名稱，以及在所在檔案中唯一的行。

| 設定 | 68 個操作的傳送方式 | 工具呼叫 | 模型輪次 |
| :--- | :--- | ---: | ---: |
| 基線 | 每個操作一次內建工具呼叫，每輪最多兩次，編輯先於檢查它的命令 | 68 | 42 |
| `agy-fast` 0.3.3（Node） | 每一步一次伺服器呼叫：`batch_search`、`quick_outline` 或 `read_slices`、帶 `verify` 的 `apply_edits`、`run_checks` | 18 | 21 |
| `batch-fast`（Bun，啟動器預設設定） | 相同的伺服器呼叫 | 18 | 21 |

每個任務都以一個不含工具呼叫的輪次（回答）結束。

### 實測與假設

實測：每次呼叫的結果。伺服器透過 MCP stdio 呼叫。內建工具在儲存庫副本上模擬：讀取回傳帶該代理行號前綴的行，搜尋與檔案列舉執行 ripgrep，編輯回傳一行，命令回傳其輸出。伺服器加入提示詞的文字同樣為實測：工具清單（`agy-fast` 5,213 位元組，`batch-fast` 5,250 位元組）、引導文字和啟動快照。

假設（所有設定相同）：

| 假設 | 取值 | 參數 |
| :--- | :--- | :--- |
| 每 Token 位元組數 | 3.42，取自上游工作階段（35.6 KB 對應 10,413 Token） | |
| 系統提示詞與內建工具 Schema | 12,000 Token | `--base-tokens` |
| 模型每輪在工具呼叫之外寫出的 Token | 40，最終回答 150 | `--think-tokens` |
| 基線每輪的內建呼叫數 | 2（上游基線工作階段為每輪 1.9 個操作） | `--baseline-parallel` |
| 內建讀取與搜尋上限 | 每次讀取 800 行或 46 KB，每次搜尋 100 行 | |
| Prompt Cache | 完美命中：此前輪次傳送過的內容均為快取讀取；首輪無快取 | |
| 引導文字 | Antigravity：外掛的規則檔（6,236 與 6,419 位元組）。其他代理：伺服器的 MCP `instructions`（`batch-fast` 約 1.5 KB）。`agy-fast` 不傳送且沒有面向這些代理的外掛，因此計入其規則檔 | |
| 啟動快照 | `batch-fast`：所有代理。`agy-fast`：僅 Antigravity | |
| 遠端驗證 | 僅 Antigravity：每次編輯、Shell 命令和伺服器呼叫各一次 | |

不同代理之間，模擬改變的是內建工具的名稱與參數形狀、讀取結果的行號前綴、伺服器工具呈現給模型的名稱，以及伺服器收到的用戶端名稱。

### 結果

| 代理 | 基線 每操作折算額度 | `agy-fast` 0.3.3 | `batch-fast` | `batch-fast` 對比 `agy-fast` |
| :--- | ---: | ---: | ---: | ---: |
| Antigravity | 4,365 eq | 1,741 eq | 1,747 eq | +0.4% |
| Claude Code | 4,501 eq | 1,722 eq | 1,649 eq | -4.2% |
| Codex | 4,005 eq | 1,716 eq | 1,645 eq | -4.1% |
| OpenCode | 4,479 eq | 1,713 eq | 1,640 eq | -4.3% |
| Pi | 4,001 eq | 1,713 eq | 1,644 eq | -4.0% |

兩個伺服器的打包方式相同，因此輪次（無伺服器時每 10 操作 6.18 輪，有伺服器時 3.09 輪）和結果大小（每操作 0.89 KB）一致。兩者的差別在於各自加入提示詞的固定文字。

**README 中的「主工作階段 · `batch-fast`」一欄**等於上游實測的 `agy-fast` 數值乘以兩個伺服器在 Antigravity 模擬中的比值：輪次與請求數為 1.000，未快取輸入為 1.0033，折算額度為 1.0036，工具結果為 1.0009，全量上下文為 1.0037，快取命中率為 +0.01 pp。模擬工作階段較短，固定文字在這裡的佔比高於上游的長工作階段；真實差異不會超過這個幅度。

**新工作階段中的工具耗時。** 每場模擬工作階段都會啟動一個新的伺服器，所以每次呼叫都是同類呼叫中的第一次。按每操作計，伺服器呼叫在 Node 上的 `agy-fast` 為 5.0 ms，在採用啟動器預設關閉 JIT 的 Bun 上的 `batch-fast` 為 6.9 ms，68 個操作合計 0.34 s 與 0.47 s。這就是 [`batch-fast` 沒有更快的地方](#batch-fast-沒有更快的地方) 一節所述關閉 JIT 預設設定的首次呼叫成本；伺服器對每類呼叫都回應過一次之後，適用的是[結果](#結果)中的單次呼叫耗時。模擬的內建工具每操作耗時 3.2 ms，這並不能說明真實代理工具的耗時。

### 去識別化的工作階段記錄

每場工作階段寫為 `<out>/<agent>/<arm>/<task>/transcript.jsonl`，格式與 `batch-fast benchmark` 讀取的一致。識別資訊在每一步加入記錄時即被移除，而不是事後處理：檔案與目錄名變為編號佔位符（`d1/f2.ts`），其餘文字只保留形狀（字母變為 `x`，數字變為 `0`；換行、空白、標點和位元組長度不變）。工具名、參數名、數字以及分析器尋找的標記保持不變。時間戳來自一個從 2000-01-01 開始的時鐘，因此分析器的耗時列不適用於這些檔案。如果記錄中仍含有工作目錄或家目錄，腳本會中止。

### 限制

- 沒有模型做任何決定。腳本會把每一步允許的操作全部打包；而模型有時會對小步驟使用內建工具、重複呼叫或拆分批次。收益是上限：模擬給出輪次 -50%，上游實測為 -33.7%。
- 快取命中率按完美快取建模。輪次越少它越低，因為未快取的首輪佔比更大。上游在真實工作階段中測得的方向相反（+4.4 pp）。
- 沒有伺服器時腳本讀取整個檔案，而伺服器回傳大綱。這佔 68 個操作中的 9 個，也是工具結果差距的主要來源。
- 內建工具為模擬實作；其真實輸出格式與上限在細節上有所不同。
- 只有一個儲存庫和三個任務。

## 本基準的限制

- 只有一台機器，Apple 晶片上的 macOS。未測量 Linux 與 Windows；那裡的行程啟動成本不同，而且 Windows 上不使用行程內文字搜尋。
- 沒有模型參與：這裡的資料不能說明 Agent 呼叫這些工具的頻率。
- 伺服器連續回應呼叫，中間沒有停頓。真實工作階段中兩次呼叫之間有數秒間隔。
- AoT 編譯器只存在於 Bun canary 建置中，獨立執行檔仍屬實驗性質。
- 小數字會隨機器負載波動。兩個 `batch-fast` 欄位之間約 10% 以內的差異不具顯著性。

## 重現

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

`--repo <dir>` 用於測量另一個儲存庫（大綱呼叫需要 `src/` 下有 TypeScript 原始碼），`--only <text>` 只執行名稱包含該文字的呼叫，`--json <file>` 寫出全部數字，包括首次呼叫的耗時。

模擬工作階段（各代理的表格，以及 README 一欄所用的比值）：

```bash
bun run bench:sessions --markdown --json sessions.json --out sessions \
  "agy-fast 0.3.3::/tmp/agy-fast-0.3.3::node" "batch-fast::.::bun"
```
