#!/usr/bin/env bun
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const assetsDir = path.join(rootDir, "assets");

const WIDTH = 1320;
const HEIGHT = 620;

// Turns and times: upstream's 10-day medians (README "Real-World Benchmarks"). Server figures: the
// server benchmark in README / docs/BENCHMARK.md (440 calls, M1 Max, agy-fast 0.3.3 on Node 26 vs
// batch-fast on Bun 1.4.5 as the plugins start it). batch-fast makes the same two turns as agy-fast.
const BASE_TURN_TIMES = [8.2, 7.6, 8.9, 7.4, 7.9, 8.2];
const FAST = { t1: 6.7, t2: 7.4, total: 14.1 };

function baseTurns(badges) {
  const turns = [
    ["run_command", "ls && git status"],
    ["run_command", "rg routeHandler src/"],
    ["read_file", "src/server.ts (1-800)"],
    ["edit_file ×2", "src/a.ts, src/b.ts"],
    ["edit_file", "src/c.ts"],
    ["run_command", "tsc --noEmit && bun test"],
  ];
  return turns.map(([label, cmd], i) => ({
    badge: badges[i],
    cmd,
    dur: BASE_TURN_TIMES[i],
    label,
  }));
}

const AGENTS = "Pi · OpenCode · Claude · Codex · Antigravity";

