#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cwd = process.cwd();
const rawArgs = process.argv.slice(2);
let origMcp = path.join(cwd, 'dist', 'mcp-server.mjs');
let origHook = path.join(cwd, 'dist', 'session-start.mjs');
let aotBin = path.join(cwd, 'bin-dist', 'batch-fast-aot');

for (const arg of rawArgs) {
  if (arg.startsWith('--orig-mcp='))
    origMcp = path.resolve(arg.slice('--orig-mcp='.length));
  else if (arg.startsWith('--orig-hook='))
    origHook = path.resolve(arg.slice('--orig-hook='.length));
  else if (arg.startsWith('--aot-bin='))
    aotBin = path.resolve(arg.slice('--aot-bin='.length));
}

const editDir = fs.mkdtempSync(path.join(os.tmpdir(), 'batch-fast-abc-edits-'));
const transcriptDir = path.join(cwd, '.tmp', 'bench-abc');
fs.mkdirSync(transcriptDir, { recursive: true });

const AGENTS = [
  {
    clientName: 'antigravity',
    eagerSummary: true,
    hookArgs: ['session-start'],
    hookInput: JSON.stringify({ workspacePaths: [cwd] }),
    id: 'antigravity',
    label: 'Google Antigravity'
  },
  {
    clientName: 'claude-code',
    eagerSummary: false,
    hookArgs: ['session-start', '--format', 'claude'],
    hookInput: JSON.stringify({ cwd }),
    id: 'claude',
    label: 'Claude Code / Desktop'
  },
  {
    clientName: 'codex-cli',
    eagerSummary: false,
    hookArgs: ['session-start', '--format=codex'],
    hookInput: JSON.stringify({ cwd }),
    id: 'codex',
    label: 'Codex CLI / ChatGPT Desktop'
  },
  {
    clientName: 'pi-coding-agent',
    eagerSummary: false,
    hookArgs: ['session-start', '--format', 'text'],
    hookInput: JSON.stringify({ cwd }),
    id: 'pi',
    label: 'Pi (pi.dev)'
  },
  {
    clientName: 'opencode',
    eagerSummary: false,
    hookArgs: ['session-start', '--format', 'text'],
    hookInput: JSON.stringify({ cwd }),
    id: 'opencode',
    label: 'OpenCode (V2)'
  }
];

function resetEditFixtures() {
  for (let i = 0; i < 3; i++) {
    const filePath = path.join(editDir, `mod_${i}.ts`);
    fs.writeFileSync(
      filePath,
      `export function fn_${i}(x: number): number {\n  const a = x + ${i};\n  const b = a * 2;\n  return b;\n}\n`,
      'utf8'
    );
  }
}

interface TimeStats {
  cpuMs: number;
  peakFootprintMb: number;
  peakRssMb: number;
  realMs: number;
}

interface RpcRequest {
  id: number;
  jsonrpc: '2.0';
  method: string;
  params?: { name?: string; [key: string]: unknown };
}

