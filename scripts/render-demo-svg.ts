#!/usr/bin/env bun
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'assets');

const WIDTH = 1320;
const HEIGHT = 620;

const COPY = {
  en: {
    agyBadge1: '38ms local',
    agyBadge2: '160ms wall',
    agyFootDone: '✓ 14.1s · 2 turns · 370ms CPU · 0 spills',
    agyFootWait: 'Executing batched Node 26 MCP calls...',
    agyNote: '370 ms CPU · 1.14 KB/op · Node v26',
    agyStat1Label: 'Local Wall',
    agyStat1Val: '160 ms',
    agyStat2Label: 'Peak RSS',
    agyStat2Val: '71.1 MB',
    agyStat3Label: '1 Agent',
    agyStat3Val: 'Antigravity',
    agySub: 'Original · Node 26 · Antigravity',
    agyTitle: 'With agy-fast',
    baseFootDone: '48.2s total · 6 turns · 4.02 KB/op',
    baseFootWait: 'Waiting on per-turn TTFT (~6.1s median)...',
    baseSub: 'Without batching (single-op)',
    baseTitle: 'Baseline',
    baseTurns: [
      {
        badge: 'cold start',
        cmd: 'ls && git status',
        dur: 8.2,
        label: 'run_command'
      },
      {
        badge: 'serial search',
        cmd: 'rg routeHandler src/',
        dur: 7.6,
        label: 'run_command'
      },
      {
        badge: '42 KB read',
        cmd: 'src/server.ts (1-800)',
        dur: 8.9,
        label: 'read_file'
      },
      {
        badge: 'fragmented',
        cmd: 'src/a.ts, src/b.ts',
        dur: 7.4,
        label: 'edit_file ×2'
      },
      { badge: 'extra turn', cmd: 'src/c.ts', dur: 7.9, label: 'edit_file' },
      {
        badge: 'serial verify',
        cmd: 'tsc --noEmit && bun test',
        dur: 8.2,
        label: 'run_command'
      }
    ],
    bfBadge1: '13ms local',
    bfBadge2: '50ms wall',
    bfFootDone: '✓ 13.9s · 2 turns · 140ms CPU (-62%) · 0 spills',
    bfFootWait: 'Executing batched Bun AoT+trim MCP calls...',
    bfNote: 'Pi · OpenCode · Claude · Codex · Antigravity',
    bfStat1Label: '3.2x Local',
    bfStat1Val: '50 ms',
    bfStat2Label: '-40.5% RSS',
    bfStat2Val: '42.3 MB',
    bfStat3Label: 'Multi-Host',
    bfStat3Val: '5 Agents',
    bfSub: 'Bun AoT+trim · 5 AI Agents',
    bfTitle: 'With batch-fast',
    doneIn: (sec: string) => `Task Completed in ${sec}s`,
    doneSubFinal: (saved: string) =>
      `Finished ${saved}s earlier · 0 output.txt spills`,
    doneSubWait: 'Baseline still waiting on turns 3–6...',
    footer:
      'Empirical 10-day medians (-33.7% turns · -31.5% quota · -39.7% upload) + measured bench:abc runtime (Bun 1.4.6 AoT+trim vs Node 26)',
    headerSub: 'Real-World Multi-File Task',
    headerTitle: 'batch-fast · 3-Way Comparison',
    outFile: 'demo-before-after.svg',
    snapBadgeAgy: '87ms',
    snapBadgeBf: '20ms · 4.3x',
    snapSub: '1.4 KB git + layout + scripts injected upfront',
    snapTitle: 'SessionStart Snapshot',
    t1Cmd: '3 concurrent queries + server.ts map',
    t1Title: 'batch_search + quick_outline',
    t2Cmd: 'L140-210 slice + 3-file edit + verify',
    t2Title: 'read_file + apply_edits(verify)',
    taskPill:
      'Task: Search routes → Outline server.ts → Patch 3 files → Typecheck & test',
    turnWord: 'Turn'
  },
  zh: {
    agyBadge1: '38ms 本地',
    agyBadge2: '160ms 耗时',
    agyFootDone: '✓ 14.1s · 2 轮 · 370ms CPU · 0 溢盘',
    agyFootWait: '正在执行 Node 26 批量 MCP 调用...',
    agyNote: '370 ms CPU · 1.14 KB/操作 · Node v26',
    agyStat1Label: '本地耗时',
    agyStat1Val: '160 ms',
    agyStat2Label: '峰值 RSS',
    agyStat2Val: '71.1 MB',
    agyStat3Label: '单宿主',
    agyStat3Val: 'Antigravity',
    agySub: '原版 · Node 26 · Antigravity',
    agyTitle: '使用 agy-fast',
    baseFootDone: '共 48.2s · 6 轮 · 4.02 KB/操作',
    baseFootWait: '等待每轮首字延迟（中位数 ~6.1s）...',
    baseSub: '未启用批处理（单步串行）',
    baseTitle: '基线 (Baseline)',
    baseTurns: [
      {
        badge: '冷启动',
        cmd: 'ls && git status',
        dur: 8.2,
        label: 'run_command'
      },
      {
        badge: '串行搜索',
        cmd: 'rg routeHandler src/',
        dur: 7.6,
        label: 'run_command'
      },
      {
        badge: '42 KB 整读',
        cmd: 'src/server.ts (1-800)',
        dur: 8.9,
        label: 'read_file'
      },
      {
        badge: '拆分编辑',
        cmd: 'src/a.ts, src/b.ts',
        dur: 7.4,
        label: 'edit_file ×2'
      },
      { badge: '额外轮次', cmd: 'src/c.ts', dur: 7.9, label: 'edit_file' },
      {
        badge: '串行校验',
        cmd: 'tsc --noEmit && bun test',
        dur: 8.2,
        label: 'run_command'
      }
    ],
    bfBadge1: '13ms 本地',
    bfBadge2: '50ms 耗时',
    bfFootDone: '✓ 13.9s · 2 轮 · 140ms CPU (-62%) · 0 溢盘',
    bfFootWait: '正在执行 Bun AoT+trim 批量 MCP 调用...',
    bfNote: 'Pi · OpenCode · Claude · Codex · Antigravity',
    bfStat1Label: '3.2x 本地提速',
    bfStat1Val: '50 ms',
    bfStat2Label: '-40.5% RSS',
    bfStat2Val: '42.3 MB',
    bfStat3Label: '多宿主支持',
    bfStat3Val: '5 个 Agent',
    bfSub: 'Bun AoT+trim · 5 大 AI Agent',
    bfTitle: '使用 batch-fast',
    doneIn: (sec: string) => `任务耗时 ${sec}s 完成`,
    doneSubFinal: (saved: string) =>
      `提前 ${saved}s 完成 · 0 次 output.txt 溢盘`,
    doneSubWait: '基线仍在第 3–6 轮等待中...',
    footer:
      '10 天真实中位数（轮次 -33.7% · 配额 -31.5% · 上传 -39.7%）+ bench:abc 实测（Bun 1.4.6 AoT+trim 对比 Node 26）',
    headerSub: '真实多文件编码任务',
    headerTitle: 'batch-fast · 三方对比演示',
    outFile: 'demo-before-after-zh.svg',
    snapBadgeAgy: '87ms',
    snapBadgeBf: '20ms · 4.3x',
    snapSub: '首轮前注入 1.4 KB 仓库结构与脚本快照',
    snapTitle: 'SessionStart 快照',
    t1Cmd: '3 路并发检索 + server.ts 符号大纲',
    t1Title: 'batch_search + quick_outline',
    t2Cmd: 'L140-210 切片 + 3 文件原子编辑 + 校验',
    t2Title: 'read_file + apply_edits(verify)',
    taskPill: '任务：检索路由 → 提取大纲 → 修改 3 文件 → 类型检查与测试',
    turnWord: '轮次'
  }
};

