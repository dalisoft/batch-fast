#!/usr/bin/env bun
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'assets');

const WIDTH = 1000;
const HEIGHT = 430;

const COPY = {
  en: {
    aria: 'batch-fast EXPERIMENTAL_BATCH_TUNING=1 Architecture',
    footer:
      '2 turns → 1 turn (-50% turns · -23.7% return · -33.3% CPU) · Pi · OpenCode · Claude · Codex · Antigravity',
    gateBadge: 'default unset = unchanged',
    gateSub:
      'Exposes apply_edits.patternEdits inside ≤1280 B schema; rejected cleanly when unset',
    gateTitle: 'Env Gate: EXPERIMENTAL_BATCH_TUNING=1',
    headerPill: '1-Turn Pattern Refactor · Zero Risk to Default',
    headerTitle: 'batch-fast  ·  EXPERIMENTAL_BATCH_TUNING=1 Architecture',
    stages: [
      {
        badge: '≤50 files',
        color: 'blue',
        num: '1',
        sub1: 'walkFiles + globToRegExp',
        sub2: 'Skips .git, binary, UTF-16',
        title: 'File Discovery'
      },
      {
        badge: '0 writes on fail',
        color: 'amber',
        num: '2',
        sub1: 'Literal / regex + capture',
        sub2: 'expectedMatches guard',
        title: 'Pattern & Guards'
      },
      {
        badge: 'all-or-nothing',
        color: 'emerald',
        num: '3',
        sub1: 'CRLF / BOM / symlink safe',
        sub2: 'Rollback, dryRun & diff',
        title: 'Atomic Phase 1/2'
      },
      {
        badge: '≤8.8 KB cap',
        color: 'violet',
        num: '4',
        sub1: 'Inline tsc / test verify',
        sub2: 'Head-Tail folded output',
        title: 'Inline Verify'
      }
    ]
  },
  zh: {
    aria: 'batch-fast EXPERIMENTAL_BATCH_TUNING=1 架构图',
    footer:
      '2 轮 → 1 轮（轮次 -50% · 返回 -23.7% · CPU -33.3%）· Pi · OpenCode · Claude · Codex · Antigravity',
    gateBadge: '默认未启用 = 行为零变化',
    gateSub:
      '在 ≤1280 B Schema 预算内暴露 apply_edits.patternEdits；未开启时直接拒绝',
    gateTitle: '环境开关：EXPERIMENTAL_BATCH_TUNING=1',
    headerPill: '单轮模式重构 · 不影响默认路径',
    headerTitle: 'batch-fast  ·  EXPERIMENTAL_BATCH_TUNING=1 架构',
    stages: [
      {
        badge: '≤50 文件',
        color: 'blue',
        num: '1',
        sub1: 'walkFiles + globToRegExp',
        sub2: '自动跳过 .git / 二进制',
        title: '文件筛选'
      },
      {
        badge: '失败 0 写入',
        color: 'amber',
        num: '2',
        sub1: '字面量 / 正则捕获替换',
        sub2: 'expectedMatches 校验',
        title: '匹配与守卫'
      },
      {
        badge: '全原子落盘',
        color: 'emerald',
        num: '3',
        sub1: '保留 CRLF / BOM / 权限',
        sub2: '支持回滚、dryRun 与 diff',
        title: '两阶段提交'
      },
      {
        badge: '≤8.8 KB 上限',
        color: 'violet',
        num: '4',
        sub1: '内联 tsc / test 校验',
        sub2: '头尾折叠精简返回',
        title: '内联校验'
      }
    ]
  }
};

