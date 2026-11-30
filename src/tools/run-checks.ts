import { promises as fs } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  type CorruptedItem,
  formatCorruptedArrayError,
  isPlainObject,
  parseMaybeJsonArray,
  TOOL_VALIDATION_EXAMPLES,
  withValidationExample
} from '../utils/arg-validation.js';
import {
  type ExecResult,
  MCP_CALL_BUDGET_SEC,
  runShellCommandAsync
} from '../utils/exec-utils.js';
import { resolvePath } from '../utils/fs-utils.js';
import {
  computeWaterFillBudgets,
  DEFAULT_INLINE_MAX_BYTES,
  fitSectionsToByteBudget,
  formatCompactCommandOutputWithMeta,
  formatExitFailureLabel,
  normalizeTerminalOutput,
  type PreparedCompactCommandOutput,
  prepareCompactCommandOutput,
  renderPreparedCompactCommandOutput,
  sliceSafeChars,
  sliceUtf8Bytes,
  truncateHeadTailWithByteNotice,
  truncateHeadTailWithNotice,
  truncateWithByteNotice,
  truncateWithNotice
} from '../utils/output-filter.js';
import { reserveSpill } from '../utils/spill.js';

export interface CheckCommandSpec {
  name?: string;
  command: string;
  cwd?: string;
  timeoutSec?: number;
}

export interface RunChecksInput {
  cwd?: string;
  commands: Array<string | CheckCommandSpec>;
  concurrency?: number;
  timeoutSec?: number;
  outputMode?: 'compact' | 'full';
  maxChars?: number;
}

interface NormalizedCommand {
  index: number;
  name: string;
  command: string;
  cwd: string;
  timeoutMs: number;
}

interface CheckRunOutcome {
  spec: NormalizedCommand;
  /** null when the call budget ran out before the command could start. */
  result: ExecResult | null;
  passed: boolean;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx]!);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