function parseTimeL(stderr: string | null | undefined): TimeStats {
  const timeMatch = /([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/.exec(
    stderr || ''
  );
  const rssMatch = /(\d+)\s+maximum resident set size/.exec(stderr || '');
  const footMatch = /(\d+)\s+peak memory footprint/.exec(stderr || '');
  const realMs = timeMatch
    ? Math.round(Number.parseFloat(timeMatch[1] ?? '0') * 1000)
    : 0;
  const userMs = timeMatch
    ? Math.round(Number.parseFloat(timeMatch[2] ?? '0') * 1000)
    : 0;
  const sysMs = timeMatch
    ? Math.round(Number.parseFloat(timeMatch[3] ?? '0') * 1000)
    : 0;
  const peakRssMb = rssMatch
    ? Number(
        (Number.parseInt(rssMatch[1] ?? '0', 10) / (1024 * 1024)).toFixed(1)
      )
    : 0;
  const peakFootprintMb = footMatch
    ? Number(
        (Number.parseInt(footMatch[1] ?? '0', 10) / (1024 * 1024)).toFixed(1)
      )
    : 0;
  return { cpuMs: userMs + sysMs, peakFootprintMb, peakRssMb, realMs };
}

function buildBatchedRequests(
  clientName: string,
  eagerSummary: boolean
): RpcRequest[] {
  const wrap = (args: Record<string, unknown>) =>
    eagerSummary ? { ...args, toolSummary: 'abc bench' } : args;
  const reqs: RpcRequest[] = [
    {
      id: 1,
      jsonrpc: '2.0',
      method: 'initialize',
      params: {
        clientInfo: { name: clientName, version: '1.0.0' },
        protocolVersion: '2025-03-26'
      }
    },
    // Turn 1: 6 text/regex/git searches
    {
      id: 2,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        arguments: wrap({
          cwd,
          queries: [
            { pattern: 'resolveHostCompat', type: 'text' },
            { pattern: 'DEFAULT_INLINE_MAX_BYTES', type: 'text' },
            { pattern: 'export (async )?function', type: 'regex' },
            { pattern: 'interface .*Options', type: 'regex' },
            { pattern: 'status --short', type: 'git' },
            { pattern: 'log -n 3 --oneline', type: 'git' }
          ]
        }),
        name: 'batch_search'
      }
    },
    // Turn 2: 6 more searches (text + regex + symbol + refs)
    {
      id: 3,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        arguments: wrap({
          cwd,
          queries: [
            { pattern: 'getRipgrepBinary', type: 'text' },
            { pattern: 'bunSpawn', type: 'text' },
            { pattern: 'throw new Error', type: 'regex' },
            { pattern: 'validateReadonlyGitArgs', type: 'regex' },
            { pattern: 'extractSymbolsFromLines', type: 'symbol' },
            { pattern: 'extractSymbolsFromLines', type: 'refs' }
          ]
        }),
        name: 'batch_search'
      }
    },
    // Turn 3: 3 outlines
    {
      id: 4,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        arguments: wrap({
          cwd,
          paths: [
            'src/mcp-server-core.ts',
            'src/tools/batch-search.ts',
            'src/utils/exec-utils.ts'
          ]
        }),
        name: 'quick_outline'
      }
    },
    // Turn 4: 3 slices
    {
      id: 5,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        arguments: wrap({
          cwd,
          slices: [
            { path: 'src/mcp-server-core.ts', ranges: [[1, 120]] },
            { path: 'src/tools/batch-search.ts', ranges: [[1, 120]] },
            { path: 'src/utils/exec-utils.ts', ranges: [[1, 120]] }
          ]
        }),
        name: 'read_slices'
      }
    },
    // Turn 5: 6 hunks across 3 files (batched apply_edits)
    {
      id: 6,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        arguments: wrap({
          cwd: editDir,
          dryRun: true,
          edits: [0, 1, 2].map((i) => ({
            hunks: [
              {
                replacement: `const a = x + ${i + 10};`,
                target: `const a = x + ${i};`
              },
              { replacement: `const b = a * 3;`, target: `const b = a * 2;` }
            ],
            path: path.join(editDir, `mod_${i}.ts`)
          }))
        }),
        name: 'apply_edits'
      }
    },
    // Turn 6: 2 checks (run_checks)
    {
      id: 7,
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        arguments: wrap({
          commands: [
            {
              command: `${process.execPath} -e "console.log('ok1')"`,
              name: 'chk1'
            },
            {
              command: `${process.execPath} -e "console.log('ok2')"`,
              name: 'chk2'
            }
          ],
          cwd
        }),
        name: 'run_checks'
      }
    }
  ];
  return reqs;
}

function runMcpWorkflow(
  bin: string,
  args: string[],
  clientName: string,
  eagerSummary: boolean
) {
  resetEditFixtures();
  const reqs = buildBatchedRequests(clientName, eagerSummary);
  const payload = reqs.map((r) => JSON.stringify(r)).join('\n') + '\n';
  const res = spawnSync('/usr/bin/time', ['-l', bin, ...args], {
    cwd,
    encoding: 'utf8',
    input: payload,
    maxBuffer: 32 * 1024 * 1024
  });
  if (res.status !== 0) {
    throw new Error(
      `${bin} ${args.join(' ')} failed (${res.status}): ${res.stderr}`
    );
  }
  const lines = res.stdout.trim().split('\n').filter(Boolean);
  if (lines.length !== reqs.length) {
    throw new Error(
      `${bin}: expected ${reqs.length} responses, got ${lines.length}`
    );
  }
  let toolReturnBytes = 0;
  const callReturns = [];
  for (let i = 1; i < lines.length; i++) {
    const msg = JSON.parse(lines[i] ?? '{}');
    if (msg.result?.isError) {
      throw new Error(
        `${bin} tool error on id=${msg.id}: ${msg.result.content?.[0]?.text}`
      );
    }
    const text = msg.result?.content?.[0]?.text || '';
    const bytes = Buffer.byteLength(text, 'utf8');
    toolReturnBytes += bytes;
    callReturns.push({ bytes, name: reqs[i]?.params?.name });
  }
  return { ...parseTimeL(res.stderr), callReturns, toolReturnBytes };
}