const THEMES = {
  dark: {
    accentMap: {
      amber: { bg: '#451A03', fg: '#FBBF24', stroke: '#B45309' },
      blue: { bg: '#0C2D48', fg: '#38BDF8', stroke: '#0284C7' },
      emerald: { bg: '#064E3B', fg: '#34D399', stroke: '#059669' },
      violet: { bg: '#2E1065', fg: '#C084FC', stroke: '#7C3AED' }
    },
    arrow: '#64748B',
    canvasBg1: '#0B1120',
    canvasBg2: '#0F172A',
    canvasStroke: '#1E293B',
    cardBg: '#11192C',
    cardStroke: '#1E293B',
    dotFill: '#334155',
    footerBg1: '#0F172A',
    footerBg2: '#111C33',
    footerFg: '#E2E8F0',
    gateBg: '#0F1E36',
    gateStroke: '#1E3A5F',
    muted: '#94A3B8',
    pillBg: '#0F172A',
    pillFg: '#CBD5E1',
    pillStroke: '#334155',
    text: '#F8FAFC'
  },
  light: {
    accentMap: {
      amber: { bg: '#FEF3C7', fg: '#B45309', stroke: '#FCD34D' },
      blue: { bg: '#E0F2FE', fg: '#0369A1', stroke: '#7DD3FC' },
      emerald: { bg: '#DCFCE7', fg: '#15803D', stroke: '#86EFAC' },
      violet: { bg: '#F3E8FF', fg: '#7E22CE', stroke: '#D8B4FE' }
    },
    arrow: '#64748B',
    canvasBg1: '#F8FAFC',
    canvasBg2: '#F1F5F9',
    canvasStroke: '#E2E8F0',
    cardBg: '#FFFFFF',
    cardStroke: '#CBD5E1',
    dotFill: '#94A3B8',
    footerBg1: '#0F151A',
    footerBg2: '#142238',
    footerFg: '#F8FAFC',
    gateBg: '#FFFFFF',
    gateStroke: '#93C5FD',
    muted: '#475569',
    pillBg: '#FFFFFF',
    pillFg: '#334155',
    pillStroke: '#CBD5E1',
    text: '#0F172A'
  }
};