export async function runChecks(
  input: RunChecksInput,
  budgetMs = MCP_CALL_BUDGET_SEC * 1000
): Promise<{ text: string; isError: boolean }> {
  const parsedCommands = parseMaybeJsonArray(input?.commands);
  if (!parsedCommands.ok) {
    if (
      parsedCommands.kind === 'corrupted_literal' ||
      (parsedCommands.kind === 'wrong_type' &&
        (typeof input?.commands === 'boolean' || input?.commands === null))
    ) {
      return {
        isError: true,
        text: formatCorruptedArrayError({
          fallbackAdvice:
            'immediately fall back to a single compound run_command call.',
          header: 'Validation failed',
          items: [
            {
              expected: 'an array of command specs',
              label: 'commands',
              value:
                parsedCommands.kind === 'corrupted_literal'
                  ? parsedCommands.value
                  : input.commands
            }
          ],
          toolName: 'run_checks'
        })
      };
    }
    return {
      isError: true,
      text: withValidationExample(
        "Error: 'commands' must be a non-empty array of check commands.",
        TOOL_VALIDATION_EXAMPLES.run_checks
      )
    };
  }
  const rawCommands = parsedCommands.value;
  if (rawCommands.length === 0) {
    return {
      isError: true,
      text: withValidationExample(
        "Error: 'commands' must be a non-empty array of check commands.",
        TOOL_VALIDATION_EXAMPLES.run_checks
      )
    };
  }
  if (rawCommands.length > 12) {
    return {
      isError: true,
      text: "Error: 'commands' supports at most 12 commands per call."
    };
  }

  const corruptedCommands: CorruptedItem[] = [];
  for (let i = 0; i < rawCommands.length; i++) {
    const raw = rawCommands[i];
    if (typeof raw !== 'string' && !isPlainObject(raw)) {
      corruptedCommands.push({
        expected:
          'a command string or object ({ name?, command, cwd?, timeoutSec? })',
        label: `commands[${i}]`,
        value: raw
      });
    }
  }
  if (corruptedCommands.length > 0) {
    return {
      isError: true,
      text: formatCorruptedArrayError({
        fallbackAdvice:
          'immediately fall back to a single compound run_command call.',
        header: 'Validation failed',
        items: corruptedCommands,
        toolName: 'run_checks'
      })
    };
  }

  const baseCwd = resolvePath(input.cwd || process.cwd());
  try {
    const st = await fs.stat(baseCwd);
    if (!st.isDirectory()) {
      return {
        isError: true,
        text: `Error: cwd is not a directory: ${baseCwd}`
      };
    }
  } catch {
    return { isError: true, text: `Error: cwd does not exist: ${baseCwd}` };
  }

  const concurrency = clampInt(input.concurrency, 1, 8, 4);
  const defaultTimeoutSec = clampInt(
    input.timeoutSec,
    1,
    MCP_CALL_BUDGET_SEC,
    60
  );
  const outputMode = input.outputMode === 'full' ? 'full' : 'compact';
  const maxChars = clampInt(
    input.maxChars,
    500,
    DEFAULT_INLINE_MAX_BYTES,
    8_000
  );
  const maxBytes = DEFAULT_INLINE_MAX_BYTES;

  const normalized: NormalizedCommand[] = [];
  for (let i = 0; i < rawCommands.length; i++) {
    const raw = rawCommands[i];
    const spec: CheckCommandSpec =
      typeof raw === 'string'
        ? { command: raw }
        : (raw as unknown as CheckCommandSpec);
    if (!spec || typeof spec.command !== 'string' || !spec.command.trim()) {
      return {
        isError: true,
        text: withValidationExample(
          `Error: commands[${i}] must contain a non-empty 'command' string.`,
          TOOL_VALIDATION_EXAMPLES.run_checks
        )
      };
    }
    if (
      spec.cwd !== undefined &&
      spec.cwd !== null &&
      typeof spec.cwd !== 'string'
    ) {
      return {
        isError: true,
        text: `Error: commands[${i}].cwd must be a string path.`
      };
    }
    const trimmedSpecCwd = spec.cwd?.trim() || '';
    const cmdCwd = trimmedSpecCwd
      ? resolvePath(trimmedSpecCwd, baseCwd)
      : baseCwd;
    if (trimmedSpecCwd) {
      try {
        const st = await fs.stat(cmdCwd);
        if (!st.isDirectory()) {
          return {
            isError: true,
            text: `Error: commands[${i}].cwd is not a directory: ${cmdCwd}`
          };
        }
      } catch {
        return {
          isError: true,
          text: `Error: commands[${i}].cwd does not exist: ${cmdCwd}`
        };
      }
    }
    const cmdTimeoutSec = clampInt(
      spec.timeoutSec,
      1,
      MCP_CALL_BUDGET_SEC,
      defaultTimeoutSec
    );
    normalized.push({
      command: spec.command.trim(),
      cwd: cmdCwd,
      index: i,
      name: spec.name?.trim() || `check-${i + 1}`,
      timeoutMs: cmdTimeoutSec * 1000
    });
  }

  const safeBudgetMs =
    Number.isFinite(budgetMs) && budgetMs > 0
      ? Math.max(100, Math.trunc(budgetMs))
      : MCP_CALL_BUDGET_SEC * 1000;
  const wallStart = performance.now();
  const deadline = wallStart + safeBudgetMs;
  const outcomes = await mapWithConcurrency<NormalizedCommand, CheckRunOutcome>(
    normalized,
    concurrency,
    async (spec) => {
      const remainingMs = deadline - performance.now();
      // exec-utils clamps timeouts to >=100ms plus kill grace; avoid starting doomed commands
      if (remainingMs < 100) return { passed: false, result: null, spec };
      const result = await runShellCommandAsync(spec.command, {
        cwd: spec.cwd,
        timeoutMs: Math.min(spec.timeoutMs, remainingMs)
      });
      const passed = !result.error && !result.timedOut && result.exitCode === 0;
      return { passed, result, spec };
    }
  );
  const wallMs = Math.round(performance.now() - wallStart);

  const passedCount = outcomes.filter((o) => o.passed).length;
  const notRunCount = outcomes.filter((o) => !o.result).length;
  const failedCount = outcomes.length - passedCount - notRunCount;

  const counts = [`${passedCount}/${outcomes.length} passed`];
  if (failedCount > 0) counts.push(`${failedCount} failed`);
  if (notRunCount > 0) {
    counts.push(
      `${notRunCount} not run (call time budget of ${Math.round(safeBudgetMs / 1000)}s used up; run them in another call)`
    );
  }
  const summaryHeader = `Checks: ${counts.join(', ')} (wall: ${wallMs}ms)`;

  const separator = '\n\n';
  const capCmdDisplay = (
    cmd: string,
    maxCmdChars: number,
    maxCmdBytes: number
  ): string => {
    if (
      cmd.length <= maxCmdChars &&
      Buffer.byteLength(cmd, 'utf8') <= maxCmdBytes
    ) {
      return cmd;
    }
    const charCap = Math.max(8, maxCmdChars - 3);
    const byteCap = Math.max(8, maxCmdBytes - 3);
    return `${sliceUtf8Bytes(sliceSafeChars(cmd, charCap), byteCap)}...`;
  };

  const formatNotRunBlock = (
    spec: NormalizedCommand,
    availChars: number
  ): string => {
    const baseHeader = `## [NOT RUN] ${spec.name}`;
    const notRunBudgetTotal =
      failedCount > 0
        ? Math.min(availChars, Math.floor(availChars * 0.35))
        : availChars;
    const perNotRunShare = Math.floor(
      notRunBudgetTotal / Math.max(1, notRunCount)
    );
    const cmdRoom = perNotRunShare - baseHeader.length - 3; // "\n$ "
    if (cmdRoom < 16) {
      return baseHeader.length <= perNotRunShare || perNotRunShare < 16
        ? baseHeader
        : `${sliceSafeChars(baseHeader, perNotRunShare - 3)}...`;
    }
    const perNotRunCap = Math.min(180, cmdRoom);
    const shortCmd = capCmdDisplay(spec.command, perNotRunCap, perNotRunCap);
    return `${baseHeader}\n$ ${shortCmd}`;
  };

  const formatCmdHeaderPrefix = (
    headerLine: string,
    cmd: string,
    blockCharShare: number,
    blockByteShare: number
  ): string => {
    const fullPrefix = `${headerLine}\n$ ${cmd}\n`;
    const headerLineBytes = Buffer.byteLength(headerLine, 'utf8');
    const fullPrefixBytes = Buffer.byteLength(fullPrefix, 'utf8');
    const maxPrefixChars = Math.max(
      headerLine.length + 24,
      Math.floor(blockCharShare * 0.35)
    );
    const maxPrefixBytes = Math.max(
      headerLineBytes + 24,
      Math.floor(blockByteShare * 0.35)
    );
    if (
      fullPrefix.length <= maxPrefixChars &&
      fullPrefixBytes <= maxPrefixBytes
    ) {
      return fullPrefix;
    }
    const remChars = blockCharShare - headerLine.length - 1;
    const remBytes = blockByteShare - headerLineBytes - 1;
    if (remChars < 48 || remBytes < 48) {
      return `${headerLine}\n`;
    }
    const maxCmdChars = Math.max(20, maxPrefixChars - headerLine.length - 4);
    const maxCmdBytes = Math.max(20, maxPrefixBytes - headerLineBytes - 4);
    const displayCmd = capCmdDisplay(cmd, maxCmdChars, maxCmdBytes);
    return `${headerLine}\n$ ${displayCmd}\n`;
  };

  const fullModeTip =
    '\nTip: omit outputMode (defaults to "compact") for pass/fail checks to preserve failure logs.';
  const fullModeTipBytes = Buffer.byteLength(fullModeTip, 'utf8');

  // Precompute normalized/prepared entries once so optional spill re-budgeting avoids redundant ANSI/folding passes.
  const fullPreparedEntries =
    outputMode === 'full'
      ? outcomes.map(({ spec, result, passed }) => {
          if (!result) {
            return { notRun: true as const, spec };
          }
          const badge = result.error
            ? 'ERROR'
            : result.timedOut
              ? 'TIMEOUT'
              : passed
                ? 'PASS'
                : `FAIL (${formatExitFailureLabel(result.exitCode, result.signal)})`;
          const headerLine = `## [${badge}] ${spec.name} (${result.durationMs}ms)`;
          const fullPrefix = `${headerLine}\n$ ${spec.command}\n`;
          const combined = [
            normalizeTerminalOutput(result.stdout),
            normalizeTerminalOutput(result.stderr)
          ]
            .filter(Boolean)
            .join('\n');
          const rawBody = result.error
            ? `spawn error: ${result.error}`
            : combined || '(no output)';
          const fullBlock = `${fullPrefix}${rawBody}`;
          return {
            byteSize: Buffer.byteLength(fullBlock, 'utf8'),
            charSize: fullBlock.length,
            fullBlock,
            fullPrefix,
            headerLine,
            notRun: false as const,
            rawBody,
            spec
          };
        })
      : null;

  const hasPassingOutputInFullMode =
    outputMode === 'full' &&
    fullPreparedEntries !== null &&
    fullPreparedEntries.some(
      (entry, idx) =>
        Boolean(outcomes[idx]?.passed) &&
        !entry.notRun &&
        entry.rawBody !== '(no output)'
    );

  interface CompactPassEntry {
    index: number;
    compactHeader: string;
    body: string;
    fullBlock: string;
    truncated: boolean;
  }
  interface CompactFailEntry {
    index: number;
    spec: NormalizedCommand;
    badgeLine: string;
    header: string;
    prepared: PreparedCompactCommandOutput;
    pass1Body: string;
    pass1Block: string;
    pass1Truncated: boolean;
  }

  let compactPassPrepared: CompactPassEntry[] | null = null;
  let compactFailPrepared: CompactFailEntry[] | null = null;
  if (outputMode !== 'full') {
    compactPassPrepared = [];
    compactFailPrepared = [];
    for (let i = 0; i < outcomes.length; i++) {
      const { spec, result, passed } = outcomes[i]!;
      if (!result) continue;
      if (passed) {
        const meta = formatCompactCommandOutputWithMeta({
          error: result.error,
          exitCode: result.exitCode,
          maxChars: 300,
          stderr: result.stderr,
          stdout: result.stdout,
          timedOut: result.timedOut
        });
        const compactHeader = `- [PASS ${result.durationMs}ms] ${spec.name}`;
        const fullBlock = `${compactHeader} (\`${spec.command}\`): ${meta.text}`;
        compactPassPrepared.push({
          body: meta.text,
          compactHeader,
          fullBlock,
          index: i,
          truncated: meta.truncated
        });
        continue;
      }

      const badge = result.error
        ? 'ERROR'
        : result.timedOut
          ? 'TIMEOUT'
          : `FAIL (${formatExitFailureLabel(result.exitCode, result.signal)})`;
      const badgeLine = `## [${badge} ${result.durationMs}ms] ${spec.name}`;
      const header = `${badgeLine}\n$ ${spec.command}\n`;

      // Prepare & fold ONCE per failing command to measure true folded size
      const prepared = prepareCompactCommandOutput({
        error: result.error,
        exitCode: result.exitCode,
        signal: result.signal,
        stderr: result.stderr,
        stdout: result.stdout,
        timedOut: result.timedOut
      });
      const pass1Ceiling = Math.max(maxChars, prepared.bodyText.length + 256);
      const pass1Meta = renderPreparedCompactCommandOutput(
        prepared,
        pass1Ceiling
      );
      compactFailPrepared.push({
        badgeLine,
        header,
        index: i,
        pass1Block: `${header}${pass1Meta.text}`,
        pass1Body: pass1Meta.text,
        pass1Truncated: pass1Meta.truncated,
        prepared,
        spec
      });
    }
  }

  const renderOutput = (
    targetMaxChars: number,
    targetMaxBytes: number
  ): {
    text: string;
    truncated: boolean;
    bodyBudget: number;
    bodyByteBudget: number;
  } => {
    const bodyBudget = Math.max(
      0,
      targetMaxChars - summaryHeader.length - separator.length
    );
    const bodyByteBudget = Math.max(
      0,
      targetMaxBytes -
        Buffer.byteLength(summaryHeader, 'utf8') -
        Buffer.byteLength(separator, 'utf8')
    );
    const totalSepChars = separator.length * Math.max(0, outcomes.length - 1);
    const totalSepBytes =
      Buffer.byteLength(separator, 'utf8') * Math.max(0, outcomes.length - 1);
    const availChars = Math.max(0, bodyBudget - totalSepChars);
    const availBytes = Math.max(0, bodyByteBudget - totalSepBytes);

    let truncated = false;
    let fullModeTruncated = false;
    let blocks: string[];

    if (outputMode === 'full' && fullPreparedEntries) {
      // True water-filling in full mode (short/empty commands donate 100% of unused budget
      // to rich commands) combined with single-pass Head-Tail folding + header capping.
      const rawEntries = fullPreparedEntries.map((entry) => {
        if (entry.notRun) {
          const block = formatNotRunBlock(entry.spec, availChars);
          return {
            block,
            byteSize: Buffer.byteLength(block, 'utf8'),
            charSize: block.length,
            notRun: true as const
          };
        }
        return entry;
      });

      const totalRawFullChars = rawEntries.reduce(
        (sum, e) => sum + e.charSize,
        0
      );
      const totalRawFullBytes = rawEntries.reduce(
        (sum, e) => sum + e.byteSize,
        0
      );
      const willTruncateFull =
        totalRawFullChars > availChars || totalRawFullBytes > availBytes;
      const canReserveFullTip =
        willTruncateFull &&
        hasPassingOutputInFullMode &&
        bodyBudget >= 400 + fullModeTip.length &&
        bodyByteBudget >= 400 + fullModeTipBytes;
      const reserveTipChars = canReserveFullTip ? fullModeTip.length : 0;
      const reserveTipBytes = canReserveFullTip ? fullModeTipBytes : 0;

      const fullCharBudgets = computeWaterFillBudgets(
        rawEntries.map((e) => e.charSize),
        Math.max(0, availChars - reserveTipChars)
      );
      const fullByteBudgets = computeWaterFillBudgets(
        rawEntries.map((e) => e.byteSize),
        Math.max(0, availBytes - reserveTipBytes)
      );

      blocks = rawEntries.map((entry, idx) => {
        if (entry.notRun) return entry.block;
        const charShare = fullCharBudgets[idx] ?? 0;
        const byteShare = fullByteBudgets[idx] ?? 0;
        if (entry.charSize <= charShare && entry.byteSize <= byteShare) {
          return entry.fullBlock;
        }
        truncated = true;
        fullModeTruncated = true;
        const prefix = formatCmdHeaderPrefix(
          entry.headerLine,
          entry.spec.command,
          charShare,
          byteShare
        );
        const allowedChars = Math.max(0, charShare - prefix.length);
        const allowedBytes = Math.max(
          0,
          byteShare - Buffer.byteLength(prefix, 'utf8')
        );
        let body = entry.rawBody;
        if (Buffer.byteLength(body, 'utf8') > allowedBytes) {
          body = truncateHeadTailWithByteNotice(body, allowedBytes);
        }
        if (body.length > allowedChars) {
          body = truncateHeadTailWithNotice(body, allowedChars);
        }
        return `${prefix}${body}`;
      });
    } else {
      // Tiered budget pool + 2-pass water-filling (zero redundant ANSI/folding passes):
      // Fixed tier: PASS (concise 1-line summary <= 300 chars; yields budget if starving FAIL) + capped [NOT RUN]
      // Elastic tier: FAIL / ERROR / TIMEOUT commands water-fill the remaining char & UTF-8 byte budget
      blocks = new Array<string>(outcomes.length);
      const passEntries = compactPassPrepared ?? [];
      const failEntries = compactFailPrepared ?? [];
      let notRunChars = 0;
      let notRunBytes = 0;
      let passChars = 0;
      let passBytes = 0;

      for (let i = 0; i < outcomes.length; i++) {
        const { spec, result } = outcomes[i]!;
        if (!result) {
          const block = formatNotRunBlock(spec, availChars);
          blocks[i] = block;
          notRunChars += block.length;
          notRunBytes += Buffer.byteLength(block, 'utf8');
        }
      }

      for (const p of passEntries) {
        if (p.truncated) truncated = true;
        blocks[p.index] = p.fullBlock;
        passChars += p.fullBlock.length;
        passBytes += Buffer.byteLength(p.fullBlock, 'utf8');
      }

      if (failEntries.length > 0) {
        const availAfterNotRunChars = Math.max(0, availChars - notRunChars);
        const availAfterNotRunBytes = Math.max(0, availBytes - notRunBytes);

        const rawFailPoolChars = Math.max(0, availAfterNotRunChars - passChars);
        const rawFailPoolBytes = Math.max(0, availAfterNotRunBytes - passBytes);

        // When verbose PASS summaries would starve FAIL output, shrink PASS summaries first
        // so FAIL blocks ALWAYS keep up to 60% of available pool (never starved by long PASS names).
        if (passEntries.length > 0) {
          const totalFailDemandChars = failEntries.reduce(
            (sum, f) => sum + f.pass1Block.length,
            0
          );
          const totalFailDemandBytes = failEntries.reduce(
            (sum, f) => sum + Buffer.byteLength(f.pass1Block, 'utf8'),
            0
          );
          const maxFailCeilingChars = Math.floor(availAfterNotRunChars * 0.85);
          const maxFailCeilingBytes = Math.floor(availAfterNotRunBytes * 0.85);
          const failFloorChars = Math.min(
            maxFailCeilingChars,
            Math.max(
              failEntries.reduce(
                (sum, f) =>
                  sum +
                  Math.min(f.header.length, 120) +
                  Math.min(f.pass1Body.length, 160),
                0
              ),
              Math.floor(availAfterNotRunChars * 0.6)
            )
          );
          const failFloorBytes = Math.min(
            maxFailCeilingBytes,
            Math.max(
              failEntries.reduce(
                (sum, f) =>
                  sum +
                  Math.min(Buffer.byteLength(f.header, 'utf8'), 120) +
                  Math.min(Buffer.byteLength(f.pass1Body, 'utf8'), 160),
                0
              ),
              Math.floor(availAfterNotRunBytes * 0.6)
            )
          );
          const desiredFailChars = Math.min(
            totalFailDemandChars,
            failFloorChars
          );
          const desiredFailBytes = Math.min(
            totalFailDemandBytes,
            failFloorBytes
          );

          if (
            rawFailPoolChars < desiredFailChars ||
            rawFailPoolBytes < desiredFailBytes
          ) {
            const passPoolChars = Math.max(
              0,
              availAfterNotRunChars -
                Math.max(rawFailPoolChars, desiredFailChars)
            );
            const passPoolBytes = Math.max(
              0,
              availAfterNotRunBytes -
                Math.max(rawFailPoolBytes, desiredFailBytes)
            );
            const passCharShares = computeWaterFillBudgets(
              passEntries.map((p) => p.fullBlock.length),
              passPoolChars
            );
            const passByteShares = computeWaterFillBudgets(
              passEntries.map((p) => Buffer.byteLength(p.fullBlock, 'utf8')),
              passPoolBytes
            );

            passChars = 0;
            passBytes = 0;
            for (let pIdx = 0; pIdx < passEntries.length; pIdx++) {
              const p = passEntries[pIdx]!;
              const shareChars = passCharShares[pIdx] ?? 0;
              const shareBytes = passByteShares[pIdx] ?? 0;
              let shrunk = p.fullBlock;
              if (
                shrunk.length > shareChars ||
                Buffer.byteLength(shrunk, 'utf8') > shareBytes
              ) {
                truncated = true;
                const noCmd = `${p.compactHeader}: ${p.body}`;
                if (
                  noCmd.length <= shareChars &&
                  Buffer.byteLength(noCmd, 'utf8') <= shareBytes
                ) {
                  shrunk = noCmd;
                } else {
                  const hdrBytes = Buffer.byteLength(p.compactHeader, 'utf8');
                  const bodyCharsAvail =
                    shareChars - p.compactHeader.length - 2;
                  const bodyBytesAvail = shareBytes - hdrBytes - 2;
                  if (bodyCharsAvail >= 8 && bodyBytesAvail >= 8) {
                    const trimmedBody = sliceUtf8Bytes(
                      sliceSafeChars(p.body, bodyCharsAvail - 3),
                      bodyBytesAvail - 3
                    );
                    shrunk = `${p.compactHeader}: ${trimmedBody}...`;
                  } else if (
                    p.compactHeader.length <= shareChars &&
                    hdrBytes <= shareBytes
                  ) {
                    shrunk = p.compactHeader;
                  } else {
                    shrunk = sliceUtf8Bytes(
                      sliceSafeChars(p.compactHeader, shareChars),
                      shareBytes
                    );
                  }
                }
              }
              blocks[p.index] = shrunk;
              passChars += shrunk.length;
              passBytes += Buffer.byteLength(shrunk, 'utf8');
            }
          }
        }

        const failPoolChars = Math.max(0, availAfterNotRunChars - passChars);
        const failPoolBytes = Math.max(0, availAfterNotRunBytes - passBytes);

        const charBlockBudgets = computeWaterFillBudgets(
          failEntries.map((entry) => entry.pass1Block.length),
          failPoolChars
        );
        const byteBlockBudgets = computeWaterFillBudgets(
          failEntries.map((entry) =>
            Buffer.byteLength(entry.pass1Block, 'utf8')
          ),
          failPoolBytes
        );

        for (let j = 0; j < failEntries.length; j++) {
          const entry = failEntries[j]!;
          if (entry.pass1Truncated) truncated = true;
          const blockCharBudget = charBlockBudgets[j] ?? 0;
          const blockByteBudget = byteBlockBudgets[j] ?? 0;
          const pass1BodyBytes = Buffer.byteLength(entry.pass1Body, 'utf8');

          const effectiveHeader = formatCmdHeaderPrefix(
            entry.badgeLine,
            entry.spec.command,
            blockCharBudget,
            blockByteBudget
          );
          const headerChars = effectiveHeader.length;
          const headerBytes = Buffer.byteLength(effectiveHeader, 'utf8');
          const allowedBodyChars = Math.max(0, blockCharBudget - headerChars);
          const allowedBodyBytes = Math.max(0, blockByteBudget - headerBytes);

          if (
            entry.pass1Body.length <= allowedBodyChars &&
            pass1BodyBytes <= allowedBodyBytes
          ) {
            blocks[entry.index] = `${effectiveHeader}${entry.pass1Body}`;
            continue;
          }

          truncated = true;
          const bytesPerChar =
            pass1BodyBytes / Math.max(1, entry.pass1Body.length);
          let targetChars = Math.min(
            allowedBodyChars,
            Math.floor(allowedBodyBytes / Math.max(1, bytesPerChar))
          );
          let compactedBody =
            targetChars > 0
              ? renderPreparedCompactCommandOutput(entry.prepared, targetChars)
                  .text
              : '';

          // Converge char cap using actual compactedBody.length so dense CJK tails
          // converge in 1-2 iterations instead of stalling on diluted average density.
          for (let iter = 0; iter < 4 && targetChars > 1; iter++) {
            const curBytes = Buffer.byteLength(compactedBody, 'utf8');
            if (curBytes <= allowedBodyBytes) break;
            const basisChars = Math.min(targetChars, compactedBody.length);
            if (basisChars <= 1) {
              targetChars = 1;
              compactedBody = renderPreparedCompactCommandOutput(
                entry.prepared,
                1
              ).text;
              break;
            }
            targetChars = Math.max(
              1,
              Math.min(
                basisChars - 1,
                Math.floor(basisChars * (allowedBodyBytes / curBytes) * 0.98)
              )
            );
            compactedBody = renderPreparedCompactCommandOutput(
              entry.prepared,
              targetChars
            ).text;
          }

          blocks[entry.index] = `${effectiveHeader}${compactedBody}`;
        }
      }
    }

    const appendFullTip =
      outputMode === 'full' &&
      fullModeTruncated &&
      hasPassingOutputInFullMode &&
      bodyBudget >= 400 + fullModeTip.length &&
      bodyByteBudget >= 400 + fullModeTipBytes;
    const nonEmptyBlocks = blocks.filter((b) => b.length > 0);
    const rawJoined = nonEmptyBlocks.join(separator);
    const fittedBlocks = fitSectionsToByteBudget(
      nonEmptyBlocks,
      appendFullTip ? Math.max(0, bodyBudget - fullModeTip.length) : bodyBudget,
      appendFullTip
        ? Math.max(0, bodyByteBudget - fullModeTipBytes)
        : bodyByteBudget,
      separator,
      'head-tail'
    );
    if (fittedBlocks !== rawJoined) truncated = true;
    let assembled = `${summaryHeader}${separator}${fittedBlocks}`;
    if (
      appendFullTip &&
      assembled.length + fullModeTip.length <= targetMaxChars &&
      Buffer.byteLength(assembled, 'utf8') + fullModeTipBytes <= targetMaxBytes
    ) {
      assembled = `${assembled}${fullModeTip}`;
    }
    let text = truncateWithNotice(assembled, targetMaxChars);
    if (text !== assembled) truncated = true;
    const byteCapped = truncateWithByteNotice(text, targetMaxBytes);
    if (byteCapped !== text) truncated = true;
    text = byteCapped;
    return { bodyBudget, bodyByteBudget, text, truncated };
  };

  const initial = renderOutput(maxChars, maxBytes);
  if (initial.truncated) {
    const spillContent = buildRunChecksSpillContent(summaryHeader, outcomes);
    const reservation = reserveSpill({
      availableBodyBytes: initial.bodyByteBudget,
      availableBodyChars: initial.bodyBudget,
      rawContent: spillContent,
      tool: 'run_checks',
      totalMaxBytes: maxBytes,
      totalMaxChars: maxChars
    });
    if (reservation) {
      const footer = reservation.commit();
      if (footer) {
        const reduced = renderOutput(
          maxChars - reservation.footerChars,
          maxBytes - reservation.footerBytes
        );
        const withFooter = `${reduced.text}${footer}`;
        if (
          withFooter.length <= maxChars &&
          Buffer.byteLength(withFooter, 'utf8') <= maxBytes
        ) {
          return { isError: false, text: withFooter };
        }
      }
    }
  }

  return { isError: false, text: initial.text };
}