const COPY = {
  en: {
    agyBadge1: "23 ms local",
    agyBadge2: "3.5 ms run",
    agyFootDone: "✓ 14.1s · 2 turns · 440 calls in 6.26 s",
    agyFootWait: "Executing batched Node MCP calls...",
    agyNote: "11.06 s CPU for 440 calls · Node 26",
    agyStat1Label: "Start",
    agyStat1Val: "64 ms",
    agyStat2Label: "Peak RSS",
    agyStat2Val: "162 MB",
    agyStat3Label: "1 Agent",
    agyStat3Val: "Antigravity",
    agySub: "Original 0.3.3 · Node 26 · Antigravity",
    agyTitle: "With agy-fast",
    baseFootDone: "48.2s total · 6 turns · 5.06 KB upload/op",
    baseFootWait: "Waiting on per-turn TTFT (~6.1s median)...",
    baseSub: "Without batching (single-op)",
    baseTitle: "Baseline",
    baseTurns: baseTurns([
      "cold start",
      "serial search",
      "42 KB read",
      "fragmented",
      "extra turn",
      "serial verify",
    ]),
    bfBadge1: "10 ms local",
    bfBadge2: "3.1 ms run",
    bfFootDone: "✓ 14.1s · 2 turns · 440 calls in 2.51 s (-60%)",
    bfFootWait: "Executing batched Bun MCP calls...",
    bfNote: AGENTS,
    bfStat1Label: "2.8x faster start",
    bfStat1Val: "23 ms",
    bfStat2Label: "-64% RSS",
    bfStat2Val: "59 MB",
    bfStat3Label: "Multi-Host",
    bfStat3Val: "5 Agents",
    bfSub: "Bun · 5 AI Agents",
    bfTitle: "With batch-fast",
    doneIn: (sec) => `Task Completed in ${sec}s`,
    doneSubFinal: (saved) => `Finished ${saved}s earlier · 0 output.txt spills`,
    doneSubWait: "Baseline still waiting on turns 3–6...",
    footer:
      "Upstream 10-day medians (-33.7% turns · -31.5% quota · -39.7% upload) + measured server benchmark (440 calls · Bun 1.4.5 vs Node 26)",
    headerSub: "Real-World Multi-File Task",
    headerTitle: "batch-fast · 3-Way Comparison",
    outFile: "demo-three-way.svg",
    snapBadgeAgy: "64 ms start",
    snapBadgeBf: "23 ms · 2.8x",
    snapSub: "1.4 KB git + layout + scripts injected upfront",
    snapTitle: "SessionStart Snapshot",
    t1Cmd: "3 concurrent queries + server.ts map",
    t1Title: "batch_search + quick_outline",
    t2Cmd: "L140-210 slice + 3-file edit + verify",
    t2Title: "read_file + apply_edits(verify)",
    taskPill: "Task: Search routes → Outline server.ts → Patch 3 files → Typecheck & test",
    turnWord: "Turn",
  },
  "zh-CN": {
    agyBadge1: "23 ms 本地",
    agyBadge2: "3.5 ms 校验",
    agyFootDone: "✓ 14.1s · 2 轮 · 440 次调用 6.26 s",
    agyFootWait: "正在执行 Node 批量 MCP 调用...",
    agyNote: "440 次调用 CPU 11.06 s · Node 26",
    agyStat1Label: "启动",
    agyStat1Val: "64 ms",
    agyStat2Label: "峰值 RSS",
    agyStat2Val: "162 MB",
    agyStat3Label: "单宿主",
    agyStat3Val: "Antigravity",
    agySub: "原版 0.3.3 · Node 26 · Antigravity",
    agyTitle: "使用 agy-fast",
    baseFootDone: "共 48.2s · 6 轮 · 每操作上传 5.06 KB",
    baseFootWait: "等待每轮首字延迟（中位数 ~6.1s）...",
    baseSub: "未启用批处理（单步串行）",
    baseTitle: "基线 (Baseline)",
    baseTurns: baseTurns(["冷启动", "串行搜索", "42 KB 整读", "拆分编辑", "额外轮次", "串行校验"]),
    bfBadge1: "10 ms 本地",
    bfBadge2: "3.1 ms 校验",
    bfFootDone: "✓ 14.1s · 2 轮 · 440 次调用 2.51 s (-60%)",
    bfFootWait: "正在执行 Bun 批量 MCP 调用...",
    bfNote: AGENTS,
    bfStat1Label: "启动快 2.8x",
    bfStat1Val: "23 ms",
    bfStat2Label: "-64% RSS",
    bfStat2Val: "59 MB",
    bfStat3Label: "多宿主支持",
    bfStat3Val: "5 个 Agent",
    bfSub: "Bun · 5 大 AI Agent",
    bfTitle: "使用 batch-fast",
    doneIn: (sec) => `任务耗时 ${sec}s 完成`,
    doneSubFinal: (saved) => `提前 ${saved}s 完成 · 0 次 output.txt 溢盘`,
    doneSubWait: "基线仍在第 3–6 轮等待中...",
    footer:
      "上游 10 天真实中位数（轮次 -33.7% · 配额 -31.5% · 上传 -39.7%）+ 服务端实测（440 次调用 · Bun 1.4.5 对比 Node 26）",
    headerSub: "真实多文件编码任务",
    headerTitle: "batch-fast · 三方对比演示",
    outFile: "demo-three-way-zh-cn.svg",
    snapBadgeAgy: "启动 64 ms",
    snapBadgeBf: "23 ms · 2.8x",
    snapSub: "首轮前注入 1.4 KB 仓库结构与脚本快照",
    snapTitle: "SessionStart 快照",
    t1Cmd: "3 路并发检索 + server.ts 符号大纲",
    t1Title: "batch_search + quick_outline",
    t2Cmd: "L140-210 切片 + 3 文件原子编辑 + 校验",
    t2Title: "read_file + apply_edits(verify)",
    taskPill: "任务：检索路由 → 提取大纲 → 修改 3 文件 → 类型检查与测试",
    turnWord: "轮次",
  },
  "zh-TW": {
    agyBadge1: "23 ms 本機",
    agyBadge2: "3.5 ms 檢查",
    agyFootDone: "✓ 14.1s · 2 輪 · 440 次呼叫 6.26 s",
    agyFootWait: "正在執行 Node 批次 MCP 呼叫...",
    agyNote: "440 次呼叫 CPU 11.06 s · Node 26",
    agyStat1Label: "啟動",
    agyStat1Val: "64 ms",
    agyStat2Label: "峰值 RSS",
    agyStat2Val: "162 MB",
    agyStat3Label: "單一宿主",
    agyStat3Val: "Antigravity",
    agySub: "原版 0.3.3 · Node 26 · Antigravity",
    agyTitle: "使用 agy-fast",
    baseFootDone: "共 48.2s · 6 輪 · 每操作上傳 5.06 KB",
    baseFootWait: "等待每輪首字延遲（中位數 ~6.1s）...",
    baseSub: "未啟用批次處理（單步序列）",
    baseTitle: "基準 (Baseline)",
    baseTurns: baseTurns(["冷啟動", "序列搜尋", "42 KB 整讀", "拆分編輯", "額外輪次", "序列驗證"]),
    bfBadge1: "10 ms 本機",
    bfBadge2: "3.1 ms 檢查",
    bfFootDone: "✓ 14.1s · 2 輪 · 440 次呼叫 2.51 s (-60%)",
    bfFootWait: "正在執行 Bun 批次 MCP 呼叫...",
    bfNote: AGENTS,
    bfStat1Label: "啟動快 2.8x",
    bfStat1Val: "23 ms",
    bfStat2Label: "-64% RSS",
    bfStat2Val: "59 MB",
    bfStat3Label: "多宿主支援",
    bfStat3Val: "5 個代理",
    bfSub: "Bun · 5 大 AI 代理",
    bfTitle: "使用 batch-fast",
    doneIn: (sec) => `任務耗時 ${sec}s 完成`,
    doneSubFinal: (saved) => `提早 ${saved}s 完成 · 0 次 output.txt 溢出`,
    doneSubWait: "基準仍在第 3–6 輪等待中...",
    footer:
      "上游 10 天真實中位數（輪次 -33.7% · 配額 -31.5% · 上傳 -39.7%）+ 伺服器實測（440 次呼叫 · Bun 1.4.5 對比 Node 26）",
    headerSub: "真實多檔案程式任務",
    headerTitle: "batch-fast · 三方比較示範",
    outFile: "demo-three-way-zh-tw.svg",
    snapBadgeAgy: "啟動 64 ms",
    snapBadgeBf: "23 ms · 2.8x",
    snapSub: "首輪前注入 1.4 KB 儲存庫結構與指令碼快照",
    snapTitle: "SessionStart 快照",
    t1Cmd: "3 路並行搜尋 + server.ts 符號大綱",
    t1Title: "batch_search + quick_outline",
    t2Cmd: "L140-210 切片 + 3 檔案原子編輯 + 驗證",
    t2Title: "read_file + apply_edits(verify)",
    taskPill: "任務：搜尋路由 → 擷取大綱 → 修改 3 檔案 → 型別檢查與測試",
    turnWord: "輪次",
  },
};