function runRefactorAbc(
  bin: string,
  args: string[],
  experimentalTuning: boolean
) {
  resetEditFixtures();
  const initReq = {
    id: 1,
    jsonrpc: '2.0',
    method: 'initialize',
    params: {
      clientInfo: { name: 'antigravity', version: '1.0.0' },
      protocolVersion: '2025-03-26'
    }
  };
  const verifyCmd = `${process.execPath} -e "console.log('refactor-verified')"`;
  const reqs = experimentalTuning
    ? [
        initReq,
        {
          id: 2,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: {
            arguments: {
              cwd: editDir,
              patternEdits: [
                {
                  expectedMatches: 3,
                  glob: 'mod_*.ts',
                  pattern: 'const b = a * 2;',
                  replacement: 'const b = a * 3;'
                }
              ],
              toolSummary: 'refactor 1-turn',
              verify: verifyCmd
            },
            name: 'apply_edits'
          }
        }
      ]
    : [
        initReq,
        {
          id: 2,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: {
            arguments: {
              cwd: editDir,
              queries: [{ pattern: 'const b = a * 2;', type: 'text' }],
              toolSummary: 'search refactor target'
            },
            name: 'batch_search'
          }
        },
        {
          id: 3,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: {
            arguments: {
              cwd: editDir,
              edits: [0, 1, 2].map((i) => ({
                hunks: [
                  {
                    replacement: 'const b = a * 3;',
                    target: 'const b = a * 2;'
                  }
                ],
                path: path.join(editDir, `mod_${i}.ts`)
              })),
              toolSummary: 'apply refactor edits',
              verify: verifyCmd
            },
            name: 'apply_edits'
          }
        }
      ];

  const payload = `${reqs.map((r) => JSON.stringify(r)).join('\n')}\n`;
  const env = { ...process.env };
  if (experimentalTuning) env.EXPERIMENTAL_BATCH_TUNING = '1';
  else delete env.EXPERIMENTAL_BATCH_TUNING;

  const res = spawnSync('/usr/bin/time', ['-l', bin, ...args], {
    cwd: editDir,
    encoding: 'utf8',
    env,
    input: payload,
    maxBuffer: 32 * 1024 * 1024
  });
  if (res.status !== 0) {
    throw new Error(`refactorAbc failed (${res.status}): ${res.stderr}`);
  }
  const lines = res.stdout.trim().split('\n').filter(Boolean);
  let toolReturnBytes = 0;
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      if (parsed.id >= 2) {
        if (parsed.result?.isError) {
          throw new Error(
            `refactorAbc tool error: ${parsed.result?.content?.[0]?.text}`
          );
        }
        toolReturnBytes += Buffer.byteLength(
          JSON.stringify(parsed.result ?? {}),
          'utf8'
        );
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('refactorAbc')) throw e;
    }
  }
  return {
    ...parseTimeL(res.stderr),
    toolCalls: reqs.length - 1,
    toolReturnBytes
  };
}

function runHookTimed(bin: string, hookArgs: string[], hookInput: string) {
  const res = spawnSync('/usr/bin/time', ['-l', bin, ...hookArgs], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      AGY_FAST_AUTO_UPDATE: 'off',
      CLAUDE_PROJECT_DIR: cwd
    },
    input: hookInput
  });
  if (res.status !== 0 || !res.stdout.trim()) {
    throw new Error(
      `Hook ${bin} ${hookArgs.join(' ')} failed (${res.status}): ${res.stderr}`
    );
  }
  return parseTimeL(res.stderr);
}

