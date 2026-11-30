#!/usr/bin/env bun
// Builds the animated README demo (assets/demo-three-way*.svg): the same multi-file task with
// built-in tools only, with agy-fast 0.3.3 and with batch-fast, side by side.
//
//   bun scripts/build-demo-svg.mjs
//
// The animation is CSS keyframes inside the SVG: no script and no external font, so it plays
// where SVG is shown as an image (GitHub READMEs). The last frame is the static state, which
// is what viewers that ask for reduced motion see.
//
// Turn times are upstream agy-fast's medians from real Antigravity sessions (the numbers of the
// original before/after GIF). Server times are the medians of docs/BENCHMARK.md for a warm
// server. agy-fast and batch-fast batch the same way, so they take the same turns.
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const W = 1200;
const H = 664;
const CYCLE = 16; // seconds per loop
const LEAD = 0.4; // seconds before the clock starts
const RUN = 11.5; // seconds the 48.2 s of the baseline take
const BASELINE_TOTAL = 48.2;
const SCALE = RUN / BASELINE_TOTAL;

const SANS =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, 'PingFang SC', 'PingFang TC', 'Microsoft YaHei', 'Microsoft JhengHei', 'Noto Sans CJK SC', sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

const COLORS = {
  bg: "#0a0f1d",
  panel: "#0f172a",
  card: "#131d33",
  border: "#24324d",
  text: "#e6edf7",
  muted: "#8a9ab5",
  dim: "#5b6b86",
  baseline: "#f0596b",
  agy: "#4f8ff7",
  batch: "#2fcf7a",
  amber: "#f5b84a",
};

// --- Text ----------------------------------------------------------------------------------------