type Locale = keyof typeof COPY;
type Copy = (typeof COPY)[Locale];
const LOCALES: readonly Locale[] = ['en', 'zh'];

function esc(text: unknown): string {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function renderDotGrid() {
  const dots = [];
  for (let x = 24; x < WIDTH; x += 28) {
    for (let y = 24; y < HEIGHT; y += 28) {
      dots.push(
        `<circle cx="${x}" cy="${y}" r="1" fill="#1E293B" opacity="0.55" />`
      );
    }
  }
  return dots.join('');
}

const DOT_GRID_SVG = renderDotGrid();

// Timeline percentages over a 10s loop (0..75% = 48.2s simulated race, 75..100% = end hold)
// Base turn end percentages:
// T1: 0..12.76%, T2: 12.76..24.59%, T3: 24.59..38.43%, T4: 38.43..49.95%, T5: 49.95..62.24%, T6: 62.24..75.00%
const BASE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0, 12.76],
  [12.76, 24.59],
  [24.59, 38.43],
  [38.43, 49.95],
  [49.95, 62.24],
  [62.24, 75.0]
];

// Fast end percentages:
// agy-fast: T1 0..10.43%, T2 10.43..21.94%
// batch-fast: T1 0..10.27%, T2 10.27..21.63%

function pct(n: number): string {
  return `${Number(n.toFixed(2))}%`;
}