function runSingleOpBaseline() {
  resetEditFixtures();
  // Execute the exact 26 operations individually (no batching): 12 rg/git spawns, 6 fs reads, 6 fs edits, 2 node checks
  const t0 = performance.now();
  let toolReturnBytes = 0;
  const searchCmds: Array<[string, string[]]> = [
    ['rg', ['--no-config', '--fixed-strings', 'resolveHostCompat', 'src']],
    [
      'rg',
      ['--no-config', '--fixed-strings', 'DEFAULT_INLINE_MAX_BYTES', 'src']
    ],
    ['rg', ['--no-config', 'export (async )?function', 'src']],
    ['rg', ['--no-config', 'interface .*Options', 'src']],
    ['git', ['status', '--short']],
    ['git', ['log', '-n', '3', '--oneline']],
    ['rg', ['--no-config', '--fixed-strings', 'getRipgrepBinary', 'src']],
    ['rg', ['--no-config', '--fixed-strings', 'bunSpawn', 'src']],
    ['rg', ['--no-config', 'throw new Error', 'src']],
    ['rg', ['--no-config', 'validateReadonlyGitArgs', 'src']],
    ['rg', ['--no-config', 'extractSymbolsFromLines', 'src']],
    ['rg', ['--no-config', 'extractSymbolsFromLines', 'src']]
  ];
  for (const [cmd, args] of searchCmds) {
    const r = spawnSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024
    });
    toolReturnBytes += Buffer.byteLength(
      (r.stdout || '').slice(0, 12_000),
      'utf8'
    );
  }
  for (const f of [
    'src/mcp-server-core.ts',
    'src/tools/batch-search.ts',
    'src/utils/exec-utils.ts'
  ]) {
    const raw = fs.readFileSync(path.join(cwd, f), 'utf8');
    toolReturnBytes += Buffer.byteLength(raw.slice(0, 24_000), 'utf8');
    const lines = raw.split('\n').slice(0, 120).join('\n');
    toolReturnBytes += Buffer.byteLength(lines, 'utf8');
  }
  for (let i = 0; i < 3; i++) {
    const fp = path.join(editDir, `mod_${i}.ts`);
    let txt = fs.readFileSync(fp, 'utf8');
    txt = txt.replace(`const a = x + ${i};`, `const a = x + ${i + 10};`);
    fs.writeFileSync(fp, txt, 'utf8');
    toolReturnBytes += 64;
    txt = fs.readFileSync(fp, 'utf8');
    txt = txt.replace(`const b = a * 2;`, `const b = a * 3;`);
    fs.writeFileSync(fp, txt, 'utf8');
    toolReturnBytes += 64;
  }
  for (const msg of ['ok1', 'ok2']) {
    const r = spawnSync(process.execPath, ['-e', `console.log('${msg}')`], {
      cwd,
      encoding: 'utf8'
    });
    toolReturnBytes += Buffer.byteLength(r.stdout || '', 'utf8');
  }
  const realMs = Math.round(performance.now() - t0);
  return { ops: 26, realMs, toolReturnBytes, turns: 26 };
}

function writeDeidentifiedTranscript(
  outPath: string,
  variant: string,
  _totalTurns: number,
  toolCallsList: Array<{ args?: Record<string, unknown>; name: string }>,
  hasSnapshot: boolean
) {
  const lines: string[] = [];
  let tMs = 1_700_000_000_000;
  if (hasSnapshot) {
    lines.push(
      JSON.stringify({
        content: '[de-identified prompt]\n[agy-fast startup snapshot]',
        timestamp: tMs,
        type: 'USER_INPUT'
      })
    );
  } else {
    lines.push(
      JSON.stringify({
        content: '[de-identified prompt]',
        timestamp: tMs,
        type: 'USER_INPUT'
      })
    );
  }
  tMs += 200;
  for (let i = 0; i < toolCallsList.length; i++) {
    const call = toolCallsList[i];
    if (!call) continue;
    lines.push(
      JSON.stringify({
        cache_read_tokens: i === 0 ? 0 : 12_000 + i * 1500,
        input_tokens: 4500 + i * 300,
        output_tokens: 180,
        timestamp: tMs,
        tool_calls: [{ arguments: call.args || {}, name: call.name }],
        type: 'PLANNER_RESPONSE'
      })
    );
    tMs += 400;
  }
  fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
  const check = spawnSync(
    process.execPath,
    [path.join(cwd, 'dist', 'benchmark.mjs'), 'analyze', outPath, '--json'],
    {
      cwd,
      encoding: 'utf8'
    }
  );
  if (check.status !== 0) {
    throw new Error(`benchmark analyze failed on ${variant}: ${check.stderr}`);
  }
  return JSON.parse(check.stdout);
}