function esc(text: unknown): string {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function renderArchSvg(
  locale: keyof typeof COPY,
  themeName: keyof typeof THEMES
): string {
  const c = COPY[locale];
  const t = THEMES[themeName];
  const font =
    "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

  const stageW = 216;
  const stageGap = 26;
  const startX = 28;
  const stageY = 178;
  const stageH = 166;

  const stagesSvg = c.stages
    .map((s, idx: number) => {
      const sx = startX + idx * (stageW + stageGap);
      const a = t.accentMap[s.color as keyof typeof t.accentMap];
      const arrow =
        idx < c.stages.length - 1
          ? `<line x1="${sx + stageW + 3}" y1="${stageY + stageH / 2}" x2="${sx + stageW + stageGap - 4}" y2="${stageY + stageH / 2}" stroke="${t.arrow}" stroke-width="1.8" marker-end="url(#arrow)" />`
          : '';
      return `
    <g>
      <rect x="${sx}" y="${stageY}" width="${stageW}" height="${stageH}" rx="12" fill="${t.cardBg}" stroke="${t.cardStroke}" stroke-width="1.2" />
      <rect x="${sx}" y="${stageY}" width="${stageW}" height="3.5" rx="1.75" fill="${a.fg}" />
      <circle cx="${sx + 24}" cy="${stageY + 28}" r="12" fill="${a.bg}" stroke="${a.stroke}" stroke-width="1" />
      <text x="${sx + 24}" y="${stageY + 32}" text-anchor="middle" font-family="${font}" font-size="12" font-weight="700" fill="${a.fg}">${esc(s.num)}</text>
      <text x="${sx + 44}" y="${stageY + 32}" font-family="${font}" font-size="13.5" font-weight="700" fill="${t.text}">${esc(s.title)}</text>

      <rect x="${sx + 16}" y="${stageY + 52}" width="${stageW - 32}" height="22" rx="11" fill="${a.bg}" stroke="${a.stroke}" stroke-width="1" />
      <text x="${sx + stageW / 2}" y="${stageY + 66.5}" text-anchor="middle" font-family="${mono}" font-size="10.5" font-weight="600" fill="${a.fg}">${esc(s.badge)}</text>

      <text x="${sx + 16}" y="${stageY + 104}" font-family="${mono}" font-size="11" font-weight="600" fill="${t.text}">${esc(s.sub1)}</text>
      <text x="${sx + 16}" y="${stageY + 128}" font-family="${font}" font-size="11" fill="${t.muted}">${esc(s.sub2)}</text>
    </g>
    ${arrow}`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${esc(c.aria)}">
  <defs>
    <linearGradient id="canvasBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${t.canvasBg1}" />
      <stop offset="100%" stop-color="${t.canvasBg2}" />
    </linearGradient>
    <linearGradient id="brandGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#1A88FF" />
      <stop offset="55%" stop-color="#38BDF8" />
      <stop offset="100%" stop-color="#22C55E" />
    </linearGradient>
    <linearGradient id="footerBg" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${t.footerBg1}" />
      <stop offset="50%" stop-color="${t.footerBg2}" />
      <stop offset="100%" stop-color="${t.footerBg1}" />
    </linearGradient>
    <pattern id="dotGrid" width="22" height="22" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="${t.dotFill}" fill-opacity="0.24" />
    </pattern>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M1 1.5L8.5 5L1 8.5z" fill="${t.arrow}" />
    </marker>
  </defs>

  <rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="16" fill="url(#canvasBg)" stroke="${t.canvasStroke}" stroke-width="1" />
  <rect x="1" y="1" width="${WIDTH - 2}" height="${HEIGHT - 2}" rx="15.5" fill="url(#dotGrid)" />
  <rect x="28" y="1" width="144" height="2.5" rx="1.25" fill="url(#brandGrad)" />

  <g transform="translate(28, 17)">
    <rect x="0" y="0" width="26" height="26" rx="6" fill="#0F151A" stroke="#1E293B" stroke-width="0.9" />
    <g transform="translate(2.76, 3.17) scale(0.853125)">
      <path d="M10.8 2.6C11.2 1.8 12.4 1.8 12.8 2.6L18.2 13.0L14.0 14.5L11.8 10.0L6.6 20.6C6.4 21.0 6.0 21.2 5.6 21.2H3.0C2.2 21.2 1.7 20.4 2.1 19.7L10.8 2.6Z" fill="#F3F6FA" />
      <path d="M19.4 15.3L21.9 19.7C22.3 20.4 21.8 21.2 21.0 21.2H16.6C16.1 21.2 15.7 20.9 15.5 20.5L14.5 17.1L19.4 15.3Z" fill="#1A88FF" />
      <circle cx="10.8" cy="19.3" r="1.9" fill="#1A88FF" />
    </g>
    <text x="36" y="18" font-family="${font}" font-size="14.5" font-weight="700" fill="${t.text}">${esc(c.headerTitle)}</text>
  </g>

  <rect x="694" y="19" width="278" height="23" rx="11.5" fill="${t.pillBg}" stroke="${t.pillStroke}" stroke-width="1" />
  <text x="833" y="34.2" text-anchor="middle" font-family="${font}" font-size="10.5" font-weight="600" fill="${t.pillFg}">${esc(c.headerPill)}</text>

  <!-- Gate Box -->
  <rect x="28" y="64" width="944" height="78" rx="12" fill="${t.gateBg}" stroke="${t.gateStroke}" stroke-width="1.3" />
  <text x="48" y="92" font-family="${font}" font-size="14" font-weight="700" fill="${t.text}">${esc(c.gateTitle)}</text>
  <rect x="752" y="74" width="202" height="22" rx="11" fill="${t.accentMap.emerald.bg}" stroke="${t.accentMap.emerald.stroke}" stroke-width="1" />
  <text x="853" y="88.5" text-anchor="middle" font-family="${mono}" font-size="10.5" font-weight="600" fill="${t.accentMap.emerald.fg}">${esc(c.gateBadge)}</text>
  <text x="48" y="120" font-family="${font}" font-size="11.5" fill="${t.muted}">${esc(c.gateSub)}</text>

  <line x1="500" y1="142" x2="500" y2="173" stroke="${t.arrow}" stroke-width="1.8" marker-end="url(#arrow)" />

  ${stagesSvg}

  <!-- Footer -->
  <rect x="28" y="366" width="944" height="42" rx="10" fill="url(#footerBg)" stroke="#1E293B" stroke-width="1" />
  <text x="500" y="391" text-anchor="middle" font-family="${font}" font-size="12" font-weight="600" fill="${t.footerFg}">${esc(c.footer)}</text>
</svg>
`;
}

const TARGETS = [
  { file: 'architecture-experimental-light.svg', locale: 'en', theme: 'light' },
  { file: 'architecture-experimental-dark.svg', locale: 'en', theme: 'dark' },
  {
    file: 'architecture-experimental-zh-light.svg',
    locale: 'zh',
    theme: 'light'
  },
  { file: 'architecture-experimental-zh-dark.svg', locale: 'zh', theme: 'dark' }
] as const;

for (const target of TARGETS) {
  const outPath = path.join(assetsDir, target.file);
  await fs.writeFile(
    outPath,
    renderArchSvg(target.locale, target.theme),
    'utf8'
  );
  const stat = await fs.stat(outPath);
  console.log(
    `Generated ${path.relative(rootDir, outPath)} (${(stat.size / 1024).toFixed(1)} KB)`
  );
}