function buildRunChecksSpillContent(
  summaryHeader: string,
  outcomes: CheckRunOutcome[]
): string {
  const sections: string[] = [summaryHeader];
  for (const { spec, result, passed } of outcomes) {
    if (!result) {
      sections.push(`## [NOT RUN] ${spec.name}\n$ ${spec.command}`);
      continue;
    }
    const badge = result.error
      ? 'ERROR'
      : result.timedOut
        ? 'TIMEOUT'
        : passed
          ? 'PASS'
          : `FAIL (${formatExitFailureLabel(result.exitCode, result.signal)})`;
    const headerLine = `## [${badge} ${result.durationMs}ms] ${spec.name}\n$ ${spec.command}`;
    if (result.error) {
      sections.push(`${headerLine}\nspawn error: ${result.error}`);
      continue;
    }
    const out = normalizeTerminalOutput(result.stdout);
    const err = normalizeTerminalOutput(result.stderr);
    const combined = [out, err].filter(Boolean).join('\n');
    const body = result.timedOut
      ? combined
        ? `TIMED OUT\n${combined}`
        : 'TIMED OUT (no output)'
      : combined || '(no output)';
    sections.push(`${headerLine}\n${body}`);
  }
  return `${sections.join('\n\n')}\n`;
}

function clampInt(
  val: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof val !== 'number' && typeof val !== 'string') return fallback;
  if (typeof val === 'string' && val.trim() === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}
