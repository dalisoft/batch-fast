#!/usr/bin/env bun
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'assets');

const WIDTH = 1320;
const HEIGHT = 620;
const FPS = 10;
const TOTAL_FRAMES = 103; // 10.3s total (0..7.5s active race, 7.5..10.3s hold)
const RACE_END_FRAME = 75;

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
    doneIn: (sec) => `Task Completed in ${sec}s`,
    doneSubFinal: (saved) => `Finished ${saved}s earlier · 0 output.txt spills`,
    doneSubWait: (turn) => `Baseline still waiting on Turn ${turn}/6...`,
    footer:
      'Empirical 10-day medians (-33.7% turns · -31.5% quota · -39.7% upload) + measured bench:abc runtime (Bun 1.4.6 AoT+trim vs Node 26)',
    headerSub: 'Real-World Multi-File Task',
    headerTitle: 'batch-fast · 3-Way Comparison',
    outFile: 'demo-before-after.gif',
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
    ttftWait: 'TTFT wait...',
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
    doneIn: (sec) => `任务耗时 ${sec}s 完成`,
    doneSubFinal: (saved) => `提前 ${saved}s 完成 · 0 次 output.txt 溢盘`,
    doneSubWait: (turn) => `基线仍停留在第 ${turn}/6 轮等待中...`,
    footer:
      '10 天真实中位数（轮次 -33.7% · 配额 -31.5% · 上传 -39.7%）+ bench:abc 实测（Bun 1.4.6 AoT+trim 对比 Node 26）',
    headerSub: '真实多文件编码任务',
    headerTitle: 'batch-fast · 三方对比演示',
    outFile: 'demo-before-after-zh.gif',
    snapBadgeAgy: '87ms',
    snapBadgeBf: '20ms · 4.3x',
    snapSub: '首轮前注入 1.4 KB 仓库结构与脚本快照',
    snapTitle: 'SessionStart 快照',
    t1Cmd: '3 路并发检索 + server.ts 符号大纲',
    t1Title: 'batch_search + quick_outline',
    t2Cmd: 'L140-210 切片 + 3 文件原子编辑 + 校验',
    t2Title: 'read_file + apply_edits(verify)',
    taskPill: '任务：检索路由 → 提取大纲 → 修改 3 文件 → 类型检查与测试',
    ttftWait: '等待响应...',
    turnWord: '轮次'
  }
};