const STRINGS = {
  en: {
    title: "batch-fast · Same task, three setups",
    task: "Task: search routes → outline server.ts → patch 3 files → typecheck & test",
    turn: (n, total) => `Turn ${n}/${total}`,
    baseline: ["Baseline", "Antigravity built-in tools"],
    agy: ["agy-fast 0.3.3", "Node · Antigravity only"],
    batch: ["batch-fast", "Bun · 5 agents"],
    chips: [
      "cold start",
      "serial search",
      "42 KB blind read",
      "fragmented",
      "TTFT wait",
      "serial verify",
    ],
    snapshot: "SessionStart snapshot",
    snapshotDetail: "git + layout + scripts before turn 1",
    snapshotChip: { agy: "Antigravity only", batch: "every agent" },
    t1Detail: "6 queries + server.ts outline",
    t2Detail: "L140–210 + 3-file edit + verify",
    local: (ms) => `${ms} ms local`,
    verify: (ms) => `${ms} ms + verify`,
    done: (s) => `Task completed in ${s}s`,
    agySub: "2 LLM turns instead of 6",
    batchSub: "Same 2 turns as agy-fast",
    agyStats: [
      ["3.4×", "faster"],
      ["2 vs 6", "LLM turns"],
      ["1 agent", "Antigravity"],
    ],
    batchStats: [
      ["23 ms", "start (agy 64)"],
      ["59 MB", "peak (agy 162)"],
      ["5 agents", "(agy-fast: 1)"],
    ],
    agyNote: "Server: Node · 64 ms start · 162 MB peak",
    batchNote: "Also 3.4× faster than baseline · same 8.8 KB cap",
    waiting: "Waiting on per-turn TTFT…",
    batching: "Batching the next step…",
    baselineDone: "✓ 48.2s total · 6 LLM turns",
    agyDone: "✓ 14.1s total · 2 LLM turns",
    batchDone: "✓ 14.1s total · 2 LLM turns · 5 agents",
    footer: [
      "Turn times: upstream agy-fast medians from real Antigravity sessions (55 sessions, 8,446 turns) · Server numbers: docs/BENCHMARK.md (warm server, macOS arm64)",
      "agy-fast and batch-fast batch the same way and take the same turns; batch-fast changes the server and where it runs.",
    ],
  },
  "zh-CN": {
    title: "batch-fast · 同一任务，三种配置",
    task: "任务：搜索路由 → server.ts 大纲 → 修改 3 个文件 → 类型检查与测试",
    turn: (n, total) => `第 ${n}/${total} 轮`,
    baseline: ["基线", "Antigravity 内置工具"],
    agy: ["agy-fast 0.3.3", "Node · 仅 Antigravity"],
    batch: ["batch-fast", "Bun · 5 个智能体"],
    chips: ["冷启动", "串行搜索", "盲读 42 KB", "碎片化", "等待首字", "串行验证"],
    snapshot: "SessionStart 快照",
    snapshotDetail: "首轮前注入 git、目录结构与脚本",
    snapshotChip: { agy: "仅 Antigravity", batch: "所有智能体" },
    t1Detail: "6 个查询 + server.ts 大纲",
    t2Detail: "L140–210 + 3 文件编辑 + 验证",
    local: (ms) => `本地 ${ms} ms`,
    verify: (ms) => `${ms} ms + 验证`,
    done: (s) => `任务完成，用时 ${s}s`,
    agySub: "2 轮模型调用，而不是 6 轮",
    batchSub: "与 agy-fast 相同的 2 轮",
    agyStats: [
      ["3.4×", "更快"],
      ["2 vs 6", "模型轮次"],
      ["1 个", "仅 Antigravity"],
    ],
    batchStats: [
      ["23 ms", "启动（agy 64）"],
      ["59 MB", "峰值（agy 162）"],
      ["5 个", "智能体（agy 1）"],
    ],
    agyNote: "服务：Node · 启动 64 ms · 峰值 162 MB",
    batchNote: "同样比基线快 3.4× · 相同的 8.8 KB 上限",
    waiting: "等待每轮首字延迟…",
    batching: "正在打包下一步…",
    baselineDone: "✓ 共 48.2s · 6 轮模型调用",
    agyDone: "✓ 共 14.1s · 2 轮模型调用",
    batchDone: "✓ 共 14.1s · 2 轮 · 5 个智能体",
    footer: [
      "轮次耗时：上游 agy-fast 在真实 Antigravity 会话中的中位数（55 场会话，8,446 轮）· 服务端数据：docs/BENCHMARK.zh-CN.md（预热后的服务，macOS arm64）",
      "agy-fast 与 batch-fast 的打包方式相同、轮次相同；batch-fast 改变的是服务本身以及可运行的智能体。",
    ],
  },
  "zh-TW": {
    title: "batch-fast · 同一任務，三種設定",
    task: "任務：搜尋路由 → server.ts 大綱 → 修改 3 個檔案 → 型別檢查與測試",
    turn: (n, total) => `第 ${n}/${total} 輪`,
    baseline: ["基線", "Antigravity 內建工具"],
    agy: ["agy-fast 0.3.3", "Node · 僅 Antigravity"],
    batch: ["batch-fast", "Bun · 5 個代理"],
    chips: ["冷啟動", "串行搜尋", "盲讀 42 KB", "碎片化", "等待首字", "串行驗證"],
    snapshot: "SessionStart 快照",
    snapshotDetail: "首輪前注入 git、目錄結構與腳本",
    snapshotChip: { agy: "僅 Antigravity", batch: "所有代理" },
    t1Detail: "6 個查詢 + server.ts 大綱",
    t2Detail: "L140–210 + 3 檔案編輯 + 驗證",
    local: (ms) => `本機 ${ms} ms`,
    verify: (ms) => `${ms} ms + 驗證`,
    done: (s) => `任務完成，用時 ${s}s`,
    agySub: "2 輪模型呼叫，而不是 6 輪",
    batchSub: "與 agy-fast 相同的 2 輪",
    agyStats: [
      ["3.4×", "更快"],
      ["2 vs 6", "模型輪次"],
      ["1 個", "僅 Antigravity"],
    ],
    batchStats: [
      ["23 ms", "啟動（agy 64）"],
      ["59 MB", "峰值（agy 162）"],
      ["5 個", "代理（agy 1）"],
    ],
    agyNote: "伺服器：Node · 啟動 64 ms · 峰值 162 MB",
    batchNote: "同樣比基線快 3.4× · 相同的 8.8 KB 上限",
    waiting: "等待每輪首字延遲…",
    batching: "正在打包下一步…",
    baselineDone: "✓ 共 48.2s · 6 輪模型呼叫",
    agyDone: "✓ 共 14.1s · 2 輪模型呼叫",
    batchDone: "✓ 共 14.1s · 2 輪 · 5 個代理",
    footer: [
      "輪次耗時：上游 agy-fast 在真實 Antigravity 工作階段中的中位數（55 場，8,446 輪）· 伺服器資料：docs/BENCHMARK.zh-TW.md（預熱後的伺服器，macOS arm64）",
      "agy-fast 與 batch-fast 的打包方式相同、輪次相同；batch-fast 改變的是伺服器本身以及可執行的代理。",
    ],
  },
};