try {
  // Warmup
  runMcpWorkflow(aotBin, ['mcp'], 'antigravity', true);

  const baseline = runSingleOpBaseline();
  const baselineCalls = Array.from({ length: 26 }, (_, i) => ({
    name:
      i < 12
        ? 'grep_search'
        : i < 18
          ? 'view_file'
          : i < 24
            ? 'edit_file'
            : 'run_command'
  }));
  const baseTranscript = writeDeidentifiedTranscript(
    path.join(transcriptDir, 'baseline.jsonl'),
    'baseline',
    26,
    baselineCalls,
    false
  );

  const batchedCalls = [
    {
      args: { queries: new Array(6).fill({}) },
      name: 'mcp_agy-fast_fast_search'
    },
    {
      args: { queries: new Array(6).fill({}) },
      name: 'mcp_agy-fast_fast_search'
    },
    { args: { paths: ['a', 'b', 'c'] }, name: 'mcp_agy-fast_fast_outline' },
    { args: { slices: [{}, {}, {}] }, name: 'mcp_agy-fast_fast_read_slices' },
    {
      args: {
        edits: [{ hunks: [{}, {}] }, { hunks: [{}, {}] }, { hunks: [{}, {}] }]
      },
      name: 'mcp_agy-fast_fast_edit'
    },
    { args: { commands: [{}, {}] }, name: 'mcp_agy-fast_fast_run_checks' }
  ];

  const agyTranscript = writeDeidentifiedTranscript(
    path.join(transcriptDir, 'agy-fast.jsonl'),
    'agy-fast',
    6,
    batchedCalls,
    true
  );
  const bfTranscript = writeDeidentifiedTranscript(
    path.join(transcriptDir, 'batch-fast.jsonl'),
    'batch-fast',
    6,
    batchedCalls,
    true
  );

  // Run Original agy-fast (Node 26) once (Antigravity native)
  const origHookRes = fs.existsSync(origHook)
    ? runHookTimed(
        process.execPath,
        [origHook],
        JSON.stringify({ workspacePaths: [cwd] })
      )
    : null;
  const origMcpRes = runMcpWorkflow(
    process.execPath,
    [origMcp],
    'antigravity',
    true
  );

  const perAgent = [];
  for (const agent of AGENTS) {
    const hookRes = runHookTimed(aotBin, agent.hookArgs, agent.hookInput);
    const mcpRes = runMcpWorkflow(
      aotBin,
      ['mcp'],
      agent.clientName,
      agent.eagerSummary
    );
    perAgent.push({
      agent: agent.label,
      baseline: {
        toolCalls: 26,
        toolReturnKbPerOp: Number(
          (baseline.toolReturnBytes / 1024 / 26).toFixed(2)
        ),
        turnsPer10: baseTranscript.turnsPer10LogicalOps,
        wallMs: baseline.realMs
      },
      batchFast: {
        cpuMs: hookRes.cpuMs + mcpRes.cpuMs,
        peakRssMb: Math.max(hookRes.peakRssMb, mcpRes.peakRssMb),
        toolCalls: 6,
        toolReturnKbPerOp: Number(
          (mcpRes.toolReturnBytes / 1024 / 26).toFixed(2)
        ),
        turnsPer10: bfTranscript.turnsPer10LogicalOps,
        wallMs: hookRes.realMs + mcpRes.realMs
      },
      origAgyFast:
        agent.id === 'antigravity'
          ? {
              cpuMs: (origHookRes?.cpuMs || 0) + origMcpRes.cpuMs,
              peakRssMb: Math.max(
                origHookRes?.peakRssMb || 0,
                origMcpRes.peakRssMb
              ),
              toolCalls: 6,
              toolReturnKbPerOp: Number(
                (origMcpRes.toolReturnBytes / 1024 / 26).toFixed(2)
              ),
              turnsPer10: agyTranscript.turnsPer10LogicalOps,
              wallMs: (origHookRes?.realMs || 0) + origMcpRes.realMs
            }
          : null
    });
  }

  const bfBunMcp = path.join(cwd, 'dist', 'mcp-server.mjs');
  const refactorAbc = {
    agyFast2Turn: runRefactorAbc(process.execPath, [origMcp], false),
    batchFast1TurnExp: runRefactorAbc(process.execPath, [bfBunMcp], true),
    batchFast2Turn: runRefactorAbc(process.execPath, [bfBunMcp], false)
  };

  console.log(JSON.stringify({ perAgent, refactorAbc }, null, 2));
} finally {
  fs.rmSync(editDir, { force: true, recursive: true });
  fs.rmSync(transcriptDir, { force: true, recursive: true });
}