function esc(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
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

function renderWindowChrome(
  x,
  y,
  w,
  h,
  title,
  sub,
  turnText,
  timerText,
  accent,
  headerProg
) {
  const progW = Math.round((w - 2) * clamp(headerProg, 0, 1));
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#0F172A" stroke="#1E293B" stroke-width="1.5" />
    <circle cx="${x + 18}" cy="${y + 22}" r="4.5" fill="#EF4444" />
    <circle cx="${x + 33}" cy="${y + 22}" r="4.5" fill="#F59E0B" />
    <circle cx="${x + 48}" cy="${y + 22}" r="4.5" fill="#22C55E" />
    <text x="${x + 66}" y="${y + 23}" fill="#F8FAFC" font-size="13.5" font-weight="700">${esc(title)}</text>
    <text x="${x + 66}" y="${y + 40}" fill="#64748B" font-size="11">${esc(sub)}</text>
    <rect x="${x + w - 142}" y="${y + 13}" width="68" height="22" rx="11" fill="#1E293B" stroke="#334155" stroke-width="1" />
    <text x="${x + w - 108}" y="${y + 28}" text-anchor="middle" fill="#CBD5E1" font-size="11" font-weight="600">${esc(turnText)}</text>
    <rect x="${x + w - 68}" y="${y + 13}" width="56" height="22" rx="11" fill="${accent}22" stroke="${accent}88" stroke-width="1" />
    <text x="${x + w - 40}" y="${y + 28}" text-anchor="middle" fill="${accent}" font-size="11" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(timerText)}</text>
    <line x1="${x + 1}" y1="${y + 52}" x2="${x + w - 1}" y2="${y + 52}" stroke="#1E293B" stroke-width="2" />
    ${progW > 0 ? `<line x1="${x + 1}" y1="${y + 52}" x2="${x + 1 + progW}" y2="${y + 52}" stroke="${accent}" stroke-width="2.5" />` : ''}
  `;
}

function renderBaseColumn(c, p) {
  const x = 24;
  const y = 68;
  const w = 412;
  const h = 506;
  const totalDur = 48.2;
  const simTime = p * totalDur;

  let activeIdx = 5;
  let elapsed = 0;
  for (let i = 0; i < c.baseTurns.length; i++) {
    const dur = c.baseTurns[i].dur;
    if (simTime < elapsed + dur || i === c.baseTurns.length - 1) {
      activeIdx = i;
      break;
    }
    elapsed += dur;
  }

  const finished = p >= 0.999;
  const currentTurn = finished ? 6 : activeIdx + 1;
  const timerText = `${simTime.toFixed(1)}s`;
  const accent = finished ? '#F43F5E' : '#F59E0B';

  let out = renderWindowChrome(
    x,
    y,
    w,
    h,
    c.baseTitle,
    c.baseSub,
    `${c.turnWord} ${currentTurn}/6`,
    timerText,
    accent,
    p
  );

  let acc = 0;
  for (let i = 0; i < c.baseTurns.length; i++) {
    const t = c.baseTurns[i];
    const rowY = y + 66 + i * 64;
    const rowX = x + 14;
    const rowW = w - 28;
    const rowH = 54;

    const isDone = finished || simTime >= acc + t.dur;
    const isRunning = !isDone && simTime >= acc;
    const localProgress = isRunning
      ? clamp((simTime - acc) / t.dur, 0, 1)
      : isDone
        ? 1
        : 0;
    const stepTime = isDone
      ? `${t.dur.toFixed(1)}s`
      : isRunning
        ? `${(simTime - acc).toFixed(1)}s`
        : '—';

    const stroke = isRunning ? '#F59E0B' : '#1E293B';
    const fill = isRunning ? '#172033' : '#11192C';
    const textOpacity = isDone || isRunning ? '1' : '0.45';
    const badgeText = isRunning ? c.ttftWait : t.badge;
    const badgeColor = isRunning ? '#F59E0B' : '#FB7185';

    out += `
      <g opacity="${textOpacity}">
        <rect x="${rowX}" y="${rowY}" width="${rowW}" height="${rowH}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />
        <rect x="${rowX + 10}" y="${rowY + 10}" width="26" height="17" rx="5" fill="#1E293B" />
        <text x="${rowX + 23}" y="${rowY + 22}" text-anchor="middle" fill="${isRunning ? '#F59E0B' : '#94A3B8'}" font-size="10.5" font-weight="700">T${i + 1}</text>
        <text x="${rowX + 44}" y="${rowY + 22.5}" fill="#F1F5F9" font-size="12.5" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(t.label)}</text>
        <rect x="${rowX + rowW - 134}" y="${rowY + 9}" width="84" height="17" rx="8.5" fill="${badgeColor}20" />
        <text x="${rowX + rowW - 92}" y="${rowY + 21}" text-anchor="middle" fill="${badgeColor}" font-size="9.5" font-weight="600">${esc(badgeText)}</text>
        <text x="${rowX + rowW - 10}" y="${rowY + 22}" text-anchor="end" fill="${isRunning ? '#F8FAFC' : '#94A3B8'}" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(stepTime)}</text>
        <text x="${rowX + 12}" y="${rowY + 41}" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(t.cmd)}</text>
        ${
          isRunning
            ? `<rect x="${rowX + 10}" y="${rowY + rowH - 5}" width="${rowW - 20}" height="2.5" rx="1.25" fill="#1E293B" />
               <rect x="${rowX + 10}" y="${rowY + rowH - 5}" width="${Math.round((rowW - 20) * localProgress)}" height="2.5" rx="1.25" fill="#F59E0B" />`
            : ''
        }
      </g>
    `;
    acc += t.dur;
  }

  out += `
    <line x1="${x + 14}" y1="${y + h - 38}" x2="${x + w - 14}" y2="${y + h - 38}" stroke="#1E293B" stroke-width="1" />
    <text x="${x + 16}" y="${y + h - 16}" fill="${finished ? '#FB7185' : '#94A3B8'}" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(finished ? c.baseFootDone : c.baseFootWait)}</text>
  `;
  return out;
}

function renderFastColumn(opts) {
  const {
    x,
    c,
    pBase,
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
  const baseSimTime = pBase * 48.2;
  const simTime = Math.min(baseSimTime, totalSec);
  const done = baseSimTime >= totalSec;
  const pFast = clamp(simTime / totalSec, 0, 1);

  const inT1 = !done && simTime < t1Dur;
  const inT2 = !done && simTime >= t1Dur;
  const curTurn = inT1 ? 1 : 2;
  const baseCurTurn =
    pBase >= 0.999 ? 6 : Math.min(6, Math.floor((baseSimTime / 48.2) * 6) + 1);

  let out = renderWindowChrome(
    x,
    y,
    w,
    h,
    title,
    sub,
    `${c.turnWord} ${curTurn}/2`,
    `${simTime.toFixed(1)}s`,
    accent,
    pFast
  );

  // SessionStart snapshot card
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

  // T1 card
  const t1Y = snapY + 62;
  const t1Done = simTime >= t1Dur;
  const t1Prog = t1Done ? 1 : clamp(simTime / t1Dur, 0, 1);
  const t1Time = t1Done ? `${t1Dur.toFixed(1)}s` : `${simTime.toFixed(1)}s`;
  out += `
    <rect x="${rowX}" y="${t1Y}" width="${rowW}" height="56" rx="8" fill="${inT1 ? '#13213A' : '#11192C'}" stroke="${inT1 ? accent : '#1E293B'}" stroke-width="1.2" />
    <rect x="${rowX + 10}" y="${t1Y + 10}" width="26" height="17" rx="5" fill="${t1Done ? '#064E3B' : `${accent}22`}" />
    <text x="${rowX + 23}" y="${t1Y + 22}" text-anchor="middle" fill="${t1Done ? '#34D399' : accent}" font-size="10.5" font-weight="700">T1</text>
    <text x="${rowX + 44}" y="${t1Y + 22.5}" fill="#F1F5F9" font-size="11.2" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.t1Title)}</text>
    <rect x="${rowX + rowW - 118}" y="${t1Y + 9}" width="70" height="17" rx="8.5" fill="${t1Done ? `${accent}22` : '#1E293B'}" />
    <text x="${rowX + rowW - 83}" y="${t1Y + 21}" text-anchor="middle" fill="${t1Done ? accent : '#94A3B8'}" font-size="9.5" font-weight="600">${esc(inT1 ? c.ttftWait : t1Badge)}</text>
    <text x="${rowX + rowW - 10}" y="${t1Y + 22}" text-anchor="end" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(t1Time)}</text>
    <text x="${rowX + 12}" y="${t1Y + 41}" fill="#94A3B8" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.t1Cmd)}</text>
    ${
      inT1
        ? `<rect x="${rowX + 10}" y="${t1Y + 51}" width="${rowW - 20}" height="2.5" rx="1.25" fill="#1E293B" />
           <rect x="${rowX + 10}" y="${t1Y + 51}" width="${Math.round((rowW - 20) * t1Prog)}" height="2.5" rx="1.25" fill="${accent}" />`
        : ''
    }
  `;

  // T2 card
  const t2Y = t1Y + 66;
  const t2Prog = done ? 1 : inT2 ? clamp((simTime - t1Dur) / t2Dur, 0, 1) : 0;
  const t2Time = done
    ? `${t2Dur.toFixed(1)}s`
    : inT2
      ? `${(simTime - t1Dur).toFixed(1)}s`
      : '—';
  const t2Opacity = inT2 || done ? '1' : '0.45';
  out += `
    <g opacity="${t2Opacity}">
      <rect x="${rowX}" y="${t2Y}" width="${rowW}" height="56" rx="8" fill="${inT2 ? '#13213A' : '#11192C'}" stroke="${inT2 ? accent : '#1E293B'}" stroke-width="1.2" />
      <rect x="${rowX + 10}" y="${t2Y + 10}" width="26" height="17" rx="5" fill="${done ? '#064E3B' : `${accent}22`}" />
      <text x="${rowX + 23}" y="${t2Y + 22}" text-anchor="middle" fill="${done ? '#34D399' : accent}" font-size="10.5" font-weight="700">T2</text>
      <text x="${rowX + 44}" y="${t2Y + 22.5}" fill="#F1F5F9" font-size="11.2" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.t2Title)}</text>
      <rect x="${rowX + rowW - 118}" y="${t2Y + 9}" width="70" height="17" rx="8.5" fill="${done ? `${accent}22` : '#1E293B'}" />
      <text x="${rowX + rowW - 83}" y="${t2Y + 21}" text-anchor="middle" fill="${done ? accent : '#94A3B8'}" font-size="9.5" font-weight="600">${esc(inT2 ? c.ttftWait : t2Badge)}</text>
      <text x="${rowX + rowW - 10}" y="${t2Y + 22}" text-anchor="end" fill="#94A3B8" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(t2Time)}</text>
      <text x="${rowX + 12}" y="${t2Y + 41}" fill="#94A3B8" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.t2Cmd)}</text>
      ${
        inT2
          ? `<rect x="${rowX + 10}" y="${t2Y + 51}" width="${rowW - 20}" height="2.5" rx="1.25" fill="#1E293B" />
             <rect x="${rowX + 10}" y="${t2Y + 51}" width="${Math.round((rowW - 20) * t2Prog)}" height="2.5" rx="1.25" fill="${accent}" />`
          : ''
      }
    </g>
  `;

  // Completion summary card
  if (done) {
    const sumY = t2Y + 72;
    const sumH = 180;
    const saved = (48.2 - totalSec).toFixed(1);
    const subMsg =
      pBase >= 0.999 ? c.doneSubFinal(saved) : c.doneSubWait(baseCurTurn);
    const boxW = 114;
    const boxGap = 11;
    const boxStart = rowX + 10;

    out += `
      <rect x="${rowX}" y="${sumY}" width="${rowW}" height="${sumH}" rx="10" fill="#0D2229" stroke="${accent}66" stroke-width="1.3" />
      <circle cx="${rowX + 26}" cy="${sumY + 26}" r="11" fill="${accent}" />
      <path d="M${rowX + 21} ${sumY + 26} l3.5 3.5 l6.5 -7" stroke="#0B1120" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round" />
      <text x="${rowX + 46}" y="${sumY + 24}" fill="#F8FAFC" font-size="14" font-weight="700">${esc(c.doneIn(totalSec.toFixed(1)))}</text>
      <text x="${rowX + 46}" y="${sumY + 40}" fill="${accent}" font-size="11">${esc(subMsg)}</text>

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
    `;
  }

  out += `
    <line x1="${x + 14}" y1="${y + h - 38}" x2="${x + w - 14}" y2="${y + h - 38}" stroke="#1E293B" stroke-width="1" />
    <text x="${x + 16}" y="${y + h - 16}" fill="${done ? accent : '#94A3B8'}" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(done ? footDone : footWait)}</text>
  `;
  return out;
}

function buildFrameSvg(locale, frameIdx) {
  const c = COPY[locale];
  const pBase = clamp(frameIdx / RACE_END_FRAME, 0, 1);
  const fontStack =
    locale === 'zh'
      ? "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', -apple-system, sans-serif"
      : "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <g font-family="${fontStack}">
    <rect width="${WIDTH}" height="${HEIGHT}" fill="#0B1120" />
    ${DOT_GRID_SVG}

    <!-- Header -->
    <rect x="24" y="14" width="32" height="32" rx="8" fill="#111C33" stroke="#1E293B" stroke-width="1.2" />
    <path d="M40 20 L48 37 L43 37 L40 31 L37 37 L32 37 Z" fill="#F8FAFC" />
    <circle cx="40" cy="39" r="2" fill="#34D399" />
    <text x="68" y="36" fill="#F8FAFC" font-size="18" font-weight="700">${esc(c.headerTitle)}</text>
    <text x="342" y="36" fill="#94A3B8" font-size="13">${esc(c.headerSub)}</text>

    <rect x="758" y="16" width="538" height="28" rx="14" fill="#111C33" stroke="#1E3A5F" stroke-width="1.2" />
    <text x="1027" y="34" text-anchor="middle" fill="#CBD5E1" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(c.taskPill)}</text>

    ${renderBaseColumn(c, pBase)}
    ${renderFastColumn({
      accent: '#38BDF8',
      c,
      footDone: c.agyFootDone,
      footWait: c.agyFootWait,
      noteText: c.agyNote,
      pBase,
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
      pBase,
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

    <!-- Footer -->
    <text x="${WIDTH / 2}" y="${HEIGHT - 16}" text-anchor="middle" fill="#64748B" font-size="11.5">${esc(c.footer)}</text>
  </g>
</svg>`;
}