const OUTPUTS = {
  en: "assets/demo-three-way.svg",
  "zh-CN": "assets/demo-three-way-zh-cn.svg",
  "zh-TW": "assets/demo-three-way-zh-tw.svg",
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Approximate text width: CJK and full-width characters are one em, the rest 0.6 em. */
function textWidth(text, size) {
  let em = 0;
  for (const ch of text) em += /[⺀-￯]/.test(ch) ? 1 : 0.6;
  return em * size;
}

// --- Animation -------------------------------------------------------------------------------------

const pct = (simSeconds) => (((LEAD + simSeconds * SCALE) / CYCLE) * 100).toFixed(3);

function parseStop(css) {
  const opacity = /opacity:([\d.]+)/.exec(css);
  const scale = /scaleX\(([\d.]+)\)/.exec(css);
  return { opacity: opacity ? Number(opacity[1]) : null, scale: scale ? Number(scale[1]) : null };
}

/** The value of keyframes at `at` percent of the loop, for still frames (--frame). */
function valueAt(stops, timing, at) {
  const points = stops.map(([p, css]) => ({
    p: Number(String(p).replace("%", "")),
    ...parseStop(css),
  }));
  let i = points.findLastIndex((pt) => pt.p <= at);
  if (i < 0) i = 0;
  const a = points[i];
  const b = points[i + 1];
  if (!b || timing !== "linear") return a;
  const f = (at - a.p) / (b.p - a.p || 1);
  const mix = (x, y) => (x === null ? null : x + (y - x) * f);
  return { opacity: mix(a.opacity, b.opacity), scale: mix(a.scale, b.scale) };
}

class Animator {
  constructor(frameAt = null) {
    this.rules = [];
    this.count = 0;
    this.frameAt = frameAt;
  }
  /** Adds keyframes; returns the class to put on the element. */
  add(stops, timing = "linear") {
    const name = `a${++this.count}`;
    if (this.frameAt !== null) {
      const v = valueAt(stops, timing, (this.frameAt / CYCLE) * 100);
      const css = [
        v.opacity !== null ? `opacity:${v.opacity}` : "",
        v.scale !== null ? `transform:scaleX(${v.scale})` : "",
      ];
      this.rules.push(`.${name}{${css.filter(Boolean).join(";")}}`);
      return name;
    }
    const frames = stops
      .map(([at, css]) => `${String(at).endsWith("%") ? at : `${at}%`}{${css}}`)
      .join("");
    this.rules.push(
      `@keyframes ${name}{${frames}}.${name}{animation:${name} ${CYCLE}s ${timing} infinite}`,
    );
    return name;
  }
  /** Visible from sim time `from` until `to` (null: until the end of the loop). */
  window(from, to) {
    const stops = [
      [0, "opacity:0"],
      [pct(from), "opacity:1"],
    ];
    if (to !== null) stops.push([pct(to), "opacity:0"]);
    stops.push([100, `opacity:${to === null ? 1 : 0}`]);
    return this.add(stops, "steps(1,end)");
  }
  /** Fades from `low` to full opacity at sim time `at`. */
  fadeIn(at, low = 0) {
    const start = Number(pct(at));
    return this.add([
      [0, `opacity:${low}`],
      [start.toFixed(3), `opacity:${low}`],
      [(start + 1.5).toFixed(3), "opacity:1"],
      [100, "opacity:1"],
    ]);
  }
  /** Grows from nothing to full width between two sim times, shown only meanwhile. */
  progress(from, to, keep = false) {
    const a = Number(pct(from));
    const b = Number(pct(to));
    return this.add([
      [0, "transform:scaleX(0);opacity:0"],
      [a.toFixed(3), "transform:scaleX(0);opacity:1"],
      [b.toFixed(3), "transform:scaleX(1);opacity:1"],
      [(b + 0.05).toFixed(3), `transform:scaleX(1);opacity:${keep ? 1 : 0}`],
      [100, `transform:scaleX(1);opacity:${keep ? 1 : 0}`],
    ]);
  }
}

// --- Drawing ---------------------------------------------------------------------------------------

const PANEL_Y = 84;
const PANEL_H = 520;
const PANEL_W = 376;
const CARD_W = PANEL_W - 28;

function text(
  x,
  y,
  value,
  { size = 12, weight = 400, fill = COLORS.text, font = SANS, anchor = "start", cls = "" } = {},
) {
  return `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${cls ? ` class="${cls}"` : ""}>${esc(value)}</text>`;
}

function chip(xRight, y, label, color, cls = "", backing = "") {
  const w = textWidth(label, 10.5) + 14;
  const x = xRight - w;
  const under = backing
    ? `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="18" rx="9" fill="${backing}"/>`
    : "";
  return `<g${cls ? ` class="${cls}"` : ""}>${under}<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="18" rx="9" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-opacity="0.45"/>${text(x + w / 2, y + 12.5, label, { size: 10.5, fill: color, font: MONO, anchor: "middle" })}</g>`;
}

function pill(xRight, y, label, { color, w, bold = true, cls = "" }) {
  const width = w ?? textWidth(label, 12) + 22;
  const x = xRight - width;
  return `<g${cls ? ` class="${cls}"` : ""}><rect x="${x}" y="${y}" width="${width}" height="22" rx="11" fill="${color}" fill-opacity="0.12" stroke="${color}" stroke-opacity="0.5"/>${text(x + width / 2, y + 15, label, { size: 12, weight: bold ? 700 : 500, fill: color, font: MONO, anchor: "middle" })}</g>`;
}

/**
 * One panel. `turns`: [{ label, tool, detail, chip, start, end }], `extra` draws whatever comes
 * after the turn cards (the result card) and returns its markup.
 */
function panel(
  anim,
  s,
  x0,
  { title, subtitle, accent, turns, total, snapshot, extra, running, done },
) {
  const y0 = PANEL_Y;
  const out = [];
  out.push(
    `<rect x="${x0}" y="${y0}" width="${PANEL_W}" height="${PANEL_H}" rx="14" fill="${COLORS.panel}" stroke="${accent}" stroke-opacity="0.35"/>`,
  );
  for (const [i, c] of ["#ff5f57", "#febc2e", "#28c840"].entries()) {
    out.push(`<circle cx="${x0 + 18 + i * 12}" cy="${y0 + 22}" r="4" fill="${c}"/>`);
  }
  out.push(text(x0 + 58, y0 + 27, title, { size: 15, weight: 700 }));
  out.push(text(x0 + 18, y0 + 46, subtitle, { size: 11.5, fill: COLORS.muted }));

  // Turn counter and clock, top right
  const xr = x0 + PANEL_W - 14;
  const clockW = 64;
  for (let i = 0; i <= Math.floor(total); i++) {
    const label = `${i.toFixed(1)}s`;
    out.push(
      pill(xr, y0 + 12, label, {
        color: accent,
        w: clockW,
        cls: anim.window(i, Math.min(i + 1, total)),
      }),
    );
  }
  out.push(
    pill(xr, y0 + 12, `${total.toFixed(1)}s`, {
      color: COLORS.batch,
      w: clockW,
      cls: anim.window(total, null),
    }),
  );
  const turnW = textWidth(s.turn(9, 9), 12) + 22;
  turns.forEach((t, i) => {
    const until = i + 1 < turns.length ? turns[i + 1].start : null;
    out.push(
      pill(xr - clockW - 6, y0 + 12, s.turn(i + 1, turns.length), {
        color: COLORS.muted,
        w: turnW,
        bold: false,
        cls: anim.window(i === 0 ? 0 : t.start, until),
      }),
    );
  });

  // Progress line under the header
  out.push(
    `<rect x="${x0 + 14}" y="${y0 + 58}" width="${PANEL_W - 28}" height="3" rx="1.5" fill="${COLORS.border}"/>`,
  );
  out.push(
    `<rect x="${x0 + 14}" y="${y0 + 58}" width="${PANEL_W - 28}" height="3" rx="1.5" fill="${accent}" class="bar ${anim.progress(0, total, true)}"/>`,
  );

  let y = y0 + 72;
  const cx = x0 + 14;
  if (snapshot) {
    const g = anim.fadeIn(0, 0.35);
    out.push(
      `<g class="${g}"><rect x="${cx}" y="${y}" width="${CARD_W}" height="46" rx="9" fill="${accent}" fill-opacity="0.08" stroke="${accent}" stroke-opacity="0.4"/>`,
    );
    out.push(
      text(cx + 12, y + 19, `⚡ ${s.snapshot}`, {
        size: 12.5,
        weight: 700,
        fill: accent,
        font: SANS,
      }),
    );
    out.push(text(cx + 12, y + 36, s.snapshotDetail, { size: 11, fill: COLORS.muted }));
    out.push(chip(cx + CARD_W - 10, y + 7, snapshot, accent));
    out.push("</g>");
    y += 54;
  }
  for (const [i, t] of turns.entries()) {
    const h = 50;
    out.push(`<g class="${anim.fadeIn(t.start, 0.32)}">`);
    out.push(
      `<rect x="${cx}" y="${y}" width="${CARD_W}" height="${h}" rx="9" fill="${COLORS.card}" stroke="${COLORS.border}"/>`,
    );
    out.push(
      `<g class="${anim.window(t.start, t.end)}" opacity="0"><rect x="${cx - 3}" y="${y - 3}" width="${CARD_W + 6}" height="${h + 6}" rx="12" fill="none" stroke="${COLORS.amber}" stroke-opacity="0.25" stroke-width="4"/><rect x="${cx}" y="${y}" width="${CARD_W}" height="${h}" rx="9" fill="${COLORS.amber}" fill-opacity="0.1" stroke="${COLORS.amber}" stroke-width="2"/></g>`,
    );
    out.push(
      `<rect x="${cx + 10}" y="${y + 10}" width="24" height="18" rx="5" fill="${accent}" fill-opacity="0.18"/>`,
    );
    out.push(
      text(cx + 22, y + 23, `T${i + 1}`, {
        size: 10.5,
        weight: 700,
        fill: accent,
        font: MONO,
        anchor: "middle",
      }),
    );
    out.push(text(cx + 42, y + 24, t.tool, { size: 12.5, weight: 700, font: MONO }));
    out.push(text(cx + 12, y + 41, t.detail, { size: 11, fill: COLORS.muted, font: MONO }));
    out.push(chip(cx + CARD_W - 10, y + 28, t.chip, t.chipColor ?? accent));
    // While the turn runs, its chip turns amber, as in the original demo
    out.push(
      chip(
        cx + CARD_W - 10,
        y + 28,
        `${t.chip}…`,
        COLORS.amber,
        anim.window(t.start, t.end),
        COLORS.card,
      ).replace("<g ", '<g opacity="0" '),
    );
    out.push(
      text(cx + CARD_W - 10, y + 23, `${(t.end - t.start).toFixed(1)}s`, {
        size: 12,
        fill: COLORS.text,
        font: MONO,
        anchor: "end",
        cls: anim.window(t.end, null),
      }),
    );
    out.push(
      `<rect x="${cx + 10}" y="${y + h - 6}" width="${CARD_W - 20}" height="2.5" rx="1.25" fill="${COLORS.amber}" class="bar ${anim.progress(t.start, t.end)}" opacity="0"/>`,
    );
    out.push("</g>");
    y += h + 8;
  }
  if (extra) out.push(extra(y + 8));

  // Status line at the bottom
  out.push(
    `<line x1="${x0}" y1="${y0 + PANEL_H - 50}" x2="${x0 + PANEL_W}" y2="${y0 + PANEL_H - 50}" stroke="${COLORS.border}"/>`,
  );
  out.push(
    text(x0 + 18, y0 + PANEL_H - 20, running, {
      size: 12,
      fill: COLORS.muted,
      font: MONO,
      cls: anim.window(0, total),
    }),
  );
  out.push(
    text(x0 + 18, y0 + PANEL_H - 20, done, {
      size: 12,
      weight: 700,
      fill: COLORS.batch,
      font: MONO,
      cls: anim.window(total, null),
    }),
  );
  return out.join("\n");
}

function resultCard(anim, s, cx, y, { accent, at, sub, stats, note }) {
  const out = [`<g class="${anim.fadeIn(at, 0)}">`];
  out.push(
    `<rect x="${cx}" y="${y}" width="${CARD_W}" height="166" rx="11" fill="${COLORS.batch}" fill-opacity="0.07" stroke="${COLORS.batch}" stroke-opacity="0.45"/>`,
  );
  out.push(`<circle cx="${cx + 24}" cy="${y + 28}" r="11" fill="${COLORS.batch}"/>`);
  out.push(
    `<path d="M${cx + 18.5} ${y + 28.5} l3.8 3.8 l7.2 -7.6" fill="none" stroke="${COLORS.bg}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  );
  out.push(text(cx + 44, y + 27, s.done("14.1"), { size: 15, weight: 700 }));
  out.push(text(cx + 44, y + 45, sub, { size: 11.5, fill: COLORS.batch }));
  const gap = 8;
  const bw = (CARD_W - 24 - gap * 2) / 3;
  stats.forEach(([value, label], i) => {
    const bx = cx + 12 + i * (bw + gap);
    out.push(
      `<rect x="${bx.toFixed(1)}" y="${y + 62}" width="${bw.toFixed(1)}" height="64" rx="8" fill="${COLORS.bg}" fill-opacity="0.55" stroke="${COLORS.border}"/>`,
    );
    out.push(
      text(bx + bw / 2, y + 90, value, {
        size: 18,
        weight: 700,
        fill: accent,
        font: MONO,
        anchor: "middle",
      }),
    );
    out.push(
      text(bx + bw / 2, y + 112, label, { size: 10.5, fill: COLORS.muted, anchor: "middle" }),
    );
  });
  out.push(
    text(cx + CARD_W / 2, y + 150, note, { size: 11, fill: COLORS.muted, anchor: "middle" }),
  );
  out.push("</g>");
  return out.join("\n");
}

function build(lang, frameAt = null) {
  const s = STRINGS[lang];
  const anim = new Animator(frameAt);
  const x = [20, 20 + PANEL_W + 16, 20 + (PANEL_W + 16) * 2];

  const durations = [8.2, 7.6, 8.9, 7.4, 6.3, 9.8];
  const baselineCalls = [
    ["run_command", "ls && git status"],
    ["run_command", "rg routeHandler src/"],
    ["read_file", "src/server.ts (1–800)"],
    ["edit_file ×2", "src/a.ts, src/b.ts"],
    ["edit_file", "src/c.ts"],
    ["run_command", "tsc --noEmit && bun test"],
  ];
  let clock = 0;
  const baselineTurns = baselineCalls.map(([tool, detail], i) => {
    const start = clock;
    clock = Number((clock + durations[i]).toFixed(1));
    return { tool, detail, chip: s.chips[i], chipColor: COLORS.baseline, start, end: clock };
  });
  const batchedTurns = (t1Ms, t2Ms) => [
    {
      tool: "batch_search + quick_outline",
      detail: s.t1Detail,
      chip: s.local(t1Ms),
      start: 0,
      end: 6.7,
    },
    {
      tool: "read_slices + apply_edits",
      detail: s.t2Detail,
      chip: s.verify(t2Ms),
      start: 6.7,
      end: 14.1,
    },
  ];
  const cx = (i) => x[i] + 14;

  const body = [
    panel(anim, s, x[0], {
      title: s.baseline[0],
      subtitle: s.baseline[1],
      accent: COLORS.baseline,
      turns: baselineTurns,
      total: BASELINE_TOTAL,
      running: s.waiting,
      done: s.baselineDone,
    }),
    panel(anim, s, x[1], {
      title: s.agy[0],
      subtitle: s.agy[1],
      accent: COLORS.agy,
      turns: batchedTurns(39, 7),
      total: 14.1,
      snapshot: s.snapshotChip.agy,
      running: s.batching,
      done: s.agyDone,
      extra: (y) =>
        resultCard(anim, s, cx(1), y, {
          accent: COLORS.agy,
          at: 14.1,
          sub: s.agySub,
          stats: s.agyStats,
          note: s.agyNote,
        }),
    }),
    panel(anim, s, x[2], {
      title: s.batch[0],
      subtitle: s.batch[1],
      accent: COLORS.batch,
      turns: batchedTurns(11, 3),
      total: 14.1,
      snapshot: s.snapshotChip.batch,
      running: s.batching,
      done: s.batchDone,
      extra: (y) =>
        resultCard(anim, s, cx(2), y, {
          accent: COLORS.batch,
          at: 14.1,
          sub: s.batchSub,
          stats: s.batchStats,
          note: s.batchNote,
        }),
    }),
  ];

  const header = [
    `<rect x="20" y="22" width="30" height="30" rx="8" fill="${COLORS.batch}" fill-opacity="0.16" stroke="${COLORS.batch}" stroke-opacity="0.6"/>`,
    `<path d="M29 44 l6 -14 l6 14 M31.5 39 h7" fill="none" stroke="${COLORS.batch}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
    text(62, 43, s.title, { size: 20, weight: 700 }),
  ];
  const taskW = textWidth(s.task, 12) + 28;
  header.push(
    `<rect x="${W - 20 - taskW}" y="24" width="${taskW}" height="28" rx="14" fill="${COLORS.agy}" fill-opacity="0.08" stroke="${COLORS.agy}" stroke-opacity="0.45"/>`,
  );
  header.push(
    text(W - 20 - taskW / 2, 42, s.task, {
      size: 12,
      font: MONO,
      fill: "#c9d6ee",
      anchor: "middle",
    }),
  );

  const footer = s.footer.map((line, i) =>
    text(W / 2, 630 + i * 18, line, { size: 11.5, fill: COLORS.dim, anchor: "middle" }),
  );
  const lang2 = lang === "en" ? "en" : lang;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="title desc" lang="${lang2}">
<title id="title">${esc(s.title)}</title>
<desc id="desc">${esc(`${s.baselineDone.slice(2)} | ${s.agyDone.slice(2)} | ${s.batchDone.slice(2)}`)}</desc>
<style>
.bar{transform-box:fill-box;transform-origin:left center}
${anim.rules.join("\n")}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}
</style>
<rect width="${W}" height="${H}" rx="18" fill="${COLORS.bg}"/>
${header.join("\n")}
${body.join("\n")}
${footer.join("\n")}
</svg>
`;
}

// --frame <seconds> [--lang <en|zh-CN|zh-TW>] --out <file>: one still frame, to check the timeline
const argv = process.argv.slice(2);
const frameIdx = argv.indexOf("--frame");
if (frameIdx >= 0) {
  const at = Number(argv[frameIdx + 1]);
  const lang = argv.includes("--lang") ? argv[argv.indexOf("--lang") + 1] : "en";
  const out = argv[argv.indexOf("--out") + 1];
  if (!Number.isFinite(at) || !STRINGS[lang] || !out || !argv.includes("--out")) {
    console.error(
      "Usage: build-demo-svg.mjs [--frame <seconds> [--lang en|zh-CN|zh-TW] --out <file>]",
    );
    process.exit(1);
  }
  await fs.writeFile(out, build(lang, at));
  process.exit(0);
}

for (const [lang, rel] of Object.entries(OUTPUTS)) {
  const svg = build(lang);
  await fs.writeFile(path.join(rootDir, rel), svg);
  console.log(`Built ${rel} (${(Buffer.byteLength(svg) / 1024).toFixed(1)} KB)`);
}