const FONT_STACKS = {
  en: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif",
  "zh-CN": "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', -apple-system, sans-serif",
  "zh-TW": "'PingFang TC', 'Heiti TC', 'Noto Sans TC', -apple-system, sans-serif",
};

function esc(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function renderDotGrid() {
  const dots = [];
  for (let x = 24; x < WIDTH; x += 28) {
    for (let y = 24; y < HEIGHT; y += 28) {
      dots.push(`<circle cx="${x}" cy="${y}" r="1" fill="#1E293B" opacity="0.55" />`);
    }
  }
  return dots.join("");
}

const DOT_GRID_SVG = renderDotGrid();

// Timeline percentages over a 10s loop: 0..75% plays the 48.2s baseline race, 75..100% holds the
// end. Base turns: T1 0..12.76%, T2 ..24.59%, T3 ..38.43%, T4 ..49.95%, T5 ..62.24%, T6 ..75%.
// Both batched columns: T1 0..10.43%, T2 ..21.94%.
const BASE_TOTAL = BASE_TURN_TIMES.reduce((sum, t) => sum + t, 0);
const toPct = (sec) => (sec / BASE_TOTAL) * 75;
const BASE_RANGES = BASE_TURN_TIMES.map((t, i) => {
  const start = BASE_TURN_TIMES.slice(0, i).reduce((sum, d) => sum + d, 0);
  return [toPct(start), toPct(start + t)];
});
const FAST_T1_END = toPct(FAST.t1);
const FAST_END = toPct(FAST.total);

function pct(n) {
  return `${Number(n.toFixed(2))}%`;
}

function buildWindowCss() {
  const rules = [
    `.bar { transform-box: fill-box; transform-origin: left center; }`,
    `.base-hdr-bar { animation: baseHdr 10s linear infinite; }`,
    `@keyframes baseHdr { 0% { transform: scaleX(0); } 75%, 100% { transform: scaleX(1); } }`,
    `.base-wait { animation: baseWait 10s step-end infinite; }`,
    `@keyframes baseWait { 0% { opacity: 1; } 75% { opacity: 0; } 100% { opacity: 0; } }`,
    `.base-done { animation: baseDone 10s step-end infinite; }`,
    `@keyframes baseDone { 0% { opacity: 0; } 75% { opacity: 1; } 100% { opacity: 1; } }`,
    ...["agy", "bf"].flatMap((p) => [
      `.${p}-hdr-bar { animation: ${p}Hdr 10s linear infinite; }`,
      `@keyframes ${p}Hdr { 0% { transform: scaleX(0); } ${pct(FAST_END)}, 100% { transform: scaleX(1); } }`,
      `.${p}-wait { animation: ${p}Wait 10s step-end infinite; }`,
      `@keyframes ${p}Wait { 0% { opacity: 1; } ${pct(FAST_END)} { opacity: 0; } 100% { opacity: 0; } }`,
      `.${p}-done { animation: ${p}Done 10s step-end infinite; }`,
      `@keyframes ${p}Done { 0% { opacity: 0; } ${pct(FAST_END)} { opacity: 1; } 100% { opacity: 1; } }`,
      `.${p}-sum { animation: ${p}Sum 10s ease-out infinite; }`,
      `@keyframes ${p}Sum { 0%, ${pct(FAST_END - 0.44)} { opacity: 0; } ${pct(FAST_END + 1.56)}, 100% { opacity: 1; } }`,
    ]),
    `.fast-sub-wait { animation: fastSubWait 10s step-end infinite; }`,
    `@keyframes fastSubWait { 0% { opacity: 1; } 75% { opacity: 0; } 100% { opacity: 0; } }`,
    `.fast-sub-final { animation: fastSubFinal 10s step-end infinite; }`,
    `@keyframes fastSubFinal { 0% { opacity: 0; } 75% { opacity: 1; } 100% { opacity: 1; } }`,
  ];

  // Base turn bars + step visibility
  for (let i = 0; i < BASE_RANGES.length; i++) {
    const [s, e] = BASE_RANGES[i];
    rules.push(`.base-bar-${i} { animation: baseBar${i} 10s linear infinite; }`);
    rules.push(
      `@keyframes baseBar${i} { 0%, ${pct(s)} { transform: scaleX(0); opacity: 0; } ${pct(s + 0.01)} { opacity: 1; transform: scaleX(0); } ${pct(e)} { opacity: 1; transform: scaleX(1); } ${pct(e + 0.01)}, 100% { opacity: 0; transform: scaleX(1); } }`,
    );

    const endFade = i === 5 ? "" : `${pct(e)} { opacity: 0; }`;
    rules.push(`.base-step-${i} { animation: baseStep${i} 10s step-end infinite; }`);
    rules.push(
      `@keyframes baseStep${i} { 0% { opacity: ${i === 0 ? 1 : 0}; } ${pct(s)} { opacity: 1; } ${endFade} 100% { opacity: ${i === 5 ? 1 : 0}; } }`,
    );

    rules.push(`.base-row-dim-${i} { animation: baseRowDim${i} 10s step-end infinite; }`);
    rules.push(
      `@keyframes baseRowDim${i} { 0% { opacity: ${i === 0 ? 1 : 0.45}; } ${pct(s)} { opacity: 1; } 100% { opacity: 1; } }`,
    );
  }

  // Fast T1/T2 bars
  for (const [prefix, t1End, t2End] of [
    ["agy", FAST_T1_END, FAST_END],
    ["bf", FAST_T1_END, FAST_END],
  ]) {
    rules.push(`.${prefix}-t1-bar { animation: ${prefix}T1Bar 10s linear infinite; }`);
    rules.push(
      `@keyframes ${prefix}T1Bar { 0% { transform: scaleX(0); opacity: 1; } ${pct(t1End)} { transform: scaleX(1); opacity: 1; } ${pct(t1End + 0.01)}, 100% { opacity: 0; } }`,
    );
    rules.push(`.${prefix}-t2-bar { animation: ${prefix}T2Bar 10s linear infinite; }`);
    rules.push(
      `@keyframes ${prefix}T2Bar { 0%, ${pct(t1End)} { transform: scaleX(0); opacity: 0; } ${pct(t1End + 0.01)} { opacity: 1; transform: scaleX(0); } ${pct(t2End)} { opacity: 1; transform: scaleX(1); } ${pct(t2End + 0.01)}, 100% { opacity: 0; } }`,
    );
    rules.push(`.${prefix}-t1-only { animation: ${prefix}T1Only 10s step-end infinite; }`);
    rules.push(
      `@keyframes ${prefix}T1Only { 0% { opacity: 1; } ${pct(t1End)} { opacity: 0; } 100% { opacity: 0; } }`,
    );
    rules.push(`.${prefix}-t2-on { animation: ${prefix}T2On 10s step-end infinite; }`);
    rules.push(
      `@keyframes ${prefix}T2On { 0% { opacity: 0; } ${pct(t1End)} { opacity: 1; } 100% { opacity: 1; } }`,
    );
    rules.push(`.${prefix}-t2-dim { animation: ${prefix}T2Dim 10s step-end infinite; }`);
    rules.push(
      `@keyframes ${prefix}T2Dim { 0% { opacity: 0.45; } ${pct(t1End)} { opacity: 1; } 100% { opacity: 1; } }`,
    );
  }

  return rules.join("\n    ");
}

function renderChrome(x, y, w, h, title, sub, turnEls, timerEls, accent, hdrClass) {
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#0F172A" stroke="#1E293B" stroke-width="1.5" />
    <circle cx="${x + 18}" cy="${y + 22}" r="4.5" fill="#EF4444" />
    <circle cx="${x + 33}" cy="${y + 22}" r="4.5" fill="#F59E0B" />
    <circle cx="${x + 48}" cy="${y + 22}" r="4.5" fill="#22C55E" />
    <text x="${x + 66}" y="${y + 23}" fill="#F8FAFC" font-size="13.5" font-weight="700">${esc(title)}</text>
    <text x="${x + 66}" y="${y + 40}" fill="#64748B" font-size="11">${esc(sub)}</text>
    <rect x="${x + w - 142}" y="${y + 13}" width="68" height="22" rx="11" fill="#1E293B" stroke="#334155" stroke-width="1" />
    ${turnEls}
    <rect x="${x + w - 68}" y="${y + 13}" width="56" height="22" rx="11" fill="${accent}22" stroke="${accent}88" stroke-width="1" />
    ${timerEls}
    <line x1="${x + 1}" y1="${y + 52}" x2="${x + w - 1}" y2="${y + 52}" stroke="#1E293B" stroke-width="2" />
    <rect class="bar ${hdrClass}" x="${x + 1}" y="${y + 51}" width="${w - 2}" height="2.5" fill="${accent}" />
  `;
}

function renderBaseColumn(c) {
  const x = 24;
  const y = 68;
  const w = 412;
  const h = 506;
  const cumulative = BASE_RANGES.map(([, end]) => `${((end / 75) * BASE_TOTAL).toFixed(1)}s`);

  const turnEls = cumulative
    .map(
      (_, i) =>
        `<text class="base-step-${i}" opacity="${i === 5 ? 1 : 0}" x="${x + w - 108}" y="${y + 28}" text-anchor="middle" fill="#CBD5E1" font-size="11" font-weight="600">${esc(c.turnWord)} ${i + 1}/6</text>`,
    )
    .join("");

  const timerEls = cumulative
    .map(
      (t, i) =>
        `<text class="base-step-${i}" opacity="${i === 5 ? 1 : 0}" x="${x + w - 40}" y="${y + 28}" text-anchor="middle" fill="#FB7185" font-size="11" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${t}</text>`,
    )
    .join("");

  let out = renderChrome(
    x,
    y,
    w,
    h,
    c.baseTitle,
    c.baseSub,
    turnEls,
    timerEls,
    "#F43F5E",
    "base-hdr-bar",
  );

  for (let i = 0; i < c.baseTurns.length; i++) {
    const t = c.baseTurns[i];
    const rowY = y + 66 + i * 64;
    const rowX = x + 14;
    const rowW = w - 28;
    const rowH = 54;

    out += `
      <g class="base-row-dim-${i}" opacity="1">
        <rect x="${rowX}" y="${rowY}" width="${rowW}" height="${rowH}" rx="8" fill="#11192C" stroke="#1E293B" stroke-width="1.2" />
        <rect x="${rowX + 10}" y="${rowY + 10}" width="26" height="17" rx="5" fill="#1E293B" />
        <text x="${rowX + 23}" y="${rowY + 22}" text-anchor="middle" fill="#94A3B8" font-size="10.5" font-weight="700">T${i + 1}</text>
        <text x="${rowX + 44}" y="${rowY + 22.5}" fill="#F1F5F9" font-size="12.5" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(t.label)}</text>
        <rect x="${rowX + rowW - 134}" y="${rowY + 9}" width="84" height="17" rx="8.5" fill="#FB718520" />
        <text x="${rowX + rowW - 92}" y="${rowY + 21}" text-anchor="middle" fill="#FB7185" font-size="9.5" font-weight="600">${esc(t.badge)}</text>
        <text x="${rowX + rowW - 10}" y="${rowY + 22}" text-anchor="end" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${t.dur.toFixed(1)}s</text>
        <text x="${rowX + 12}" y="${rowY + 41}" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(t.cmd)}</text>
        <rect class="bar base-bar-${i}" opacity="0" x="${rowX + 10}" y="${rowY + rowH - 5}" width="${rowW - 20}" height="2.5" rx="1.25" fill="#F59E0B" />
      </g>
    `;
  }

  out += `
    <line x1="${x + 14}" y1="${y + h - 38}" x2="${x + w - 14}" y2="${y + h - 38}" stroke="#1E293B" stroke-width="1" />
    <text class="base-wait" opacity="0" x="${x + 16}" y="${y + h - 16}" fill="#94A3B8" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.baseFootWait)}</text>
    <text class="base-done" opacity="1" x="${x + 16}" y="${y + h - 16}" fill="#FB7185" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.baseFootDone)}</text>
  `;
  return out;
}

function renderFastColumn(opts) {
  const {
    prefix,
    x,
    c,
    title,
    sub,
    accent,
    totalSec,
    t1Dur,
    t2Dur,
    snapBadge,
    t1Badge,
    t2Badge,
    stat1Val,
    stat1Label,
    stat2Val,
    stat2Label,
    stat3Val,
    stat3Label,
    noteText,
    footWait,
    footDone,
  } = opts;

  const y = 68;
  const w = 412;
  const h = 506;
  const saved = (BASE_TOTAL - totalSec).toFixed(1);

  const turnEls = `
    <text class="${prefix}-t1-only" opacity="0" x="${x + w - 108}" y="${y + 28}" text-anchor="middle" fill="#CBD5E1" font-size="11" font-weight="600">${esc(c.turnWord)} 1/2</text>
    <text class="${prefix}-t2-on" opacity="1" x="${x + w - 108}" y="${y + 28}" text-anchor="middle" fill="#CBD5E1" font-size="11" font-weight="600">${esc(c.turnWord)} 2/2</text>
  `;
  const timerEls = `
    <text class="${prefix}-t1-only" opacity="0" x="${x + w - 40}" y="${y + 28}" text-anchor="middle" fill="${accent}" font-size="11" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${t1Dur.toFixed(1)}s</text>
    <text class="${prefix}-t2-on" opacity="1" x="${x + w - 40}" y="${y + 28}" text-anchor="middle" fill="${accent}" font-size="11" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${totalSec.toFixed(1)}s</text>
  `;

  let out = renderChrome(x, y, w, h, title, sub, turnEls, timerEls, accent, `${prefix}-hdr-bar`);

  const rowX = x + 14;
  const rowW = w - 28;
  const snapY = y + 66;
  out += `
    <rect x="${rowX}" y="${snapY}" width="${rowW}" height="52" rx="8" fill="#101E36" stroke="#1E3A5F" stroke-width="1.2" />
    <text x="${rowX + 12}" y="${snapY + 21}" fill="#38BDF8" font-size="12" font-weight="700">⚡ ${esc(c.snapTitle)}</text>
    <rect x="${rowX + rowW - 94}" y="${snapY + 9}" width="84" height="17" rx="8.5" fill="${accent}22" />
    <text x="${rowX + rowW - 52}" y="${snapY + 21}" text-anchor="middle" fill="${accent}" font-size="10" font-weight="700">${esc(snapBadge)}</text>
    <text x="${rowX + 12}" y="${snapY + 39}" fill="#94A3B8" font-size="10.5">${esc(c.snapSub)}</text>
  `;

  const t1Y = snapY + 62;
  out += `
    <rect x="${rowX}" y="${t1Y}" width="${rowW}" height="56" rx="8" fill="#11192C" stroke="#1E293B" stroke-width="1.2" />
    <rect x="${rowX + 10}" y="${t1Y + 10}" width="26" height="17" rx="5" fill="#064E3B" />
    <text x="${rowX + 23}" y="${t1Y + 22}" text-anchor="middle" fill="#34D399" font-size="10.5" font-weight="700">T1</text>
    <text x="${rowX + 44}" y="${t1Y + 22.5}" fill="#F1F5F9" font-size="11.2" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.t1Title)}</text>
    <rect x="${rowX + rowW - 118}" y="${t1Y + 9}" width="70" height="17" rx="8.5" fill="${accent}22" />
    <text x="${rowX + rowW - 83}" y="${t1Y + 21}" text-anchor="middle" fill="${accent}" font-size="9.5" font-weight="600">${esc(t1Badge)}</text>
    <text x="${rowX + rowW - 10}" y="${t1Y + 22}" text-anchor="end" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${t1Dur.toFixed(1)}s</text>
    <text x="${rowX + 12}" y="${t1Y + 41}" fill="#94A3B8" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.t1Cmd)}</text>
    <rect class="bar ${prefix}-t1-bar" opacity="0" x="${rowX + 10}" y="${t1Y + 51}" width="${rowW - 20}" height="2.5" rx="1.25" fill="${accent}" />
  `;

  const t2Y = t1Y + 66;
  out += `
    <g class="${prefix}-t2-dim" opacity="1">
      <rect x="${rowX}" y="${t2Y}" width="${rowW}" height="56" rx="8" fill="#11192C" stroke="#1E293B" stroke-width="1.2" />
      <rect x="${rowX + 10}" y="${t2Y + 10}" width="26" height="17" rx="5" fill="#064E3B" />
      <text x="${rowX + 23}" y="${t2Y + 22}" text-anchor="middle" fill="#34D399" font-size="10.5" font-weight="700">T2</text>
      <text x="${rowX + 44}" y="${t2Y + 22.5}" fill="#F1F5F9" font-size="11.2" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.t2Title)}</text>
      <rect x="${rowX + rowW - 118}" y="${t2Y + 9}" width="70" height="17" rx="8.5" fill="${accent}22" />
      <text x="${rowX + rowW - 83}" y="${t2Y + 21}" text-anchor="middle" fill="${accent}" font-size="9.5" font-weight="600">${esc(t2Badge)}</text>
      <text x="${rowX + rowW - 10}" y="${t2Y + 22}" text-anchor="end" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${t2Dur.toFixed(1)}s</text>
      <text x="${rowX + 12}" y="${t2Y + 41}" fill="#94A3B8" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.t2Cmd)}</text>
      <rect class="bar ${prefix}-t2-bar" opacity="0" x="${rowX + 10}" y="${t2Y + 51}" width="${rowW - 20}" height="2.5" rx="1.25" fill="${accent}" />
    </g>
  `;

  const sumY = t2Y + 72;
  const sumH = 180;
  const boxW = 114;
  const boxGap = 11;
  const boxStart = rowX + 10;

  out += `
    <g class="${prefix}-sum" opacity="1">
      <rect x="${rowX}" y="${sumY}" width="${rowW}" height="${sumH}" rx="10" fill="#0D2229" stroke="${accent}66" stroke-width="1.3" />
      <circle cx="${rowX + 26}" cy="${sumY + 26}" r="11" fill="${accent}" />
      <path d="M${rowX + 21} ${sumY + 26} l3.5 3.5 l6.5 -7" stroke="#0B1120" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round" />
      <text x="${rowX + 46}" y="${sumY + 24}" fill="#F8FAFC" font-size="14" font-weight="700">${esc(c.doneIn(totalSec.toFixed(1)))}</text>
      <text class="fast-sub-wait" opacity="0" x="${rowX + 46}" y="${sumY + 40}" fill="${accent}" font-size="11">${esc(c.doneSubWait)}</text>
      <text class="fast-sub-final" opacity="1" x="${rowX + 46}" y="${sumY + 40}" fill="${accent}" font-size="11">${esc(c.doneSubFinal(saved))}</text>

      <rect x="${boxStart}" y="${sumY + 58}" width="${boxW}" height="68" rx="8" fill="#0F172A" stroke="#1E293B" stroke-width="1" />
      <text x="${boxStart + boxW / 2}" y="${sumY + 87}" text-anchor="middle" fill="${accent}" font-size="16" font-weight="700">${esc(stat1Val)}</text>
      <text x="${boxStart + boxW / 2}" y="${sumY + 107}" text-anchor="middle" fill="#94A3B8" font-size="10.5">${esc(stat1Label)}</text>

      <rect x="${boxStart + boxW + boxGap}" y="${sumY + 58}" width="${boxW}" height="68" rx="8" fill="#0F172A" stroke="#1E293B" stroke-width="1" />
      <text x="${boxStart + boxW + boxGap + boxW / 2}" y="${sumY + 87}" text-anchor="middle" fill="${accent}" font-size="16" font-weight="700">${esc(stat2Val)}</text>
      <text x="${boxStart + boxW + boxGap + boxW / 2}" y="${sumY + 107}" text-anchor="middle" fill="#94A3B8" font-size="10.5">${esc(stat2Label)}</text>

      <rect x="${boxStart + (boxW + boxGap) * 2}" y="${sumY + 58}" width="${boxW}" height="68" rx="8" fill="#0F172A" stroke="#1E293B" stroke-width="1" />
      <text x="${boxStart + (boxW + boxGap) * 2 + boxW / 2}" y="${sumY + 87}" text-anchor="middle" fill="${accent}" font-size="15" font-weight="700">${esc(stat3Val)}</text>
      <text x="${boxStart + (boxW + boxGap) * 2 + boxW / 2}" y="${sumY + 107}" text-anchor="middle" fill="#94A3B8" font-size="10.5">${esc(stat3Label)}</text>

      <text x="${rowX + rowW / 2}" y="${sumY + 154}" text-anchor="middle" fill="#94A3B8" font-size="11">${esc(noteText)}</text>
    </g>

    <line x1="${x + 14}" y1="${y + h - 38}" x2="${x + w - 14}" y2="${y + h - 38}" stroke="#1E293B" stroke-width="1" />
    <text class="${prefix}-wait" opacity="0" x="${x + 16}" y="${y + h - 16}" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(footWait)}</text>
    <text class="${prefix}-done" opacity="1" x="${x + 16}" y="${y + h - 16}" fill="${accent}" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(footDone)}</text>
  `;
  return out;
}

function buildAnimatedSvg(locale) {
  const c = COPY[locale];
  const fontStack = FONT_STACKS[locale];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${esc(c.headerTitle)}">
  <style>
    ${buildWindowCss()}
    @media (prefers-reduced-motion: reduce) {
      * { animation: none !important; }
    }
  </style>
  <g font-family="${fontStack}">
    <rect width="${WIDTH}" height="${HEIGHT}" fill="#0B1120" />
    ${DOT_GRID_SVG}

    <rect x="24" y="14" width="32" height="32" rx="8" fill="#111C33" stroke="#1E293B" stroke-width="1.2" />
    <path d="M40 20 L48 37 L43 37 L40 31 L37 37 L32 37 Z" fill="#F8FAFC" />
    <circle cx="40" cy="39" r="2" fill="#34D399" />
    <text x="68" y="36" fill="#F8FAFC" font-size="18" font-weight="700">${esc(c.headerTitle)}</text>
    <text x="342" y="36" fill="#94A3B8" font-size="13">${esc(c.headerSub)}</text>

    <rect x="758" y="16" width="538" height="28" rx="14" fill="#111C33" stroke="#1E3A5F" stroke-width="1.2" />
    <text x="1027" y="34" text-anchor="middle" fill="#CBD5E1" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.taskPill)}</text>

    ${renderBaseColumn(c)}
    ${renderFastColumn({
      accent: "#38BDF8",
      c,
      footDone: c.agyFootDone,
      footWait: c.agyFootWait,
      noteText: c.agyNote,
      prefix: "agy",
      snapBadge: c.snapBadgeAgy,
      stat1Label: c.agyStat1Label,
      stat1Val: c.agyStat1Val,
      stat2Label: c.agyStat2Label,
      stat2Val: c.agyStat2Val,
      stat3Label: c.agyStat3Label,
      stat3Val: c.agyStat3Val,
      sub: c.agySub,
      t1Badge: c.agyBadge1,
      t1Dur: FAST.t1,
      t2Badge: c.agyBadge2,
      t2Dur: FAST.t2,
      title: c.agyTitle,
      totalSec: FAST.total,
      x: 454,
    })}
    ${renderFastColumn({
      accent: "#34D399",
      c,
      footDone: c.bfFootDone,
      footWait: c.bfFootWait,
      noteText: c.bfNote,
      prefix: "bf",
      snapBadge: c.snapBadgeBf,
      stat1Label: c.bfStat1Label,
      stat1Val: c.bfStat1Val,
      stat2Label: c.bfStat2Label,
      stat2Val: c.bfStat2Val,
      stat3Label: c.bfStat3Label,
      stat3Val: c.bfStat3Val,
      sub: c.bfSub,
      t1Badge: c.bfBadge1,
      t1Dur: FAST.t1,
      t2Badge: c.bfBadge2,
      t2Dur: FAST.t2,
      title: c.bfTitle,
      totalSec: FAST.total,
      x: 884,
    })}

    <text x="${WIDTH / 2}" y="${HEIGHT - 16}" text-anchor="middle" fill="#64748B" font-size="11.5">${esc(c.footer)}</text>
  </g>
</svg>
`;
}

for (const locale of Object.keys(COPY)) {
  const svg = buildAnimatedSvg(locale);
  const outPath = path.join(assetsDir, COPY[locale].outFile);
  await fs.writeFile(outPath, svg, "utf8");
  const stat = await fs.stat(outPath);
  console.log(`Generated ${path.relative(rootDir, outPath)} (${(stat.size / 1024).toFixed(1)} KB)`);
}