function buildWindowCss() {
  const rules = [
    `.bar { transform-box: fill-box; transform-origin: left center; }`,
    `.base-hdr-bar { animation: baseHdr 10s linear infinite; }`,
    `@keyframes baseHdr { 0% { transform: scaleX(0); } 75%, 100% { transform: scaleX(1); } }`,
    `.agy-hdr-bar { animation: agyHdr 10s linear infinite; }`,
    `@keyframes agyHdr { 0% { transform: scaleX(0); } 21.94%, 100% { transform: scaleX(1); } }`,
    `.bf-hdr-bar { animation: bfHdr 10s linear infinite; }`,
    `@keyframes bfHdr { 0% { transform: scaleX(0); } 21.63%, 100% { transform: scaleX(1); } }`,
    `.base-wait { animation: baseWait 10s step-end infinite; }`,
    `@keyframes baseWait { 0% { opacity: 1; } 75% { opacity: 0; } 100% { opacity: 0; } }`,
    `.base-done { animation: baseDone 10s step-end infinite; }`,
    `@keyframes baseDone { 0% { opacity: 0; } 75% { opacity: 1; } 100% { opacity: 1; } }`,
    `.agy-wait { animation: agyWait 10s step-end infinite; }`,
    `@keyframes agyWait { 0% { opacity: 1; } 21.94% { opacity: 0; } 100% { opacity: 0; } }`,
    `.agy-done { animation: agyDone 10s step-end infinite; }`,
    `@keyframes agyDone { 0% { opacity: 0; } 21.94% { opacity: 1; } 100% { opacity: 1; } }`,
    `.bf-wait { animation: bfWait 10s step-end infinite; }`,
    `@keyframes bfWait { 0% { opacity: 1; } 21.63% { opacity: 0; } 100% { opacity: 0; } }`,
    `.bf-done { animation: bfDone 10s step-end infinite; }`,
    `@keyframes bfDone { 0% { opacity: 0; } 21.63% { opacity: 1; } 100% { opacity: 1; } }`,
    `.agy-sum { animation: agySum 10s ease-out infinite; }`,
    `@keyframes agySum { 0%, 21.5% { opacity: 0; } 23.5%, 100% { opacity: 1; } }`,
    `.bf-sum { animation: bfSum 10s ease-out infinite; }`,
    `@keyframes bfSum { 0%, 21.2% { opacity: 0; } 23.2%, 100% { opacity: 1; } }`,
    `.fast-sub-wait { animation: fastSubWait 10s step-end infinite; }`,
    `@keyframes fastSubWait { 0% { opacity: 1; } 75% { opacity: 0; } 100% { opacity: 0; } }`,
    `.fast-sub-final { animation: fastSubFinal 10s step-end infinite; }`,
    `@keyframes fastSubFinal { 0% { opacity: 0; } 75% { opacity: 1; } 100% { opacity: 1; } }`
  ];

  // Base turn bars + step visibility
  for (let i = 0; i < BASE_RANGES.length; i++) {
    const [s, e] = BASE_RANGES[i] ?? [0, 0];
    rules.push(
      `.base-bar-${i} { animation: baseBar${i} 10s linear infinite; }`
    );
    rules.push(
      `@keyframes baseBar${i} { 0%, ${pct(s)} { transform: scaleX(0); opacity: 0; } ${pct(s + 0.01)} { opacity: 1; transform: scaleX(0); } ${pct(e)} { opacity: 1; transform: scaleX(1); } ${pct(e + 0.01)}, 100% { opacity: 0; transform: scaleX(1); } }`
    );

    const endFade = i === 5 ? '' : `${pct(e)} { opacity: 0; }`;
    rules.push(
      `.base-step-${i} { animation: baseStep${i} 10s step-end infinite; }`
    );
    rules.push(
      `@keyframes baseStep${i} { 0% { opacity: ${i === 0 ? 1 : 0}; } ${pct(s)} { opacity: 1; } ${endFade} 100% { opacity: ${i === 5 ? 1 : 0}; } }`
    );

    rules.push(
      `.base-row-dim-${i} { animation: baseRowDim${i} 10s step-end infinite; }`
    );
    rules.push(
      `@keyframes baseRowDim${i} { 0% { opacity: ${i === 0 ? 1 : 0.45}; } ${pct(s)} { opacity: 1; } 100% { opacity: 1; } }`
    );
  }

  // Fast T1/T2 bars
  const fastEnds: ReadonlyArray<readonly [string, number, number]> = [
    ['agy', 10.43, 21.94],
    ['bf', 10.27, 21.63]
  ];
  for (const [prefix, t1End, t2End] of fastEnds) {
    rules.push(
      `.${prefix}-t1-bar { animation: ${prefix}T1Bar 10s linear infinite; }`
    );
    rules.push(
      `@keyframes ${prefix}T1Bar { 0% { transform: scaleX(0); opacity: 1; } ${pct(t1End)} { transform: scaleX(1); opacity: 1; } ${pct(t1End + 0.01)}, 100% { opacity: 0; } }`
    );
    rules.push(
      `.${prefix}-t2-bar { animation: ${prefix}T2Bar 10s linear infinite; }`
    );
    rules.push(
      `@keyframes ${prefix}T2Bar { 0%, ${pct(t1End)} { transform: scaleX(0); opacity: 0; } ${pct(t1End + 0.01)} { opacity: 1; transform: scaleX(0); } ${pct(t2End)} { opacity: 1; transform: scaleX(1); } ${pct(t2End + 0.01)}, 100% { opacity: 0; } }`
    );
    rules.push(
      `.${prefix}-t1-only { animation: ${prefix}T1Only 10s step-end infinite; }`
    );
    rules.push(
      `@keyframes ${prefix}T1Only { 0% { opacity: 1; } ${pct(t1End)} { opacity: 0; } 100% { opacity: 0; } }`
    );
    rules.push(
      `.${prefix}-t2-on { animation: ${prefix}T2On 10s step-end infinite; }`
    );
    rules.push(
      `@keyframes ${prefix}T2On { 0% { opacity: 0; } ${pct(t1End)} { opacity: 1; } 100% { opacity: 1; } }`
    );
    rules.push(
      `.${prefix}-t2-dim { animation: ${prefix}T2Dim 10s step-end infinite; }`
    );
    rules.push(
      `@keyframes ${prefix}T2Dim { 0% { opacity: 0.45; } ${pct(t1End)} { opacity: 1; } 100% { opacity: 1; } }`
    );
  }

  return rules.join('\n    ');
}