function runProcess(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${bin} exited with code ${code}: ${stderr}`));
    });
  });
}

async function renderGif(locale) {
  const tmpDir = await fs.mkdtemp(
    path.join(os.tmpdir(), `demo-gif-${locale}-`)
  );
  try {
    const batchSize = 8;
    for (let start = 0; start < TOTAL_FRAMES; start += batchSize) {
      const jobs = [];
      for (let i = start; i < Math.min(TOTAL_FRAMES, start + batchSize); i++) {
        const frameNum = String(i).padStart(4, '0');
        const svgPath = path.join(tmpDir, `frame-${frameNum}.svg`);
        const pngPath = path.join(tmpDir, `frame-${frameNum}.png`);
        jobs.push(
          fs
            .writeFile(svgPath, buildFrameSvg(locale, i), 'utf8')
            .then(() => runProcess('rsvg-convert', ['-o', pngPath, svgPath]))
        );
      }
      await Promise.all(jobs);
    }

    const palettePath = path.join(tmpDir, 'palette.png');
    const framePattern = path.join(tmpDir, 'frame-%04d.png');
    const outPath = path.join(assetsDir, COPY[locale].outFile);

    await runProcess('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-framerate',
      String(FPS),
      '-i',
      framePattern,
      '-vf',
      'palettegen=max_colors=128:stats_mode=diff',
      palettePath
    ]);

    await runProcess('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-framerate',
      String(FPS),
      '-i',
      framePattern,
      '-i',
      palettePath,
      '-lavfi',
      'paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
      '-loop',
      '0',
      outPath
    ]);

    const stat = await fs.stat(outPath);
    console.log(
      `Rendered ${path.relative(rootDir, outPath)} (${(stat.size / 1024).toFixed(1)} KB)`
    );
  } finally {
    await fs.rm(tmpDir, { force: true, recursive: true });
  }
}

await renderGif('en');
await renderGif('zh');