function renderChrome(
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  sub: string,
  turnEls: string,
  timerEls: string,
  accent: string,
  hdrClass: string
): string {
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

function renderBaseColumn(c: Copy): string {
  const x = 24;
  const y = 68;
  const w = 412;
  const h = 506;
  const cumulative = ['8.2s', '15.8s', '24.7s', '32.1s', '40.0s', '48.2s'];

  const turnEls = cumulative
    .map(
      (_, i) =>
        `<text class="base-step-${i}" opacity="${i === 5 ? 1 : 0}" x="${x + w - 108}" y="${y + 28}" text-anchor="middle" fill="#CBD5E1" font-size="11" font-weight="600">${esc(c.turnWord)} ${i + 1}/6</text>`
    )
    .join('');

  const timerEls = cumulative
    .map(
      (t, i) =>
        `<text class="base-step-${i}" opacity="${i === 5 ? 1 : 0}" x="${x + w - 40}" y="${y + 28}" text-anchor="middle" fill="#FB7185" font-size="11" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${t}</text>`
    )
    .join('');

  let out = renderChrome(
    x,
    y,
    w,
    h,
    c.baseTitle,
    c.baseSub,
    turnEls,
    timerEls,
    '#F43F5E',
    'base-hdr-bar'
  );

  for (let i = 0; i < c.baseTurns.length; i++) {
    const t = c.baseTurns[i];
    if (!t) continue;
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

interface FastColumnOpts {
  accent: string;
  c: Copy;
  footDone: string;
  footWait: string;
  noteText: string;
  prefix: string;
  snapBadge: string;
  stat1Label: string;
  stat1Val: string;
  stat2Label: string;
  stat2Val: string;
  stat3Label: string;
  stat3Val: string;
  sub: string;
  t1Badge: string;
  t1Dur: number;
  t2Badge: string;
  t2Dur: number;
  title: string;
  totalSec: number;
  x: number;
}

function renderFastColumn(opts: FastColumnOpts): string {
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
    footDone
  } = opts;

  const y = 68;
  const w = 412;
  const h = 506;
  const saved = (48.2 - totalSec).toFixed(1);

  const turnEls = `
    <text class="${prefix}-t1-only" opacity="0" x="${x + w - 108}" y="${y + 28}" text-anchor="middle" fill="#CBD5E1" font-size="11" font-weight="600">${esc(c.turnWord)} 1/2</text>
    <text class="${prefix}-t2-on" opacity="1" x="${x + w - 108}" y="${y + 28}" text-anchor="middle" fill="#CBD5E1" font-size="11" font-weight="600">${esc(c.turnWord)} 2/2</text>
  `;
  const timerEls = `
    <text class="${prefix}-t1-only" opacity="0" x="${x + w - 40}" y="${y + 28}" text-anchor="middle" fill="${accent}" font-size="11" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${t1Dur.toFixed(1)}s</text>
    <text class="${prefix}-t2-on" opacity="1" x="${x + w - 40}" y="${y + 28}" text-anchor="middle" fill="${accent}" font-size="11" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${totalSec.toFixed(1)}s</text>
  `;

  let out = renderChrome(
    x,
    y,
    w,
    h,
    title,
    sub,
    turnEls,
    timerEls,
    accent,
    `${prefix}-hdr-bar`
  );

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

function buildAnimatedSvg(locale: Locale): string {
  const c = COPY[locale];
  const fontStack =
    locale === 'zh'
      ? "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', -apple-system, sans-serif"
      : "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif";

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
      accent: '#38BDF8',
      c,
      footDone: c.agyFootDone,
      footWait: c.agyFootWait,
      noteText: c.agyNote,
      prefix: 'agy',
      snapBadge: c.snapBadgeAgy,
      stat1Label: c.agyStat1Label,
      stat1Val: c.agyStat1Val,
      stat2Label: c.agyStat2Label,
      stat2Val: c.agyStat2Val,
      stat3Label: c.agyStat3Label,
      stat3Val: c.agyStat3Val,
      sub: c.agySub,
      t1Badge: c.agyBadge1,
      t1Dur: 6.7,
      t2Badge: c.agyBadge2,
      t2Dur: 7.4,
      title: c.agyTitle,
      totalSec: 14.1,
      x: 454
    })}
    ${renderFastColumn({
      accent: '#34D399',
      c,
      footDone: c.bfFootDone,
      footWait: c.bfFootWait,
      noteText: c.bfNote,
      prefix: 'bf',
      snapBadge: c.snapBadgeBf,
      stat1Label: c.bfStat1Label,
      stat1Val: c.bfStat1Val,
      stat2Label: c.bfStat2Label,
      stat2Val: c.bfStat2Val,
      stat3Label: c.bfStat3Label,
      stat3Val: c.bfStat3Val,
      sub: c.bfSub,
      t1Badge: c.bfBadge1,
      t1Dur: 6.6,
      t2Badge: c.bfBadge2,
      t2Dur: 7.3,
      title: c.bfTitle,
      totalSec: 13.9,
      x: 884
    })}

    <text x="${WIDTH / 2}" y="${HEIGHT - 16}" text-anchor="middle" fill="#64748B" font-size="11.5">${esc(c.footer)}</text>
  </g>
</svg>
`;
}

for (const locale of LOCALES) {
  const svg = buildAnimatedSvg(locale);
  const outPath = path.join(assetsDir, COPY[locale].outFile);
  await fs.writeFile(outPath, svg, 'utf8');
  const stat = await fs.stat(outPath);
  console.log(
    `Generated ${path.relative(rootDir, outPath)} (${(stat.size / 1024).toFixed(1)} KB)`
  );
}

const EXP_COPY = {
  en: {
    agyNote: '60 ms CPU · 434 B return · Node v26',
    agyStat1Label: 'Local Wall',
    agyStat1Val: '60 ms',
    agyStat2Label: 'Tool Return',
    agyStat2Val: '434 B',
    agyStat3Label: '2 Turns',
    agyStat3Val: '14.1s',
    agySub: 'Original · Node 26 · 2 turns',
    expBadge: '50ms wall',
    expCmd: 'patternEdits + expectedMatches:3 + verify',
    expDoneIn: 'Task Completed in 7.1s',
    expFootDone: '✓ 7.1s · 1 turn · 40ms CPU (-33%) · 0 spills',
    expFootWait: 'Executing 1-turn atomic patternEdits + verify...',
    expNote:
      'expectedMatches + verify · Pi · OpenCode · Claude · Codex · Antigravity',
    expStat1Label: '1 vs 2 Turns',
    expStat1Val: '-50%',
    expStat2Label: '331 B Return',
    expStat2Val: '-23.7%',
    expStat3Label: '40 ms CPU',
    expStat3Val: '-33.3%',
    expSub: 'Opt-in patternEdits · 1 turn',
    expTitle: 'With batch-fast (EXP)',
    expTurnTitle: 'apply_edits(patternEdits+verify)',
    footer:
      'Opt-in EXPERIMENTAL_BATCH_TUNING=1: collapses deterministic multi-file refactors from 2 turns → 1 turn (~50% faster end-to-end) · bench:abc measured',
    headerSub: '1-Turn Refactor + Verify',
    headerTitle: 'batch-fast · EXPERIMENTAL_BATCH_TUNING=1',
    outFile: 'demo-experimental-tuning.svg',
    taskPill: 'Task: Rename symbol across 3 files → Verify build & tests'
  },
  zh: {
    agyNote: '60 ms CPU · 434 B 返回 · Node v26',
    agyStat1Label: '本地耗时',
    agyStat1Val: '60 ms',
    agyStat2Label: '工具返回',
    agyStat2Val: '434 B',
    agyStat3Label: '2 轮完成',
    agyStat3Val: '14.1s',
    agySub: '原版 · Node 26 · 2 轮',
    expBadge: '50ms 耗时',
    expCmd: 'patternEdits + expectedMatches:3 + verify',
    expDoneIn: '任务耗时 7.1s 完成',
    expFootDone: '✓ 7.1s · 1 轮 · 40ms CPU (-33%) · 0 溢盘',
    expFootWait: '正在执行单轮原子 patternEdits + verify...',
    expNote: '原子 expectedMatches + verify · 5 大 AI Agent',
    expStat1Label: '1 轮 vs 2 轮',
    expStat1Val: '-50%',
    expStat2Label: '331 B 返回',
    expStat2Val: '-23.7%',
    expStat3Label: '40 ms CPU',
    expStat3Val: '-33.3%',
    expSub: '实验性 patternEdits · 单轮',
    expTitle: '使用 batch-fast (实验性)',
    expTurnTitle: 'apply_edits(patternEdits+verify)',
    footer:
      '可选启用 EXPERIMENTAL_BATCH_TUNING=1：确定性多文件重构从 2 轮合并为 1 轮（端到端提速约 50%）· bench:abc 实测',
    headerSub: '单轮重构 + 校验',
    headerTitle: 'batch-fast · EXPERIMENTAL_BATCH_TUNING=1',
    outFile: 'demo-experimental-tuning-zh.svg',
    taskPill: '任务：跨 3 文件重命名符号 → 构建与测试校验'
  }
};

function buildExpCss() {
  return `
    .exp-hdr-bar { animation: expHdr 10s linear infinite; }
    @keyframes expHdr { 0% { transform: scaleX(0); } 11.05%, 100% { transform: scaleX(1); } }
    .exp-t1-bar { animation: expT1Bar 10s linear infinite; }
    @keyframes expT1Bar { 0% { transform: scaleX(0); opacity: 1; } 11.05% { transform: scaleX(1); opacity: 1; } 11.06%, 100% { opacity: 0; } }
    .exp-wait { animation: expWait 10s step-end infinite; }
    @keyframes expWait { 0% { opacity: 1; } 11.05% { opacity: 0; } 100% { opacity: 0; } }
    .exp-done { animation: expDone 10s step-end infinite; }
    @keyframes expDone { 0% { opacity: 0; } 11.05% { opacity: 1; } 100% { opacity: 1; } }
    .exp-sum { animation: expSum 10s ease-out infinite; }
    @keyframes expSum { 0%, 10.8% { opacity: 0; } 12.8%, 100% { opacity: 1; } }
  `;
}

type ExpCopy = (typeof EXP_COPY)[Locale];

function renderExperimentalColumn(c: Copy, ec: ExpCopy): string {
  const x = 884;
  const y = 68;
  const w = 412;
  const h = 506;
  const accent = '#34D399';
  const saved = (48.2 - 7.1).toFixed(1);

  const turnEls = `<text x="${x + w - 108}" y="${y + 28}" text-anchor="middle" fill="#CBD5E1" font-size="11" font-weight="600">${esc(c.turnWord)} 1/1</text>`;
  const timerEls = `<text x="${x + w - 40}" y="${y + 28}" text-anchor="middle" fill="${accent}" font-size="11" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">7.1s</text>`;

  let out = renderChrome(
    x,
    y,
    w,
    h,
    ec.expTitle,
    ec.expSub,
    turnEls,
    timerEls,
    accent,
    'exp-hdr-bar'
  );

  const rowX = x + 14;
  const rowW = w - 28;
  const snapY = y + 66;
  out += `
    <rect x="${rowX}" y="${snapY}" width="${rowW}" height="52" rx="8" fill="#101E36" stroke="#1E3A5F" stroke-width="1.2" />
    <text x="${rowX + 12}" y="${snapY + 21}" fill="#38BDF8" font-size="12" font-weight="700">⚡ ${esc(c.snapTitle)}</text>
    <rect x="${rowX + rowW - 94}" y="${snapY + 9}" width="84" height="17" rx="8.5" fill="${accent}22" />
    <text x="${rowX + rowW - 52}" y="${snapY + 21}" text-anchor="middle" fill="${accent}" font-size="10" font-weight="700">${esc(c.snapBadgeBf)}</text>
    <text x="${rowX + 12}" y="${snapY + 39}" fill="#94A3B8" font-size="10.5">${esc(c.snapSub)}</text>
  `;

  const t1Y = snapY + 62;
  out += `
    <rect x="${rowX}" y="${t1Y}" width="${rowW}" height="58" rx="8" fill="#11192C" stroke="#1E293B" stroke-width="1.2" />
    <rect x="${rowX + 10}" y="${t1Y + 10}" width="26" height="17" rx="5" fill="#064E3B" />
    <text x="${rowX + 23}" y="${t1Y + 22}" text-anchor="middle" fill="#34D399" font-size="10.5" font-weight="700">T1</text>
    <text x="${rowX + 44}" y="${t1Y + 22.5}" fill="#F1F5F9" font-size="10.8" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(ec.expTurnTitle)}</text>
    <rect x="${rowX + rowW - 110}" y="${t1Y + 9}" width="66" height="17" rx="8.5" fill="${accent}22" />
    <text x="${rowX + rowW - 77}" y="${t1Y + 21}" text-anchor="middle" fill="${accent}" font-size="9.5" font-weight="600">${esc(ec.expBadge)}</text>
    <text x="${rowX + rowW - 10}" y="${t1Y + 22}" text-anchor="end" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">7.1s</text>
    <text x="${rowX + 12}" y="${t1Y + 42}" fill="#94A3B8" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(ec.expCmd)}</text>
    <rect class="bar exp-t1-bar" opacity="0" x="${rowX + 10}" y="${t1Y + 53}" width="${rowW - 20}" height="2.5" rx="1.25" fill="${accent}" />
  `;

  const sumY = t1Y + 76;
  const sumH = 242;
  const boxW = 114;
  const boxGap = 11;
  const boxStart = rowX + 10;

  out += `
    <g class="exp-sum" opacity="1">
      <rect x="${rowX}" y="${sumY}" width="${rowW}" height="${sumH}" rx="10" fill="#0D2229" stroke="${accent}66" stroke-width="1.3" />
      <circle cx="${rowX + 26}" cy="${sumY + 28}" r="11" fill="${accent}" />
      <path d="M${rowX + 21} ${sumY + 28} l3.5 3.5 l6.5 -7" stroke="#0B1120" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round" />
      <text x="${rowX + 46}" y="${sumY + 26}" fill="#F8FAFC" font-size="14" font-weight="700">${esc(ec.expDoneIn)}</text>
      <text class="fast-sub-wait" opacity="0" x="${rowX + 46}" y="${sumY + 42}" fill="${accent}" font-size="11">${esc(c.doneSubWait)}</text>
      <text class="fast-sub-final" opacity="1" x="${rowX + 46}" y="${sumY + 42}" fill="${accent}" font-size="11">${esc(c.doneSubFinal(saved))}</text>

      <rect x="${boxStart}" y="${sumY + 72}" width="${boxW}" height="74" rx="8" fill="#0F172A" stroke="#1E293B" stroke-width="1" />
      <text x="${boxStart + boxW / 2}" y="${sumY + 104}" text-anchor="middle" fill="${accent}" font-size="17" font-weight="700">${esc(ec.expStat1Val)}</text>
      <text x="${boxStart + boxW / 2}" y="${sumY + 126}" text-anchor="middle" fill="#94A3B8" font-size="10.5">${esc(ec.expStat1Label)}</text>

      <rect x="${boxStart + boxW + boxGap}" y="${sumY + 72}" width="${boxW}" height="74" rx="8" fill="#0F172A" stroke="#1E293B" stroke-width="1" />
      <text x="${boxStart + boxW + boxGap + boxW / 2}" y="${sumY + 104}" text-anchor="middle" fill="${accent}" font-size="17" font-weight="700">${esc(ec.expStat2Val)}</text>
      <text x="${boxStart + boxW + boxGap + boxW / 2}" y="${sumY + 126}" text-anchor="middle" fill="#94A3B8" font-size="10.5">${esc(ec.expStat2Label)}</text>

      <rect x="${boxStart + (boxW + boxGap) * 2}" y="${sumY + 72}" width="${boxW}" height="74" rx="8" fill="#0F172A" stroke="#1E293B" stroke-width="1" />
      <text x="${boxStart + (boxW + boxGap) * 2 + boxW / 2}" y="${sumY + 104}" text-anchor="middle" fill="${accent}" font-size="17" font-weight="700">${esc(ec.expStat3Val)}</text>
      <text x="${boxStart + (boxW + boxGap) * 2 + boxW / 2}" y="${sumY + 126}" text-anchor="middle" fill="#94A3B8" font-size="10.5">${esc(ec.expStat3Label)}</text>

      <text x="${rowX + rowW / 2}" y="${sumY + 196}" text-anchor="middle" fill="#94A3B8" font-size="10.5">${esc(ec.expNote)}</text>
    </g>

    <line x1="${x + 14}" y1="${y + h - 38}" x2="${x + w - 14}" y2="${y + h - 38}" stroke="#1E293B" stroke-width="1" />
    <text class="exp-wait" opacity="0" x="${x + 16}" y="${y + h - 16}" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(ec.expFootWait)}</text>
    <text class="exp-done" opacity="1" x="${x + 16}" y="${y + h - 16}" fill="${accent}" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(ec.expFootDone)}</text>
  `;
  return out;
}

function buildExperimentalSvg(locale: Locale): string {
  const c = COPY[locale];
  const ec = EXP_COPY[locale];
  const fontStack =
    locale === 'zh'
      ? "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', -apple-system, sans-serif"
      : "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${esc(ec.headerTitle)}">
  <style>
    ${buildWindowCss()}
    ${buildExpCss()}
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
    <text x="68" y="36" fill="#F8FAFC" font-size="16.5" font-weight="700">${esc(ec.headerTitle)}</text>
    <text x="515" y="36" fill="#94A3B8" font-size="13">${esc(ec.headerSub)}</text>

    <rect x="758" y="16" width="538" height="28" rx="14" fill="#111C33" stroke="#1E3A5F" stroke-width="1.2" />
    <text x="1027" y="34" text-anchor="middle" fill="#CBD5E1" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(ec.taskPill)}</text>

    ${renderBaseColumn(c)}
    ${renderFastColumn({
      accent: '#38BDF8',
      c,
      footDone: c.agyFootDone,
      footWait: c.agyFootWait,
      noteText: ec.agyNote,
      prefix: 'agy',
      snapBadge: c.snapBadgeAgy,
      stat1Label: ec.agyStat1Label,
      stat1Val: ec.agyStat1Val,
      stat2Label: ec.agyStat2Label,
      stat2Val: ec.agyStat2Val,
      stat3Label: ec.agyStat3Label,
      stat3Val: ec.agyStat3Val,
      sub: ec.agySub,
      t1Badge: c.agyBadge1,
      t1Dur: 6.7,
      t2Badge: c.agyBadge2,
      t2Dur: 7.4,
      title: c.agyTitle,
      totalSec: 14.1,
      x: 454
    })}
    ${renderExperimentalColumn(c, ec)}

    <text x="${WIDTH / 2}" y="${HEIGHT - 16}" text-anchor="middle" fill="#64748B" font-size="11.2">${esc(ec.footer)}</text>
  </g>
</svg>
`;
}

for (const locale of LOCALES) {
  const svg = buildExperimentalSvg(locale);
  const outPath = path.join(assetsDir, EXP_COPY[locale].outFile);
  await fs.writeFile(outPath, svg, 'utf8');
  const stat = await fs.stat(outPath);
  console.log(
    `Generated ${path.relative(rootDir, outPath)} (${(stat.size / 1024).toFixed(1)} KB)`
  );
}
