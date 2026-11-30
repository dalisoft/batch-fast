#!/usr/bin/env node
// agy-fast MCP Stdio Server (bundled zero-dependency ESM)
// src/cli-runner.ts
import { promises as fs8 } from "node:fs";

// src/tools/apply-edits.ts
import { isUtf8 } from "node:buffer";
import { promises as fs5 } from "node:fs";
import path4 from "node:path";

// src/utils/arg-validation.ts
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function describeValueType(value) {
  if (value === null)
    return "null";
  if (value === undefined)
    return "undefined";
  if (Array.isArray(value))
    return `array (len=${value.length})`;
  if (typeof value === "boolean")
    return `boolean (${String(value)})`;
  if (typeof value === "number")
    return `number (${String(value)})`;
  if (typeof value === "string")
    return `string (len=${value.length})`;
  return typeof value;
}
function parseMaybeJsonArray(value) {
  if (value === undefined) {
    return { detail: "undefined", kind: "missing", ok: false };
  }
  if (Array.isArray(value)) {
    return { ok: true, value };
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return { detail: "empty string", kind: "wrong_type", ok: false };
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return { ok: true, value: parsed };
      }
      if (parsed === null || typeof parsed === "boolean") {
        return {
          detail: describeValueType(parsed),
          kind: "corrupted_literal",
          ok: false,
          value: parsed
        };
      }
      return {
        detail: `decoded to ${describeValueType(parsed)} instead of a JSON array`,
        kind: "invalid_json",
        ok: false
      };
    } catch (err) {
      return {
        detail: err instanceof Error ? err.message : String(err),
        kind: "invalid_json",
        ok: false
      };
    }
  }
  return {
    detail: describeValueType(value),
    kind: "wrong_type",
    ok: false
  };
}
function parseMaybeStringOrJsonArray(value) {
  const parsed = parseMaybeJsonArray(value);
  if (parsed.ok || parsed.kind === "corrupted_literal" || parsed.kind === "missing") {
    return parsed;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return parsed;
    }
    if (trimmed.startsWith("[") || trimmed.startsWith("{") || trimmed.startsWith("```") || /[\r\n]/.test(trimmed)) {
      return parsed;
    }
    if (parsed.kind === "invalid_json" && parsed.detail.startsWith("decoded to ")) {
      return parsed;
    }
    return { ok: true, value: [trimmed] };
  }
  return parsed;
}
var TOOL_VALIDATION_EXAMPLES = {
  apply_edits: '{"edits":[{"path":"src/app.ts","hunks":[{"target":"old","replacement":"new"}]}]}',
  batch_search: '{"queries":[{"type":"text","pattern":"foo","path":"src"}]}',
  quick_outline: '{"paths":["src/app.ts"]}',
  read_slices: '{"outlines":["src/app.ts"],"lineRanges":["src/app.ts:1-60"]}',
  read_slices_line_range: '{"lineRanges":["src/app.ts:1-60"]}',
  run_checks: '{"commands":[{"name":"test","command":"npm test"}]}'
};
function withValidationExample(message, exampleJson) {
  return `${message}
Example: ${exampleJson}`;
}
function formatCorruptedArrayError(options) {
  const details = options.items.slice(0, 8).map((item) => `- ${item.label}: received ${describeValueType(item.value)} instead of ${item.expected ?? "an object"}`);
  if (options.items.length > 8) {
    details.push(`- ... (+${options.items.length - 8} more corrupted entries)`);
  }
  return [
    `${options.header}: nested argument serialization corruption detected in call_mcp_tool.`,
    ...details,
    "",
    `Hint: untyped call_mcp_tool Arguments can occasionally collapse nested objects/arrays into booleans, null, or an empty array. Do NOT retry the same ${options.toolName} payload — ${options.fallbackAdvice}`
  ].join(`
`);
}

// src/utils/exec-utils.ts
import { spawn, spawnSync } from "node:child_process";
import fs2 from "node:fs";
import os from "node:os";
import path from "node:path";

// src/utils/bun-runtime.ts
import { promises as fs } from "node:fs";
var isBunRuntime = typeof Bun === "object" && Bun !== null;
function bunWhich(bin) {
  if (!isBunRuntime || typeof Bun?.which !== "function")
    return null;
  return Bun.which(bin);
}
function bunSpawn(cmd, opts) {
  return Bun.spawn(cmd, opts);
}
async function readFileBufferFast(filePath) {
  if (isBunRuntime) {
    const file = Bun.file(filePath);
    const u8 = new Uint8Array(await file.arrayBuffer());
    return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength);
  }
  return fs.readFile(filePath);
}
async function readFileUtf8Fast(filePath) {
  if (isBunRuntime) {
    return Bun.file(filePath).text();
  }
  return fs.readFile(filePath, "utf8");
}

// src/utils/exec-utils.ts
var DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024;
var WINDOWS_CODEPAGE_LABELS = {
  866: "ibm866",
  874: "windows-874",
  932: "shift_jis",
  936: "gb18030",
  949: "euc-kr",
  950: "big5",
  1250: "windows-1250",
  1251: "windows-1251",
  1252: "windows-1252",
  1253: "windows-1253",
  1254: "windows-1254",
  1255: "windows-1255",
  1256: "windows-1256",
  1257: "windows-1257",
  1258: "windows-1258",
  54936: "gb18030",
  65001: "utf-8"
};
var strictUtf8Decoder = new TextDecoder("utf-8", { fatal: true });
var cachedWindowsFallbackEncoding;
var fallbackDecoderCache = new Map;
function parseWindowsCodePage(output) {
  const match = /\b(\d{3,5})\b/.exec(output);
  if (!match)
    return null;
  const cp = Number.parseInt(match[1], 10);
  const mapped = WINDOWS_CODEPAGE_LABELS[cp];
  return mapped && mapped !== "utf-8" ? mapped : null;
}
function stripTrailingIncompleteUtf8(buf) {
  if (buf.length === 0)
    return buf;
  let i = buf.length - 1;
  const minIdx = Math.max(0, buf.length - 4);
  while (i >= minIdx && (buf[i] & 192) === 128) {
    i--;
  }
  if (i < minIdx)
    return buf;
  const lead = buf[i];
  if ((lead & 128) === 0)
    return buf;
  let expectedLen = 0;
  if ((lead & 224) === 192)
    expectedLen = 2;
  else if ((lead & 240) === 224)
    expectedLen = 3;
  else if ((lead & 248) === 240)
    expectedLen = 4;
  else
    return buf;
  return buf.length - i < expectedLen ? buf.subarray(0, i) : buf;
}
function getWindowsSystem32Binary(name) {
  const systemRoot = process.env.SystemRoot || process.env.WINDIR || "";
  if (systemRoot) {
    return {
      bin: path.join(systemRoot, "System32", name),
      cwd: systemRoot
    };
  }
  return { bin: name, cwd: process.cwd() };
}
function getWindowsFallbackEncoding() {
  if (cachedWindowsFallbackEncoding !== undefined) {
    return cachedWindowsFallbackEncoding;
  }
  try {
    const { bin: chcpBin, cwd } = getWindowsSystem32Binary("chcp.com");
    const res = spawnSync(chcpBin, [], {
      cwd,
      encoding: "latin1",
      timeout: 1500,
      windowsHide: true
    });
    if (!res.error && res.status === 0) {
      const mapped = parseWindowsCodePage(res.stdout || "");
      if (mapped) {
        cachedWindowsFallbackEncoding = mapped;
        return cachedWindowsFallbackEncoding;
      }
    }
  } catch {}
  cachedWindowsFallbackEncoding = null;
  return null;
}
function decodeProcessOutput(buf, truncated = false, fallbackEncoding) {
  if (buf.length === 0)
    return "";
  const candidate = truncated ? stripTrailingIncompleteUtf8(buf) : buf;
  try {
    return strictUtf8Decoder.decode(candidate);
  } catch {
    const label = fallbackEncoding ?? (process.platform === "win32" ? getWindowsFallbackEncoding() : null);
    if (!label || label === "utf-8") {
      return buf.toString("utf8");
    }
    let decoder;
    try {
      const cached = fallbackDecoderCache.get(label);
      if (cached) {
        decoder = cached;
      } else {
        decoder = new TextDecoder(label);
        fallbackDecoderCache.set(label, decoder);
      }
    } catch {
      return buf.toString("utf8");
    }
    if (buf.indexOf(10) === -1) {
      return decoder.decode(buf);
    }
    const parts = [];
    let offset = 0;
    while (offset < buf.length) {
      const nl = buf.indexOf(10, offset);
      const end = nl === -1 ? buf.length : nl + 1;
      const line = buf.subarray(offset, end);
      const lineCandidate = truncated && end === buf.length ? stripTrailingIncompleteUtf8(line) : line;
      try {
        parts.push(strictUtf8Decoder.decode(lineCandidate));
      } catch {
        parts.push(decoder.decode(line));
      }
      offset = end;
    }
    return parts.join("");
  }
}
var MCP_CALL_BUDGET_SEC = 150;
function killChildTree(pid, detached) {
  if (!pid)
    return null;
  if (process.platform === "win32") {
    const fallbackKill = () => {
      try {
        process.kill(pid, "SIGTERM");
      } catch {}
    };
    try {
      const { bin: taskkillBin, cwd } = getWindowsSystem32Binary("taskkill.exe");
      const killer = spawn(taskkillBin, ["/PID", String(pid), "/T", "/F"], {
        cwd,
        stdio: "ignore",
        windowsHide: true
      });
      killer.on("error", fallbackKill);
      killer.unref();
    } catch {
      fallbackKill();
    }
    return null;
  }
  try {
    if (detached) {
      process.kill(-pid, "SIGTERM");
    } else {
      process.kill(pid, "SIGTERM");
    }
  } catch {}
  const sigkillTimer = setTimeout(() => {
    try {
      if (detached) {
        process.kill(-pid, "SIGKILL");
      } else {
        process.kill(pid, "SIGKILL");
      }
    } catch {}
  }, 400);
  sigkillTimer.unref();
  return sigkillTimer;
}
async function readBoundedStream(stream, maxOutputBytes, opts) {
  if (!stream) {
    return { buf: Buffer.alloc(0), truncated: false };
  }
  const reader = stream.getReader();
  let cancelled = false;
  opts?.registerCancel?.(() => {
    if (cancelled)
      return;
    cancelled = true;
    reader.cancel().catch(() => {});
  });
  const chunks = [];
  let totalBytes = 0;
  let truncated = false;
  try {
    while (!cancelled) {
      const { value, done } = await reader.read();
      if (done)
        break;
      if (!value || value.byteLength === 0)
        continue;
      if (totalBytes >= maxOutputBytes) {
        truncated = true;
        if (opts?.abortOnTruncate) {
          opts.onTruncate?.();
          break;
        }
        continue;
      }
      const remaining = maxOutputBytes - totalBytes;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        truncated = true;
        if (opts?.abortOnTruncate) {
          opts.onTruncate?.();
          break;
        }
      } else {
        chunks.push(value);
        totalBytes += value.byteLength;
      }
    }
  } catch {} finally {
    try {
      reader.releaseLock();
    } catch {}
  }
  if (chunks.length === 0) {
    return { buf: Buffer.alloc(0), truncated };
  }
  if (chunks.length === 1) {
    const first = chunks[0];
    return {
      buf: Buffer.from(first.buffer, first.byteOffset, first.byteLength),
      truncated
    };
  }
  return { buf: Buffer.concat(chunks), truncated };
}
function hasExplicitPathOverride(env) {
  for (const k of Object.keys(env)) {
    if (k.toLowerCase() === "path")
      return true;
  }
  return false;
}
function getEnvPath(env) {
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === "path")
      return v ?? "";
  }
  return "";
}
function bunSpawnAndCollect(bin, args, options) {
  const startMs = Date.now();
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const abortOnTruncate = options.abortOnTruncate === true;
  if (options.env && !bin.includes("/") && !bin.includes("\\") && hasExplicitPathOverride(options.env) && !resolveBinaryFromPathSync(bin, options.env)) {
    return Promise.resolve({
      durationMs: Date.now() - startMs,
      error: `spawn ${bin} ENOENT`,
      exitCode: null,
      signal: null,
      stderr: "",
      stdout: "",
      timedOut: false,
      truncated: false
    });
  }
  return new Promise((resolve) => {
    let timedOut = false;
    let abortedForTruncation = false;
    let settled = false;
    let proc;
    try {
      proc = bunSpawn([bin, ...args], {
        cwd: options.cwd,
        env: options.env ?? process.env,
        stderr: "pipe",
        stdin: "ignore",
        stdout: "pipe",
        windowsHide: true
      });
    } catch (err) {
      resolve({
        durationMs: Date.now() - startMs,
        error: err instanceof Error ? err.message : String(err),
        exitCode: null,
        signal: null,
        stderr: "",
        stdout: "",
        timedOut: false,
        truncated: false
      });
      return;
    }
    let sigkillTimer = null;
    let settleFallbackTimer = null;
    const streamCancels = [];
    const clearTimers = () => {
      clearTimeout(timer);
      if (sigkillTimer)
        clearTimeout(sigkillTimer);
      if (settleFallbackTimer)
        clearTimeout(settleFallbackTimer);
    };
    const killAndEscalate = (onStall) => {
      try {
        proc.kill("SIGTERM");
      } catch {}
      if (!sigkillTimer) {
        sigkillTimer = setTimeout(() => {
          try {
            proc.kill("SIGKILL");
          } catch {}
        }, 400);
        sigkillTimer.unref();
      }
      if (!settleFallbackTimer) {
        settleFallbackTimer = setTimeout(onStall, 1500);
        settleFallbackTimer.unref();
      }
    };
    const abortForTruncation = () => {
      if (abortedForTruncation || settled)
        return;
      abortedForTruncation = true;
      for (const cancel of streamCancels)
        cancel();
      killAndEscalate(() => {
        if (settled)
          return;
        settled = true;
        clearTimers();
        resolve({
          durationMs: Date.now() - startMs,
          exitCode: null,
          signal: "SIGKILL",
          stderr: "",
          stdout: "",
          timedOut: false,
          truncated: true
        });
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killAndEscalate(() => {
        if (settled)
          return;
        settled = true;
        clearTimers();
        resolve({
          durationMs: Date.now() - startMs,
          exitCode: null,
          signal: "SIGKILL",
          stderr: "",
          stdout: "",
          timedOut: true,
          truncated: abortedForTruncation
        });
      });
    }, Math.max(100, options.timeoutMs));
    timer.unref();
    const streamOpts = abortOnTruncate ? {
      abortOnTruncate: true,
      onTruncate: abortForTruncation,
      registerCancel: (cancel) => streamCancels.push(cancel)
    } : undefined;
    Promise.all([
      proc.exited,
      readBoundedStream(proc.stdout, maxOutputBytes, streamOpts),
      readBoundedStream(proc.stderr, maxOutputBytes, streamOpts)
    ]).then(([exitedCode, outRes, errRes]) => {
      if (settled)
        return;
      settled = true;
      clearTimers();
      const signal = proc.signalCode ? proc.signalCode : null;
      const exitCode = signal ? null : proc.exitCode ?? exitedCode;
      resolve({
        durationMs: Date.now() - startMs,
        exitCode,
        signal,
        stderr: decodeProcessOutput(errRes.buf, errRes.truncated),
        stdout: decodeProcessOutput(outRes.buf, outRes.truncated),
        timedOut,
        truncated: abortedForTruncation || outRes.truncated || errRes.truncated
      });
    }, (err) => {
      if (settled)
        return;
      settled = true;
      clearTimers();
      resolve({
        durationMs: Date.now() - startMs,
        error: err instanceof Error ? err.message : String(err),
        exitCode: null,
        signal: null,
        stderr: "",
        stdout: "",
        timedOut,
        truncated: abortedForTruncation
      });
    });
  });
}
function execBinaryAsync(bin, args, options) {
  if (isBunRuntime) {
    return bunSpawnAndCollect(bin, args, options);
  }
  return spawnAndCollect(bin, args, false, options);
}
var WINDOWS_PS_DOUBLE_QUOTABLE_VAR_RE = /(?<![\\`])(?:\$env:[A-Za-z_][A-Za-z0-9_]*|\$(?:LASTEXITCODE|PSVersionTable|PSScriptRoot|PROFILE)\b)/i;
var WINDOWS_PS_UNQUOTED_SYNTAX_RE = /(?<![\\`])\$(?:HOME|PWD|null|true|false|_)\b|\$\([^)]|@\(|(?:^|[;\r\n])\s*\$[A-Za-z_][A-Za-z0-9_]*\s*=/im;
var WINDOWS_PS_CMDLET_RE = /(?:^|[;|&({\r\n]\s*)(?:Get|Set|New|Remove|Test|Select|Where|ForEach|Sort|Group|Measure|Compare|ConvertTo|ConvertFrom|Export|Import|Invoke|Start|Stop|Restart|Wait|Read|Write|Out|Format|Resolve|Join|Split|Copy|Move|Rename|Clear|Add|Push|Pop|Enable|Disable)-[A-Z][A-Za-z0-9]*\b(?!-)/;
var WINDOWS_CMD_ENV_VAR_RE = /%[A-Za-z_][A-Za-z0-9_()]*%/;
var WINDOWS_CMD_UNQUOTED_SYNTAX_RE = /(?:^|[;&|(\r\n])\s*@?(?:set\s+(?:\/[ap]\s+|[A-Za-z_][A-Za-z0-9_]*=)|(?:setlocal|endlocal|rem|call|goto)\b(?!-)|::|(?:cd|chdir)\s+\/d\b|if\s+(?:\/i\s+(?:not\s+)?|(?:not\s+)?(?:errorlevel\s+\d|exist\s|defined\s|cmdextversion\s+\d|[^(\r\n;&|]*==))|for\s+(?:\/[dflr]\b|%%?[A-Za-z]\s+in\b))|(?<![\\`])(?:>>?|<)\s*nul(?=$|[\s;&|)])/i;
var WINDOWS_CMD_QUOTED_SET_AT_POS_RE = /^@?set[ \t]+(?:\/[ap][ \t]+)?"[A-Za-z_][A-Za-z0-9_]*=/i;
var WINDOWS_PS51_CHAIN_OPERATOR_RE = /&&|\|\|/;
var EXPLICIT_POWERSHELL_INVOCATION_RE = /^\s*(?:["']?)(?:pwsh|powershell)(?:\.exe)?(?:["']?)(?:\s|$)/i;
var PS_NON_INVOCATION_TAIL_RE = /^(?:[|;&+}=),*?]|(?:[1-6*])?>|-(?:c|i)?(?:eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|replace|split|join|in|notin|contains|notcontains|is|isnot|as|and|or|xor|shl|shr|band|bor|bxor)\b|-f\b|$)/i;
var PS_UTF8_PREFIX = "try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}; $OutputEncoding = [System.Text.UTF8Encoding]::new($false);";
var WINDOWS_PS_WRAPPER_BIN_RE = /^(?:"(?:pwsh|powershell)(?:\.exe)?"|'(?:pwsh|powershell)(?:\.exe)?'|(?:pwsh|powershell)(?:\.exe)?)(?=\s)/i;
var WINDOWS_PS_BENIGN_FLAGS = new Set([
  "-noprofile",
  "-nop",
  "-noninteractive",
  "-noni",
  "-nologo",
  "-nol"
]);
var WINDOWS_UNWRAP_SAFE_BINS = new Set([
  "git",
  "rg",
  "node",
  "npm",
  "npx",
  "pnpm",
  "yarn",
  "bun",
  "deno",
  "python",
  "python3",
  "py",
  "pip",
  "pip3",
  "pytest",
  "uv",
  "ruff",
  "mypy",
  "flake8",
  "black",
  "go",
  "cargo",
  "rustc",
  "rustup",
  "java",
  "javac",
  "mvn",
  "gradle",
  "tsc",
  "tsx",
  "eslint",
  "prettier",
  "vitest",
  "jest",
  "biome",
  "dotnet",
  "cmake",
  "make",
  "ninja",
  "gcc",
  "g++",
  "clang",
  "gh",
  "docker",
  "kubectl",
  "terraform",
  "agy"
]);
var WINDOWS_UNWRAP_FORBIDDEN_META_RE = /[|;&><`$(){}@%!^*\r\n'#,?[\]~\x00-\x08\x0b\x0c\x0e-\x1f\u0085\u00a0\u2013-\u2015\u2018-\u201f\u2028\u2029\u3000]/;
function hasSafeBalancedDoubleQuotes(text) {
  if (/\\+"/.test(text))
    return false;
  let count = 0;
  for (let i = 0;i < text.length; i++) {
    if (text[i] === '"')
      count++;
  }
  return count % 2 === 0;
}
function unwrapTrivialWindowsPowerShellCommand(command) {
  const trimmed = command.trim();
  const binMatch = WINDOWS_PS_WRAPPER_BIN_RE.exec(trimmed);
  if (!binMatch)
    return command;
  let rest = trimmed.slice(binMatch[0].length);
  let sawCommandFlag = false;
  while (true) {
    rest = rest.trimStart();
    if (!rest)
      return command;
    const tokMatch = /^(\S+)/.exec(rest);
    if (!tokMatch)
      return command;
    const tok = tokMatch[1];
    const lower = tok.toLowerCase();
    rest = rest.slice(tok.length);
    if (lower === "-command" || lower === "-c") {
      if (!/^\s/.test(rest))
        return command;
      sawCommandFlag = true;
      break;
    }
    if (!WINDOWS_PS_BENIGN_FLAGS.has(lower)) {
      return command;
    }
  }
  if (!sawCommandFlag)
    return command;
  const payload = rest.trim();
  if (!payload)
    return command;
  let inner;
  if (payload[0] === '"' || payload[0] === "'") {
    const quote = payload[0];
    if (payload.length < 2 || payload.indexOf(quote, 1) !== payload.length - 1) {
      return command;
    }
    const rawInner = payload.slice(1, -1);
    if (quote === '"' && rawInner.endsWith("\\")) {
      return command;
    }
    inner = rawInner.trim();
    if (quote === "'" && inner.includes('"') && !hasSafeBalancedDoubleQuotes(inner)) {
      return command;
    }
  } else {
    if (/^[-&./\\]/.test(payload))
      return command;
    if (payload.includes('"') && !hasSafeBalancedDoubleQuotes(payload)) {
      return command;
    }
    inner = payload;
  }
  if (!inner || WINDOWS_UNWRAP_FORBIDDEN_META_RE.test(inner)) {
    return command;
  }
  const firstTok = /^(\S+)/.exec(inner)?.[1];
  if (!firstTok || !/^[A-Za-z0-9_+.-]+$/.test(firstTok)) {
    return command;
  }
  const baseBin = firstTok.toLowerCase().replace(/\.(?:exe|cmd|bat)$/, "");
  if (!WINDOWS_UNWRAP_SAFE_BINS.has(baseBin)) {
    return command;
  }
  if (needsPowerShellOnWindows(inner)) {
    return command;
  }
  return inner;
}
function hasPowerShellSemicolonChaining(command, withoutSingle, unquoted) {
  if (WINDOWS_CMD_ENV_VAR_RE.test(withoutSingle) || WINDOWS_CMD_UNQUOTED_SYNTAX_RE.test(unquoted) || WINDOWS_PS51_CHAIN_OPERATOR_RE.test(unquoted)) {
    return false;
  }
  let quote = null;
  let sawLeadingToken = false;
  let atStatementStart = true;
  let hasSemicolonChain = false;
  for (let i = 0;i < command.length; i++) {
    const ch = command[i];
    const next = command[i + 1];
    if (quote === "'") {
      if (ch === "'") {
        if (next === "'") {
          i++;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (quote === '"') {
      if ((ch === "\\" || ch === "`") && (next === ch || next === '"')) {
        i++;
        continue;
      }
      if (ch === '"') {
        if (next === '"') {
          i++;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === "'") {
      quote = "'";
      sawLeadingToken = true;
      atStatementStart = false;
      continue;
    }
    if (ch === '"') {
      quote = '"';
      sawLeadingToken = true;
      atStatementStart = false;
      continue;
    }
    if (ch === ";") {
      const prev = i > 0 ? command[i - 1] : "";
      const prevPrev = i > 1 ? command[i - 2] : "";
      const isEscaped = prev === "^" || prev === "`" || prev === "\\" && (i === 1 || /\s/.test(prevPrev));
      if (sawLeadingToken && !isEscaped && (next === " " || next === "\t")) {
        let j = i + 1;
        while (j < command.length && (command[j] === " " || command[j] === "\t")) {
          j++;
        }
        if (j < command.length && command[j] !== "\r" && command[j] !== `
` && command[j] !== ";") {
          hasSemicolonChain = true;
        }
      }
      atStatementStart = true;
      continue;
    }
    if (ch === "&") {
      const prev = i > 0 ? command[i - 1] : "";
      if (prev !== ">" && !atStatementStart) {
        return false;
      }
      if (atStatementStart) {
        sawLeadingToken = true;
        atStatementStart = false;
      }
      continue;
    }
    if (ch === "\r" || ch === `
`) {
      sawLeadingToken = false;
      atStatementStart = true;
      continue;
    }
    if (ch === "|" || ch === "(" || ch === "{") {
      atStatementStart = true;
      continue;
    }
    if (ch === " " || ch === "\t") {
      continue;
    }
    if (atStatementStart && WINDOWS_CMD_QUOTED_SET_AT_POS_RE.test(command.slice(i))) {
      return false;
    }
    sawLeadingToken = true;
    atStatementStart = false;
  }
  return hasSemicolonChain;
}
function extractExplicitWindowsPowerShellInvocation(command) {
  const trimmed = command.trim();
  if (!trimmed || /[\r\n\x00]/.test(trimmed))
    return null;
  const binMatch = WINDOWS_PS_WRAPPER_BIN_RE.exec(trimmed);
  if (!binMatch)
    return null;
  const rawBinToken = binMatch[0].replace(/^["']|["']$/g, "").toLowerCase();
  const requestedBin = rawBinToken.startsWith("pwsh") ? "pwsh" : "powershell.exe";
  let rest = trimmed.slice(binMatch[0].length);
  let sawCommandFlag = false;
  while (true) {
    rest = rest.trimStart();
    if (!rest)
      return null;
    const tokMatch = /^(\S+)/.exec(rest);
    if (!tokMatch)
      return null;
    const tok = tokMatch[1];
    const lower = tok.toLowerCase();
    rest = rest.slice(tok.length);
    if (lower === "-command" || lower === "-c") {
      if (!/^\s/.test(rest))
        return null;
      sawCommandFlag = true;
      break;
    }
    if (!WINDOWS_PS_BENIGN_FLAGS.has(lower)) {
      return null;
    }
  }
  if (!sawCommandFlag)
    return null;
  const payload = rest.trim();
  if (!payload || WINDOWS_CMD_ENV_VAR_RE.test(payload)) {
    return null;
  }
  let script;
  if (payload[0] === '"' || payload[0] === "'") {
    const quote = payload[0];
    if (payload.length < 2 || payload.indexOf(quote, 1) !== payload.length - 1) {
      return null;
    }
    const rawInner = payload.slice(1, -1);
    if (quote === '"' && rawInner.endsWith("\\")) {
      return null;
    }
    script = rawInner.trim();
  } else {
    if (payload.startsWith("-") || /[&|<>^"`']/.test(payload)) {
      return null;
    }
    script = payload;
  }
  if (!script)
    return null;
  return { requestedBin, script };
}
function stripQuotedSpans(command, stripDoubleQuotes) {
  let out = "";
  let quote = null;
  for (let i = 0;i < command.length; i++) {
    const ch = command[i];
    const next = command[i + 1];
    if (quote === "'") {
      if (ch === "'") {
        if (next === "'") {
          i++;
        } else {
          quote = null;
          out += " ";
        }
      }
      continue;
    }
    if (quote === '"') {
      if ((ch === "\\" || ch === "`") && (next === ch || next === '"')) {
        i++;
        if (!stripDoubleQuotes)
          out += ch + next;
        continue;
      }
      if (ch === '"') {
        if (next === '"') {
          i++;
          if (!stripDoubleQuotes)
            out += '""';
        } else {
          quote = null;
          out += stripDoubleQuotes ? " " : '"';
        }
        continue;
      }
      if (!stripDoubleQuotes)
        out += ch;
      continue;
    }
    if (ch === "'") {
      quote = "'";
      out += " ";
      continue;
    }
    if (ch === '"') {
      quote = '"';
      out += stripDoubleQuotes ? " " : '"';
      continue;
    }
    out += ch;
  }
  return out;
}
function needsPowerShellOnWindows(command) {
  if (!command || EXPLICIT_POWERSHELL_INVOCATION_RE.test(command)) {
    return false;
  }
  const withoutSingle = stripQuotedSpans(command, false);
  if (WINDOWS_PS_DOUBLE_QUOTABLE_VAR_RE.test(withoutSingle)) {
    return true;
  }
  const unquoted = stripQuotedSpans(command, true);
  return WINDOWS_PS_UNQUOTED_SYNTAX_RE.test(unquoted) || WINDOWS_PS_CMDLET_RE.test(unquoted) || hasPowerShellSemicolonChaining(command, withoutSingle, unquoted);
}
function formatPowerShellCommand(command) {
  const trimmed = command.trim();
  if (!trimmed || trimmed[0] !== '"' && trimmed[0] !== "'") {
    return command;
  }
  const quote = trimmed[0];
  let idx = 1;
  while (idx < trimmed.length) {
    if (quote === '"' && trimmed[idx] === "`" && idx + 1 < trimmed.length) {
      idx += 2;
      continue;
    }
    if (trimmed[idx] === quote) {
      if (trimmed[idx + 1] === quote) {
        idx += 2;
        continue;
      }
      const afterQuote = trimmed.slice(idx + 1);
      const rest = afterQuote.replace(/^[ \t]+/, "");
      if (rest.length === afterQuote.length || !rest || /^[\r\n]/.test(rest)) {
        return command;
      }
      if (!PS_NON_INVOCATION_TAIL_RE.test(rest)) {
        return `& ${trimmed}`;
      }
      return command;
    }
    idx++;
  }
  return command;
}
function buildPowerShellUtf8Command(command) {
  return `${PS_UTF8_PREFIX} ${formatPowerShellCommand(command)}`;
}
var cachedWindowsPowerShell;
var cachedWindowsPowerShellExecPath = null;
var cachedLegacyPowerShellExecPath;
var pendingWindowsPowerShellProbe = null;
var pendingLegacyPowerShellProbe = null;
async function probeShellExecPath(bin) {
  const { bin: whereBin, cwd } = getWindowsSystem32Binary("where.exe");
  const exeQuery = bin.toLowerCase().endsWith(".exe") ? bin : `${bin}.exe`;
  const whereRes = await execBinaryAsync(whereBin, [exeQuery], {
    cwd,
    maxOutputBytes: 4096,
    timeoutMs: 2000
  });
  if (!whereRes.error && !whereRes.timedOut) {
    if (whereRes.exitCode !== 0)
      return null;
    const resolved = whereRes.stdout.split(/\r?\n/).map((line) => line.trim()).find((line) => /\.exe$/i.test(line));
    return resolved ?? null;
  }
  const res = await execBinaryAsync(exeQuery, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "exit 0"], {
    cwd,
    maxOutputBytes: 4096,
    timeoutMs: 3000
  });
  if (!res.error && !res.timedOut && res.exitCode === 0) {
    return exeQuery;
  }
  return null;
}
async function defaultProbeWindowsShell(bin) {
  const resolved = await probeShellExecPath(bin);
  if (bin === "powershell.exe") {
    cachedLegacyPowerShellExecPath = resolved;
  }
  if (resolved) {
    cachedWindowsPowerShellExecPath = resolved;
    return true;
  }
  return false;
}
async function resolveExplicitWindowsPowerShellExecPath(requestedBin, probeExecPath = probeShellExecPath) {
  const preferred = await resolveWindowsPowerShell();
  if (requestedBin === "pwsh") {
    return preferred === "pwsh" ? cachedWindowsPowerShellExecPath ?? "pwsh" : null;
  }
  if (preferred === "powershell.exe" && cachedWindowsPowerShellExecPath) {
    return cachedWindowsPowerShellExecPath;
  }
  if (cachedLegacyPowerShellExecPath !== undefined) {
    return cachedLegacyPowerShellExecPath;
  }
  if (pendingLegacyPowerShellProbe) {
    return pendingLegacyPowerShellProbe;
  }
  pendingLegacyPowerShellProbe = (async () => {
    try {
      const resolved = await probeExecPath("powershell.exe");
      cachedLegacyPowerShellExecPath = resolved;
      return resolved;
    } finally {
      pendingLegacyPowerShellProbe = null;
    }
  })();
  return pendingLegacyPowerShellProbe;
}
async function resolveWindowsPowerShell(probe = defaultProbeWindowsShell) {
  if (cachedWindowsPowerShell !== undefined) {
    return cachedWindowsPowerShell;
  }
  if (pendingWindowsPowerShellProbe) {
    return pendingWindowsPowerShellProbe;
  }
  pendingWindowsPowerShellProbe = (async () => {
    try {
      cachedWindowsPowerShellExecPath = null;
      if (await probe("pwsh")) {
        cachedWindowsPowerShell = "pwsh";
        return cachedWindowsPowerShell;
      }
      cachedWindowsPowerShellExecPath = null;
      if (await probe("powershell.exe")) {
        cachedWindowsPowerShell = "powershell.exe";
        return cachedWindowsPowerShell;
      }
      cachedWindowsPowerShellExecPath = null;
      cachedWindowsPowerShell = null;
      return null;
    } finally {
      pendingWindowsPowerShellProbe = null;
    }
  })();
  return pendingWindowsPowerShellProbe;
}
function hasDefinedEnvKey(env, key, platform) {
  if (env[key] !== undefined)
    return true;
  if (platform !== "win32")
    return false;
  const upper = key.toUpperCase();
  for (const existing of Object.keys(env)) {
    if (existing.toUpperCase() === upper && env[existing] !== undefined) {
      return true;
    }
  }
  return false;
}
function withNonInteractiveGitEnv(baseEnv = process.env, platform = process.platform) {
  const result = { ...baseEnv };
  if (!hasDefinedEnvKey(baseEnv, "GIT_TERMINAL_PROMPT", platform)) {
    result.GIT_TERMINAL_PROMPT = "0";
  }
  if (!hasDefinedEnvKey(baseEnv, "GCM_INTERACTIVE", platform)) {
    result.GCM_INTERACTIVE = "never";
  }
  return result;
}
async function runShellCommandAsync(command, options) {
  const effectiveOptions = {
    ...options,
    env: withNonInteractiveGitEnv(options.env)
  };
  if (process.platform === "win32") {
    const effectiveCommand = unwrapTrivialWindowsPowerShellCommand(command);
    const explicitPs = extractExplicitWindowsPowerShellInvocation(effectiveCommand);
    if (explicitPs) {
      const explicitExecPath = await resolveExplicitWindowsPowerShellExecPath(explicitPs.requestedBin);
      if (explicitExecPath) {
        const utf8Command = buildPowerShellUtf8Command(explicitPs.script);
        return spawnAndCollect(explicitExecPath, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", utf8Command], false, effectiveOptions);
      }
    }
    if (needsPowerShellOnWindows(effectiveCommand)) {
      const psBin = await resolveWindowsPowerShell();
      if (psBin) {
        const utf8Command = buildPowerShellUtf8Command(effectiveCommand);
        return spawnAndCollect(cachedWindowsPowerShellExecPath ?? psBin, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", utf8Command], false, effectiveOptions);
      }
    }
    return spawnAndCollect(effectiveCommand, [], true, effectiveOptions);
  }
  return spawnAndCollect(command, [], true, effectiveOptions);
}
function spawnAndCollect(commandOrBin, args, shell, options) {
  const startMs = Date.now();
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const detached = process.platform !== "win32";
  return new Promise((resolve) => {
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let settled = false;
    const stdoutChunks = [];
    const stderrChunks = [];
    let child;
    try {
      child = spawn(commandOrBin, args, {
        cwd: options.cwd,
        detached,
        env: options.env ?? process.env,
        shell,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      });
    } catch (err) {
      resolve({
        durationMs: Date.now() - startMs,
        error: err instanceof Error ? err.message : String(err),
        exitCode: null,
        signal: null,
        stderr: "",
        stdout: "",
        timedOut: false,
        truncated: false
      });
      return;
    }
    let settleFallbackTimer = null;
    let sigkillTimer = null;
    let abortedForTruncation = false;
    const abortOnTruncate = options.abortOnTruncate === true;
    const timer = setTimeout(() => {
      timedOut = true;
      sigkillTimer = killChildTree(child.pid, detached);
      settleFallbackTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(null, "SIGKILL");
      }, 1500);
      settleFallbackTimer.unref();
    }, Math.max(100, options.timeoutMs));
    timer.unref();
    const finish = (exitCode, signal, error) => {
      if (settled)
        return;
      settled = true;
      clearTimeout(timer);
      if (sigkillTimer)
        clearTimeout(sigkillTimer);
      if (settleFallbackTimer)
        clearTimeout(settleFallbackTimer);
      resolve({
        durationMs: Date.now() - startMs,
        error,
        exitCode,
        signal,
        stderr: decodeProcessOutput(Buffer.concat(stderrChunks), stderrTruncated),
        stdout: decodeProcessOutput(Buffer.concat(stdoutChunks), stdoutTruncated),
        timedOut,
        truncated: abortedForTruncation || stdoutTruncated || stderrTruncated
      });
    };
    const abortForTruncation = () => {
      if (abortedForTruncation || settled)
        return;
      abortedForTruncation = true;
      if (!sigkillTimer) {
        sigkillTimer = killChildTree(child.pid, detached);
      }
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (!settleFallbackTimer) {
        settleFallbackTimer = setTimeout(() => {
          finish(null, "SIGKILL");
        }, 1500);
        settleFallbackTimer.unref();
      }
    };
    child.stdout?.on("data", (chunk) => {
      if (stdoutBytes >= maxOutputBytes) {
        stdoutTruncated = true;
        if (abortOnTruncate)
          abortForTruncation();
        return;
      }
      const remaining = maxOutputBytes - stdoutBytes;
      if (chunk.length > remaining) {
        stdoutChunks.push(chunk.subarray(0, remaining));
        stdoutBytes += remaining;
        stdoutTruncated = true;
        if (abortOnTruncate)
          abortForTruncation();
      } else {
        stdoutChunks.push(chunk);
        stdoutBytes += chunk.length;
      }
    });
    child.stderr?.on("data", (chunk) => {
      if (stderrBytes >= maxOutputBytes) {
        stderrTruncated = true;
        if (abortOnTruncate)
          abortForTruncation();
        return;
      }
      const remaining = maxOutputBytes - stderrBytes;
      if (chunk.length > remaining) {
        stderrChunks.push(chunk.subarray(0, remaining));
        stderrBytes += remaining;
        stderrTruncated = true;
        if (abortOnTruncate)
          abortForTruncation();
      } else {
        stderrChunks.push(chunk);
        stderrBytes += chunk.length;
      }
    });
    child.on("error", (err) => {
      finish(null, null, err.message);
    });
    child.on("close", (code, signal) => {
      finish(code, signal);
    });
  });
}
var cachedRgAvailable = null;
var cachedRgBinaryPath = null;
var cachedGitBinaryPath = null;
var pendingRgProbe = null;
function resolveBinaryFromPathSync(binName, env = process.env) {
  const rawPath = getEnvPath(env);
  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? (env.PATHEXT || process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean) : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const cand = path.join(dir, binName.endsWith(ext) ? binName : `${binName}${ext}`);
      try {
        const st = fs2.statSync(cand);
        if (st.isFile())
          return cand;
      } catch {}
    }
  }
  return null;
}
function getGitBinary() {
  if (cachedGitBinaryPath)
    return cachedGitBinaryPath;
  const whichGit = bunWhich("git");
  if (whichGit) {
    cachedGitBinaryPath = whichGit;
    return whichGit;
  }
  const resolved = resolveBinaryFromPathSync("git");
  if (resolved) {
    cachedGitBinaryPath = resolved;
    return resolved;
  }
  return "git";
}
function getRipgrepBinary() {
  if (cachedRgBinaryPath)
    return cachedRgBinaryPath;
  const whichRg = bunWhich("rg");
  if (whichRg) {
    cachedRgBinaryPath = whichRg;
    return whichRg;
  }
  const resolved = resolveBinaryFromPathSync("rg");
  if (resolved) {
    cachedRgBinaryPath = resolved;
    return resolved;
  }
  return "rg";
}
async function isRipgrepAvailable() {
  if (cachedRgAvailable !== null)
    return cachedRgAvailable;
  if (pendingRgProbe)
    return pendingRgProbe;
  let probe = null;
  probe = (async () => {
    try {
      const rgBin = getRipgrepBinary();
      const res = await execBinaryAsync(rgBin, ["--version"], {
        cwd: os.tmpdir(),
        maxOutputBytes: 4096,
        timeoutMs: 2000
      });
      const available = !res.error && !res.timedOut && res.exitCode === 0;
      if (!res.timedOut && pendingRgProbe === probe) {
        cachedRgAvailable = available;
      }
      return available;
    } finally {
      if (pendingRgProbe === probe) {
        pendingRgProbe = null;
      }
    }
  })();
  pendingRgProbe = probe;
  return probe;
}

// src/utils/fs-utils.ts
import { promises as fs3 } from "node:fs";
import os2 from "node:os";
import path2 from "node:path";
var DEFAULT_IGNORE_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".cache",
  ".turbo",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  ".tox",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".gradle",
  ".idea",
  "vendor"
]);
function expandHome(inputPath) {
  if (inputPath === "~")
    return os2.homedir();
  if (inputPath.startsWith("~/") || inputPath.startsWith("~\\")) {
    return path2.join(os2.homedir(), inputPath.slice(2));
  }
  return inputPath;
}
function resolvePath(inputPath, baseDir) {
  const expanded = expandHome(inputPath.trim());
  const root = baseDir ? path2.resolve(expandHome(baseDir)) : process.cwd();
  return path2.resolve(root, expanded);
}
function toPosixPath(p) {
  return p.split(path2.sep).join("/");
}
function isLikelyBinary(buf) {
  const limit = Math.min(buf.length, 8192);
  for (let i = 0;i < limit; i++) {
    if (buf[i] === 0)
      return true;
  }
  return false;
}
function hasUtf8Bom(buf) {
  return buf.length >= 3 && buf[0] === 239 && buf[1] === 187 && buf[2] === 191;
}
function detectUtf16Bom(buf) {
  if (buf.length < 2)
    return null;
  if (buf[0] === 255 && buf[1] === 254) {
    if (buf.length >= 4 && buf[2] === 0 && buf[3] === 0) {
      return null;
    }
    return "UTF-16 LE";
  }
  if (buf[0] === 254 && buf[1] === 255) {
    return "UTF-16 BE";
  }
  return null;
}
async function readTextFile(filePath, maxBytes = 10 * 1024 * 1024) {
  const stat = await fs3.stat(filePath);
  if (!stat.isFile()) {
    throw new Error(`Not a regular file: ${filePath}`);
  }
  if (stat.size > maxBytes) {
    throw new Error(`File exceeds maximum size (${stat.size} bytes > ${maxBytes} bytes): ${filePath}`);
  }
  const buf = await readFileBufferFast(filePath);
  const utf16Bom = detectUtf16Bom(buf);
  if (utf16Bom) {
    throw new Error(`UTF-16 encoded file is not supported (convert to UTF-8 first): ${filePath} [${utf16Bom}]`);
  }
  if (isLikelyBinary(buf)) {
    throw new Error(`Binary file cannot be read as text: ${filePath}`);
  }
  const hasBom = hasUtf8Bom(buf);
  const rawContent = (hasBom ? buf.subarray(3) : buf).toString("utf8");
  let crlfCount = 0;
  let lfOnlyCount = 0;
  for (let i = 0;i < rawContent.length; i++) {
    if (rawContent[i] === `
`) {
      if (i > 0 && rawContent[i - 1] === "\r")
        crlfCount++;
      else
        lfOnlyCount++;
    }
  }
  const eol = crlfCount > lfOnlyCount ? `\r
` : `
`;
  const mixedEol = crlfCount > 0 && lfOnlyCount > 0;
  return {
    content: rawContent,
    eol,
    hasBom,
    mixedEol,
    mode: stat.mode & 4095,
    rawBuffer: buf,
    rawContent,
    size: stat.size
  };
}
function globToRegExp(pattern) {
  const normalized = pattern.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\*{3,}/g, "**").replace(/(?:\*\*\/)+/g, "**/");
  const re = `^${compileGlobBody(normalized)}$`;
  try {
    return new RegExp(re);
  } catch (err) {
    throw new Error(`Invalid glob pattern '${pattern}': ${err instanceof Error ? err.message : String(err)}`);
  }
}
function compileGlobBody(normalized) {
  let re = "";
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        if (normalized[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 3;
        } else {
          re += ".*";
          i += 2;
        }
      } else {
        re += "[^/]*";
        i += 1;
      }
    } else if (ch === "?") {
      re += "[^/]";
      i += 1;
    } else if (ch === "[") {
      const close = findClosingBracket(normalized, i);
      if (close === -1) {
        re += "\\[";
        i += 1;
      } else {
        let inner = normalized.slice(i + 1, close);
        const negated = inner.startsWith("!") || inner.startsWith("^");
        if (negated)
          inner = inner.slice(1);
        inner = inner.replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
        re += negated ? `(?!/)[${"^"}${inner}]` : `[${inner}]`;
        i = close + 1;
      }
    } else if (ch === "{") {
      const close = findMatchingBrace(normalized, i);
      if (close === -1) {
        re += "\\{";
        i += 1;
      } else {
        const parts = splitBraceAlternatives(normalized.slice(i + 1, close));
        const sub = parts.map((part) => compileGlobBody(part.replace(/\*{3,}/g, "**").replace(/(?:\*\*\/)+/g, "**/"))).join("|");
        re += `(?:${sub})`;
        i = close + 1;
      }
    } else if (".+^$()|\\".includes(ch)) {
      re += "\\" + ch;
      i += 1;
    } else {
      re += ch;
      i += 1;
    }
  }
  return re;
}
function findClosingBracket(str, openIdx) {
  let i = openIdx + 1;
  if (i < str.length && (str[i] === "!" || str[i] === "^"))
    i++;
  if (i < str.length && str[i] === "]")
    i++;
  for (;i < str.length; i++) {
    if (str[i] === "]")
      return i;
  }
  return -1;
}
function findMatchingBrace(str, openIdx) {
  let depth = 0;
  for (let i = openIdx;i < str.length; i++) {
    if (str[i] === "[") {
      const close = findClosingBracket(str, i);
      if (close !== -1) {
        i = close;
        continue;
      }
    }
    if (str[i] === "{")
      depth++;
    else if (str[i] === "}") {
      depth--;
      if (depth === 0)
        return i;
    }
  }
  return -1;
}
function splitBraceAlternatives(inner) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0;i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "[") {
      const close = findClosingBracket(inner, i);
      if (close !== -1) {
        i = close;
        continue;
      }
    }
    if (ch === "{")
      depth++;
    else if (ch === "}")
      depth--;
    else if (ch === "," && depth === 0) {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}
async function walkFiles(rootDir, options = {}) {
  const maxFiles = Math.max(0, Math.trunc(options.maxFiles ?? 5000));
  const maxDepth = options.maxDepth ?? 32;
  const includeHidden = options.includeHidden ?? false;
  const ignoreDirs = options.ignoreDirs ?? DEFAULT_IGNORE_DIRS;
  const fileFilter = options.fileFilter;
  const timeoutMs = options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? Math.max(1, Math.trunc(options.timeoutMs)) : null;
  const deadline = timeoutMs !== null ? Date.now() + timeoutMs : null;
  const maxDirs = options.maxDirs !== undefined && Number.isFinite(options.maxDirs) && options.maxDirs > 0 ? Math.max(1, Math.trunc(options.maxDirs)) : null;
  const files = [];
  let truncated = false;
  let filesTruncated = false;
  let timedOut = false;
  let dirsTruncated = false;
  let visitedDirs = 0;
  const MAX_CONCURRENT_READDIRS = 16;
  const DEFAULT_BATCH_SIZE = 8;
  let activeReaddirs = 0;
  const waitQueue = [];
  const drainWaiters = () => {
    while (waitQueue.length > 0) {
      waitQueue.shift()();
    }
  };
  const markTruncated = () => {
    if (truncated)
      return;
    truncated = true;
    drainWaiters();
  };
  const canStartRead = () => {
    if (truncated)
      return false;
    if (deadline !== null && Date.now() >= deadline) {
      timedOut = true;
      markTruncated();
      return false;
    }
    return true;
  };
  const stoppedStatus = () => {
    if (filesTruncated)
      return "stopped";
    if (timedOut)
      return "timed_out";
    if (dirsTruncated)
      return "dirs_limit";
    return "stopped";
  };
  const computeBatchSize = () => {
    if (maxDirs === null)
      return DEFAULT_BATCH_SIZE;
    const remaining = maxDirs - visitedDirs - waitQueue.length;
    return Math.min(DEFAULT_BATCH_SIZE, Math.max(1, Math.floor(remaining / DEFAULT_BATCH_SIZE)));
  };
  const timeoutTimer = timeoutMs !== null ? setTimeout(() => {
    if (!truncated) {
      timedOut = true;
      markTruncated();
    }
  }, timeoutMs) : null;
  timeoutTimer?.unref();
  const readDirBounded = async (dir) => {
    if (!canStartRead())
      return { status: stoppedStatus() };
    if (maxDirs !== null && visitedDirs >= maxDirs) {
      return { status: "dirs_limit" };
    }
    while (activeReaddirs >= MAX_CONCURRENT_READDIRS) {
      await new Promise((resolve) => waitQueue.push(resolve));
      if (!canStartRead())
        return { status: stoppedStatus() };
      if (maxDirs !== null && visitedDirs >= maxDirs) {
        return { status: "dirs_limit" };
      }
    }
    if (!canStartRead())
      return { status: stoppedStatus() };
    if (maxDirs !== null && visitedDirs >= maxDirs) {
      return { status: "dirs_limit" };
    }
    visitedDirs++;
    if (maxDirs !== null && visitedDirs >= maxDirs) {
      drainWaiters();
    }
    activeReaddirs++;
    try {
      const entries = await fs3.readdir(dir, { withFileTypes: true });
      return { entries, status: "scanned" };
    } catch {
      return { status: "error" };
    } finally {
      activeReaddirs--;
      if (truncated || maxDirs !== null && visitedDirs >= maxDirs) {
        drainWaiters();
      } else {
        const next = waitQueue.shift();
        if (next)
          next();
      }
    }
  };
  const scanDir = async (dir, relDir) => {
    const readRes = await readDirBounded(dir);
    if (readRes.status !== "scanned") {
      return { localFiles: [], status: readRes.status, subdirs: [] };
    }
    if (filesTruncated) {
      return { localFiles: [], status: "stopped", subdirs: [] };
    }
    const entries = readRes.entries;
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    const localFiles = [];
    const subdirs = [];
    for (const entry of entries) {
      const name = entry.name;
      if (!includeHidden && name.startsWith(".")) {
        if (!(entry.isDirectory() && name === ".agents")) {
          continue;
        }
      }
      const relPosix = relDir ? `${relDir}/${name}` : name;
      if (entry.isDirectory()) {
        if (ignoreDirs.has(name))
          continue;
        subdirs.push({ abs: path2.join(dir, name), rel: relPosix });
      } else if (entry.isFile()) {
        if (fileFilter && !fileFilter(relPosix))
          continue;
        localFiles.push(relPosix);
      }
    }
    return { localFiles, status: "scanned", subdirs };
  };
  async function visit(dir, relDir, depth, prefetched) {
    if (depth > maxDepth)
      return true;
    if (!prefetched) {
      if (!canStartRead())
        return false;
      if (maxDirs !== null && visitedDirs >= maxDirs) {
        dirsTruncated = true;
        markTruncated();
        return false;
      }
    }
    const res = await (prefetched ?? scanDir(dir, relDir));
    if (res.status === "dirs_limit") {
      dirsTruncated = true;
      markTruncated();
      return false;
    }
    if (res.status === "timed_out") {
      timedOut = true;
      markTruncated();
      return false;
    }
    if (res.status === "stopped") {
      return false;
    }
    if (res.status === "error") {
      return true;
    }
    for (const relPosix of res.localFiles) {
      if (files.length >= maxFiles) {
        filesTruncated = true;
        markTruncated();
        return false;
      }
      files.push(relPosix);
    }
    if (depth >= maxDepth || res.subdirs.length === 0)
      return true;
    for (let i = 0;i < res.subdirs.length; ) {
      if (!canStartRead())
        return false;
      if (maxDirs !== null && visitedDirs >= maxDirs) {
        dirsTruncated = true;
        markTruncated();
        return false;
      }
      const batchSize = computeBatchSize();
      const slice = res.subdirs.slice(i, i + batchSize);
      i += slice.length;
      const prefetches = slice.map((sub) => scanDir(sub.abs, sub.rel));
      let completedInSlice = 0;
      try {
        for (let j = 0;j < slice.length; j++) {
          if (filesTruncated)
            return false;
          const completed = await visit(slice[j].abs, slice[j].rel, depth + 1, prefetches[j]);
          if (!completed)
            return false;
          completedInSlice = j + 1;
        }
      } catch (err) {
        markTruncated();
        throw err;
      } finally {
        if (completedInSlice < prefetches.length) {
          await Promise.allSettled(prefetches);
        }
      }
    }
    return true;
  }
  try {
    await visit(rootDir, "", 0);
  } finally {
    if (timeoutTimer)
      clearTimeout(timeoutTimer);
  }
  return {
    files,
    truncated,
    ...timedOut ? { timedOut: true } : {},
    ...dirsTruncated ? { dirsTruncated: true } : {}
  };
}

// src/utils/output-filter.ts
var ANSI_REGEX = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/g;
function stripAnsi(text) {
  return text.replace(ANSI_REGEX, "");
}
var LINE_ERASE_CSI_RE = /\x1B\[(?:2K|0?K)/;
var LEADING_CLEAR_TO_EOL_RE = /^(?:\x1B\[0?K)+/;
function normalizeTerminalOutput(raw) {
  const rawLines = raw.replace(/\r\n/g, `
`).split(`
`);
  const normalizedLines = [];
  for (const rawLine of rawLines) {
    if (rawLine.length === 0) {
      normalizedLines.push("");
      continue;
    }
    const hadLineErase = LINE_ERASE_CSI_RE.test(rawLine);
    let working = rawLine;
    const lastFullErase = working.lastIndexOf("\x1B[2K");
    if (lastFullErase !== -1) {
      working = working.slice(lastFullErase + 4);
    }
    if (!working.includes("\r") && !hadLineErase) {
      normalizedLines.push(stripAnsi(working));
      continue;
    }
    let currentFrame = "";
    const crFrames = working.split("\r");
    for (let idx = 0;idx < crFrames.length; idx++) {
      let seg = crFrames[idx];
      if (idx > 0 && LEADING_CLEAR_TO_EOL_RE.test(seg)) {
        seg = seg.replace(LEADING_CLEAR_TO_EOL_RE, "");
        currentFrame = stripAnsi(seg);
        continue;
      }
      const cleanSeg = stripAnsi(seg);
      if (cleanSeg.length > 0) {
        currentFrame = cleanSeg;
      }
    }
    if (hadLineErase && currentFrame.length === 0) {
      continue;
    }
    normalizedLines.push(currentFrame);
  }
  return normalizedLines.join(`
`).trimEnd();
}
var DEFAULT_INLINE_MAX_BYTES = 8800;
function sliceUtf8Bytes(text, maxBytes) {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0)
    return "";
  const limit = Math.trunc(maxBytes);
  if (limit <= 0)
    return "";
  if (Buffer.byteLength(text, "utf8") <= limit)
    return text;
  let bytes = 0;
  let endIndex = 0;
  for (let i = 0;i < text.length; ) {
    const cp = text.codePointAt(i);
    const unitLen = cp > 65535 ? 2 : 1;
    const chBytes = cp <= 127 ? 1 : cp <= 2047 ? 2 : cp <= 65535 ? 3 : 4;
    if (bytes + chBytes > limit)
      break;
    bytes += chBytes;
    i += unitLen;
    endIndex = i;
  }
  return text.slice(0, endIndex);
}
function sliceUtf8BytesTail(text, maxBytes) {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0)
    return "";
  const limit = Math.trunc(maxBytes);
  if (limit <= 0)
    return "";
  if (Buffer.byteLength(text, "utf8") <= limit)
    return text;
  let bytes = 0;
  let startIndex = text.length;
  for (let i = text.length;i > 0; ) {
    let unitLen = 1;
    let cp;
    const code = text.charCodeAt(i - 1);
    if (i >= 2 && code >= 56320 && code <= 57343 && text.charCodeAt(i - 2) >= 55296 && text.charCodeAt(i - 2) <= 56319) {
      unitLen = 2;
      cp = text.codePointAt(i - 2);
    } else {
      cp = code;
    }
    const chBytes = cp <= 127 ? 1 : cp <= 2047 ? 2 : cp <= 65535 ? 3 : 4;
    if (bytes + chBytes > limit)
      break;
    bytes += chBytes;
    i -= unitLen;
    startIndex = i;
  }
  return text.slice(startIndex);
}
function truncateHeadTailWithByteNotice(text, maxBytes) {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0)
    return "";
  const limit = Math.trunc(maxBytes);
  if (limit <= 0)
    return "";
  const totalBytes = Buffer.byteLength(text, "utf8");
  if (totalBytes <= limit)
    return text;
  if (limit < 120) {
    return truncateWithByteNotice(text, limit);
  }
  const maxMarkerBytes = Buffer.byteLength(`
... [truncated: folded ${totalBytes} middle bytes; total ${totalBytes} bytes] ...
`, "utf8");
  const contentBytes = limit - maxMarkerBytes;
  if (contentBytes < 40) {
    return truncateWithByteNotice(text, limit);
  }
  const headBudget = Math.max(16, Math.floor(contentBytes * 0.38));
  const tailBudget = Math.max(24, contentBytes - headBudget);
  let head = sliceUtf8Bytes(text, headBudget);
  const lastNewline = head.lastIndexOf(`
`);
  if (lastNewline > 0 && Buffer.byteLength(head.slice(0, lastNewline), "utf8") > headBudget * 0.5) {
    head = head.slice(0, lastNewline);
  }
  let tail = sliceUtf8BytesTail(text, tailBudget);
  const firstNewline = tail.indexOf(`
`);
  if (firstNewline !== -1 && Buffer.byteLength(tail.slice(firstNewline + 1), "utf8") > tailBudget * 0.5) {
    tail = tail.slice(firstNewline + 1);
  }
  const headBytes = Buffer.byteLength(head, "utf8");
  const tailBytes = Buffer.byteLength(tail, "utf8");
  const omittedBytes = Math.max(1, totalBytes - headBytes - tailBytes);
  const marker = `
... [truncated: folded ${omittedBytes} middle bytes; total ${totalBytes} bytes] ...
`;
  const result = `${head}${marker}${tail}`;
  return Buffer.byteLength(result, "utf8") <= limit ? result : truncateWithByteNotice(result, limit);
}
function truncateWithByteNotice(text, maxBytes) {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0)
    return "";
  const limit = Math.trunc(maxBytes);
  if (limit <= 0)
    return "";
  const totalBytes = Buffer.byteLength(text, "utf8");
  if (totalBytes <= limit)
    return text;
  if (limit < 56) {
    if (limit <= 3)
      return sliceUtf8Bytes(text, limit);
    return `${sliceUtf8Bytes(text, limit - 3)}...`;
  }
  const maxNoticeBytes = Buffer.byteLength(`
... [truncated: showed ${totalBytes} of ${totalBytes} bytes]`, "utf8");
  const cutoffBytes = Math.max(0, limit - maxNoticeBytes);
  if (cutoffBytes < 8) {
    return `${sliceUtf8Bytes(text, limit - 3)}...`;
  }
  let slice = sliceUtf8Bytes(text, cutoffBytes);
  const lastNewline = slice.lastIndexOf(`
`);
  if (lastNewline > 0 && Buffer.byteLength(slice.slice(0, lastNewline), "utf8") > cutoffBytes * 0.6) {
    slice = slice.slice(0, lastNewline);
  }
  const shownBytes = Buffer.byteLength(slice, "utf8");
  const result = `${slice}
... [truncated: showed ${shownBytes} of ${totalBytes} bytes]`;
  return Buffer.byteLength(result, "utf8") <= limit ? result : sliceUtf8Bytes(result, limit);
}
function sliceSafeChars(text, maxChars) {
  if (!Number.isFinite(maxChars) || maxChars <= 0)
    return "";
  const limit = Math.trunc(maxChars);
  if (limit <= 0)
    return "";
  if (text.length <= limit)
    return text;
  let end = limit;
  const lastCode = text.charCodeAt(end - 1);
  if (lastCode >= 55296 && lastCode <= 56319) {
    end -= 1;
  }
  return text.slice(0, end);
}
function sliceSafeCharsTail(text, maxChars) {
  if (!Number.isFinite(maxChars) || maxChars <= 0)
    return "";
  const limit = Math.trunc(maxChars);
  if (limit <= 0)
    return "";
  if (text.length <= limit)
    return text;
  let start = text.length - limit;
  if (start < text.length) {
    const firstCode = text.charCodeAt(start);
    if (firstCode >= 56320 && firstCode <= 57343) {
      start += 1;
    }
  }
  return text.slice(start);
}
function truncateHeadTailWithNotice(text, maxChars) {
  if (!Number.isFinite(maxChars) || maxChars <= 0)
    return "";
  const limit = Math.trunc(maxChars);
  if (limit <= 0)
    return "";
  if (text.length <= limit)
    return text;
  if (limit < 120) {
    return truncateWithNotice(text, limit);
  }
  const maxMarkerLen = `
... [truncated: folded ${text.length} middle chars; total ${text.length} chars] ...
`.length;
  const contentBudget = limit - maxMarkerLen;
  if (contentBudget < 40) {
    return truncateWithNotice(text, limit);
  }
  const headBudget = Math.max(16, Math.floor(contentBudget * 0.38));
  const tailBudget = Math.max(24, contentBudget - headBudget);
  let head = sliceSafeChars(text, headBudget);
  const lastNewline = head.lastIndexOf(`
`);
  if (lastNewline > headBudget * 0.5) {
    head = head.slice(0, lastNewline);
  }
  let tail = sliceSafeCharsTail(text, tailBudget);
  const firstNewline = tail.indexOf(`
`);
  if (firstNewline !== -1 && tail.length - (firstNewline + 1) > tailBudget * 0.5) {
    tail = tail.slice(firstNewline + 1);
  }
  const omittedChars = Math.max(1, text.length - head.length - tail.length);
  const marker = `
... [truncated: folded ${omittedChars} middle chars; total ${text.length} chars] ...
`;
  const result = `${head}${marker}${tail}`;
  return result.length <= limit ? result : truncateWithNotice(result, limit);
}
function truncateWithNotice(text, maxChars) {
  if (!Number.isFinite(maxChars) || maxChars <= 0)
    return "";
  const limit = Math.trunc(maxChars);
  if (limit <= 0)
    return "";
  if (text.length <= limit)
    return text;
  if (limit < 48) {
    if (limit <= 3)
      return sliceSafeChars(text, limit);
    return `${sliceSafeChars(text, limit - 3)}...`;
  }
  const maxNoticeLen = `
... [truncated: showed ${text.length} of ${text.length} chars]`.length;
  const cutoff = Math.max(0, limit - maxNoticeLen);
  if (cutoff < 8) {
    return `${sliceSafeChars(text, limit - 3)}...`;
  }
  let slice = sliceSafeChars(text, cutoff);
  const lastNewline = slice.lastIndexOf(`
`);
  if (lastNewline > cutoff * 0.6) {
    slice = slice.slice(0, lastNewline);
  }
  const result = `${slice}
... [truncated: showed ${slice.length} of ${text.length} chars]`;
  return result.length <= limit ? result : sliceSafeChars(result, limit);
}
function computeWaterFillBudgets(sizes, totalBudget) {
  if (sizes.length === 0)
    return [];
  const budgets = new Array(sizes.length).fill(0);
  if (!Number.isFinite(totalBudget) || totalBudget <= 0)
    return budgets;
  let remainingBudget = Math.trunc(totalBudget);
  if (remainingBudget <= 0)
    return budgets;
  const order = sizes.map((raw, idx) => ({
    idx,
    size: Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 0
  })).sort((a, b) => a.size - b.size || a.idx - b.idx);
  for (let i = 0;i < order.length; i++) {
    const remainingCount = order.length - i;
    const share = Math.floor(remainingBudget / remainingCount);
    const item = order[i];
    if (item.size <= share) {
      budgets[item.idx] = item.size;
      remainingBudget -= item.size;
    } else {
      for (let j = i;j < order.length; j++) {
        const rem = order.length - j;
        const alloc = Math.floor(remainingBudget / rem);
        budgets[order[j].idx] = alloc;
        remainingBudget -= alloc;
      }
      break;
    }
  }
  return budgets;
}
function fitSectionsToBudget(sections, maxChars, separator = `

`, truncateMode = "head") {
  if (sections.length === 0 || !Number.isFinite(maxChars) || maxChars <= 0)
    return "";
  const truncateChar = truncateMode === "head-tail" ? truncateHeadTailWithNotice : truncateWithNotice;
  const joined = sections.join(separator);
  if (joined.length <= maxChars)
    return joined;
  const sepTotal = separator.length * (sections.length - 1);
  if (sepTotal >= maxChars) {
    return truncateChar(joined, maxChars);
  }
  const budgets = computeWaterFillBudgets(sections.map((s) => s.length), maxChars - sepTotal);
  const fitted = sections.map((sec, idx) => truncateChar(sec, budgets[idx] ?? 0)).join(separator);
  return fitted.length <= maxChars ? fitted : truncateChar(fitted, maxChars);
}
function fitSectionsToByteBudget(sections, maxChars, maxBytes, separator = `

`, truncateMode = "head") {
  const truncateBytes = truncateMode === "head-tail" ? truncateHeadTailWithByteNotice : truncateWithByteNotice;
  const charFitted = fitSectionsToBudget(sections, maxChars, separator, truncateMode);
  if (maxBytes === undefined) {
    return charFitted;
  }
  if (!Number.isFinite(maxBytes) || maxBytes <= 0)
    return "";
  if (Buffer.byteLength(charFitted, "utf8") <= maxBytes) {
    return charFitted;
  }
  const sepBytes = Buffer.byteLength(separator, "utf8") * (sections.length - 1);
  if (sepBytes >= maxBytes) {
    return truncateBytes(charFitted, maxBytes);
  }
  const byteBudgets = computeWaterFillBudgets(sections.map((s) => Buffer.byteLength(s, "utf8")), maxBytes - sepBytes);
  const byteFittedSections = sections.map((sec, idx) => truncateBytes(sec, byteBudgets[idx] ?? 0));
  let fitted = byteFittedSections.join(separator);
  if (fitted.length > maxChars) {
    fitted = fitSectionsToBudget(byteFittedSections, maxChars, separator, truncateMode);
  }
  return Buffer.byteLength(fitted, "utf8") <= maxBytes ? fitted : truncateBytes(fitted, maxBytes);
}
var ZERO_INDEXED_ENTITY_RE = /\b(?:worker|task|step|job|shard|rank|stage|attempt|node|process|test|check|thread|agent|container|pod|case|suite|phase|index|slot|cpu|gpu|core|port|channel|client|server|host|peer)(?:\s+#?|-)\s*$/i;
var BENIGN_ZERO_COUNT_LEADING_RE = /\b(?:0|no)\s+(?:errors?|warnings?|fail(?:ed|ures?|ing)?)(?:\(s\))?(?=$|[\s,;.)\]|])/gi;
var BENIGN_ZERO_COUNT_TRAILING_RE = /\b(?:errors|error\(s\)|warnings|warning\(s\)|failures|failure\(s\)|failed|failing)\s*(?:(?::|=)\s*0(?=$|\s*(?:$|[,;)\]|]|\.(?!\d)|(?:\b(?:skipped|warnings?|errors?|failures?|total|ignored|pending)\b)))|\(\s*0\s*\))/gi;
function stripBenignZeroCounts(line) {
  const afterLeading = line.replace(BENIGN_ZERO_COUNT_LEADING_RE, (match, offset, full) => {
    const prefix = full.slice(Math.max(0, offset - 24), offset);
    return ZERO_INDEXED_ENTITY_RE.test(prefix) ? match : " ";
  });
  return afterLeading.replace(BENIGN_ZERO_COUNT_TRAILING_RE, " ");
}
var ERROR_LINE_PATTERN = /(?:\berr!|\b(?:errors?|fail(?:ed|ing|ure|ures)?|exception|traceback|panic|fatal|assertion|syntaxerror|typeerror|referenceerror|zoderror|validationerror|ts\d{4}|e\d{4}|cannot find|not found|unexpected|undefined)\b|^\s*(?:not ok\b|[✖✕✘✗×]\s+\S|●\s+(?!Console\s*$|\((?:SSG|Static|Dynamic|ISR)\)(?:\s|$))\S)|caused by:|application failed to start|compilation error|<<<\s*(?:failure|error)|找不到符号|符号:|位置:)/i;
var ROOT_CAUSE_HEADER_PATTERN = /(?:^\s*(?:description|action):|caused by:|application failed to start|⎯\s*failed tests|compilation error)/i;
var FOLD_DANGER_TOKEN_PATTERN = /(?:\berr!|\b(?:errors?|fail(?:ed|ing|ure|ures)?|warns?|warnings?|exceptions?|tracebacks?|panics?|fatals?|assertions?|syntaxerror|typeerror|referenceerror|zoderror|validationerror|ts\d{4}|e\d{4}|cannot find|not found|unexpected|undefined|compilation error|killed|sigkill|sigsegv|sigabrt|oom|out of memory|timed out|timeout|refused|denied|permission|unhandled|mismatched|mismatch)\b|\bexit\s+(?:status|code)\s+[1-9]\d*\b|caused by:|application failed to start|<<<\s*(?:failure|error)|[✖✕✘✗×]\s+|找不到符号|符号:|位置:|错误|失败|异常|警告)/i;
function isErrorLine(line) {
  return ERROR_LINE_PATTERN.test(stripBenignZeroCounts(line));
}
function hasFoldDangerToken(line) {
  const cleaned = stripBenignZeroCounts(line);
  return ERROR_LINE_PATTERN.test(cleaned) || FOLD_DANGER_TOKEN_PATTERN.test(cleaned);
}
var JSON_INFO_LOG_PATTERNS = [
  /^\s*\{"level":(?:10|20|30)\b/,
  /^\s*\{[^}]*"level"\s*:\s*"(?:trace|debug|info)"/i
];
var ALWAYS_NOISE_LINE_PATTERNS = [
  /^\[ERROR\]\s*(?:To see the full stack trace|Re-run Maven using the -X|For more information about the errors|\[Help \d+\]|->\s*\[Help \d+\])/i,
  /^\(node:\d+\)\s*ExperimentalWarning:/,
  /^\(Use `node --trace-warnings/
];
function isFailureNoiseLine(line) {
  if (ALWAYS_NOISE_LINE_PATTERNS.some((re) => re.test(line)))
    return true;
  if (JSON_INFO_LOG_PATTERNS.some((re) => re.test(line))) {
    return !/"statusCode"\s*:\s*5\d\d|\b(?:error|exception|failed|fatal)\b/i.test(stripBenignZeroCounts(line));
  }
  return false;
}
var SUMMARY_LINE_PATTERN = /\b(passed|tests?|specs?|suites?|ok|warnings?|errors?|built in|compiled|done in|finished)\b/i;
var MONOREPO_PREFIX_PATTERN = /^(?:@[\w.-]+\/)?[\w./-]+(?::[A-Za-z][\w.-]*|\s+[A-Za-z][\w.-]*):\s+/;
var GREEN_BUILD_OR_PASS_PATTERNS = [
  /^(?:vite|rollup|esbuild|webpack|rspack|parcel|tsup|rolldown)\s+v?\d[\w.-]*\b/i,
  /^transforming(?:\.\.\.|\s*\(\d+\).*|\s+\d+\s+modules?)?$/i,
  /^(?:[✓✔]\s*)?\d+\s+modules?\s+transformed\.?$/i,
  /^(?:rendering chunks|computing (?:gzip|brotli) size|building (?:for |SSR )?production|bundling|minifying|emitting assets)(?:\.{0,3})$/i,
  /^(?:\.\.?\/)?(?:dist|build|out|\.next|\.output|public|assets|lib)\/\S+\s+\d+(?:\.\d+)?\s*(?:B|kB|KB|MB|GB|KiB|MiB|bytes)\b/i,
  /^\S+\.(?:m?js|cjs|css|html|svg|png|woff2?|json|map|wasm)\s+\d+(?:\.\d+)?\s*(?:B|kB|KB|MB|GB|KiB|MiB)(?:\s+[│|]\s*(?:gzip|brotli|map):|\s*$)/i,
  /^(?:[✓✔⚡]\s*)?built\b.*(?:\bin\s{1,4}\d+(?:\.\d+)?\s{0,4}(?:ms|s|m)\b|\(\s{0,4}\d+(?:\.\d+)?\s{0,4}(?:B|KB|kB|MB|GB|KiB|MiB)\s{0,4}\))/i,
  /^(?:[✓✔⚡]\s*)?(?:done in\s+\d+(?:\.\d+)?\s*(?:ms|s|m)\.?|build (?:succeeded|completed|finished)\b|compiled successfully\b|bundle created\b)/i,
  /^(?:asset|chunk|orphan modules|runtime modules|cacheable modules)\s+\S.*\b(?:bytes|KiB|MiB|kB|KB|MB|modules?)\b/i,
  /^>\s+(?:@[\w.-]+\/)?[\w.-]+@[\w.+-]+(?:\s|$)/,
  /^>\s+(?:vite|tsc|esbuild|rollup|webpack|rspack|tsup|unbuild|next|nuxt|astro|svelte-kit|vitest|jest|mocha|pnpm|npm|yarn|turbo|nx|node|tsx)\b/,
  /^(?:@[\w.-]+\/)?[\w./-]+\s+[A-Za-z][\w.-]*\$\s+\S/,
  /^Scope:\s+\d+\s+of\s+\d+\s+workspace projects\b/i,
  /^Tasks:\s+\d+\s+successful\b/i,
  /^Cached:\s+\d+\s+cached\b/i,
  /^cache hit,\s+replaying logs\b/i,
  /^Time:\s+\d+(?:\.\d+)?\s*(?:ms|s|m)\b/i,
  /^(?:yarn run v\d|•\s+Packages in scope:|•\s+Running\s+\S+\s+in\s+\d+\s+packages)/i,
  /^[✓✔]\s+\S/,
  /^PASS\s+\S/,
  /^(?:---\s+PASS:\s*|===\s+(?:RUN|PAUSE|CONT)\s+)\S/,
  /^ok\t\S/,
  /^ok\s+\S+\s+(?:\d+(?:\.\d+)?s|\(cached\))/i,
  /^ok\s+\d+\s+-\s+\S/,
  /^test\s+\S+\s+\.\.\.\s+ok\b/,
  /^running\s+\d+\s+tests?$/i,
  /^(?:Test Files|Tests|Suites|Snapshots|Start at|Duration|test result:\s{0,4}ok\.)\s.*(?:\bpassed\b|\btotal\b|\b\d+(?:\.\d+)?(?:ms|s)\b|\bok\.)/i,
  /^(?:Compiling|Checking|Downloading|Downloaded|Updating|Fresh|Locking|Packaging|Documenting|Finished)\s+\S/,
  /^go:\s+downloading\s+\S/,
  /^>\s+Task\s+:[\w:.-]+\s+(?:UP-TO-DATE|FROM-CACHE|NO-SOURCE|SKIPPED)\s*$/,
  /^\[INFO\]\s*(?:---\s+\S|Building\s+\S|Compiling\s+\S|Changes detected|Nothing to compile|Copying\s+\d+|Using\s+'[^']+'\s+encoding|Downloading\b|Downloaded\b|Installing\s+\S|Packaging\s+\S|Tests run:\s*\d+,\s*Failures:\s*0,\s*Errors:\s*0\b|Results:|Running\s+\S|Reactor Summary|BUILD SUCCESS|Total time:|Finished at:|-+\s*$|$)/i
];
var UNAMBIGUOUS_TEST_PASS_PATTERNS = [
  /^[✓✔]\s+(?!built\b|done\b|\d+\s+modules?\s+transformed\b)\S/,
  /^---\s+PASS:\s+\S/,
  /^ok\s+\d+\s+-\s+\S/,
  /^ok\t\S/,
  /^test\s+\S+\s+\.\.\.\s+ok\s*$/,
  /^PASS\s+\S+\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kt|cs|php|vue|svelte)\b/
];
function isUnambiguousTestPassLine(trimmed) {
  if (!trimmed || /[✖✕✘✗×]/.test(trimmed))
    return false;
  return UNAMBIGUOUS_TEST_PASS_PATTERNS.some((re) => re.test(trimmed));
}
var MIN_FOLD_RUN_LINES = 4;
var PROTECTED_TAIL_LINES = 15;
function isGreenBuildOrPassLine(line) {
  const trimmed = line.trim();
  if (!trimmed)
    return false;
  if (isUnambiguousTestPassLine(trimmed))
    return true;
  const prefixMatch = MONOREPO_PREFIX_PATTERN.exec(trimmed);
  const inner = prefixMatch ? trimmed.slice(prefixMatch[0].length).trim() : "";
  if (inner && isUnambiguousTestPassLine(inner))
    return true;
  if (hasFoldDangerToken(trimmed))
    return false;
  if (GREEN_BUILD_OR_PASS_PATTERNS.some((re) => re.test(trimmed))) {
    return true;
  }
  if (prefixMatch) {
    if (!inner)
      return false;
    if (inner === "Done")
      return true;
    return GREEN_BUILD_OR_PASS_PATTERNS.some((re) => re.test(inner));
  }
  return false;
}
function formatLastCollapsedPreview(line) {
  const trimmed = line.trim();
  if (trimmed.length <= 120)
    return trimmed;
  return `${sliceSafeChars(trimmed, 117)}...`;
}
function foldGreenBuildPhaseLines(lines) {
  const foldableEnd = Math.max(0, lines.length - PROTECTED_TAIL_LINES);
  if (foldableEnd < MIN_FOLD_RUN_LINES) {
    return { collapsedLines: 0, lines };
  }
  const out = [];
  let collapsedLines = 0;
  let i = 0;
  while (i < foldableEnd) {
    if (!isGreenBuildOrPassLine(lines[i])) {
      out.push(lines[i]);
      i++;
      continue;
    }
    const start = i;
    let lastGreen = i;
    let greenCount = 1;
    i++;
    while (i < foldableEnd) {
      const cur = lines[i];
      if (isGreenBuildOrPassLine(cur)) {
        lastGreen = i;
        greenCount++;
        i++;
      } else if (cur.trim() === "") {
        i++;
      } else {
        break;
      }
    }
    if (greenCount >= MIN_FOLD_RUN_LINES) {
      const runLen = lastGreen - start + 1;
      const placeholder = `... (collapsed ${runLen} build/pass lines; last: ${formatLastCollapsedPreview(lines[lastGreen])})`;
      let originalRunChars = runLen - 1;
      for (let j = start;j <= lastGreen; j++) {
        originalRunChars += lines[j].length;
      }
      if (placeholder.length < originalRunChars) {
        out.push(placeholder);
        collapsedLines += runLen;
      } else {
        for (let j = start;j <= lastGreen; j++) {
          out.push(lines[j]);
        }
      }
      i = lastGreen + 1;
    } else {
      for (let j = start;j <= lastGreen; j++) {
        out.push(lines[j]);
      }
      i = lastGreen + 1;
    }
  }
  for (let j = foldableEnd;j < lines.length; j++) {
    out.push(lines[j]);
  }
  return { collapsedLines, lines: out };
}
function formatOmittedLinesMarker(omitted, markTruncated) {
  return markTruncated ? `... [truncated: ${omitted} lines omitted] ...` : `... (${omitted} lines omitted) ...`;
}
function renderSelectedIndices(lines, indices, leadingOmission, markTruncated = false) {
  if (indices.length === 0)
    return "";
  const out = [];
  if (leadingOmission && indices[0] > 0) {
    out.push(formatOmittedLinesMarker(indices[0], markTruncated));
  }
  let prev = -1;
  for (const idx of indices) {
    if (prev !== -1 && idx > prev + 1) {
      out.push(formatOmittedLinesMarker(idx - prev - 1, markTruncated));
    }
    out.push(lines[idx]);
    prev = idx;
  }
  return out.join(`
`);
}
function packTailIndices(lines, candidates, budget, leadingOmission, markTruncated = false) {
  if (candidates.length === 0 || budget <= 0) {
    return { indices: [], text: "" };
  }
  const chosenRev = [];
  let usedChars = 0;
  for (let k = candidates.length - 1;k >= 0; k--) {
    const idx = candidates[k];
    const lineLen = lines[idx].length;
    let add = lineLen;
    if (chosenRev.length > 0) {
      const nextIdx = chosenRev[chosenRev.length - 1];
      if (nextIdx > idx + 1) {
        const gapMarkerLen = formatOmittedLinesMarker(nextIdx - idx - 1, markTruncated).length;
        add = lineLen + 1 + gapMarkerLen + 1;
      } else {
        add = lineLen + 1;
      }
    }
    const headerLen = leadingOmission && idx > 0 ? formatOmittedLinesMarker(idx, markTruncated).length + 1 : 0;
    if (usedChars + add + headerLen <= budget) {
      chosenRev.push(idx);
      usedChars += add;
    } else {
      break;
    }
  }
  const indices = chosenRev.reverse();
  return {
    indices,
    text: renderSelectedIndices(lines, indices, leadingOmission, markTruncated)
  };
}
function compactSingleOversizedErrorLine(line, lineIdx, limit) {
  const rawPrefix = lineIdx > 0 ? `${formatOmittedLinesMarker(lineIdx, true)}
` : "";
  const prefix = limit - rawPrefix.length >= 40 ? rawPrefix : "";
  const avail = limit - prefix.length;
  if (line.length <= avail) {
    return `${prefix}${line}`;
  }
  const maxFoldedMarker = ` ... [truncated: folded ${line.length} chars] ... `;
  if (avail >= maxFoldedMarker.length + 24) {
    const contentAvail = avail - maxFoldedMarker.length;
    const headChars = Math.max(8, Math.floor(contentAvail * 0.28));
    const tailChars = Math.max(16, contentAvail - headChars);
    const head = sliceSafeChars(line, headChars);
    const tail = sliceSafeCharsTail(line, tailChars);
    const omitted = Math.max(1, line.length - head.length - tail.length);
    const marker = ` ... [truncated: folded ${omitted} chars] ... `;
    return `${prefix}${head}${marker}${tail}`;
  }
  const joiner = " ... ";
  if (avail <= joiner.length + 2) {
    return `${prefix}${sliceSafeCharsTail(line, avail)}`;
  }
  const contentAvail = avail - joiner.length;
  const headChars = Math.max(1, Math.floor(contentAvail * 0.28));
  const tailChars = Math.max(1, contentAvail - headChars);
  return `${prefix}${sliceSafeChars(line, headChars)}${joiner}${sliceSafeCharsTail(line, tailChars)}`;
}
function compactLongFailureLines(lines, maxChars) {
  if (!Number.isFinite(maxChars) || maxChars <= 0)
    return "";
  const limit = Math.trunc(maxChars);
  if (limit <= 0)
    return "";
  const fullText = lines.join(`
`);
  if (fullText.length <= limit)
    return fullText;
  if (limit < 80) {
    if (limit <= 3)
      return sliceSafeCharsTail(fullText, limit);
    return `...${sliceSafeCharsTail(fullText, limit - 3)}`;
  }
  let firstErrorLineIdx = -1;
  const keepIndices = new Set;
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const monoMatch = MONOREPO_PREFIX_PATTERN.exec(trimmed);
    const monoInner = monoMatch ? trimmed.slice(monoMatch[0].length).trim() : "";
    if (isUnambiguousTestPassLine(trimmed) || monoInner.length > 0 && isUnambiguousTestPassLine(monoInner)) {
      continue;
    }
    if (ROOT_CAUSE_HEADER_PATTERN.test(line)) {
      if (firstErrorLineIdx === -1)
        firstErrorLineIdx = i;
      const from = Math.max(0, i - 1);
      const to = Math.min(lines.length - 1, i + 8);
      for (let j = from;j <= to; j++)
        keepIndices.add(j);
    } else if (isErrorLine(line) || monoInner.length > 0 && !/\s/.test(monoMatch[0].trimEnd()) && isErrorLine(monoInner)) {
      if (firstErrorLineIdx === -1)
        firstErrorLineIdx = i;
      const from = Math.max(0, i - 1);
      const to = Math.min(lines.length - 1, i + 3);
      for (let j = from;j <= to; j++)
        keepIndices.add(j);
    }
  }
  const tailStart = Math.max(0, lines.length - PROTECTED_TAIL_LINES);
  for (let i = tailStart;i < lines.length; i++) {
    keepIndices.add(i);
  }
  if (firstErrorLineIdx === -1) {
    const allIndices = Array.from({ length: lines.length }, (_, idx) => idx);
    const tailPacked = packTailIndices(lines, allIndices, limit, true, true);
    if (tailPacked.text)
      return tailPacked.text;
    return compactSingleOversizedErrorLine(lines[lines.length - 1], lines.length - 1, limit);
  }
  const candidateIndices = [...keepIndices].sort((a, b) => a - b);
  const fullCandidatesText = renderSelectedIndices(lines, candidateIndices, true, true);
  if (fullCandidatesText.length <= limit) {
    return fullCandidatesText;
  }
  const tailOnly = packTailIndices(lines, candidateIndices, limit, true, true);
  if (tailOnly.indices.length > 0 && tailOnly.indices[0] <= firstErrorLineIdx) {
    return tailOnly.text;
  }
  if (firstErrorLineIdx === candidateIndices[candidateIndices.length - 1]) {
    return compactSingleOversizedErrorLine(lines[firstErrorLineIdx], firstErrorLineIdx, limit);
  }
  const maxSepLen = `
${formatOmittedLinesMarker(lines.length, true)}
`.length;
  const usableForSplit = Math.max(0, limit - maxSepLen);
  const headBudget = Math.floor(usableForSplit * 0.28);
  const firstPosInCandidates = candidateIndices.indexOf(firstErrorLineIdx);
  const headIndices = [];
  if (headBudget >= 24 && firstPosInCandidates !== -1) {
    const prevIdx = firstErrorLineIdx - 1;
    const leadIfPrev = prevIdx > 0 ? formatOmittedLinesMarker(prevIdx, true).length + 1 : 0;
    const prevLine = prevIdx >= 0 ? lines[prevIdx] : "";
    const firstLine = lines[firstErrorLineIdx];
    if (prevIdx >= 0 && prevLine.length <= Math.floor(headBudget * 0.35) && leadIfPrev + prevLine.length + 1 + firstLine.length <= headBudget) {
      headIndices.push(prevIdx);
    }
    for (let pos = firstPosInCandidates;pos < candidateIndices.length; pos++) {
      const idx = candidateIndices[pos];
      if (headIndices.length > 0 && idx > headIndices[headIndices.length - 1] + 1) {
        break;
      }
      const trial = [...headIndices, idx];
      const rendered = renderSelectedIndices(lines, trial, true, true);
      if (rendered.length <= headBudget) {
        headIndices.push(idx);
      } else {
        break;
      }
    }
  }
  if (headIndices.length === 0) {
    const remainingCandidates = candidateIndices.filter((idx) => idx > firstErrorLineIdx);
    const minHeadReserve = Math.max(40, headBudget);
    const maxTailBudget = Math.max(0, limit - minHeadReserve - maxSepLen);
    const tailPacked = packTailIndices(lines, remainingCandidates, maxTailBudget, false, true);
    if (tailPacked.indices.length > 0) {
      const omitted = tailPacked.indices[0] - firstErrorLineIdx - 1;
      const sep = omitted > 0 ? `
${formatOmittedLinesMarker(omitted, true)}
` : `
`;
      const availForFirst = limit - tailPacked.text.length - sep.length;
      if (availForFirst >= 24) {
        const firstRendered = compactSingleOversizedErrorLine(lines[firstErrorLineIdx], firstErrorLineIdx, availForFirst);
        const combinedResult = `${firstRendered}${sep}${tailPacked.text}`;
        return combinedResult.length <= limit ? combinedResult : sliceSafeChars(combinedResult, limit);
      }
    }
    if (remainingCandidates.length > 0) {
      const lastIdx = remainingCandidates[remainingCandidates.length - 1];
      const omitted = lastIdx - firstErrorLineIdx - 1;
      const sep = omitted > 0 ? `
${formatOmittedLinesMarker(omitted, true)}
` : `
... [truncated: folded middle] ...
`;
      const avail = limit - sep.length;
      if (avail >= 24) {
        const headShare = Math.max(10, Math.floor(avail * 0.28));
        const tailShare = Math.max(14, avail - headShare);
        const headPart = `${sliceSafeChars(lines[firstErrorLineIdx], Math.max(1, headShare - 3))}...`;
        const tailPart = `...${sliceSafeCharsTail(lines[lastIdx], Math.max(1, tailShare - 3))}`;
        const combinedResult = `${headPart}${sep}${tailPart}`;
        return combinedResult.length <= limit ? combinedResult : sliceSafeChars(combinedResult, limit);
      }
    }
    if (tailOnly.text)
      return tailOnly.text;
    return compactSingleOversizedErrorLine(lines[firstErrorLineIdx], firstErrorLineIdx, limit);
  }
  const headText = renderSelectedIndices(lines, headIndices, true, true);
  const headLastIdx = headIndices[headIndices.length - 1];
  const remainingCandidates = candidateIndices.filter((idx) => idx > headLastIdx);
  const tailBudget = Math.max(0, limit - headText.length - maxSepLen);
  const tailPacked = packTailIndices(lines, remainingCandidates, tailBudget, false, true);
  if (tailPacked.indices.length > 0) {
    const omitted = tailPacked.indices[0] - headLastIdx - 1;
    const sep = omitted > 0 ? `
${formatOmittedLinesMarker(omitted, true)}
` : `
`;
    const combinedResult = `${headText}${sep}${tailPacked.text}`;
    return combinedResult.length <= limit ? combinedResult : sliceSafeChars(combinedResult, limit);
  }
  if (remainingCandidates.length > 0 && tailBudget > 6) {
    const lastIdx = remainingCandidates[remainingCandidates.length - 1];
    const omitted = lastIdx - headLastIdx - 1;
    const sep = omitted > 0 ? `
${formatOmittedLinesMarker(omitted, true)}
` : `
`;
    const availTail = limit - headText.length - sep.length;
    if (availTail > 3) {
      const tailSlice = `...${sliceSafeCharsTail(lines[lastIdx], availTail - 3)}`;
      const combinedResult = `${headText}${sep}${tailSlice}`;
      return combinedResult.length <= limit ? combinedResult : sliceSafeChars(combinedResult, limit);
    }
  }
  return headText.length <= limit ? headText : sliceSafeChars(headText, limit);
}
function describeFatalExitCode(exitCode) {
  switch (exitCode) {
    case 137:
      return "exit 137 / SIGKILL - possible OOM";
    case 139:
      return "exit 139 / SIGSEGV - segmentation fault";
    case 134:
      return "exit 134 / SIGABRT - process aborted";
    case 3221225477:
    case -1073741819:
      return "exit 0xC0000005 / STATUS_ACCESS_VIOLATION";
    case 3221225725:
    case -1073741571:
      return "exit 0xC00000FD / STATUS_STACK_OVERFLOW";
    case 3221226505:
    case -1073740791:
      return "exit 0xC0000409 / STATUS_STACK_BUFFER_OVERRUN";
    default:
      return null;
  }
}
function formatExitFailureLabel(exitCode, signal) {
  if (signal) {
    switch (signal) {
      case "SIGKILL":
        return "SIGKILL - possible OOM";
      case "SIGSEGV":
        return "SIGSEGV - segmentation fault";
      case "SIGABRT":
        return "SIGABRT - process aborted";
      case "SIGTERM":
        return "SIGTERM";
      default:
        return String(signal);
    }
  }
  const fatalExit = describeFatalExitCode(exitCode);
  if (fatalExit)
    return fatalExit;
  return `exit ${exitCode ?? "err"}`;
}
function prepareCompactCommandOutput(params) {
  const out = normalizeTerminalOutput(params.stdout);
  const err = normalizeTerminalOutput(params.stderr);
  const combined = [out, err].filter(Boolean).join(`
`);
  const rawChars = combined.length;
  const rawLines = combined ? combined.split(`
`).length : 0;
  if (params.error) {
    return {
      bodyText: `spawn error: ${params.error}`,
      collapsedLines: 0,
      kind: "error",
      rawChars,
      rawLines
    };
  }
  if (params.timedOut) {
    const tail = getTailLines(combined, 20);
    return {
      bodyText: tail ? `TIMED OUT
${tail}` : "TIMED OUT (no output)",
      collapsedLines: 0,
      kind: "timeout",
      rawChars,
      rawLines
    };
  }
  if (params.exitCode === 0) {
    if (!combined) {
      return {
        bodyText: "OK",
        collapsedLines: 0,
        kind: "pass-empty",
        rawChars: 0,
        rawLines: 0
      };
    }
    const lines = combined.split(`
`).map((l) => l.trim()).filter(Boolean);
    const summaryLines = lines.filter((l) => SUMMARY_LINE_PATTERN.test(l));
    const picked = summaryLines.length > 0 ? summaryLines.slice(-2) : lines.length <= 2 ? lines : [lines[lines.length - 1]];
    return {
      bodyText: picked.join(" | "),
      collapsedLines: 0,
      kind: "pass-summary",
      rawChars,
      rawLines
    };
  }
  if (!combined) {
    const fatalExitLabel = params.signal ? null : describeFatalExitCode(params.exitCode);
    const bodyText = params.signal ? `Terminated by ${formatExitFailureLabel(params.exitCode, params.signal)}` : fatalExitLabel ? `Terminated (${fatalExitLabel})` : `Exited with code ${params.exitCode ?? "unknown"}`;
    return {
      bodyText,
      collapsedLines: 0,
      kind: "fail-empty",
      rawChars: 0,
      rawLines: 0
    };
  }
  const splitLines = combined.split(`
`);
  const filteredLines = splitLines.filter((line) => !isFailureNoiseLine(line));
  const cleanedLines = filteredLines.length > 0 ? filteredLines : splitLines;
  const { lines: foldedLines, collapsedLines } = foldGreenBuildPhaseLines(cleanedLines);
  return {
    bodyText: foldedLines.join(`
`),
    collapsedLines,
    foldedLines,
    kind: "fail-lines",
    rawChars,
    rawLines
  };
}
function renderPreparedCompactCommandOutput(prepared, maxChars) {
  if (prepared.kind === "error" || prepared.kind === "fail-empty") {
    const text = truncateWithNotice(prepared.bodyText, maxChars);
    return {
      collapsedLines: 0,
      rawChars: prepared.rawChars,
      rawLines: prepared.rawLines,
      text,
      truncated: text !== prepared.bodyText
    };
  }
  if (prepared.kind === "timeout") {
    const text = truncateHeadTailWithNotice(prepared.bodyText, maxChars);
    return {
      collapsedLines: 0,
      rawChars: prepared.rawChars,
      rawLines: prepared.rawLines,
      text,
      truncated: text !== prepared.bodyText || prepared.rawLines > 20
    };
  }
  if (prepared.kind === "pass-empty") {
    const text = truncateWithNotice(prepared.bodyText, maxChars);
    return {
      collapsedLines: 0,
      rawChars: 0,
      rawLines: 0,
      text,
      truncated: text !== prepared.bodyText
    };
  }
  if (prepared.kind === "pass-summary") {
    const cap = Math.min(maxChars, 320);
    const text = truncateWithNotice(prepared.bodyText, cap);
    return {
      collapsedLines: 0,
      rawChars: prepared.rawChars,
      rawLines: prepared.rawLines,
      text,
      truncated: text !== prepared.bodyText
    };
  }
  if (prepared.bodyText.length <= maxChars) {
    return {
      collapsedLines: prepared.collapsedLines,
      rawChars: prepared.rawChars,
      rawLines: prepared.rawLines,
      text: prepared.bodyText,
      truncated: false
    };
  }
  const text = compactLongFailureLines(prepared.foldedLines ?? [], maxChars);
  return {
    collapsedLines: prepared.collapsedLines,
    rawChars: prepared.rawChars,
    rawLines: prepared.rawLines,
    text,
    truncated: true
  };
}
function formatCompactCommandOutputWithMeta(params) {
  return renderPreparedCompactCommandOutput(prepareCompactCommandOutput(params), params.maxChars);
}
function getTailLines(text, count) {
  if (!text)
    return "";
  const lines = text.split(`
`);
  return lines.slice(-count).join(`
`);
}

// src/utils/spill.ts
import crypto from "node:crypto";
import fs4 from "node:fs";
import os3 from "node:os";
import path3 from "node:path";

// src/utils/env.ts
function getEnvCaseInsensitive(env, name, platform = process.platform) {
  if (platform !== "win32")
    return env[name];
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === lower)
      return v;
  }
  return;
}
function getFastEnv(env, suffix, platform = process.platform) {
  const primary = getEnvCaseInsensitive(env, `BATCH_FAST_${suffix}`, platform);
  if (primary !== undefined && primary.trim() !== "")
    return primary;
  const fallback = getEnvCaseInsensitive(env, `AGY_FAST_${suffix}`, platform);
  if (fallback !== undefined && fallback.trim() !== "")
    return fallback;
  return primary ?? fallback;
}

// src/utils/spill.ts
var SPILL_MAX_FILE_BYTES = 2 * 1024 * 1024;
var SPILL_MAX_FILES = 20;
var SPILL_TTL_MS = 24 * 60 * 60 * 1000;
var SPILL_DEFAULT_MIN_BODY_CHARS = 400;
var SPILL_DEFAULT_MIN_BODY_BYTES = 400;
var SPILL_HARD_MIN_CONTENT_BYTES = 120;
var SPILL_MAX_FOOTER_SHARE = 0.35;
var SPILL_FILENAME_RE = /^spill-\d+-[a-z0-9_-]+-[0-9a-f]+\.txt$/;
var DISABLED_VALUES = new Set(["0", "off", "false", "no"]);
function getEnvValue(env, key, platform = process.platform) {
  const direct = env[key];
  if (direct !== undefined)
    return direct;
  if (platform === "win32") {
    const lower = key.toLowerCase();
    for (const [k, v] of Object.entries(env)) {
      if (k.toLowerCase() === lower)
        return v;
    }
  }
  return;
}
function isSpillEnabled(env = process.env, platform = process.platform) {
  const raw = getFastEnv(env, "SPILL", platform)?.trim().toLowerCase();
  if (!raw)
    return true;
  return !DISABLED_VALUES.has(raw);
}
function getPrivateHomeDir(env = process.env, platform = process.platform) {
  if (platform === "win32") {
    const userProfile = getEnvValue(env, "USERPROFILE", platform)?.trim();
    if (userProfile)
      return userProfile;
    const drive = getEnvValue(env, "HOMEDRIVE", platform);
    const homePath = getEnvValue(env, "HOMEPATH", platform);
    const driveHome = drive && homePath ? `${drive}${homePath}`.trim() : "";
    if (driveHome)
      return driveHome;
    const home = getEnvValue(env, "HOME", platform)?.trim();
    if (home)
      return home;
  } else {
    const home = env.HOME?.trim() || env.USERPROFILE?.trim();
    if (home)
      return home;
  }
  try {
    const fallback = os3.homedir()?.trim();
    return fallback || null;
  } catch {
    return null;
  }
}
function hasUnsafeControlChars(p) {
  return p.includes(`
`) || p.includes("\r") || p.includes("\x00");
}
function resolveSpillPaths(env = process.env, platform = process.platform) {
  const customCache = getFastEnv(env, "CACHE_DIR", platform)?.trim();
  if (customCache) {
    if (hasUnsafeControlChars(customCache))
      return null;
    const cacheDir = path3.resolve(customCache);
    const spillDir = path3.join(cacheDir, "spills");
    return { cacheDir, spillDir, strictDirs: [cacheDir, spillDir] };
  }
  const geminiHome = getEnvValue(env, "GEMINI_HOME", platform)?.trim();
  if (geminiHome) {
    if (hasUnsafeControlChars(geminiHome))
      return null;
    const base = path3.resolve(geminiHome);
    const cacheParent = path3.join(base, "cache");
    const cacheDir = path3.join(cacheParent, "agy-fast");
    const spillDir = path3.join(cacheDir, "spills");
    return {
      cacheDir,
      spillDir,
      strictDirs: [base, cacheParent, cacheDir, spillDir]
    };
  }
  const home = getPrivateHomeDir(env, platform);
  if (!home || hasUnsafeControlChars(home))
    return null;
  const base = path3.join(path3.resolve(home), ".gemini");
  const cacheParent = path3.join(base, "cache");
  const cacheDir = path3.join(cacheParent, "agy-fast");
  const spillDir = path3.join(cacheDir, "spills");
  return { cacheDir, spillDir, strictDirs: [cacheParent, cacheDir, spillDir] };
}
function formatSpillByteSize(bytes) {
  const safe = Number.isFinite(bytes) && bytes > 0 ? Math.trunc(bytes) : 0;
  if (safe < 1024)
    return `${safe} B`;
  if (safe < 1024 * 1024)
    return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}
function formatSpillFooter(filePath, byteLength) {
  return `
... [Full output saved: ${filePath} (${formatSpillByteSize(byteLength)}); inspect with read_file(StartLine, EndLine) or batch_search]`;
}
function capSpillContent(rawContent, maxBytes = SPILL_MAX_FILE_BYTES) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.trunc(maxBytes) : SPILL_MAX_FILE_BYTES;
  const originalBytes = Buffer.byteLength(rawContent, "utf8");
  if (originalBytes <= limit) {
    return {
      bytes: originalBytes,
      capped: false,
      originalBytes,
      payload: rawContent
    };
  }
  const capNote = `
... [spill capped at 2 MiB; original ${originalBytes} bytes]
`;
  const noteBytes = Buffer.byteLength(capNote, "utf8");
  if (limit <= noteBytes) {
    const sliced = sliceUtf8Bytes(rawContent, limit);
    return {
      bytes: Buffer.byteLength(sliced, "utf8"),
      capped: true,
      originalBytes,
      payload: sliced
    };
  }
  const sliced = sliceUtf8Bytes(rawContent, limit - noteBytes);
  const payload = `${sliced}${capNote}`;
  return {
    bytes: Buffer.byteLength(payload, "utf8"),
    capped: true,
    originalBytes,
    payload
  };
}
function isOwnedByCurrentUser(st, platform) {
  if (platform === "win32")
    return true;
  if (typeof process.getuid !== "function")
    return true;
  return st.uid === process.getuid();
}
function verifyRealDir(dirPath, platform, checkOwner) {
  try {
    const st = fs4.lstatSync(dirPath);
    if (st.isSymbolicLink() || !st.isDirectory())
      return false;
    if (checkOwner && !isOwnedByCurrentUser(st, platform))
      return false;
    return true;
  } catch {
    return false;
  }
}
function ensureSafeSpillDir(paths, platform) {
  const { cacheDir, spillDir, strictDirs } = paths;
  const strictSet = new Set(strictDirs);
  for (const dir of strictDirs) {
    try {
      const st = fs4.lstatSync(dir);
      if (st.isSymbolicLink() || !st.isDirectory())
        return null;
      if (!isOwnedByCurrentUser(st, platform))
        return null;
    } catch (err) {
      const code = err?.code;
      if (code !== "ENOENT")
        return null;
    }
  }
  const missing = [];
  let cur = spillDir;
  while (true) {
    try {
      const st = fs4.lstatSync(cur);
      if (strictSet.has(cur)) {
        if (st.isSymbolicLink() || !st.isDirectory() || !isOwnedByCurrentUser(st, platform)) {
          return null;
        }
      } else {
        const resolvedStat = fs4.statSync(cur);
        if (!resolvedStat.isDirectory())
          return null;
      }
      break;
    } catch (err) {
      const code = err?.code;
      if (code !== "ENOENT")
        return null;
      missing.push(cur);
      const parent = path3.dirname(cur);
      if (parent === cur)
        return null;
      cur = parent;
    }
  }
  for (let i = missing.length - 1;i >= 0; i--) {
    const dir = missing[i];
    try {
      fs4.mkdirSync(dir, { mode: 448 });
    } catch (err) {
      const code = err?.code;
      if (code !== "EEXIST")
        return null;
    }
    if (!verifyRealDir(dir, platform, true))
      return null;
    if (platform !== "win32") {
      try {
        fs4.chmodSync(dir, 448);
      } catch {
        return null;
      }
    }
  }
  for (const dir of strictDirs) {
    if (!verifyRealDir(dir, platform, true))
      return null;
  }
  if (platform !== "win32") {
    try {
      fs4.chmodSync(spillDir, 448);
    } catch {
      return null;
    }
  }
  try {
    const realCache = fs4.realpathSync(cacheDir);
    const realSpill = fs4.realpathSync(spillDir);
    if (path3.dirname(realSpill) !== realCache || path3.basename(realSpill) !== "spills") {
      return null;
    }
    if (!verifyRealDir(realSpill, platform, true))
      return null;
    return realSpill;
  } catch {
    return null;
  }
}
function rotateSpillFiles(spillDir, keepFileName, nowMs = Date.now(), maxFiles = SPILL_MAX_FILES, ttlMs = SPILL_TTL_MS) {
  try {
    const names = fs4.readdirSync(spillDir);
    const cutoffMs = nowMs - ttlMs;
    const survivors = [];
    for (const name of names) {
      if (!SPILL_FILENAME_RE.test(name))
        continue;
      const fullPath = path3.join(spillDir, name);
      let st;
      try {
        st = fs4.lstatSync(fullPath);
      } catch {
        continue;
      }
      if (st.isSymbolicLink() || !st.isFile())
        continue;
      if (name !== keepFileName && st.mtimeMs < cutoffMs) {
        try {
          fs4.unlinkSync(fullPath);
        } catch {}
        continue;
      }
      survivors.push({ fullPath, mtimeMs: st.mtimeMs, name });
    }
    const limit = Math.max(1, Math.trunc(maxFiles));
    if (survivors.length <= limit)
      return;
    survivors.sort((a, b) => {
      if (a.name === keepFileName && b.name !== keepFileName)
        return -1;
      if (b.name === keepFileName && a.name !== keepFileName)
        return 1;
      if (b.mtimeMs !== a.mtimeMs)
        return b.mtimeMs - a.mtimeMs;
      return b.name > a.name ? 1 : b.name < a.name ? -1 : 0;
    });
    for (let i = limit;i < survivors.length; i++) {
      const target = survivors[i];
      if (target.name === keepFileName)
        continue;
      try {
        fs4.unlinkSync(target.fullPath);
      } catch {}
    }
  } catch {}
}
function buildSpillFileName(tool, timestampMs, randomHex) {
  const safeTs = Math.max(0, Math.trunc(timestampMs));
  return `spill-${safeTs}-${tool}-${randomHex}.txt`;
}
function writeExclusiveSpillFile(realSpillDir, tool, timestampMs, initialRandomHex, payload, platform) {
  for (let attempt = 0;attempt < 3; attempt++) {
    const randHex = attempt === 0 ? initialRandomHex : crypto.randomBytes(6).toString("hex");
    const fileName = buildSpillFileName(tool, timestampMs, randHex);
    const realTarget = path3.join(realSpillDir, fileName);
    let fd;
    try {
      fd = fs4.openSync(realTarget, "wx", 384);
      fs4.writeFileSync(fd, payload, "utf8");
      if (platform !== "win32") {
        fs4.fchmodSync(fd, 384);
      }
      fs4.closeSync(fd);
      fd = undefined;
      return fileName;
    } catch (err) {
      const code = err?.code;
      if (fd !== undefined) {
        try {
          fs4.closeSync(fd);
        } catch {}
        fd = undefined;
        try {
          fs4.unlinkSync(realTarget);
        } catch {}
      }
      if (code === "EEXIST")
        continue;
      return null;
    } finally {
      if (fd !== undefined) {
        try {
          fs4.closeSync(fd);
        } catch {}
      }
    }
  }
  return null;
}
function reserveSpill(options) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  if (!isSpillEnabled(env, platform))
    return null;
  const paths = resolveSpillPaths(env, platform);
  if (!paths)
    return null;
  const capped = capSpillContent(options.rawContent, SPILL_MAX_FILE_BYTES);
  const nowMs = options.nowMs !== undefined && Number.isFinite(options.nowMs) ? Math.max(0, Math.trunc(options.nowMs)) : Date.now();
  const initialRandomHex = crypto.randomBytes(6).toString("hex");
  const candidateName = buildSpillFileName(options.tool, nowMs, initialRandomHex);
  const candidatePath = path3.join(paths.spillDir, candidateName);
  const candidateFooter = formatSpillFooter(candidatePath, capped.bytes);
  const footerChars = candidateFooter.length;
  const footerBytes = Buffer.byteLength(candidateFooter, "utf8");
  const minBodyChars = Math.max(SPILL_HARD_MIN_CONTENT_BYTES, options.minBodyChars ?? SPILL_DEFAULT_MIN_BODY_CHARS);
  const minBodyBytes = Math.max(SPILL_HARD_MIN_CONTENT_BYTES, options.minBodyBytes ?? SPILL_DEFAULT_MIN_BODY_BYTES);
  const maxFooterShare = options.maxFooterShare ?? SPILL_MAX_FOOTER_SHARE;
  if (options.availableBodyChars - footerChars < minBodyChars || options.availableBodyBytes - footerBytes < minBodyBytes || footerChars > Math.floor(options.totalMaxChars * maxFooterShare) || footerBytes > Math.floor(options.totalMaxBytes * maxFooterShare)) {
    return null;
  }
  let committed = false;
  return {
    commit() {
      if (committed)
        return null;
      committed = true;
      try {
        const realSpillDir = ensureSafeSpillDir(paths, platform);
        if (!realSpillDir)
          return null;
        const writtenName = writeExclusiveSpillFile(realSpillDir, options.tool, nowMs, initialRandomHex, capped.payload, platform);
        if (!writtenName)
          return null;
        rotateSpillFiles(realSpillDir, writtenName, nowMs);
        return formatSpillFooter(path3.join(paths.spillDir, writtenName), capped.bytes);
      } catch {
        return null;
      }
    },
    footerBytes,
    footerChars
  };
}

// src/tools/apply-edits.ts
var EXPERIMENTAL_TRUTHY_RE = /^(?:1|true|yes|on)$/i;
function isExperimentalBatchTuningEnabled(env = process.env) {
  const raw = env.EXPERIMENTAL_BATCH_TUNING?.trim();
  return raw ? EXPERIMENTAL_TRUTHY_RE.test(raw) : false;
}
function computeLineStarts(text) {
  const starts = [0];
  for (let i = 0;i < text.length; i++) {
    if (text[i] === `
`) {
      starts.push(i + 1);
    }
  }
  return starts;
}
function offsetToLine(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(1, hi + 1);
}
function formatMatchLineRange(lineStarts, offset, length, prefix = "L") {
  const startLine = offsetToLine(lineStarts, offset);
  const endOffset = length > 0 ? offset + length - 1 : offset;
  const endLine = offsetToLine(lineStarts, endOffset);
  return startLine === endLine ? `${prefix}${startLine}` : `${prefix}${startLine}-${prefix}${endLine}`;
}
function getLineWindowOffsets(text, lineStarts, startLine, endLine) {
  if (startLine !== undefined && (typeof startLine !== "number" || !Number.isFinite(startLine) || startLine < 1)) {
    throw new Error(`Invalid startLine: ${String(startLine)} (must be integer >= 1)`);
  }
  if (endLine !== undefined && (typeof endLine !== "number" || !Number.isFinite(endLine) || endLine < 1)) {
    throw new Error(`Invalid endLine: ${String(endLine)} (must be integer >= 1)`);
  }
  const totalLines = lineStarts.length;
  const sLine = startLine !== undefined ? Math.trunc(startLine) : 1;
  const requestedEnd = endLine !== undefined ? Math.trunc(endLine) : undefined;
  if (requestedEnd !== undefined && requestedEnd < sLine) {
    throw new Error(`Invalid line range: startLine (${sLine}) > endLine (${requestedEnd}). Correct the line bounds for this path.`);
  }
  if (startLine !== undefined && sLine > totalLines) {
    return { windowEnd: text.length, windowStart: text.length };
  }
  const eLine = Math.min(totalLines, requestedEnd ?? totalLines);
  const windowStart = lineStarts[sLine - 1] ?? text.length;
  const windowEnd = eLine < totalLines ? lineStarts[eLine] : text.length;
  return { windowEnd, windowStart };
}
var MAX_NEARBY_LINES = 26;
var MAX_DRIFT_RECOVERY_LINES = 50;
function formatNearbyLines(text, startLine, endLine) {
  if (startLine === undefined && endLine === undefined)
    return "";
  const lines = text.split(`
`);
  if (lines.at(-1) === "")
    lines.pop();
  const from = Math.max(1, (startLine ?? endLine ?? 1) - 2);
  const rawTo = Math.min(lines.length, (endLine ?? startLine ?? 1) + 2);
  if (from > rawTo)
    return "";
  const truncated = rawTo - from + 1 > MAX_NEARBY_LINES;
  const to = truncated ? from + MAX_NEARBY_LINES - 1 : rawTo;
  const snippet = [];
  for (let ln = from;ln <= to; ln++) {
    const lineText = lines[ln - 1] ?? "";
    snippet.push(`    ${ln}: ${lineText.length > 160 ? `${sliceSafeChars(lineText, 157)}...` : lineText}`);
  }
  const extra = truncated ? `
    ... (${rawTo - to} more lines in range omitted)` : "";
  return `
  Nearby lines (${from}-${to}):
${snippet.join(`
`)}${extra}`;
}
function extractLineTokens(trimmedLine) {
  const tokens = trimmedLine.match(/[A-Za-z0-9_$]{3,}|[\u4e00-\u9fff]{2,}/g);
  if (tokens && tokens.length > 0)
    return tokens;
  return trimmedLine.split(/\s+/).map((s) => s.trim()).filter((s) => s.length >= 2);
}
function findClosestRegionSnippet(normalizedContent, normTarget, rangeStartLine, rangeEndLine) {
  const fileLines = normalizedContent.split(`
`);
  if (fileLines.length === 0)
    return "";
  const targetLines = normTarget.split(`
`).map((l) => l.trim()).filter((l) => l.length > 0);
  if (targetLines.length === 0)
    return "";
  let firstAnchorIdx = 0;
  for (let idx = 0;idx < targetLines.length; idx++) {
    if (targetLines[idx].length >= 6) {
      firstAnchorIdx = idx;
      break;
    }
  }
  let longestAnchorIdx = 0;
  for (let idx = 1;idx < targetLines.length; idx++) {
    if (targetLines[idx].length > targetLines[longestAnchorIdx].length) {
      longestAnchorIdx = idx;
    }
  }
  const lastAnchorIdx = targetLines.length - 1;
  const anchorIndices = new Set([firstAnchorIdx, longestAnchorIdx]);
  if (targetLines[lastAnchorIdx].length >= 8) {
    anchorIndices.add(lastAnchorIdx);
  }
  const anchors = [...anchorIndices].map((idx) => ({
    idx,
    text: targetLines[idx],
    tokens: new Set(extractLineTokens(targetLines[idx]))
  }));
  const targetTokenSets = targetLines.map((tl) => new Set(extractLineTokens(tl)));
  const trimmedFileLines = fileLines.map((l) => l.trim());
  const scanStart = Math.max(0, (rangeStartLine ?? 1) - 1);
  const scanEnd = Math.min(trimmedFileLines.length - 1, (rangeEndLine ?? trimmedFileLines.length) - 1);
  if (scanStart > scanEnd)
    return "";
  const evaluatedStarts = new Set;
  let bestStart = -1;
  let bestScore = 0;
  const scoreIndices = [];
  const windowLen = Math.min(targetLines.length, 10);
  for (let k = 0;k < windowLen; k++) {
    scoreIndices.push(k);
  }
  for (const idx of anchorIndices) {
    if (idx >= windowLen) {
      scoreIndices.push(idx);
    }
  }
  const scoreCandidateStart = (candStart) => {
    let total = 0;
    for (const k of scoreIndices) {
      const fIdx = candStart + k;
      if (fIdx > scanEnd || fIdx >= trimmedFileLines.length)
        continue;
      const fLine = trimmedFileLines[fIdx];
      const tLine = targetLines[k];
      if (!fLine || !tLine)
        continue;
      const tTokens = targetTokenSets[k];
      const isHighEntropy = tLine.length >= 12 && tTokens.size >= 2;
      if (fLine === tLine) {
        total += isHighEntropy ? 8 + Math.min(6, tLine.length / 14) : 4;
      } else if (tLine.length >= 8 && (fLine.includes(tLine) || tLine.includes(fLine))) {
        total += isHighEntropy ? 6 : 3.5;
      } else if (tTokens.size > 0) {
        const lineTokens = extractLineTokens(fLine);
        let hits = 0;
        for (const tok of lineTokens) {
          if (tTokens.has(tok))
            hits += 1;
        }
        if (hits >= 2 || hits >= 1 && tTokens.size <= 2 && hits === tTokens.size) {
          total += (isHighEntropy ? 4.5 : 3) * (hits / tTokens.size);
        }
      }
    }
    return total;
  };
  for (let i = scanStart;i <= scanEnd; i++) {
    const line = trimmedFileLines[i];
    if (!line)
      continue;
    for (const anchor of anchors) {
      let matchedAnchor = false;
      if (line === anchor.text || anchor.text.length >= 8 && (line.includes(anchor.text) || anchor.text.includes(line))) {
        matchedAnchor = true;
      } else if (anchor.tokens.size > 0) {
        const lineTokens = extractLineTokens(line);
        let hits = 0;
        for (const tok of lineTokens) {
          if (anchor.tokens.has(tok))
            hits += 1;
        }
        if (hits >= 2 || hits >= 1 && anchor.tokens.size <= 2 && hits === anchor.tokens.size) {
          matchedAnchor = true;
        }
      }
      if (!matchedAnchor)
        continue;
      const candStart = Math.max(scanStart, Math.min(scanEnd, i - anchor.idx));
      if (evaluatedStarts.has(candStart))
        continue;
      evaluatedStarts.add(candStart);
      const score = scoreCandidateStart(candStart);
      if (score > bestScore) {
        bestScore = score;
        bestStart = candStart;
      }
    }
  }
  if (bestStart < 0 || bestScore < 2.5)
    return "";
  const span = Math.min(Math.max(targetLines.length, 4), 8);
  const from = Math.max(1, bestStart + 1 - 2);
  const to = Math.min(fileLines.length, Math.min(from + 13, bestStart + 1 + span + 2));
  const snippet = [];
  for (let ln = from;ln <= to; ln++) {
    const lineText = fileLines[ln - 1] ?? "";
    snippet.push(`    ${ln}: ${lineText.length > 160 ? `${sliceSafeChars(lineText, 157)}...` : lineText}`);
  }
  return `
  Closest match near line ${bestStart + 1} (lines ${from}-${to}):
${snippet.join(`
`)}`;
}
function planHunksForContent(normalizedContent, hunks, displayPath) {
  const lineStarts = computeLineStarts(normalizedContent);
  if (normalizedContent.length > 0 && lineStarts.at(-1) === normalizedContent.length) {
    lineStarts.pop();
  }
  const spans = [];
  const shiftedHunks = [];
  const errors = [];
  for (let idx = 0;idx < hunks.length; idx++) {
    const hunk = hunks[idx];
    if (!isPlainObject(hunk)) {
      errors.push(`${displayPath} hunk #${idx + 1}: must be an object with 'target' and 'replacement'`);
      continue;
    }
    const hasAnchorStart = typeof hunk.anchorStart === "string" && hunk.anchorStart.length > 0;
    const hasAnchorEnd = typeof hunk.anchorEnd === "string" && hunk.anchorEnd.length > 0;
    const isGuardedRange = (typeof hunk.target !== "string" || hunk.target.length === 0) && typeof hunk.startLine === "number" && typeof hunk.endLine === "number" && (hasAnchorStart || hasAnchorEnd);
    if (!isGuardedRange && (typeof hunk.target !== "string" || hunk.target.length === 0)) {
      errors.push(`${displayPath} hunk #${idx + 1}: 'target' must be a non-empty string`);
      continue;
    }
    if (typeof hunk.replacement !== "string") {
      errors.push(`${displayPath} hunk #${idx + 1}: 'replacement' must be a string`);
      continue;
    }
    if (isGuardedRange) {
      const totalLines = lineStarts.length;
      const sLine = Math.trunc(hunk.startLine);
      const eLine = Math.trunc(hunk.endLine);
      if (!Number.isInteger(hunk.startLine) || !Number.isInteger(hunk.endLine) || sLine < 1 || eLine < sLine || eLine > totalLines) {
        errors.push(`${displayPath} hunk #${idx + 1}: guarded range [${hunk.startLine}, ${hunk.endLine}] out of bounds (file has ${totalLines} lines)`);
        continue;
      }
      const getLineText = (lineNum) => {
        const start = lineStarts[lineNum - 1];
        const nextStart = lineNum < totalLines ? lineStarts[lineNum] : normalizedContent.length;
        let end = nextStart;
        if (end > start && normalizedContent[end - 1] === `
`)
          end--;
        return normalizedContent.slice(start, end);
      };
      const firstLineText = getLineText(sLine);
      const lastLineText = getLineText(eLine);
      if (hasAnchorStart && !firstLineText.includes(hunk.anchorStart)) {
        errors.push(`${displayPath} hunk #${idx + 1}: anchorStart ${JSON.stringify(hunk.anchorStart)} did not match L${sLine} (${JSON.stringify(firstLineText)})`);
        continue;
      }
      if (hasAnchorEnd && !lastLineText.includes(hunk.anchorEnd)) {
        errors.push(`${displayPath} hunk #${idx + 1}: anchorEnd ${JSON.stringify(hunk.anchorEnd)} did not match L${eLine} (${JSON.stringify(lastLineText)})`);
        continue;
      }
      const spanStart = lineStarts[sLine - 1];
      const nextAfterEnd = eLine < totalLines ? lineStarts[eLine] : normalizedContent.length;
      const spanEnd = nextAfterEnd > spanStart && normalizedContent[nextAfterEnd - 1] === `
` ? nextAfterEnd - 1 : nextAfterEnd;
      spans.push({
        end: spanEnd,
        hunkIndex: idx,
        replacement: hunk.replacement.replace(/\r\n/g, `
`),
        start: spanStart
      });
      continue;
    }
    const normTarget = hunk.target.replace(/\r\n/g, `
`);
    const normReplacement = hunk.replacement.replace(/\r\n/g, `
`);
    let windowStart = 0;
    let windowEnd = normalizedContent.length;
    try {
      const win = getLineWindowOffsets(normalizedContent, lineStarts, hunk.startLine, hunk.endLine);
      windowStart = win.windowStart;
      windowEnd = win.windowEnd;
    } catch (err) {
      errors.push(`${displayPath} hunk #${idx + 1}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    const foundOffsets = [];
    let pos = windowStart;
    while (pos <= windowEnd - normTarget.length) {
      const found = normalizedContent.indexOf(normTarget, pos);
      if (found === -1 || found + normTarget.length > windowEnd)
        break;
      foundOffsets.push(found);
      pos = found + Math.max(1, normTarget.length);
    }
    if (foundOffsets.length === 0) {
      const hasRange = hunk.startLine !== undefined || hunk.endLine !== undefined;
      const rangeNote = hasRange ? ` within lines ${hunk.startLine ?? 1}-${hunk.endLine ?? lineStarts.length}` : "";
      let hint = " Re-read the file and copy the exact current target, including whitespace, or correct 'path'.";
      if (hasRange) {
        const globalOffsets = [];
        let gPos = 0;
        while (gPos <= normalizedContent.length - normTarget.length && globalOffsets.length < 5) {
          const found = normalizedContent.indexOf(normTarget, gPos);
          if (found === -1)
            break;
          globalOffsets.push(found);
          gPos = found + Math.max(1, normTarget.length);
        }
        if (globalOffsets.length > 0) {
          if (!hunk.replaceAll && globalOffsets.length === 1) {
            const uniqueOffset = globalOffsets[0];
            const matchStartLine = offsetToLine(lineStarts, uniqueOffset);
            const matchEndOffset = normTarget.length > 0 ? uniqueOffset + normTarget.length - 1 : uniqueOffset;
            const matchEndLine = offsetToLine(lineStarts, matchEndOffset);
            const reqStart = hunk.startLine !== undefined ? Math.trunc(hunk.startLine) : 1;
            const reqEnd = hunk.endLine !== undefined ? Math.trunc(hunk.endLine) : Math.max(reqStart, lineStarts.length);
            const driftLines = matchEndLine < reqStart ? reqStart - matchEndLine : matchStartLine > reqEnd ? matchStartLine - reqEnd : 0;
            if (driftLines <= MAX_DRIFT_RECOVERY_LINES) {
              const fromLabel = hunk.endLine === undefined && reqStart > lineStarts.length ? `${reqStart}+` : reqStart === reqEnd ? `${reqStart}` : `${reqStart}-${reqEnd}`;
              const toLabel = formatMatchLineRange(lineStarts, uniqueOffset, normTarget.length);
              shiftedHunks.push(`L${fromLabel}->${toLabel}`);
              spans.push({
                end: uniqueOffset + normTarget.length,
                hunkIndex: idx,
                replacement: normReplacement,
                start: uniqueOffset
              });
              continue;
            }
          }
          const hitLines = globalOffsets.map((o) => formatMatchLineRange(lineStarts, o, normTarget.length)).join(", ");
          let action = "choose bounds covering the intended matches.";
          if (globalOffsets.length === 1 && !hunk.replaceAll) {
            const start = globalOffsets[0];
            const firstLine = offsetToLine(lineStarts, start);
            const lastLine = offsetToLine(lineStarts, start + normTarget.length - 1);
            action = `use startLine: ${firstLine}, endLine: ${lastLine} or omit both bounds.`;
          } else if (!hunk.replaceAll) {
            action = "narrow the bounds to one match or include more surrounding text.";
          }
          hint = ` Exact match found outside range at ${hitLines} — check 'path', then ${action}`;
        } else {
          const outOfBoundsStart = hunk.startLine !== undefined && Math.trunc(hunk.startLine) > lineStarts.length;
          if (outOfBoundsStart) {
            const totalLines = lineStarts.length;
            const unit = totalLines === 1 ? "line" : "lines";
            errors.push(`${displayPath} hunk #${idx + 1}: startLine ${Math.trunc(hunk.startLine)} exceeds file length (${totalLines} ${unit}). Check 'path' and refresh the line bounds.`);
            continue;
          }
          const effStart = hunk.startLine ?? 1;
          const effEnd = hunk.endLine ?? lineStarts.length;
          if (effEnd - effStart + 1 > MAX_NEARBY_LINES - 4) {
            hint += findClosestRegionSnippet(normalizedContent, normTarget, effStart, effEnd) || findClosestRegionSnippet(normalizedContent, normTarget) || formatNearbyLines(normalizedContent, effStart, effEnd);
          } else {
            hint += formatNearbyLines(normalizedContent, hunk.startLine, hunk.endLine);
          }
        }
      } else {
        hint += findClosestRegionSnippet(normalizedContent, normTarget);
      }
      errors.push(`${displayPath} hunk #${idx + 1}: target text not found${rangeNote}.${hint}`);
      continue;
    }
    if (foundOffsets.length > 1 && !hunk.replaceAll) {
      const lines = foundOffsets.slice(0, 10).map((o) => formatMatchLineRange(lineStarts, o, normTarget.length, "")).join(", ");
      errors.push(`${displayPath} hunk #${idx + 1}: target matched ${foundOffsets.length} times (lines: ${lines}). Narrow the line bounds or include more surrounding text. Set replaceAll: true only if every match in scope should change.`);
      continue;
    }
    for (const start of foundOffsets) {
      spans.push({
        end: start + normTarget.length,
        hunkIndex: idx,
        replacement: normReplacement,
        start
      });
    }
  }
  if (errors.length > 0) {
    return {
      appliedMatches: 0,
      errors,
      newNormalized: normalizedContent,
      shiftedHunks: [],
      spans: []
    };
  }
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1;i < spans.length; i++) {
    const prev = spans[i - 1];
    const curr = spans[i];
    if (curr.start < prev.end) {
      const line = offsetToLine(lineStarts, curr.start);
      errors.push(`${displayPath}: hunk #${prev.hunkIndex + 1} and hunk #${curr.hunkIndex + 1} overlap near line ${line}. Combine them into one hunk using the current file text as the target.`);
    }
  }
  if (errors.length > 0) {
    return {
      appliedMatches: 0,
      errors,
      newNormalized: normalizedContent,
      shiftedHunks: [],
      spans: []
    };
  }
  const pieces = [];
  let cursor = 0;
  for (const span of spans) {
    pieces.push(normalizedContent.slice(cursor, span.start));
    pieces.push(span.replacement);
    cursor = span.end;
  }
  pieces.push(normalizedContent.slice(cursor));
  return {
    appliedMatches: spans.length,
    errors: [],
    newNormalized: pieces.join(""),
    shiftedHunks,
    spans
  };
}
function buildNormToRawOffsetMap(rawContent, normLength) {
  const map = new Int32Array(normLength + 1);
  let normIdx = 0;
  for (let rawIdx = 0;rawIdx < rawContent.length; rawIdx++) {
    if (rawContent[rawIdx] === "\r" && rawContent[rawIdx + 1] === `
`) {
      map[normIdx++] = rawIdx;
      rawIdx++;
    } else {
      map[normIdx++] = rawIdx;
    }
  }
  map[normIdx] = rawContent.length;
  return map;
}
function detectLocalSpanEol(rawContent, rawStart, rawEnd, fallbackEol) {
  let crlfCount = 0;
  let lfOnlyCount = 0;
  for (let i = rawStart;i < rawEnd; i++) {
    if (rawContent[i] === `
`) {
      if (i > rawStart && rawContent[i - 1] === "\r")
        crlfCount++;
      else
        lfOnlyCount++;
    }
  }
  if (crlfCount > lfOnlyCount)
    return `\r
`;
  if (lfOnlyCount > crlfCount)
    return `
`;
  for (let i = rawEnd;i < rawContent.length; i++) {
    if (rawContent[i] === `
`) {
      return i > 0 && rawContent[i - 1] === "\r" ? `\r
` : `
`;
    }
  }
  for (let i = rawStart - 1;i >= 0; i--) {
    if (rawContent[i] === `
`) {
      return i > 0 && rawContent[i - 1] === "\r" ? `\r
` : `
`;
    }
  }
  return fallbackEol;
}
function applySpansPreservingMixedEol(rawContent, normLength, spans, fallbackEol) {
  const normToRaw = buildNormToRawOffsetMap(rawContent, normLength);
  const pieces = [];
  let rawCursor = 0;
  for (const span of spans) {
    const rawStart = normToRaw[span.start];
    const rawEnd = normToRaw[span.end];
    pieces.push(rawContent.slice(rawCursor, rawStart));
    const localEol = detectLocalSpanEol(rawContent, rawStart, rawEnd, fallbackEol);
    pieces.push(localEol === `\r
` ? span.replacement.replace(/\n/g, `\r
`) : span.replacement);
    rawCursor = rawEnd;
  }
  pieces.push(rawContent.slice(rawCursor));
  return pieces.join("");
}
function countLines(text) {
  if (!text)
    return 0;
  const end = text.endsWith(`
`) ? text.length - 1 : text.length;
  if (end === 0)
    return 1;
  let count = 1;
  for (let i = 0;i < end; i++) {
    if (text[i] === `
`)
      count++;
  }
  return count;
}
var OVERWRITE_HEADER_PEEK_BYTES = 8192;
async function readFileHeaderBytes(filePath, maxBytes = OVERWRITE_HEADER_PEEK_BYTES) {
  const fh = await fs5.open(filePath, "r");
  try {
    const buf = Buffer.allocUnsafe(maxBytes);
    const { bytesRead } = await fh.read(buf, 0, maxBytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}
function classifyNonTextOverwriteBuffer(buf, relPath) {
  const utf16Bom = detectUtf16Bom(buf);
  if (utf16Bom) {
    return `${relPath}: UTF-16 encoded file is not supported (convert to UTF-8 first) [${utf16Bom}]`;
  }
  if (isLikelyBinary(buf)) {
    return `${relPath}: Cannot overwrite binary file with text content`;
  }
  return null;
}
async function readOverwriteOriginal(writeTargetPath, size, relPath) {
  if (size > OVERWRITE_HEADER_PEEK_BYTES) {
    const header = await readFileHeaderBytes(writeTargetPath, OVERWRITE_HEADER_PEEK_BYTES);
    const nonTextErr = classifyNonTextOverwriteBuffer(header, relPath);
    if (nonTextErr) {
      return { error: nonTextErr, ok: false };
    }
  }
  const buffer = await fs5.readFile(writeTargetPath);
  const nonTextErr = classifyNonTextOverwriteBuffer(buffer, relPath);
  if (nonTextErr) {
    return { error: nonTextErr, ok: false };
  }
  return { buffer, ok: true };
}
function isGitInternalPath(filePath, platform = process.platform) {
  const segments = filePath.split(/[\\/]+/);
  for (const rawSeg of segments) {
    if (!rawSeg)
      continue;
    let seg = rawSeg.toLowerCase();
    if (platform === "win32") {
      seg = seg.replace(/[. ]+$/, "").replace(/:.*$/, "").replace(/[. ]+$/, "");
    }
    if (seg === ".git") {
      return true;
    }
  }
  return false;
}
async function canonicalizeTargetPath(absPath) {
  try {
    return await fs5.realpath(absPath);
  } catch {
    const trailingSegments = [];
    let current = absPath;
    while (true) {
      const parent = path4.dirname(current);
      if (parent === current) {
        return absPath;
      }
      trailingSegments.push(path4.basename(current));
      current = parent;
      try {
        const realAncestor = await fs5.realpath(current);
        return path4.join(realAncestor, ...trailingSegments.reverse());
      } catch {}
    }
  }
}
async function findMissingAncestorDirs(dir) {
  const missing = [];
  let current = path4.resolve(dir);
  while (true) {
    try {
      await fs5.lstat(current);
      break;
    } catch (err) {
      if (err?.code !== "ENOENT") {
        break;
      }
      missing.push(current);
      const parent = path4.dirname(current);
      if (parent === current)
        break;
      current = parent;
    }
  }
  return missing;
}
async function commitPlannedWrites(plans) {
  const written = [];
  const createdDirs = [];
  const createdDirSet = new Set;
  try {
    for (const plan of plans) {
      if (plan.isNoOp)
        continue;
      const target = plan.writeTargetPath;
      if (plan.kind === "delete") {
        await fs5.unlink(target);
        written.push(plan);
        continue;
      }
      if (plan.kind === "move" && plan.destWriteTargetPath) {
        const destDir = path4.dirname(plan.destWriteTargetPath);
        const missingDirs = await findMissingAncestorDirs(destDir);
        for (let i = missingDirs.length - 1;i >= 0; i--) {
          const d = missingDirs[i];
          if (!createdDirSet.has(d)) {
            createdDirSet.add(d);
            createdDirs.push(d);
          }
        }
        await fs5.mkdir(destDir, { recursive: true });
        try {
          await fs5.rename(target, plan.destWriteTargetPath);
        } catch {
          if (plan.originalBuffer !== null) {
            await fs5.writeFile(plan.destWriteTargetPath, plan.originalBuffer);
            if (plan.originalMode !== null && process.platform !== "win32") {
              await fs5.chmod(plan.destWriteTargetPath, plan.originalMode).catch(() => {});
            }
          }
          await fs5.unlink(target);
        }
        written.push(plan);
        continue;
      }
      const dir = path4.dirname(target);
      const missingDirs = await findMissingAncestorDirs(dir);
      for (let i = missingDirs.length - 1;i >= 0; i--) {
        const d = missingDirs[i];
        if (!createdDirSet.has(d)) {
          createdDirSet.add(d);
          createdDirs.push(d);
        }
      }
      await fs5.mkdir(dir, { recursive: true });
      const tmpPath = path4.join(dir, `.agy-tmp-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
      try {
        await fs5.writeFile(tmpPath, plan.newContent, "utf8");
        if (plan.originalMode !== null && process.platform !== "win32") {
          await fs5.chmod(tmpPath, plan.originalMode);
        }
      } catch (tmpErr) {
        try {
          await fs5.unlink(tmpPath);
        } catch {}
        throw tmpErr;
      }
      try {
        await fs5.rename(tmpPath, target);
        written.push(plan);
      } catch (renameErr) {
        try {
          await fs5.unlink(tmpPath);
        } catch {}
        written.push(plan);
        if (plan.originalSymlinkTarget) {
          try {
            await fs5.unlink(target);
          } catch {}
        }
        await fs5.writeFile(target, plan.newContent, "utf8");
        if (plan.originalMode !== null && process.platform !== "win32") {
          try {
            await fs5.chmod(target, plan.originalMode);
          } catch {}
        }
      }
    }
  } catch (err) {
    for (let i = written.length - 1;i >= 0; i--) {
      const item = written[i];
      const target = item.writeTargetPath;
      try {
        if (item.kind === "move" && item.destWriteTargetPath) {
          if (item.originalBuffer !== null) {
            await fs5.mkdir(path4.dirname(target), { recursive: true });
            await fs5.writeFile(target, item.originalBuffer);
            if (item.originalMode !== null && process.platform !== "win32") {
              await fs5.chmod(target, item.originalMode).catch(() => {});
            }
          }
          if (item.destExisted && item.destOriginalBuffer !== undefined && item.destOriginalBuffer !== null) {
            await fs5.writeFile(item.destWriteTargetPath, item.destOriginalBuffer);
            if (item.destOriginalMode !== undefined && item.destOriginalMode !== null && process.platform !== "win32") {
              await fs5.chmod(item.destWriteTargetPath, item.destOriginalMode).catch(() => {});
            }
          } else {
            await fs5.unlink(item.destWriteTargetPath).catch(() => {});
          }
        } else if (item.originalSymlinkTarget) {
          await fs5.unlink(target).catch(() => {});
          await fs5.symlink(item.originalSymlinkTarget, target);
        } else if (item.existed && item.originalBuffer !== null) {
          await fs5.writeFile(target, item.originalBuffer);
          if (item.originalMode !== null && process.platform !== "win32") {
            await fs5.chmod(target, item.originalMode);
          }
        } else if (!item.existed) {
          await fs5.unlink(target);
        }
      } catch {}
    }
    for (let i = createdDirs.length - 1;i >= 0; i--) {
      try {
        await fs5.rmdir(createdDirs[i]);
      } catch {}
    }
    throw err;
  }
}
function corruptedEditsError(items) {
  return {
    isError: true,
    text: formatCorruptedArrayError({
      fallbackAdvice: "fall back to built-in edit_file / write_file for this batch only. Use apply_edits again for the next batch.",
      header: "Validation failed (0 files modified)",
      items,
      toolName: "apply_edits"
    })
  };
}
function resolveHunkFieldWithAliases(rawHunk, canonicalKey, aliasKeys) {
  const hasCanonical = rawHunk[canonicalKey] !== undefined;
  const presentAliases = aliasKeys.filter((key) => rawHunk[key] !== undefined);
  if (hasCanonical) {
    const canonicalVal = rawHunk[canonicalKey];
    for (const aliasKey of presentAliases) {
      if (rawHunk[aliasKey] !== canonicalVal) {
        return {
          error: `conflicting '${canonicalKey}' and alias '${aliasKey}' (values differ; omit the alias or make them identical)`,
          ok: false
        };
      }
    }
    return { ok: true, value: canonicalVal };
  }
  if (presentAliases.length === 0) {
    return { ok: true, value: undefined };
  }
  const firstKey = presentAliases[0];
  const firstVal = rawHunk[firstKey];
  for (let k = 1;k < presentAliases.length; k++) {
    const otherKey = presentAliases[k];
    if (rawHunk[otherKey] !== firstVal) {
      return {
        error: `conflicting aliases '${firstKey}' and '${otherKey}' (values differ; use '${canonicalKey}')`,
        ok: false
      };
    }
  }
  return { ok: true, value: firstVal };
}
function normalizeEditHunk(rawHunk) {
  const isGuarded = rawHunk.target === undefined && rawHunk.oldText === undefined && rawHunk.old_string === undefined && typeof rawHunk.startLine === "number" && typeof rawHunk.endLine === "number" && (typeof rawHunk.anchorStart === "string" || typeof rawHunk.anchorEnd === "string");
  const targetRes = isGuarded ? { ok: true, value: undefined } : resolveHunkFieldWithAliases(rawHunk, "target", ["oldText", "old_string"]);
  const replacementRes = resolveHunkFieldWithAliases(rawHunk, "replacement", [
    "newText",
    "new_string"
  ]);
  const errors = [];
  if (!targetRes.ok)
    errors.push(targetRes.error);
  if (!replacementRes.ok)
    errors.push(replacementRes.error);
  if (errors.length > 0) {
    return { errors, ok: false };
  }
  return {
    hunk: {
      ...rawHunk,
      replacement: replacementRes.value,
      target: targetRes.value
    },
    ok: true
  };
}
function formatErrorBulletsWithinBytes(heading, errors, maxBytes) {
  const full = `${heading}
- ${errors.join(`
- `)}`;
  if (Buffer.byteLength(full, "utf8") <= maxBytes) {
    return full;
  }
  const headingPrefix = `${heading}
`;
  const availBytes = maxBytes - Buffer.byteLength(headingPrefix, "utf8");
  if (availBytes <= 64 || errors.length <= 1) {
    return truncateWithByteNotice(full, maxBytes);
  }
  const fittedBullets = fitSectionsToByteBudget(errors.map((e) => `- ${e}`), availBytes, availBytes, `
`);
  const assembled = `${headingPrefix}${fittedBullets}`;
  return Buffer.byteLength(assembled, "utf8") <= maxBytes ? assembled : truncateWithByteNotice(assembled, maxBytes);
}
function formatAppliedCountPhrase(totalCount, noOpCount, dryRun) {
  if (dryRun) {
    return noOpCount > 0 ? `${totalCount} valid (${noOpCount} unchanged)` : `${totalCount} valid`;
  }
  const writtenCount = totalCount - noOpCount;
  return noOpCount > 0 ? `${writtenCount} written, ${noOpCount} unchanged` : `${writtenCount} written`;
}
function formatAppliedSummaryCompact(totalCount, noOpCount, dryRun) {
  if (dryRun) {
    return noOpCount > 0 ? `${totalCount} file(s) valid (${noOpCount} unchanged)` : `${totalCount} file(s) valid`;
  }
  const writtenCount = totalCount - noOpCount;
  return noOpCount > 0 ? `${writtenCount} file(s) written, ${noOpCount} unchanged` : `${writtenCount} file(s) written`;
}
function compactSummaryLinesToBytes(header, summaryLines, noOpCount, maxBytes) {
  const full = `${header}
${summaryLines.join(`
`)}`;
  if (Buffer.byteLength(full, "utf8") <= maxBytes) {
    return full;
  }
  const countSummary = formatAppliedSummaryCompact(summaryLines.length, noOpCount, false);
  const totalPhrase = formatAppliedCountPhrase(summaryLines.length, noOpCount, false);
  const minimal = `${header} (${countSummary}; list omitted to preserve verify diagnostics)`;
  const headerPrefix = `${header}
`;
  const kept = [];
  let usedBytes = Buffer.byteLength(headerPrefix, "utf8");
  for (let i = 0;i < summaryLines.length; i++) {
    const line = summaryLines[i];
    const remaining = summaryLines.length - (i + 1);
    const omitNotice = remaining > 0 ? `
... (+${remaining} more applied file(s) omitted; total ${totalPhrase})` : "";
    const lineBytes = (kept.length > 0 ? 1 : 0) + Buffer.byteLength(line, "utf8");
    if (usedBytes + lineBytes + Buffer.byteLength(omitNotice, "utf8") > maxBytes) {
      break;
    }
    kept.push(line);
    usedBytes += lineBytes;
  }
  if (kept.length > 0) {
    const omitted = summaryLines.length - kept.length;
    return omitted > 0 ? `${headerPrefix}${kept.join(`
`)}
... (+${omitted} more applied file(s) omitted; total ${totalPhrase})` : `${headerPrefix}${kept.join(`
`)}`;
  }
  return Buffer.byteLength(minimal, "utf8") <= maxBytes ? minimal : truncateWithByteNotice(minimal, maxBytes);
}
function formatBestEffortPartialResult(params) {
  const {
    partialHeader,
    errors,
    summaryLines,
    noOpCount,
    dryRun,
    verifySkipped,
    maxBytes
  } = params;
  const failedHeading = dryRun ? "Failed (correct these files and retry the full dry run):" : "Failed (retry all intended edits for these failed files; skip applied files):";
  const failedFull = `${failedHeading}
- ${errors.join(`
- `)}`;
  const appliedFull = `Applied:
${summaryLines.join(`
`)}`;
  const verifyNote = verifySkipped ? "Verify skipped because failed file(s) remain; fix only the failed file(s) and re-run verify." : "";
  const joinSections = (failedText, appliedText) => {
    const parts = [partialHeader, failedText, appliedText];
    if (verifyNote)
      parts.push(verifyNote);
    return parts.join(`

`);
  };
  const fullText = joinSections(failedFull, appliedFull);
  if (Buffer.byteLength(fullText, "utf8") <= maxBytes) {
    return fullText;
  }
  const countSummary = formatAppliedSummaryCompact(summaryLines.length, noOpCount, dryRun);
  const totalPhrase = formatAppliedCountPhrase(summaryLines.length, noOpCount, dryRun);
  const minimalApplied = `Applied: ${countSummary} (list omitted to preserve failure diagnostics).`;
  const fixedBytes = Buffer.byteLength(partialHeader, "utf8") + 4 + (verifyNote ? 2 + Buffer.byteLength(verifyNote, "utf8") : 0);
  const minAppliedBytes = Math.min(Buffer.byteLength(appliedFull, "utf8"), Buffer.byteLength(minimalApplied, "utf8"));
  const maxFailedBytes = Math.max(256, maxBytes - fixedBytes - minAppliedBytes);
  const failedSection = formatErrorBulletsWithinBytes(failedHeading, errors, maxFailedBytes);
  const remainingForApplied = maxBytes - fixedBytes - Buffer.byteLength(failedSection, "utf8");
  let appliedSection = minimalApplied;
  if (remainingForApplied >= Buffer.byteLength(appliedFull, "utf8")) {
    appliedSection = appliedFull;
  } else {
    const appliedPrefix = `Applied:
`;
    const keptLines = [];
    let usedBytes = Buffer.byteLength(appliedPrefix, "utf8");
    for (let i = 0;i < summaryLines.length; i++) {
      const line = summaryLines[i];
      const remainingCount = summaryLines.length - (i + 1);
      const omitNotice = remainingCount > 0 ? `
... (+${remainingCount} more applied file(s) omitted; total ${totalPhrase})` : "";
      const lineBytes = (keptLines.length > 0 ? 1 : 0) + Buffer.byteLength(line, "utf8");
      if (usedBytes + lineBytes + Buffer.byteLength(omitNotice, "utf8") > remainingForApplied) {
        break;
      }
      keptLines.push(line);
      usedBytes += lineBytes;
    }
    if (keptLines.length > 0) {
      const omitted = summaryLines.length - keptLines.length;
      appliedSection = omitted > 0 ? `${appliedPrefix}${keptLines.join(`
`)}
... (+${omitted} more applied file(s) omitted; total ${totalPhrase})` : `${appliedPrefix}${keptLines.join(`
`)}`;
    }
  }
  const assembled = joinSections(failedSection, appliedSection);
  return Buffer.byteLength(assembled, "utf8") <= maxBytes ? assembled : truncateWithByteNotice(assembled, maxBytes);
}
var DIFF_CONTEXT_LINES = 2;
var CREATED_DIFF_MAX_LINES = 40;
var DIFF_LCS_CELL_LIMIT = 40000;
function splitDiffLines(text) {
  if (text.length === 0) {
    return { hasTrailingNewline: false, lines: [] };
  }
  if (text.endsWith(`
`)) {
    return { hasTrailingNewline: true, lines: text.slice(0, -1).split(`
`) };
  }
  return { hasTrailingNewline: false, lines: text.split(`
`) };
}
function computeLineDiffOps(oldLines, newLines, oldBase = 0, newBase = 0) {
  const ops = [];
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    ops.push({
      kind: " ",
      line: oldLines[prefix],
      newIdx: newBase + prefix,
      oldIdx: oldBase + prefix
    });
    prefix++;
  }
  let suffix = 0;
  while (suffix < minLen - prefix && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) {
    suffix++;
  }
  const aEnd = oldLines.length - suffix;
  const bEnd = newLines.length - suffix;
  const aLen = aEnd - prefix;
  const bLen = bEnd - prefix;
  if (aLen > 0 || bLen > 0) {
    if (aLen === 0) {
      for (let j = prefix;j < bEnd; j++) {
        ops.push({
          kind: "+",
          line: newLines[j],
          newIdx: newBase + j,
          oldIdx: oldBase + prefix
        });
      }
    } else if (bLen === 0) {
      for (let i = prefix;i < aEnd; i++) {
        ops.push({
          kind: "-",
          line: oldLines[i],
          newIdx: newBase + prefix,
          oldIdx: oldBase + i
        });
      }
    } else if (aLen * bLen <= DIFF_LCS_CELL_LIMIT) {
      const cols = bLen + 1;
      const dp = new Int32Array((aLen + 1) * cols);
      for (let i = aLen - 1;i >= 0; i--) {
        const row = i * cols;
        const nextRow = (i + 1) * cols;
        for (let j = bLen - 1;j >= 0; j--) {
          if (oldLines[prefix + i] === newLines[prefix + j]) {
            dp[row + j] = dp[nextRow + j + 1] + 1;
          } else {
            const down = dp[nextRow + j];
            const right = dp[row + j + 1];
            dp[row + j] = down >= right ? down : right;
          }
        }
      }
      let i = 0;
      let j = 0;
      while (i < aLen && j < bLen) {
        if (oldLines[prefix + i] === newLines[prefix + j]) {
          ops.push({
            kind: " ",
            line: oldLines[prefix + i],
            newIdx: newBase + prefix + j,
            oldIdx: oldBase + prefix + i
          });
          i++;
          j++;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
          ops.push({
            kind: "-",
            line: oldLines[prefix + i],
            newIdx: newBase + prefix + j,
            oldIdx: oldBase + prefix + i
          });
          i++;
        } else {
          ops.push({
            kind: "+",
            line: newLines[prefix + j],
            newIdx: newBase + prefix + j,
            oldIdx: oldBase + prefix + i
          });
          j++;
        }
      }
      while (i < aLen) {
        ops.push({
          kind: "-",
          line: oldLines[prefix + i],
          newIdx: newBase + prefix + j,
          oldIdx: oldBase + prefix + i
        });
        i++;
      }
      while (j < bLen) {
        ops.push({
          kind: "+",
          line: newLines[prefix + j],
          newIdx: newBase + prefix + j,
          oldIdx: oldBase + prefix + i
        });
        j++;
      }
    } else {
      for (let i = prefix;i < aEnd; i++) {
        ops.push({
          kind: "-",
          line: oldLines[i],
          newIdx: newBase + prefix,
          oldIdx: oldBase + i
        });
      }
      for (let j = prefix;j < bEnd; j++) {
        ops.push({
          kind: "+",
          line: newLines[j],
          newIdx: newBase + j,
          oldIdx: oldBase + aEnd
        });
      }
    }
  }
  for (let s = 0;s < suffix; s++) {
    const oldI = aEnd + s;
    const newI = bEnd + s;
    ops.push({
      kind: " ",
      line: oldLines[oldI],
      newIdx: newBase + newI,
      oldIdx: oldBase + oldI
    });
  }
  return ops;
}
function formatUnifiedHunksFromOps(ops, contextLines = DIFF_CONTEXT_LINES) {
  const changeIndices = [];
  for (let i = 0;i < ops.length; i++) {
    if (ops[i].kind !== " ") {
      changeIndices.push(i);
    }
  }
  if (changeIndices.length === 0)
    return [];
  const clusters = [];
  let clusterStart = changeIndices[0];
  let clusterEnd = changeIndices[0];
  for (let i = 1;i < changeIndices.length; i++) {
    const idx = changeIndices[i];
    if (idx - clusterEnd <= contextLines * 2 + 1) {
      clusterEnd = idx;
    } else {
      clusters.push({ end: clusterEnd, start: clusterStart });
      clusterStart = idx;
      clusterEnd = idx;
    }
  }
  clusters.push({ end: clusterEnd, start: clusterStart });
  return clusters.map(({ start, end }) => {
    const winStart = Math.max(0, start - contextLines);
    const winEnd = Math.min(ops.length - 1, end + contextLines);
    const hunkOps = ops.slice(winStart, winEnd + 1);
    let oldCount = 0;
    let newCount = 0;
    for (const op of hunkOps) {
      if (op.kind !== "+")
        oldCount++;
      if (op.kind !== "-")
        newCount++;
    }
    const firstOp = hunkOps[0];
    const oldStart = oldCount === 0 ? firstOp.oldIdx : firstOp.oldIdx + 1;
    const newStart = newCount === 0 ? firstOp.newIdx : firstOp.newIdx + 1;
    const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
    const body = hunkOps.map((op) => `${op.kind}${op.line}`);
    return `${header}
${body.join(`
`)}`;
  });
}
function buildCompactDiffForHunkPlans(relPath, normalizedOriginal, spans) {
  if (spans.length === 0)
    return "";
  const lineStarts = computeLineStarts(normalizedOriginal);
  const { lines: oldLines, hasTrailingNewline: oldTrailingNl } = splitDiffLines(normalizedOriginal);
  const maxLineIdx = Math.max(0, oldLines.length - 1);
  const rawGroups = [];
  for (const span of spans) {
    const rawStartLine = offsetToLine(lineStarts, span.start) - 1;
    const startLineIdx = Math.min(maxLineIdx, rawStartLine);
    let endLineIdx = span.end > span.start ? Math.min(maxLineIdx, offsetToLine(lineStarts, span.end - 1) - 1) : startLineIdx;
    if (endLineIdx < oldLines.length - 1 && span.end > span.start && normalizedOriginal[span.end - 1] === `
` && (span.replacement.length > 0 || span.start > (lineStarts[startLineIdx] ?? 0)) && !span.replacement.endsWith(`
`)) {
      endLineIdx++;
    }
    const prev = rawGroups[rawGroups.length - 1];
    if (prev && startLineIdx <= prev.endLineIdx + DIFF_CONTEXT_LINES * 2 + 1) {
      prev.endLineIdx = Math.max(prev.endLineIdx, endLineIdx);
      prev.spans.push(span);
    } else {
      rawGroups.push({ endLineIdx, spans: [span], startLineIdx });
    }
  }
  const computeRegionNewText = (group) => {
    const byteStart = lineStarts[group.startLineIdx] ?? 0;
    const byteEnd = group.endLineIdx + 1 < lineStarts.length && group.endLineIdx + 1 < oldLines.length ? lineStarts[group.endLineIdx + 1] : normalizedOriginal.length;
    const pieces = [];
    let cursor = byteStart;
    for (const sp of group.spans) {
      pieces.push(normalizedOriginal.slice(cursor, sp.start));
      pieces.push(sp.replacement);
      cursor = sp.end;
    }
    pieces.push(normalizedOriginal.slice(cursor, byteEnd));
    return pieces.join("");
  };
  const groups = [];
  let gi = 0;
  while (gi < rawGroups.length) {
    const current = {
      endLineIdx: rawGroups[gi].endLineIdx,
      spans: [...rawGroups[gi].spans],
      startLineIdx: rawGroups[gi].startLineIdx
    };
    gi++;
    while (true) {
      while (gi < rawGroups.length && rawGroups[gi].startLineIdx <= current.endLineIdx + DIFF_CONTEXT_LINES * 2 + 1) {
        const nxt = rawGroups[gi];
        current.endLineIdx = Math.max(current.endLineIdx, nxt.endLineIdx);
        current.spans.push(...nxt.spans);
        gi++;
      }
      if (current.endLineIdx >= oldLines.length - 1) {
        break;
      }
      const regionNewText = computeRegionNewText(current);
      if (regionNewText.length === 0 || regionNewText.endsWith(`
`)) {
        break;
      }
      current.endLineIdx++;
    }
    groups.push(current);
  }
  const allHunks = [];
  let cumulativeDelta = 0;
  for (const group of groups) {
    const regionStart = group.startLineIdx;
    const regionEnd = group.endLineIdx;
    const regionNewText = computeRegionNewText(group);
    const regionOldLines = oldLines.slice(regionStart, regionEnd + 1);
    const regionNewLines = splitDiffLines(regionNewText).lines;
    const ctxBeforeStart = Math.max(0, regionStart - DIFF_CONTEXT_LINES);
    const ctxAfterEnd = Math.min(oldLines.length - 1, regionEnd + DIFF_CONTEXT_LINES);
    const newRegionStart = regionStart + cumulativeDelta;
    const ops = [];
    for (let i = ctxBeforeStart;i < regionStart; i++) {
      ops.push({
        kind: " ",
        line: oldLines[i],
        newIdx: i + cumulativeDelta,
        oldIdx: i
      });
    }
    ops.push(...computeLineDiffOps(regionOldLines, regionNewLines, regionStart, newRegionStart));
    const afterNewDelta = cumulativeDelta + (regionNewLines.length - regionOldLines.length);
    for (let i = regionEnd + 1;i <= ctxAfterEnd; i++) {
      ops.push({
        kind: " ",
        line: oldLines[i],
        newIdx: i + afterNewDelta,
        oldIdx: i
      });
    }
    allHunks.push(...formatUnifiedHunksFromOps(ops, DIFF_CONTEXT_LINES));
    cumulativeDelta = afterNewDelta;
  }
  if (allHunks.length === 0) {
    const lastOld = oldLines.length;
    const lastNew = lastOld + cumulativeDelta;
    const note = oldTrailingNl ? "trailing newline removed" : "trailing newline added";
    allHunks.push(`@@ -${lastOld},0 +${lastNew},0 @@
\\ ${note}`);
  }
  return `--- a/${relPath}
+++ b/${relPath}
${allHunks.join(`
`)}`;
}
function buildCompactDiffForCreate(relPath, originalBuffer, createBodyNormalized, existed) {
  const { lines: newLines, hasTrailingNewline: newTrailingNl } = splitDiffLines(createBodyNormalized);
  if (!existed || !originalBuffer) {
    if (newLines.length === 0) {
      return `--- /dev/null
+++ b/${relPath}
@@ -0,0 +0,0 @@
 (empty file)`;
    }
    const shown = newLines.slice(0, CREATED_DIFF_MAX_LINES);
    const omitted = newLines.length - shown.length;
    const body = shown.map((l) => `+${l}`).join(`
`);
    const suffix = omitted > 0 ? `
... (+${omitted} more created line(s))` : "";
    return `--- /dev/null
+++ b/${relPath}
@@ -0,0 +1,${newLines.length} @@
${body}${suffix}`;
  }
  const rawOld = (hasUtf8Bom(originalBuffer) ? originalBuffer.subarray(3) : originalBuffer).toString("utf8");
  const { lines: oldLines, hasTrailingNewline: oldTrailingNl } = splitDiffLines(rawOld.replace(/\r\n/g, `
`));
  const ops = computeLineDiffOps(oldLines, newLines, 0, 0);
  const hunks = formatUnifiedHunksFromOps(ops, DIFF_CONTEXT_LINES);
  if (hunks.length === 0) {
    if (oldTrailingNl === newTrailingNl)
      return "";
    const note = oldTrailingNl ? "trailing newline removed" : "trailing newline added";
    hunks.push(`@@ -${oldLines.length},0 +${newLines.length},0 @@
\\ ${note}`);
  }
  return `--- a/${relPath}
+++ b/${relPath}
${hunks.join(`
`)}`;
}
function packCompactDiffsWithinBudget(diffBlocks, maxBytes) {
  if (diffBlocks.length === 0 || maxBytes < 140)
    return "";
  const joined = diffBlocks.join(`
`);
  if (Buffer.byteLength(joined, "utf8") <= maxBytes) {
    return joined;
  }
  const footer = `
... [diff truncated to fit 8800B budget; line stats above remain complete]`;
  const contentBudget = maxBytes - Buffer.byteLength(footer, "utf8");
  if (contentBudget < 80)
    return "";
  const kept = [];
  let usedBytes = 0;
  let truncated = false;
  for (const block of diffBlocks) {
    const sepBeforeBlock = kept.length > 0 ? 1 : 0;
    const blockBytes = sepBeforeBlock + Buffer.byteLength(block, "utf8");
    if (usedBytes + blockBytes <= contentBudget) {
      kept.push(...block.split(`
`));
      usedBytes += blockBytes;
      continue;
    }
    const blockLines = block.split(`
`);
    const candidateLines = [];
    let candidateBytes = usedBytes;
    let lastBodyEnd = 0;
    for (let lineIdx = 0;lineIdx < blockLines.length; lineIdx++) {
      const line = blockLines[lineIdx];
      const sep = kept.length > 0 || candidateLines.length > 0 ? 1 : 0;
      const lineBytes = sep + Buffer.byteLength(line, "utf8");
      if (candidateBytes + lineBytes > contentBudget) {
        break;
      }
      candidateLines.push(line);
      candidateBytes += lineBytes;
      if (lineIdx >= 2 && !line.startsWith("@@ ")) {
        lastBodyEnd = candidateLines.length;
      }
    }
    truncated = true;
    if (lastBodyEnd > 0) {
      const validSlice = candidateLines.slice(0, lastBodyEnd);
      const validText = validSlice.join(`
`);
      usedBytes += (kept.length > 0 ? 1 : 0) + Buffer.byteLength(validText, "utf8");
      kept.push(...validSlice);
      break;
    }
  }
  if (kept.length === 0) {
    return truncated ? "... [diff omitted to fit 8800B budget; line stats above remain complete]" : "";
  }
  return truncated ? `${kept.join(`
`)}${footer}` : kept.join(`
`);
}
function escapeRegexLiteral(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function lineNumberAt(text, offset) {
  let line = 1;
  for (let i = 0;i < offset; i++) {
    if (text.charCodeAt(i) === 10)
      line++;
  }
  return line;
}
async function expandPatternEdits(rawPatternEdits, baseCwd) {
  const parsed = parseMaybeJsonArray(rawPatternEdits);
  if (!parsed.ok) {
    return {
      error: `Error: 'patternEdits' must be a non-empty array of pattern edit objects.`,
      ok: false
    };
  }
  if (parsed.value.length === 0) {
    return {
      error: `Error: 'patternEdits' must be a non-empty array (0 files modified).`,
      ok: false
    };
  }
  const walkRes = await walkFiles(baseCwd, { maxFiles: 5000, timeoutMs: 3000 });
  const textCache = new Map;
  const readCandidateText = async (absPath) => {
    if (textCache.has(absPath))
      return textCache.get(absPath) ?? null;
    try {
      if (await isGitInternalPath(absPath)) {
        textCache.set(absPath, null);
        return null;
      }
      const rawBuf = await fs5.readFile(absPath);
      if (isLikelyBinary(rawBuf) || detectUtf16Bom(rawBuf) || !isUtf8(rawBuf)) {
        textCache.set(absPath, null);
        return null;
      }
      const { content: text } = await readTextFile(absPath);
      const normalized = text.replace(/\r\n/g, `
`);
      textCache.set(absPath, normalized);
      return normalized;
    } catch {
      textCache.set(absPath, null);
      return null;
    }
  };
  const fileHunks = new Map;
  const globalTouchedFiles = new Set;
  for (let i = 0;i < parsed.value.length; i++) {
    const item = parsed.value[i];
    if (!isPlainObject(item)) {
      return {
        error: `Error: patternEdits[${i}] must be an object (0 files modified).`,
        ok: false
      };
    }
    const pattern = item.pattern;
    const replacement = item.replacement;
    if (typeof pattern !== "string" || pattern.length === 0) {
      return {
        error: `Error: patternEdits[${i}].pattern must be a non-empty string (0 files modified).`,
        ok: false
      };
    }
    if (typeof replacement !== "string") {
      return {
        error: `Error: patternEdits[${i}].replacement must be a string (0 files modified).`,
        ok: false
      };
    }
    const isRegex = item.regex === true;
    const caseSensitive = item.caseSensitive !== false;
    const flags = caseSensitive ? "g" : "gi";
    let globalRe;
    let singleRe;
    try {
      const source = isRegex ? pattern : escapeRegexLiteral(pattern);
      globalRe = new RegExp(source, flags);
      singleRe = new RegExp(source, caseSensitive ? "" : "i");
    } catch (err) {
      return {
        error: `Error: patternEdits[${i}].pattern invalid regex: ${err instanceof Error ? err.message : String(err)} (0 files modified).`,
        ok: false
      };
    }
    const maxFilesRaw = typeof item.maxFiles === "number" && Number.isFinite(item.maxFiles) ? Math.trunc(item.maxFiles) : 50;
    const maxFiles = Math.max(1, Math.min(50, maxFilesRaw));
    const expectedMatches = item.expectedMatches !== undefined ? item.expectedMatches : undefined;
    if (expectedMatches !== undefined && (typeof expectedMatches !== "number" || !Number.isInteger(expectedMatches) || expectedMatches < 0)) {
      return {
        error: `Error: patternEdits[${i}].expectedMatches must be a non-negative integer (0 files modified).`,
        ok: false
      };
    }
    const globRe = typeof item.glob === "string" && item.glob.trim().length > 0 ? globToRegExp(item.glob.trim()) : null;
    let totalMatches = 0;
    let matchedFilesForRule = 0;
    for (const walkedPath of walkRes.files) {
      const absPath = path4.isAbsolute(walkedPath) ? walkedPath : path4.resolve(baseCwd, walkedPath);
      const relPosix = toPosixPath(path4.relative(baseCwd, absPath));
      if (globRe && !globRe.test(relPosix))
        continue;
      const content = await readCandidateText(absPath);
      if (content === null)
        continue;
      globalRe.lastIndex = 0;
      const matches = [];
      let m;
      while ((m = globalRe.exec(content)) !== null) {
        if (m[0].length === 0) {
          return {
            error: `Error: patternEdits[${i}].pattern matched empty string (0 files modified).`,
            ok: false
          };
        }
        matches.push({ start: m.index, text: m[0] });
      }
      if (matches.length === 0)
        continue;
      matchedFilesForRule++;
      if (matchedFilesForRule > maxFiles) {
        return {
          error: `Error: patternEdits[${i}] matched more than maxFiles (${maxFiles}) files (0 files modified).`,
          ok: false
        };
      }
      totalMatches += matches.length;
      globalTouchedFiles.add(relPosix);
      const hunks = fileHunks.get(relPosix) ?? [];
      if (!isRegex && caseSensitive) {
        hunks.push({ replaceAll: true, replacement, target: pattern });
      } else {
        for (const match of matches) {
          const startLine = lineNumberAt(content, match.start);
          const endLine = lineNumberAt(content, match.start + match.text.length);
          const rendered = isRegex ? match.text.replace(singleRe, replacement) : replacement;
          hunks.push({
            endLine,
            replacement: rendered,
            startLine,
            target: match.text
          });
        }
      }
      fileHunks.set(relPosix, hunks);
    }
    if (expectedMatches !== undefined && totalMatches !== expectedMatches) {
      return {
        error: `Error: patternEdits[${i}] expectedMatches=${expectedMatches}, found ${totalMatches} (0 files modified).`,
        ok: false
      };
    }
    if (totalMatches === 0) {
      return {
        error: `Error: patternEdits[${i}] matched 0 occurrences (0 files modified).`,
        ok: false
      };
    }
  }
  if (globalTouchedFiles.size > 50) {
    return {
      error: `Error: patternEdits matched ${globalTouchedFiles.size} files, exceeding max 50 files per call (0 files modified).`,
      ok: false
    };
  }
  const edits = [];
  for (const [relPath, hunks] of fileHunks) {
    edits.push({ hunks, path: relPath });
  }
  return { edits, ok: true };
}
async function runApplyEdits(input) {
  if (input?.patternEdits !== undefined) {
    if (!isExperimentalBatchTuningEnabled()) {
      return {
        isError: true,
        text: "Error: patternEdits requires EXPERIMENTAL_BATCH_TUNING=1."
      };
    }
    const baseCwd = input.cwd ? path4.resolve(input.cwd) : process.cwd();
    const expanded = await expandPatternEdits(input.patternEdits, baseCwd);
    if (!expanded.ok) {
      return { isError: true, text: expanded.error };
    }
    let baseEdits = [];
    if (input.edits !== undefined) {
      const parsedBase = parseMaybeJsonArray(input.edits);
      if (!parsedBase.ok) {
        return {
          isError: true,
          text: withValidationExample("Error: 'edits' must be a JSON array when combined with 'patternEdits'.", TOOL_VALIDATION_EXAMPLES.apply_edits)
        };
      }
      baseEdits = parsedBase.value;
    }
    return runApplyEdits({
      ...input,
      edits: [...baseEdits, ...expanded.edits],
      patternEdits: undefined
    });
  }
  const parsedEdits = parseMaybeJsonArray(input?.edits);
  if (!parsedEdits.ok) {
    if (parsedEdits.kind === "corrupted_literal" || parsedEdits.kind === "wrong_type" && (typeof input?.edits === "boolean" || input?.edits === null)) {
      return corruptedEditsError([
        {
          expected: "an array of edit objects",
          label: "edits",
          value: parsedEdits.kind === "corrupted_literal" ? parsedEdits.value : input.edits
        }
      ]);
    }
    if (parsedEdits.kind === "invalid_json") {
      return {
        isError: true,
        text: withValidationExample(`Error: 'edits' is not a valid JSON array (0 files modified): ${parsedEdits.detail}`, TOOL_VALIDATION_EXAMPLES.apply_edits)
      };
    }
    return {
      isError: true,
      text: withValidationExample("Error: 'edits' must be a non-empty JSON array string (or array) of file edit objects.", TOOL_VALIDATION_EXAMPLES.apply_edits)
    };
  }
  const rawEdits = parsedEdits.value;
  if (rawEdits.length === 0) {
    return corruptedEditsError([
      {
        expected: "a non-empty array of edit objects",
        label: "edits",
        value: rawEdits
      }
    ]);
  }
  if (rawEdits.length > 50) {
    return {
      isError: true,
      text: "Error: 'edits' supports at most 50 file entries per call."
    };
  }
  const corruptedItems = [];
  const normalizedEdits = [];
  for (let i = 0;i < rawEdits.length; i++) {
    const rawEntry = rawEdits[i];
    if (!isPlainObject(rawEntry)) {
      corruptedItems.push({
        expected: "an edit object",
        label: `edits[${i}]`,
        value: rawEntry
      });
      continue;
    }
    let normalizedHunks;
    const hunkAliasErrors = [];
    if (rawEntry.hunks !== undefined) {
      const parsedHunks = parseMaybeJsonArray(rawEntry.hunks);
      if (!parsedHunks.ok) {
        corruptedItems.push({
          expected: "an array of hunk objects",
          label: `edits[${i}].hunks`,
          value: parsedHunks.kind === "corrupted_literal" ? parsedHunks.value : rawEntry.hunks
        });
        continue;
      }
      let hunkCorrupted = false;
      const resolvedHunks = [];
      for (let j = 0;j < parsedHunks.value.length; j++) {
        const rawHunk = parsedHunks.value[j];
        if (!isPlainObject(rawHunk)) {
          corruptedItems.push({
            expected: "a hunk object",
            label: `edits[${i}].hunks[${j}]`,
            value: rawHunk
          });
          hunkCorrupted = true;
          continue;
        }
        const normRes = normalizeEditHunk(rawHunk);
        if (!normRes.ok) {
          for (const message of normRes.errors) {
            hunkAliasErrors.push({ hunkIndex: j, message });
          }
        } else {
          resolvedHunks.push(normRes.hunk);
        }
      }
      if (hunkCorrupted)
        continue;
      normalizedHunks = resolvedHunks;
    }
    normalizedEdits.push({
      create: rawEntry.create,
      delete: rawEntry.delete,
      hunks: normalizedHunks,
      moveTo: rawEntry.moveTo,
      overwrite: rawEntry.overwrite,
      path: rawEntry.path,
      ...hunkAliasErrors.length > 0 ? { hunkAliasErrors } : {}
    });
  }
  if (corruptedItems.length > 0) {
    return corruptedEditsError(corruptedItems);
  }
  let validatedVerify = null;
  if (input.verify !== undefined) {
    if (typeof input.verify === "string") {
      if (input.verify.trim()) {
        validatedVerify = { command: input.verify };
      }
    } else if (isPlainObject(input.verify)) {
      const cmd = input.verify.command;
      if (typeof cmd !== "string" || !cmd.trim()) {
        return {
          isError: true,
          text: withValidationExample(`Validation failed (0 files modified):
- 'verify.command' must be a non-empty string.`, TOOL_VALIDATION_EXAMPLES.apply_edits)
        };
      }
      if (input.verify.cwd !== undefined && typeof input.verify.cwd !== "string") {
        return {
          isError: true,
          text: withValidationExample(`Validation failed (0 files modified):
- 'verify.cwd' must be a string.`, TOOL_VALIDATION_EXAMPLES.apply_edits)
        };
      }
      const rawSpecTimeout = input.verify.timeoutSec;
      const parsedSpecTimeout = typeof rawSpecTimeout === "number" || typeof rawSpecTimeout === "string" && rawSpecTimeout.trim() !== "" ? Number(rawSpecTimeout) : undefined;
      validatedVerify = {
        command: cmd,
        cwd: input.verify.cwd,
        timeoutSec: parsedSpecTimeout !== undefined && Number.isFinite(parsedSpecTimeout) ? parsedSpecTimeout : undefined
      };
    } else {
      return {
        isError: true,
        text: withValidationExample(`Validation failed (0 files modified):
- 'verify' must be a command string or { command, cwd?, timeoutSec? } object.`, TOOL_VALIDATION_EXAMPLES.apply_edits)
      };
    }
  }
  if (input.diff !== undefined && typeof input.diff !== "boolean") {
    return {
      isError: true,
      text: withValidationExample(`Validation failed (0 files modified):
- 'diff' must be a boolean.`, TOOL_VALIDATION_EXAMPLES.apply_edits)
    };
  }
  const includeDiff = input.diff === true;
  const baseCwd = resolvePath(input.cwd || process.cwd());
  if (!input.dryRun && validatedVerify?.cwd) {
    const resolvedVerifyCwd = resolvePath(validatedVerify.cwd, baseCwd);
    try {
      const st = await fs5.stat(resolvedVerifyCwd);
      if (!st.isDirectory()) {
        return {
          isError: true,
          text: `Validation failed (0 files modified):
- 'verify.cwd' is not a directory: ${validatedVerify.cwd}`
        };
      }
    } catch {
      return {
        isError: true,
        text: `Validation failed (0 files modified):
- 'verify.cwd' directory not found: ${validatedVerify.cwd}`
      };
    }
  }
  const mergedByPath = new Map;
  const errors = [];
  for (let i = 0;i < normalizedEdits.length; i++) {
    const entry = normalizedEdits[i];
    if (typeof entry.path !== "string" || !entry.path.trim()) {
      errors.push(`edits[${i}]: 'path' must be a non-empty string`);
      if (entry.hunkAliasErrors) {
        for (const err of entry.hunkAliasErrors) {
          errors.push(`edits[${i}] hunk #${err.hunkIndex + 1}: ${err.message}`);
        }
      }
      continue;
    }
    const absPath = resolvePath(entry.path, baseCwd);
    const writeTargetPath = await canonicalizeTargetPath(absPath);
    const relPath = toPosixPath(path4.relative(baseCwd, absPath)) || path4.basename(absPath);
    if (entry.hunkAliasErrors && entry.hunkAliasErrors.length > 0) {
      for (const err of entry.hunkAliasErrors) {
        errors.push(`${relPath} hunk #${err.hunkIndex + 1}: ${err.message}`);
      }
      continue;
    }
    if (isGitInternalPath(absPath) || isGitInternalPath(writeTargetPath)) {
      errors.push(`${relPath}: refusing to modify Git internal metadata path (.git)`);
      continue;
    }
    const hasCreate = typeof entry.create === "string";
    const hasHunks = Array.isArray(entry.hunks) && entry.hunks.length > 0;
    const hasDelete = entry.delete === true;
    const hasMoveTo = typeof entry.moveTo === "string" && entry.moveTo.trim().length > 0;
    const modeCount = (hasCreate ? 1 : 0) + (hasHunks ? 1 : 0) + (hasDelete ? 1 : 0) + (hasMoveTo ? 1 : 0);
    if (modeCount === 0) {
      errors.push(`${relPath}: must specify either non-empty 'hunks', 'create', 'delete', or 'moveTo'`);
      continue;
    }
    if (modeCount > 1) {
      errors.push(`${relPath}: 'create', 'hunks', 'delete', and 'moveTo' are mutually exclusive`);
      continue;
    }
    const existing = mergedByPath.get(writeTargetPath);
    if (!existing) {
      mergedByPath.set(writeTargetPath, {
        absPath,
        create: hasCreate ? entry.create : undefined,
        delete: hasDelete ? true : undefined,
        hunks: hasHunks ? [...entry.hunks] : [],
        moveTo: hasMoveTo ? entry.moveTo.trim() : undefined,
        overwrite: entry.overwrite,
        relPath,
        writeTargetPath
      });
    } else {
      if (hasCreate || existing.create !== undefined || hasDelete || existing.delete || hasMoveTo || existing.moveTo) {
        errors.push(`${relPath}: duplicate entries cannot mix 'create', 'delete', or 'moveTo' with other edits`);
        continue;
      }
      existing.hunks.push(...entry.hunks);
    }
  }
  if (errors.length > 0) {
    const exampleSuffix = `
Example: ${TOOL_VALIDATION_EXAMPLES.apply_edits}`;
    const exampleSuffixBytes = Buffer.byteLength(exampleSuffix, "utf8");
    const formatted = formatErrorBulletsWithinBytes("Validation failed (0 files modified):", errors, DEFAULT_INLINE_MAX_BYTES - exampleSuffixBytes);
    return {
      isError: true,
      text: withValidationExample(formatted, TOOL_VALIDATION_EXAMPLES.apply_edits)
    };
  }
  const plans = [];
  for (const item of mergedByPath.values()) {
    if (item.delete) {
      try {
        const st = await fs5.stat(item.writeTargetPath);
        if (st.isDirectory()) {
          errors.push(`${item.relPath}: cannot delete a directory`);
          continue;
        }
        const origRes = await readOverwriteOriginal(item.writeTargetPath, st.size, item.relPath);
        if (!origRes.ok) {
          errors.push(origRes.error);
          continue;
        }
        plans.push({
          absPath: item.absPath,
          created: false,
          existed: true,
          hunkCount: 1,
          isNoOp: false,
          kind: "delete",
          lineDelta: -countLines(origRes.buffer.toString("utf8")),
          newContent: "",
          originalBuffer: origRes.buffer,
          originalMode: st.mode & 4095,
          relPath: item.relPath,
          writeTargetPath: item.writeTargetPath
        });
      } catch (err) {
        errors.push(`${item.relPath}: ${err instanceof Error ? err.message : String(err)}`);
      }
      continue;
    }
    if (item.moveTo !== undefined) {
      const destAbs = resolvePath(item.moveTo, baseCwd);
      const destWriteTargetPath = await canonicalizeTargetPath(destAbs);
      const destRelPath = toPosixPath(path4.relative(baseCwd, destAbs)) || path4.basename(destAbs);
      if (isGitInternalPath(destAbs) || isGitInternalPath(destWriteTargetPath)) {
        errors.push(`${destRelPath}: refusing to modify Git internal metadata path (.git)`);
        continue;
      }
      if (destWriteTargetPath === item.writeTargetPath) {
        plans.push({
          absPath: item.absPath,
          created: false,
          destRelPath,
          destWriteTargetPath,
          existed: true,
          hunkCount: 0,
          isNoOp: true,
          kind: "move",
          lineDelta: 0,
          newContent: "",
          originalBuffer: null,
          originalMode: null,
          relPath: item.relPath,
          writeTargetPath: item.writeTargetPath
        });
        continue;
      }
      let srcBuffer;
      let srcMode;
      try {
        const st = await fs5.stat(item.writeTargetPath);
        if (st.isDirectory()) {
          errors.push(`${item.relPath}: cannot move a directory`);
          continue;
        }
        srcMode = st.mode & 4095;
        const origRes = await readOverwriteOriginal(item.writeTargetPath, st.size, item.relPath);
        if (!origRes.ok) {
          errors.push(origRes.error);
          continue;
        }
        srcBuffer = origRes.buffer;
      } catch (err) {
        errors.push(`${item.relPath}: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      let destExisted = false;
      let destOriginalBuffer = null;
      let destOriginalMode = null;
      try {
        const destSt = await fs5.stat(destWriteTargetPath);
        if (destSt.isDirectory()) {
          errors.push(`${destRelPath}: move destination is a directory`);
          continue;
        }
        destExisted = true;
        if (!item.overwrite) {
          errors.push(`${destRelPath}: move destination already exists (set overwrite: true to replace it)`);
          continue;
        }
        destOriginalMode = destSt.mode & 4095;
        const destOrig = await readOverwriteOriginal(destWriteTargetPath, destSt.size, destRelPath);
        if (!destOrig.ok) {
          errors.push(destOrig.error);
          continue;
        }
        destOriginalBuffer = destOrig.buffer;
      } catch (destErr) {
        if (destErr?.code !== "ENOENT") {
          errors.push(`${destRelPath}: ${destErr instanceof Error ? destErr.message : String(destErr)}`);
          continue;
        }
      }
      plans.push({
        absPath: item.absPath,
        created: false,
        destExisted,
        destOriginalBuffer,
        destOriginalMode,
        destRelPath,
        destWriteTargetPath,
        existed: true,
        hunkCount: 1,
        isNoOp: false,
        kind: "move",
        lineDelta: 0,
        newContent: "",
        originalBuffer: srcBuffer,
        originalMode: srcMode,
        relPath: item.relPath,
        writeTargetPath: item.writeTargetPath
      });
      continue;
    }
    if (item.create !== undefined) {
      let exists = false;
      let originalBuffer = null;
      let originalMode = null;
      let originalSymlinkTarget = null;
      try {
        const lst = await fs5.lstat(item.writeTargetPath);
        if (lst.isSymbolicLink()) {
          try {
            const st = await fs5.stat(item.writeTargetPath);
            if (st.isDirectory()) {
              errors.push(`${item.relPath}: target path is a directory`);
              continue;
            }
            exists = true;
            if (!item.overwrite) {
              errors.push(`${item.relPath}: file already exists (set overwrite: true to replace it)`);
              continue;
            }
            originalMode = st.mode & 4095;
            const origRes = await readOverwriteOriginal(item.writeTargetPath, st.size, item.relPath);
            if (!origRes.ok) {
              errors.push(origRes.error);
              continue;
            }
            originalBuffer = origRes.buffer;
          } catch (statErr) {
            if (statErr?.code === "ENOENT") {
              exists = true;
              if (!item.overwrite) {
                errors.push(`${item.relPath}: dangling symlink already exists (set overwrite: true to replace it)`);
                continue;
              }
              originalSymlinkTarget = await fs5.readlink(item.writeTargetPath);
            } else {
              errors.push(`${item.relPath}: ${statErr instanceof Error ? statErr.message : String(statErr)}`);
              continue;
            }
          }
        } else {
          const st = await fs5.stat(item.writeTargetPath);
          if (st.isDirectory()) {
            errors.push(`${item.relPath}: target path is a directory`);
            continue;
          }
          exists = true;
          if (!item.overwrite) {
            errors.push(`${item.relPath}: file already exists (set overwrite: true to replace it)`);
            continue;
          }
          originalMode = st.mode & 4095;
          const origRes = await readOverwriteOriginal(item.writeTargetPath, st.size, item.relPath);
          if (!origRes.ok) {
            errors.push(origRes.error);
            continue;
          }
          originalBuffer = origRes.buffer;
        }
      } catch (err) {
        if (err?.code === "ENOENT") {
          exists = false;
          originalBuffer = null;
          originalMode = null;
        } else {
          errors.push(`${item.relPath}: ${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
      }
      const originalHadBom = originalBuffer ? hasUtf8Bom(originalBuffer) : false;
      const oldLines = originalBuffer ? countLines((originalHadBom ? originalBuffer.subarray(3) : originalBuffer).toString("utf8")) : 0;
      const newContent = originalHadBom && !item.create.startsWith("\uFEFF") ? `\uFEFF${item.create}` : item.create;
      const createBody = item.create.startsWith("\uFEFF") ? item.create.slice(1) : item.create;
      const newLines = countLines(createBody);
      const diffText = includeDiff ? buildCompactDiffForCreate(item.relPath, originalBuffer, createBody.replace(/\r\n/g, `
`), exists) : undefined;
      plans.push({
        absPath: item.absPath,
        created: !exists,
        diffText,
        existed: exists,
        hunkCount: 1,
        isNoOp: false,
        lineDelta: newLines - oldLines,
        newContent,
        originalBuffer,
        originalMode,
        originalSymlinkTarget,
        relPath: item.relPath,
        writeTargetPath: item.writeTargetPath
      });
      continue;
    }
    let fileData;
    try {
      fileData = await readTextFile(item.writeTargetPath);
    } catch (err) {
      errors.push(`${item.relPath}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    if (!isUtf8(fileData.rawBuffer)) {
      errors.push(`${item.relPath}: file is not valid UTF-8 (hunk edits would corrupt non-UTF-8 bytes; convert to UTF-8 first or rewrite the whole file with create + overwrite: true)`);
      continue;
    }
    const normalizedOriginal = fileData.rawContent.replace(/\r\n/g, `
`);
    const planned = planHunksForContent(normalizedOriginal, item.hunks, item.relPath);
    if (planned.errors.length > 0) {
      errors.push(...planned.errors);
      continue;
    }
    const normalizedUnchanged = planned.newNormalized === normalizedOriginal;
    let newContent = "";
    let isNoOp = normalizedUnchanged;
    if (!normalizedUnchanged) {
      const finalContent = fileData.mixedEol ? applySpansPreservingMixedEol(fileData.rawContent, normalizedOriginal.length, planned.spans, fileData.eol) : fileData.eol === `\r
` ? planned.newNormalized.replace(/\n/g, `\r
`) : planned.newNormalized;
      newContent = fileData.hasBom && !finalContent.startsWith("\uFEFF") ? `\uFEFF${finalContent}` : finalContent;
      isNoOp = Buffer.byteLength(newContent, "utf8") === fileData.rawBuffer.length && Buffer.from(newContent, "utf8").equals(fileData.rawBuffer);
    }
    const lineDelta = normalizedUnchanged ? 0 : countLines(planned.newNormalized) - countLines(normalizedOriginal);
    const diffText = includeDiff && !isNoOp ? buildCompactDiffForHunkPlans(item.relPath, normalizedOriginal, planned.spans) : undefined;
    plans.push({
      absPath: item.absPath,
      created: false,
      existed: true,
      hunkCount: planned.appliedMatches,
      isNoOp,
      lineDelta,
      newContent,
      originalBuffer: fileData.rawBuffer,
      originalMode: fileData.mode,
      relPath: item.relPath,
      writeTargetPath: item.writeTargetPath,
      ...planned.shiftedHunks.length > 0 ? { shiftedHunks: planned.shiftedHunks } : {},
      diffText
    });
  }
  const bestEffort = Boolean(input.bestEffort);
  if (errors.length > 0 && (!bestEffort || plans.length === 0)) {
    const heading = bestEffort ? "Edit aborted (0 files modified):" : "Atomic edit aborted (0 files modified):";
    const prefix = `${heading}
Retry the full corrected batch.`;
    const hasSchemaTypeError = errors.some((e) => e.includes("'target' must be") || e.includes("'replacement' must be") || e.includes("must be an object with 'target' and 'replacement'"));
    if (hasSchemaTypeError) {
      const exampleSuffix = `
Example: ${TOOL_VALIDATION_EXAMPLES.apply_edits}`;
      const exampleSuffixBytes = Buffer.byteLength(exampleSuffix, "utf8");
      const formatted = formatErrorBulletsWithinBytes(prefix, errors, DEFAULT_INLINE_MAX_BYTES - exampleSuffixBytes);
      return {
        isError: true,
        text: withValidationExample(formatted, TOOL_VALIDATION_EXAMPLES.apply_edits)
      };
    }
    return {
      isError: true,
      text: formatErrorBulletsWithinBytes(prefix, errors, DEFAULT_INLINE_MAX_BYTES)
    };
  }
  if (!input.dryRun) {
    try {
      await commitPlannedWrites(plans);
    } catch (err) {
      return {
        isError: true,
        text: `Write failed (changes rolled back): ${err instanceof Error ? err.message : String(err)}`
      };
    }
  }
  const summaryLines = plans.map((p) => {
    if (p.isNoOp) {
      return `- ${p.relPath}: unchanged (no-op: replacement identical to target)`;
    }
    const deltaStr = p.lineDelta >= 0 ? `+${p.lineDelta}` : `${p.lineDelta}`;
    const shiftedNote = p.shiftedHunks && p.shiftedHunks.length > 0 ? `; auto-shifted ${p.shiftedHunks.join(", ")}` : "";
    const action = p.kind === "delete" ? "deleted" : p.kind === "move" ? `moved -> ${p.destRelPath}` : p.created ? "created" : `updated (${p.hunkCount} match${p.hunkCount === 1 ? "" : "es"}${shiftedNote})`;
    return `- ${p.relPath}: ${action}, lines ${deltaStr}`;
  });
  const noOpCount = plans.filter((p) => p.isNoOp).length;
  const writtenCount = plans.length - noOpCount;
  if (bestEffort && errors.length > 0) {
    const totalFiles = mergedByPath.size;
    const failedFileCount = Math.max(1, totalFiles - plans.length);
    const unchangedSuffix = noOpCount > 0 ? `, ${noOpCount} unchanged` : "";
    const partialHeader = input.dryRun ? `Partial dry-run (${plans.length}/${totalFiles} file(s) valid; ${failedFileCount} file(s) failed):` : `Partial edit applied (${writtenCount}/${totalFiles} file(s) written${unchangedSuffix}; ${failedFileCount} file(s) failed — do NOT re-send applied files):`;
    return {
      isError: true,
      text: formatBestEffortPartialResult({
        dryRun: Boolean(input.dryRun),
        errors,
        maxBytes: DEFAULT_INLINE_MAX_BYTES,
        noOpCount,
        partialHeader,
        summaryLines,
        verifySkipped: Boolean(!input.dryRun && validatedVerify)
      })
    };
  }
  const header = input.dryRun ? `Dry run validated ${plans.length} file(s) (0 files modified):` : noOpCount > 0 ? `Applied edits to ${writtenCount} file(s) (${noOpCount} unchanged):` : `Applied edits to ${plans.length} file(s):`;
  const appliedFull = `${header}
${summaryLines.join(`
`)}`;
  if (!input.dryRun && validatedVerify) {
    const verifySpec = validatedVerify;
    const verifyCwd = verifySpec.cwd ? resolvePath(verifySpec.cwd, baseCwd) : baseCwd;
    const timeoutCandidate = verifySpec.timeoutSec ?? input.verifyTimeoutSec;
    const rawTimeoutSec = typeof timeoutCandidate === "number" || typeof timeoutCandidate === "string" && timeoutCandidate.trim() !== "" ? Number(timeoutCandidate) : 60;
    const timeoutMs = (Number.isFinite(rawTimeoutSec) ? Math.max(1, Math.min(MCP_CALL_BUDGET_SEC, Math.trunc(rawTimeoutSec))) : 60) * 1000;
    const rawMaxVerifyChars = Number(input.maxVerifyChars ?? 4000);
    const maxVerifyChars = Number.isFinite(rawMaxVerifyChars) ? Math.max(300, Math.min(7500, Math.trunc(rawMaxVerifyChars))) : 4000;
    const res = await runShellCommandAsync(verifySpec.command, {
      cwd: verifyCwd,
      timeoutMs
    });
    const status = res.timedOut ? "TIMEOUT" : res.error ? "ERROR" : res.exitCode === 0 ? "PASS" : `FAIL (${formatExitFailureLabel(res.exitCode, res.signal)})`;
    const verifyPrefix = `

Verify [${status} in ${res.durationMs}ms] \`${verifySpec.command}\`:
`;
    const preparedVerify = prepareCompactCommandOutput({
      error: res.error,
      exitCode: res.exitCode,
      signal: res.signal,
      stderr: res.stderr,
      stdout: res.stdout,
      timedOut: res.timedOut
    });
    const minApplied = `${header} (${formatAppliedSummaryCompact(summaryLines.length, noOpCount, false)}; list omitted to preserve verify diagnostics)`;
    const reservedForApplied = status === "PASS" ? Math.min(Buffer.byteLength(appliedFull, "utf8"), DEFAULT_INLINE_MAX_BYTES - 512) : Math.min(Buffer.byteLength(appliedFull, "utf8"), Buffer.byteLength(minApplied, "utf8"));
    const maxVerifyBodyBytes = Math.max(256, DEFAULT_INLINE_MAX_BYTES - reservedForApplied - Buffer.byteLength(verifyPrefix, "utf8"));
    const renderVerifyResponse = (bodyCharLimit, bodyByteLimit, totalByteLimit) => {
      let targetChars = Math.min(bodyCharLimit, bodyByteLimit);
      let rendered = renderPreparedCompactCommandOutput(preparedVerify, targetChars);
      let formatted = rendered.text;
      let verifyTruncated = rendered.truncated;
      for (let iter = 0;iter < 4; iter++) {
        const actualBytes = Buffer.byteLength(formatted, "utf8");
        if (actualBytes <= bodyByteLimit || targetChars <= 64)
          break;
        targetChars = Math.max(64, Math.floor(targetChars * (bodyByteLimit / actualBytes) * 0.94));
        rendered = renderPreparedCompactCommandOutput(preparedVerify, targetChars);
        formatted = rendered.text;
        if (rendered.truncated)
          verifyTruncated = true;
      }
      if (Buffer.byteLength(formatted, "utf8") > bodyByteLimit) {
        formatted = truncateHeadTailWithByteNotice(formatted, bodyByteLimit);
        verifyTruncated = true;
      }
      const verifySection = `${verifyPrefix}${formatted}`;
      const remainingAppliedBytes = totalByteLimit - Buffer.byteLength(verifySection, "utf8");
      const appliedSection = compactSummaryLinesToBytes(header, summaryLines, noOpCount, Math.max(64, remainingAppliedBytes));
      const combined = `${appliedSection}${verifySection}`;
      if (Buffer.byteLength(combined, "utf8") <= totalByteLimit) {
        return { appliedSection, text: combined, verifyTruncated };
      }
      return {
        appliedSection,
        text: truncateWithByteNotice(combined, totalByteLimit),
        verifyTruncated: true
      };
    };
    const initialVerify = renderVerifyResponse(maxVerifyChars, maxVerifyBodyBytes, DEFAULT_INLINE_MAX_BYTES);
    let finalText = initialVerify.text;
    let appliedSection = initialVerify.appliedSection;
    let spillFooter = "";
    if (initialVerify.verifyTruncated) {
      const rawOut = normalizeTerminalOutput(res.stdout);
      const rawErr = normalizeTerminalOutput(res.stderr);
      const rawCombined = [rawOut, rawErr].filter(Boolean).join(`
`);
      const rawVerifyBody = res.error ? `spawn error: ${res.error}` : res.timedOut ? rawCombined ? `TIMED OUT
${rawCombined}` : "TIMED OUT (no output)" : rawCombined || "(no output)";
      const rawVerifySpill = `Verify [${status} in ${res.durationMs}ms] \`${verifySpec.command}\`:
${rawVerifyBody}
`;
      const reservation = reserveSpill({
        availableBodyBytes: maxVerifyBodyBytes,
        availableBodyChars: maxVerifyChars,
        minBodyBytes: 240,
        minBodyChars: 240,
        rawContent: rawVerifySpill,
        tool: "apply_edits",
        totalMaxBytes: DEFAULT_INLINE_MAX_BYTES,
        totalMaxChars: Math.min(maxVerifyChars, DEFAULT_INLINE_MAX_BYTES)
      });
      if (reservation) {
        const footer = reservation.commit();
        if (footer) {
          const reduced = renderVerifyResponse(maxVerifyChars - reservation.footerChars, maxVerifyBodyBytes - reservation.footerBytes, DEFAULT_INLINE_MAX_BYTES - reservation.footerBytes);
          const withFooter = `${reduced.text}${footer}`;
          if (Buffer.byteLength(withFooter, "utf8") <= DEFAULT_INLINE_MAX_BYTES) {
            finalText = reduced.text;
            spillFooter = footer;
            appliedSection = reduced.appliedSection;
          }
        }
      }
    }
    if (includeDiff && status === "PASS" && appliedSection === appliedFull) {
      const diffBlocks = plans.map((p) => p.diffText).filter((d) => Boolean(d));
      if (diffBlocks.length > 0) {
        const remaining = DEFAULT_INLINE_MAX_BYTES - Buffer.byteLength(finalText, "utf8") - Buffer.byteLength(spillFooter, "utf8") - 2;
        const packedDiff = packCompactDiffsWithinBudget(diffBlocks, remaining);
        if (packedDiff) {
          finalText = `${finalText}

${packedDiff}`;
        }
      }
    }
    return {
      isError: false,
      text: spillFooter ? `${finalText}${spillFooter}` : finalText
    };
  }
  if (includeDiff) {
    const diffBlocks = plans.map((p) => p.diffText).filter((d) => Boolean(d));
    const appliedBytes = Buffer.byteLength(appliedFull, "utf8");
    if (diffBlocks.length > 0 && appliedBytes <= DEFAULT_INLINE_MAX_BYTES) {
      const remaining = DEFAULT_INLINE_MAX_BYTES - appliedBytes - 2;
      const packedDiff = packCompactDiffsWithinBudget(diffBlocks, remaining);
      if (packedDiff) {
        return {
          isError: false,
          text: `${appliedFull}

${packedDiff}`
        };
      }
    }
  }
  return {
    isError: false,
    text: truncateWithByteNotice(appliedFull, DEFAULT_INLINE_MAX_BYTES)
  };
}

// src/tools/batch-search.ts
import { promises as fs6 } from "node:fs";
import path6 from "node:path";

// src/utils/fuzzy-match.ts
function findContiguousIndex(haystack, needle) {
  const maxStart = haystack.length - needle.length;
  for (let start = 0;start <= maxStart; start++) {
    let matched = true;
    for (let offset = 0;offset < needle.length; offset++) {
      if (haystack[start + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched)
      return start;
  }
  return -1;
}
function isAscii(text) {
  for (let i = 0;i < text.length; i++) {
    if (text.charCodeAt(i) > 127)
      return false;
  }
  return true;
}
function subsequenceCost(needle, haystack) {
  if (!needle)
    return 2147483647;
  if (isAscii(needle) && isAscii(haystack)) {
    const query = needle.toLowerCase();
    const lowered = haystack.toLowerCase();
    const contiguousAt = lowered.indexOf(query);
    if (contiguousAt >= 0) {
      return contiguousAt === 0 ? -100 : -60 + Math.min(25, contiguousAt);
    }
    let cursor = 0;
    let first = -1;
    let last = -1;
    const hLen = lowered.length;
    for (let i = 0;i < query.length; i++) {
      const targetCode = query.charCodeAt(i);
      while (cursor < hLen && lowered.charCodeAt(cursor) !== targetCode)
        cursor++;
      if (cursor === hLen)
        return;
      if (first < 0)
        first = cursor;
      last = cursor++;
    }
    return Math.max(0, last - first + 1 - query.length) - (first === 0 ? 20 : 0);
  }
  const lowered = [...haystack.toLowerCase()];
  const query = [...needle.toLowerCase()];
  const contiguousAt = findContiguousIndex(lowered, query);
  if (contiguousAt >= 0) {
    return contiguousAt === 0 ? -100 : -60 + Math.min(25, contiguousAt);
  }
  let cursor = 0;
  let first = -1;
  let last = -1;
  for (const ch of query) {
    while (cursor < lowered.length && lowered[cursor] !== ch)
      cursor++;
    if (cursor === lowered.length)
      return;
    if (first < 0)
      first = cursor;
    last = cursor++;
  }
  return Math.max(0, last - first + 1 - query.length) - (first === 0 ? 20 : 0);
}
function scoreSubsequence(query, target) {
  const cost = subsequenceCost(query, target);
  return cost === undefined ? -1 : Math.max(1, 1000 - cost);
}
function fuzzyScorePath(query, candidatePosix) {
  const trimmed = query.trim().replace(/\\/g, "/");
  if (!trimmed)
    return -1;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const slashIdx = candidatePosix.lastIndexOf("/");
  const basename = slashIdx === -1 ? candidatePosix : candidatePosix.slice(slashIdx + 1);
  let totalScore = 0;
  for (const token of tokens) {
    const fullScore = scoreSubsequence(token, candidatePosix);
    if (fullScore < 0)
      return -1;
    const baseScore = !token.includes("/") ? scoreSubsequence(token, basename) : -1;
    totalScore += baseScore >= 0 ? Math.max(fullScore, baseScore + 45) : fullScore;
    if (basename.toLowerCase() === token.toLowerCase())
      totalScore += 60;
  }
  return totalScore;
}
function rankFuzzyPaths(query, candidates, maxResults) {
  const scored = [];
  for (const candidate of candidates) {
    const score = fuzzyScorePath(query, candidate);
    if (score >= 0)
      scored.push({ path: candidate, score });
  }
  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    matches: scored.slice(0, maxResults),
    totalMatched: scored.length
  };
}

// src/tools/read-slices.ts
import path5 from "node:path";
function isRegexStartContext(line, slashIdx) {
  let j = slashIdx - 1;
  while (j >= 0 && /\s/.test(line[j]))
    j--;
  if (j < 0)
    return true;
  const prev = line[j];
  if ("=(,:![&|?{};~+-*%^<>".includes(prev))
    return true;
  let k = j;
  while (k >= 0 && /[A-Za-z0-9_$]/.test(line[k]))
    k--;
  const word = line.slice(k + 1, j + 1);
  return word === "return" || word === "case" || word === "throw" || word === "in" || word === "of" || word === "typeof" || word === "void" || word === "delete" || word === "new";
}
function isJsxSelfClosingSlash(line, slashIdx) {
  if (line[slashIdx + 1] !== ">")
    return false;
  let j = slashIdx - 1;
  while (j >= 0 && /\s/.test(line[j]))
    j--;
  if (j >= 0 && line[j] !== "}")
    return false;
  return line[slashIdx + 2] !== "/";
}
function scanBracesOnLine(line, state, lang, ignoreBracesInParensBeforeOpen = false, alreadySeenOpen = false) {
  let open = 0;
  let close = 0;
  let openParen = 0;
  let closeParen = 0;
  let parenDepth = state.parenDepth ?? 0;
  let seenOpen = alreadySeenOpen;
  let inSingle = false;
  let inDouble = false;
  let inRegex = false;
  let inRegexClass = false;
  let escape = false;
  let lastCodeChar = "";
  for (let i = 0;i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    if (state.inBlockComment) {
      if (ch === "*" && next === "/") {
        state.inBlockComment = false;
        i++;
      }
      continue;
    }
    if (escape) {
      escape = false;
      continue;
    }
    if (inRegex) {
      if (ch === "\\") {
        escape = true;
      } else if (ch === "[") {
        inRegexClass = true;
      } else if (ch === "]") {
        inRegexClass = false;
      } else if (ch === "/" && !inRegexClass) {
        inRegex = false;
        lastCodeChar = "/";
      }
      continue;
    }
    if (state.inBacktick) {
      if (ch === "\\" && lang !== "go") {
        escape = true;
      } else if (ch === "`") {
        state.inBacktick = false;
        lastCodeChar = "`";
      } else if (lang === "js" && ch === "$" && next === "{") {
        state.inBacktick = false;
        state.templateExprStack.push(0);
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "\\")
        escape = true;
      else if (ch === "'") {
        inSingle = false;
        lastCodeChar = "'";
      }
      continue;
    }
    if (inDouble) {
      if (ch === "\\")
        escape = true;
      else if (ch === '"') {
        inDouble = false;
        lastCodeChar = '"';
      }
      continue;
    }
    if (lang === "shell" && ch === "#" && (i === 0 || /[\s;&|()]/.test(line[i - 1]))) {
      break;
    }
    if ((lang === "js" || lang === "c" || lang === "go" || lang === "rust") && ch === "/" && next === "/")
      break;
    if ((lang === "js" || lang === "c" || lang === "go" || lang === "rust") && ch === "/" && next === "*") {
      state.inBlockComment = true;
      i++;
      continue;
    }
    if (lang === "js" && ch === "/" && next !== "/" && next !== "*" && !isJsxSelfClosingSlash(line, i) && line[i - 1] !== "<" && isRegexStartContext(line, i)) {
      inRegex = true;
      inRegexClass = false;
      continue;
    }
    if (ch === "'" && lang !== "json") {
      if (lang === "rust") {
        if (next === "\\" || line[i + 2] === "'") {
          inSingle = true;
        }
        continue;
      }
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "`" && (lang === "js" || lang === "c" || lang === "go")) {
      state.inBacktick = true;
      continue;
    }
    if (ch === "{") {
      if (state.templateExprStack.length > 0) {
        state.templateExprStack[state.templateExprStack.length - 1] += 1;
      } else if (!(ignoreBracesInParensBeforeOpen && !seenOpen && parenDepth > 0)) {
        open++;
        seenOpen = true;
      }
      lastCodeChar = "{";
    } else if (ch === "}") {
      if (state.templateExprStack.length > 0) {
        const top = state.templateExprStack[state.templateExprStack.length - 1];
        if (top === 0) {
          state.templateExprStack.pop();
          state.inBacktick = true;
        } else {
          state.templateExprStack[state.templateExprStack.length - 1] = top - 1;
        }
      } else if (!(ignoreBracesInParensBeforeOpen && !seenOpen && parenDepth > 0)) {
        close++;
      }
      lastCodeChar = "}";
    } else if (ch === "(") {
      openParen++;
      parenDepth++;
      lastCodeChar = "(";
    } else if (ch === ")") {
      closeParen++;
      parenDepth = Math.max(0, parenDepth - 1);
      lastCodeChar = ")";
    } else if (!/\s/.test(ch)) {
      lastCodeChar = ch;
    }
  }
  state.parenDepth = parenDepth;
  return {
    close,
    closeParen,
    endsWithSemi: lastCodeChar === ";",
    lastCodeChar,
    open,
    openParen
  };
}
function findBraceBlockEnd(lines, startIdx, lang = "c") {
  let depth = 0;
  let seenOpen = false;
  const state = {
    inBacktick: false,
    inBlockComment: false,
    parenDepth: 0,
    templateExprStack: []
  };
  const maxScan = Math.min(lines.length, startIdx + 2000);
  for (let i = startIdx;i < maxScan; i++) {
    const { open, close, endsWithSemi, lastCodeChar } = scanBracesOnLine(lines[i], state, lang, lang === "js" || lang === "go", seenOpen);
    if (open > 0)
      seenOpen = true;
    depth += open - close;
    if (seenOpen && depth <= 0) {
      if (lang === "js" && lastCodeChar === ">" && i <= startIdx + 12) {
        seenOpen = false;
        depth = 0;
        continue;
      }
      return i + 1;
    }
    if (!seenOpen && (state.parenDepth ?? 0) <= 0 && endsWithSemi) {
      return i + 1;
    }
    if (!seenOpen && i > startIdx + 40) {
      return startIdx + 1;
    }
  }
  return seenOpen ? Math.min(lines.length, maxScan) : startIdx + 1;
}
function findTypeAliasEnd(lines, startIdx) {
  const firstLine = lines[startIdx] ?? "";
  const eqIdx = firstLine.indexOf("=");
  const rhs = eqIdx >= 0 ? firstLine.slice(eqIdx + 1) : firstLine;
  const state = {
    inBacktick: false,
    inBlockComment: false,
    parenDepth: 0,
    templateExprStack: []
  };
  const firstScan = scanBracesOnLine(rhs, state, "js");
  if (firstScan.open > firstScan.close) {
    return findBraceBlockEnd(lines, startIdx, "js");
  }
  if (firstScan.endsWithSemi && firstScan.openParen <= firstScan.closeParen) {
    return startIdx + 1;
  }
  let endIdx = startIdx;
  let parenBal = firstScan.openParen - firstScan.closeParen;
  let prevLast = firstScan.lastCodeChar;
  const maxScan = Math.min(lines.length - 1, startIdx + 40);
  while (endIdx < maxScan) {
    const nextLine = lines[endIdx + 1] ?? "";
    const nextTrim = nextLine.trim();
    if (!nextTrim)
      break;
    const isContinuation = parenBal > 0 || prevLast === "=" || prevLast === "|" || prevLast === "&" || prevLast === "?" || prevLast === ":" || /^[ \t]+(?:[|&?:]|\w+\s*\?*:)/.test(nextLine);
    if (!isContinuation)
      break;
    endIdx++;
    const scan = scanBracesOnLine(nextLine, state, "js");
    if (scan.open > scan.close) {
      return findBraceBlockEnd(lines, endIdx, "js");
    }
    parenBal += scan.openParen - scan.closeParen;
    prevLast = scan.lastCodeChar;
    if (scan.endsWithSemi && parenBal <= 0)
      break;
  }
  return endIdx + 1;
}
function findParenCallEnd(lines, startIdx) {
  const state = {
    inBacktick: false,
    inBlockComment: false,
    parenDepth: 0,
    templateExprStack: []
  };
  let seenParen = false;
  const maxScan = Math.min(lines.length, startIdx + 400);
  for (let i = startIdx;i < maxScan; i++) {
    const { openParen } = scanBracesOnLine(lines[i], state, "js");
    if (openParen > 0)
      seenParen = true;
    if (seenParen && (state.parenDepth ?? 0) <= 0) {
      return i + 1;
    }
  }
  return startIdx + 1;
}
function hasArrowOrBraceWithin(lines, startIdx, maxLookahead = 12) {
  const state = {
    inBacktick: false,
    inBlockComment: false,
    templateExprStack: []
  };
  let parenDepth = 0;
  let seenParen = false;
  let hasArrow = false;
  const end = Math.min(lines.length, startIdx + maxLookahead);
  for (let i = startIdx;i < end; i++) {
    const line = lines[i];
    const { open, openParen, closeParen, endsWithSemi } = scanBracesOnLine(line, state, "js");
    if (openParen > 0)
      seenParen = true;
    parenDepth += openParen - closeParen;
    if (line.includes("=>"))
      hasArrow = true;
    if (open > 0 && (!seenParen || parenDepth <= 0)) {
      return { hasArrow, hasBrace: true };
    }
    if (seenParen && parenDepth <= 0 && endsWithSemi) {
      return { hasArrow, hasBrace: false };
    }
  }
  return { hasArrow, hasBrace: false };
}
function extractTsJsSymbols(lines) {
  const symbols = [];
  const patterns = [
    {
      kind: "class",
      nameGroup: 1,
      re: /^(?:export\s+(?:default\s+)?)?(?:declare\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/
    },
    {
      kind: "interface",
      nameGroup: 1,
      re: /^(?:export\s+)?(?:declare\s+)?interface\s+([A-Za-z_$][\w$]*)/
    },
    {
      kind: "type",
      nameGroup: 1,
      re: /^(?:export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*=/
    },
    {
      kind: "enum",
      nameGroup: 1,
      re: /^(?:export\s+)?(?:declare\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/
    },
    {
      kind: "function",
      nameGroup: 1,
      re: /^(?:export\s+(?:default\s+)?)?(?:declare\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/
    },
    {
      kind: "function",
      nameGroup: 1,
      re: /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/
    }
  ];
  const multilineArrowStartRe = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?\(/;
  const methodHeaderRe = /^([ \t]{1,4})(?:(?:public|private|protected|static|readonly|override|abstract|async|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(/;
  const controlKeywords = new Set([
    "if",
    "for",
    "while",
    "switch",
    "catch",
    "else",
    "try",
    "return",
    "new",
    "throw",
    "await",
    "super",
    "typeof",
    "delete"
  ]);
  const routeRegisterRe = /^[ \t]{1,6}(?:app|router|server|fastify)\.(get|post|put|patch|delete|all|route)\s*(?:<[^>]*>)?\s*\(\s*['"`]([^'"`]+)['"`]/;
  const testSuiteRe = /^(?:describe|suite)(?:\.(?:only|skip))?\s*\(\s*['"`]([^'"`]+)['"`]/;
  const testCaseRe = /^[ \t]{0,4}(?:it|test)(?:\.(?:only|skip))?\s*\(\s*['"`]([^'"`]+)['"`]/;
  let currentClassEnd = -1;
  let currentClassIndent = -1;
  let currentFnEnd = -1;
  let currentSuiteEnd = -1;
  const commentState = {
    inBacktick: false,
    inBlockComment: false,
    templateExprStack: []
  };
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const wasInComment = commentState.inBlockComment;
    const wasInBacktick = commentState.inBacktick;
    scanBracesOnLine(line, commentState, "js");
    if (wasInComment || wasInBacktick)
      continue;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
      continue;
    }
    let matchedTop = false;
    if (!line.startsWith(" ") && !line.startsWith("\t")) {
      for (const p of patterns) {
        const m = p.re.exec(line);
        if (m && m[p.nameGroup]) {
          const endLine = p.kind === "type" ? findTypeAliasEnd(lines, i) : findBraceBlockEnd(lines, i, "js");
          symbols.push({
            depth: 0,
            endLine,
            kind: p.kind,
            name: m[p.nameGroup],
            startLine: i + 1
          });
          if (p.kind === "class") {
            currentClassEnd = endLine;
            currentClassIndent = -1;
          } else if (p.kind === "function" && endLine - (i + 1) >= 40) {
            currentFnEnd = endLine;
          }
          matchedTop = true;
          break;
        }
      }
      if (!matchedTop) {
        const ma = multilineArrowStartRe.exec(line);
        if (ma && ma[1]) {
          const { hasArrow } = hasArrowOrBraceWithin(lines, i, 12);
          if (hasArrow) {
            const endLine = findBraceBlockEnd(lines, i, "js");
            symbols.push({
              depth: 0,
              endLine,
              kind: "function",
              name: ma[1],
              startLine: i + 1
            });
            if (endLine - (i + 1) >= 40) {
              currentFnEnd = endLine;
            }
            matchedTop = true;
          }
        }
      }
      if (!matchedTop) {
        const ms = testSuiteRe.exec(line);
        if (ms && ms[1]) {
          const endLine = findParenCallEnd(lines, i);
          symbols.push({
            depth: 0,
            endLine,
            kind: "suite",
            name: ms[1].slice(0, 64),
            startLine: i + 1
          });
          currentSuiteEnd = endLine;
          matchedTop = true;
        }
      }
    }
    if (!matchedTop && i + 1 <= currentClassEnd) {
      const mm = methodHeaderRe.exec(line);
      if (mm && mm[1] && mm[2] && !controlKeywords.has(mm[2])) {
        const indentWidth = mm[1].replace(/\t/g, "  ").length;
        if (currentClassIndent === -1) {
          currentClassIndent = indentWidth;
        }
        if (indentWidth === currentClassIndent) {
          const { hasBrace } = hasArrowOrBraceWithin(lines, i, 10);
          if (hasBrace) {
            const endLine = findBraceBlockEnd(lines, i, "js");
            symbols.push({
              depth: 1,
              endLine,
              kind: "method",
              name: mm[2],
              startLine: i + 1
            });
          }
        }
      }
    } else if (!matchedTop && i + 1 <= currentFnEnd) {
      const mr = routeRegisterRe.exec(line);
      if (mr && mr[1] && mr[2]) {
        const endLine = findParenCallEnd(lines, i);
        symbols.push({
          depth: 1,
          endLine,
          kind: "route",
          name: `${mr[1].toUpperCase()} ${mr[2]}`,
          startLine: i + 1
        });
      }
    } else if (!matchedTop) {
      const mt = testCaseRe.exec(line);
      if (mt && mt[1]) {
        const endLine = findParenCallEnd(lines, i);
        symbols.push({
          depth: i + 1 <= currentSuiteEnd ? 1 : 0,
          endLine,
          kind: "test",
          name: mt[1].slice(0, 64),
          startLine: i + 1
        });
      }
    }
  }
  return symbols;
}
function isPythonFStringPrefix(line, quoteIdx) {
  let k = quoteIdx - 1;
  while (k >= 0 && /[A-Za-z]/.test(line[k]))
    k--;
  if (k >= 0 && /[0-9_]/.test(line[k]))
    return false;
  const prefix = line.slice(k + 1, quoteIdx).toLowerCase();
  return prefix === "f" || prefix === "fr" || prefix === "rf";
}
function extractPythonSymbols(lines) {
  const symbols = [];
  const re = /^([ \t]*)(async\s+def|def|class)\s+([A-Za-z_]\w*)/;
  const indentOf = (l) => (/^[ \t]*/.exec(l)?.[0] ?? "").replace(/\t/g, "    ").length;
  const isContinuation = new Array(lines.length).fill(false);
  const inStringContinuation = new Array(lines.length).fill(false);
  let activeQuote = null;
  let activeSingleQuote = null;
  let activeSingleIsFString = false;
  let bracketDepth = 0;
  let backslashContinued = false;
  const fExprStack = [];
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    inStringContinuation[i] = activeQuote !== null || activeSingleQuote !== null || backslashContinued;
    if (!inStringContinuation[i] && (bracketDepth > 0 || fExprStack.length > 0) && re.test(line)) {
      bracketDepth = 0;
      fExprStack.length = 0;
      const defIndent = indentOf(line);
      for (let k = i - 1;k >= 0; k--) {
        if (inStringContinuation[k])
          break;
        const t = lines[k].trim();
        if (!t || t.startsWith("#")) {
          isContinuation[k] = false;
          continue;
        }
        if (t.startsWith("@") && indentOf(lines[k]) === defIndent) {
          isContinuation[k] = false;
          continue;
        }
        break;
      }
    }
    isContinuation[i] = inStringContinuation[i] || bracketDepth > 0 || fExprStack.length > 0;
    backslashContinued = false;
    let j = 0;
    while (j < line.length) {
      if (activeQuote) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line.startsWith(activeQuote, j)) {
          activeQuote = null;
          j += 3;
          continue;
        }
        j++;
      } else if (activeSingleQuote) {
        if (line[j] === "\\") {
          if (j === line.length - 1) {
            backslashContinued = true;
            break;
          }
          j += 2;
          continue;
        }
        if (activeSingleIsFString) {
          if (line[j] === "{") {
            if (line[j + 1] === "{") {
              j += 2;
              continue;
            }
            fExprStack.push({
              baseBracketDepth: bracketDepth,
              braceDepth: 1,
              quote: activeSingleQuote
            });
            activeSingleQuote = null;
            activeSingleIsFString = false;
            j++;
            continue;
          }
          if (line[j] === "}" && line[j + 1] === "}") {
            j += 2;
            continue;
          }
        }
        if (line[j] === activeSingleQuote) {
          activeSingleQuote = null;
          activeSingleIsFString = false;
          j++;
          continue;
        }
        j++;
      } else {
        if (line[j] === "#")
          break;
        if (line.startsWith('"""', j)) {
          activeQuote = '"""';
          j += 3;
          continue;
        }
        if (line.startsWith("'''", j)) {
          activeQuote = "'''";
          j += 3;
          continue;
        }
        if (line[j] === '"' || line[j] === "'") {
          activeSingleQuote = line[j] === '"' ? '"' : "'";
          activeSingleIsFString = isPythonFStringPrefix(line, j);
          j++;
          continue;
        }
        if (fExprStack.length > 0) {
          const top = fExprStack[fExprStack.length - 1];
          if (top.braceDepth === 1 && bracketDepth === top.baseBracketDepth && line[j] === ":" && line[j + 1] !== "=") {
            let specDepth = 1;
            j++;
            while (j < line.length && specDepth > 0) {
              if (line[j] === "\\") {
                j += 2;
                continue;
              }
              if (line[j] === "{")
                specDepth++;
              else if (line[j] === "}")
                specDepth--;
              j++;
            }
            if (specDepth === 0) {
              fExprStack.pop();
              activeSingleQuote = top.quote;
              activeSingleIsFString = true;
            }
            continue;
          }
          if (line[j] === "{") {
            top.braceDepth++;
            bracketDepth++;
            j++;
            continue;
          }
          if (line[j] === "}") {
            if (top.braceDepth === 1) {
              fExprStack.pop();
              activeSingleQuote = top.quote;
              activeSingleIsFString = true;
              j++;
              continue;
            }
            top.braceDepth--;
            bracketDepth = Math.max(0, bracketDepth - 1);
            j++;
            continue;
          }
        }
        if (line[j] === "(" || line[j] === "[" || line[j] === "{")
          bracketDepth++;
        else if (line[j] === ")" || line[j] === "]" || line[j] === "}") {
          bracketDepth = Math.max(0, bracketDepth - 1);
        } else if (line[j] === "\\" && j === line.length - 1)
          backslashContinued = true;
        j++;
      }
    }
    if (activeSingleQuote && !backslashContinued) {
      activeSingleQuote = null;
      activeSingleIsFString = false;
    }
  }
  const raw = [];
  for (let i = 0;i < lines.length; i++) {
    if (isContinuation[i])
      continue;
    const m = re.exec(lines[i]);
    if (!m)
      continue;
    const indent = m[1].replace(/\t/g, "    ").length;
    const kind = m[2] === "class" ? "class" : indent > 0 ? "method" : "function";
    raw.push({ defIdx: i, indent, kind, name: m[3] });
  }
  for (let idx = 0;idx < raw.length; idx++) {
    const item = raw[idx];
    let startIdx = item.defIdx;
    for (let j = item.defIdx - 1;j >= 0; j--) {
      if (isContinuation[j] || !lines[j].trim())
        continue;
      const trimmed = lines[j].trimStart();
      if (trimmed.startsWith("#"))
        continue;
      if (!trimmed.startsWith("@") || indentOf(lines[j]) !== item.indent)
        break;
      startIdx = j;
    }
    let endIdx = lines.length - 1;
    for (let j = item.defIdx + 1;j < lines.length; j++) {
      if (isContinuation[j])
        continue;
      const l = lines[j];
      const trimmed = l.trim();
      if (!trimmed || trimmed.startsWith("#"))
        continue;
      if (indentOf(l) <= item.indent) {
        endIdx = j - 1;
        break;
      }
    }
    while (endIdx > item.defIdx) {
      const trimmed = lines[endIdx].trim();
      if (trimmed && !(!isContinuation[endIdx] && trimmed.startsWith("#") && indentOf(lines[endIdx]) <= item.indent)) {
        break;
      }
      endIdx--;
    }
    symbols.push({
      depth: item.indent > 0 ? 1 : 0,
      endLine: endIdx + 1,
      kind: item.kind,
      name: item.name,
      startLine: startIdx + 1
    });
  }
  return symbols;
}
function stripLeadingGdAnnotations(text) {
  let rest = text;
  while (rest.startsWith("@")) {
    const m = /^@[A-Za-z_]\w*/.exec(rest);
    if (!m)
      break;
    let idx = m[0].length;
    while (idx < rest.length && (rest[idx] === " " || rest[idx] === "\t"))
      idx++;
    if (rest[idx] === "(") {
      let depth = 0;
      let quote = null;
      while (idx < rest.length) {
        const ch = rest[idx];
        if (quote) {
          if (ch === "\\") {
            idx += 2;
            continue;
          }
          if (ch === quote)
            quote = null;
        } else {
          if (ch === '"' || ch === "'")
            quote = ch;
          else if (ch === "(")
            depth++;
          else if (ch === ")") {
            depth--;
            if (depth === 0) {
              idx++;
              break;
            }
          }
        }
        idx++;
      }
    }
    while (idx < rest.length && (rest[idx] === " " || rest[idx] === "\t"))
      idx++;
    rest = rest.slice(idx);
  }
  return rest;
}
function extractGdScriptSymbols(rawLines) {
  const lines = rawLines.map((l, idx) => {
    const clean = l.endsWith("\r") ? l.slice(0, -1) : l;
    return idx === 0 ? clean.replace(/^\uFEFF/, "") : clean;
  });
  const info = new Array(lines.length);
  let activeTriple = null;
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const startsInTriple = activeTriple !== null;
    let openBrace = 0;
    let closeBrace = 0;
    let openParen = 0;
    let closeParen = 0;
    let hasCode = startsInTriple;
    let j = 0;
    while (j < line.length) {
      if (activeTriple) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line.startsWith(activeTriple, j)) {
          activeTriple = null;
          j += 3;
          continue;
        }
        j++;
      } else {
        const ch = line[j];
        if (ch === "#")
          break;
        if (line.startsWith('"""', j) || line.startsWith("'''", j)) {
          activeTriple = line.startsWith('"""', j) ? '"""' : "'''";
          hasCode = true;
          j += 3;
          continue;
        }
        if (ch === '"' || ch === "'") {
          hasCode = true;
          j++;
          while (j < line.length && line[j] !== ch) {
            if (line[j] === "\\")
              j += 2;
            else
              j++;
          }
          if (j < line.length)
            j++;
          continue;
        }
        if (ch !== " " && ch !== "\t") {
          hasCode = true;
          if (ch === "{")
            openBrace++;
          else if (ch === "}")
            closeBrace++;
          else if (ch === "(")
            openParen++;
          else if (ch === ")")
            closeParen++;
        }
        j++;
      }
    }
    info[i] = {
      closeBrace,
      closeParen,
      hasCode,
      openBrace,
      openParen,
      startsInTriple
    };
  }
  const raw = [];
  const classNameRe = /^class_name\s+([A-Za-z_]\w*)\b/;
  const classRe = /^class\s+([A-Za-z_]\w*)\b/;
  const funcRe = /^(?:static\s+)?func\s+([A-Za-z_]\w*)\s*\(/;
  const signalRe = /^signal\s+([A-Za-z_]\w*)\b/;
  const enumRe = /^enum(?:\s+([A-Za-z_]\w*))?\s*(?:\{|$|#)/;
  for (let i = 0;i < lines.length; i++) {
    if (info[i].startsInTriple)
      continue;
    const line = lines[i];
    const indentStr = /^[ \t]*/.exec(line)?.[0] ?? "";
    const afterIndent = line.slice(indentStr.length);
    if (!afterIndent || afterIndent.startsWith("#"))
      continue;
    const rest = stripLeadingGdAnnotations(afterIndent);
    if (!rest || rest.startsWith("#"))
      continue;
    const indent = indentStr.replace(/\t/g, "    ").length;
    let m = classNameRe.exec(rest);
    if (m && m[1]) {
      raw.push({ indent, name: m[1], rawKind: "class_name", startIdx: i });
      continue;
    }
    m = classRe.exec(rest);
    if (m && m[1]) {
      raw.push({ indent, name: m[1], rawKind: "class", startIdx: i });
      continue;
    }
    m = funcRe.exec(rest);
    if (m && m[1]) {
      raw.push({ indent, name: m[1], rawKind: "func", startIdx: i });
      continue;
    }
    m = signalRe.exec(rest);
    if (m && m[1]) {
      raw.push({ indent, name: m[1], rawKind: "signal", startIdx: i });
      continue;
    }
    m = enumRe.exec(rest);
    if (m) {
      if (!m[1] && info[i].openBrace === 0) {
        let nextCodeIdx = i + 1;
        while (nextCodeIdx < lines.length && !info[nextCodeIdx].hasCode) {
          nextCodeIdx++;
        }
        if (nextCodeIdx >= lines.length || info[nextCodeIdx].openBrace === 0) {
          continue;
        }
      }
      raw.push({
        indent,
        name: m[1] ?? "<anonymous>",
        rawKind: "enum",
        startIdx: i
      });
    }
  }
  const symbols = [];
  const classStack = [];
  for (const item of raw) {
    let endIdx = item.startIdx;
    if (item.rawKind === "class_name") {
      endIdx = item.startIdx;
    } else if (item.rawKind === "signal") {
      let parenDepth = info[item.startIdx].openParen - info[item.startIdx].closeParen;
      const maxSigScan = Math.min(lines.length - 1, item.startIdx + 40);
      while (parenDepth > 0 && endIdx < maxSigScan) {
        endIdx++;
        parenDepth += info[endIdx].openParen - info[endIdx].closeParen;
      }
      if (parenDepth > 0)
        endIdx = item.startIdx;
    } else if (item.rawKind === "enum") {
      let braceDepth = 0;
      let seenOpen = false;
      const maxEnumScan = Math.min(lines.length - 1, item.startIdx + 500);
      for (let k = item.startIdx;k <= maxEnumScan; k++) {
        const li = info[k];
        if (li.openBrace > 0)
          seenOpen = true;
        braceDepth += li.openBrace - li.closeBrace;
        if (seenOpen && braceDepth <= 0) {
          endIdx = k;
          break;
        }
        if (!seenOpen && k > item.startIdx && li.hasCode && li.openBrace === 0) {
          break;
        }
      }
      if (seenOpen && braceDepth > 0) {
        endIdx = maxEnumScan;
      }
    } else {
      let headerEndIdx = item.startIdx;
      let parenDepth = info[item.startIdx].openParen - info[item.startIdx].closeParen;
      const maxHeaderScan = Math.min(lines.length - 1, item.startIdx + 40);
      while (parenDepth > 0 && headerEndIdx < maxHeaderScan) {
        headerEndIdx++;
        parenDepth += info[headerEndIdx].openParen - info[headerEndIdx].closeParen;
      }
      if (parenDepth > 0)
        headerEndIdx = item.startIdx;
      endIdx = lines.length - 1;
      for (let j = headerEndIdx + 1;j < lines.length; j++) {
        if (info[j].startsInTriple)
          continue;
        const l = lines[j];
        const trimmed = l.trim();
        if (!trimmed || trimmed.startsWith("#"))
          continue;
        const curIndent = (/^[ \t]*/.exec(l)?.[0] ?? "").replace(/\t/g, "    ").length;
        if (curIndent <= item.indent) {
          endIdx = j - 1;
          break;
        }
      }
      while (endIdx > headerEndIdx) {
        if (info[endIdx].startsInTriple)
          break;
        const endLineStr = lines[endIdx];
        const endTrimmed = endLineStr.trim();
        if (!endTrimmed) {
          endIdx--;
          continue;
        }
        if (endTrimmed.startsWith("#")) {
          const commentIndent = (/^[ \t]*/.exec(endLineStr)?.[0] ?? "").replace(/\t/g, "    ").length;
          if (commentIndent <= item.indent) {
            endIdx--;
            continue;
          }
        }
        break;
      }
    }
    const startLine = item.startIdx + 1;
    const endLine = Math.max(startLine, endIdx + 1);
    while (classStack.length > 0 && (classStack[classStack.length - 1].endLine < startLine || classStack[classStack.length - 1].indent >= item.indent)) {
      classStack.pop();
    }
    const depth = classStack.length > 0 ? classStack.length : item.indent > 0 ? Math.max(1, Math.floor(item.indent / 4)) : 0;
    const kind = item.rawKind === "func" ? item.indent > 0 ? "method" : "function" : item.rawKind;
    symbols.push({
      depth,
      endLine,
      kind,
      name: item.name,
      startLine
    });
    if (item.rawKind === "class") {
      classStack.push({ endLine, indent: item.indent });
    }
  }
  return symbols;
}
function extractGoSymbols(lines) {
  const symbols = [];
  const funcRe = /^func\s+(?:\(([^)]+)\)\s+)?([A-Za-z_]\w*)/;
  const typeRe = /^type\s+([A-Za-z_]\w*(?:\[[^\]]*\])?)\s+(struct|interface)\b/;
  const commentState = {
    inBacktick: false,
    inBlockComment: false,
    templateExprStack: []
  };
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const wasInComment = commentState.inBlockComment;
    const wasInBacktick = commentState.inBacktick;
    scanBracesOnLine(line, commentState, "go");
    if (wasInComment || wasInBacktick)
      continue;
    const fm = funcRe.exec(line);
    if (fm && fm[2]) {
      const recv = fm[1]?.trim();
      const name = recv ? `(${recv}) ${fm[2]}` : fm[2];
      symbols.push({
        depth: 0,
        endLine: findBraceBlockEnd(lines, i, "go"),
        kind: recv ? "method" : "function",
        name,
        startLine: i + 1
      });
      continue;
    }
    const tm = typeRe.exec(line);
    if (tm && tm[1] && tm[2]) {
      symbols.push({
        depth: 0,
        endLine: findBraceBlockEnd(lines, i, "go"),
        kind: tm[2],
        name: tm[1],
        startLine: i + 1
      });
    }
  }
  return symbols;
}
function extractRustSymbols(lines) {
  const symbols = [];
  const re = /^([ \t]*)(?:pub(?:\([^)]*\))?\s+)?(?:(?:async|unsafe|const|extern(?:\s+"[^"]*")?)\s+)*(fn|struct|enum|trait|impl|mod)(?:\s+|\s*(?=<))([A-Za-z_<][\w:<>,+'&\s]*?)(?:\s*[({;]|$)/;
  const commentState = {
    inBacktick: false,
    inBlockComment: false,
    templateExprStack: []
  };
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const wasInComment = commentState.inBlockComment;
    scanBracesOnLine(line, commentState, "rust");
    if (wasInComment)
      continue;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*")) {
      continue;
    }
    const m = re.exec(line);
    if (!m || !m[2] || !m[3])
      continue;
    const indent = m[1].length;
    if (indent > 4)
      continue;
    symbols.push({
      depth: indent > 0 ? 1 : 0,
      endLine: findBraceBlockEnd(lines, i, "rust"),
      kind: m[2],
      name: m[3].trim(),
      startLine: i + 1
    });
  }
  return symbols;
}
function extractCLikeSymbols(lines) {
  const symbols = [];
  const typeRe = /^([ \t]{0,4})(?:(?:public|private|protected|internal|static|final|abstract|sealed|data|open|export|partial)\s+)*(class|interface|enum|struct|record|protocol|namespace)\s+([A-Za-z_]\w*)/;
  const kwFuncRe = /^([ \t]{0,4})(?:(?:public|private|protected|internal|static|final|override|virtual|inline|async|suspend|open|mutating)\s+)*(?:fun|func)\s+([A-Za-z_]\w*)/;
  const cMethodRe = /^([ \t]{0,4})(?:(?:public|private|protected|internal|static|final|abstract|override|virtual|inline|constexpr|extern|async|synchronized|native|unsigned|signed|const)\s+)*(?:[A-Za-z_~][\w:<>,[\]\s*&]*?\s+)([A-Za-z_~][\w:]*)\s*\([^;]*$/;
  const excludedNames = new Set([
    "if",
    "for",
    "while",
    "switch",
    "catch",
    "else",
    "return",
    "sizeof",
    "alignof",
    "decltype",
    "new",
    "delete",
    "throw",
    "typedef",
    "using",
    "case"
  ]);
  const commentState = {
    inBacktick: false,
    inBlockComment: false,
    templateExprStack: []
  };
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const wasInComment = commentState.inBlockComment;
    scanBracesOnLine(line, commentState, "c");
    if (wasInComment)
      continue;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("#")) {
      continue;
    }
    const tm = typeRe.exec(line);
    if (tm && tm[2] && tm[3]) {
      const indented = (tm[1]?.length ?? 0) > 0;
      symbols.push({
        depth: indented ? 1 : 0,
        endLine: findBraceBlockEnd(lines, i, "c"),
        kind: tm[2],
        name: tm[3],
        startLine: i + 1
      });
      continue;
    }
    const fm = kwFuncRe.exec(line);
    if (fm && fm[2]) {
      const indented = (fm[1]?.length ?? 0) > 0;
      symbols.push({
        depth: indented ? 1 : 0,
        endLine: findBraceBlockEnd(lines, i, "c"),
        kind: indented ? "method" : "function",
        name: fm[2],
        startLine: i + 1
      });
      continue;
    }
    const cm = cMethodRe.exec(line);
    if (cm && cm[2] && !excludedNames.has(cm[2]) && !trimmed.includes("=")) {
      const { hasBrace } = hasArrowOrBraceWithin(lines, i, 8);
      if (hasBrace) {
        const indented = (cm[1]?.length ?? 0) > 0;
        symbols.push({
          depth: indented ? 1 : 0,
          endLine: findBraceBlockEnd(lines, i, "c"),
          kind: indented ? "method" : "function",
          name: cm[2],
          startLine: i + 1
        });
      }
    }
  }
  return symbols;
}
function extractShellSymbols(lines) {
  const symbols = [];
  const re = /^(?:function\s+([A-Za-z_][\w-]*)\s*(?:\(\))?|([A-Za-z_][\w-]*)\s*\(\))\s*\{/;
  for (let i = 0;i < lines.length; i++) {
    const m = re.exec(lines[i]);
    if (!m)
      continue;
    const name = m[1] || m[2];
    if (!name)
      continue;
    symbols.push({
      depth: 0,
      endLine: findBraceBlockEnd(lines, i, "shell"),
      kind: "function",
      name,
      startLine: i + 1
    });
  }
  return symbols;
}
function extractMarkdownSymbols(lines) {
  const raw = [];
  let inFence = false;
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence)
      continue;
    const m = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line);
    if (m && m[1] && m[2]) {
      raw.push({ level: m[1].length, name: m[2], startLine: i + 1 });
    }
  }
  return raw.map((item, idx) => {
    let endLine = lines.length;
    for (let j = idx + 1;j < raw.length; j++) {
      if (raw[j].level <= item.level) {
        endLine = raw[j].startLine - 1;
        break;
      }
    }
    return {
      depth: item.level - 1,
      endLine: Math.max(item.startLine, endLine),
      kind: `h${item.level}`,
      name: item.name,
      startLine: item.startLine
    };
  });
}
function extractJsonYamlSymbols(lines, isJson) {
  const symbols = [];
  if (isJson) {
    let keyIndent = null;
    for (let i = 0;i < lines.length; i++) {
      const m = /^([ \t]+)"([^"]+)"\s*:/.exec(lines[i]);
      if (m && m[1] && m[2]) {
        if (keyIndent === null) {
          keyIndent = m[1];
        }
        if (m[1] === keyIndent) {
          symbols.push({
            depth: 0,
            endLine: i + 1,
            kind: "key",
            name: m[2],
            startLine: i + 1
          });
        }
      }
    }
    for (let idx = 0;idx < symbols.length; idx++) {
      const cur = symbols[idx];
      const nextStart = idx + 1 < symbols.length ? symbols[idx + 1].startLine - 1 : lines.length - 1;
      let endLine = Math.max(cur.startLine, nextStart);
      while (endLine > cur.startLine && /^\s*[}\]]?,?\s*$/.test(lines[endLine - 1] ?? "") && idx === symbols.length - 1) {
        endLine--;
      }
      cur.endLine = endLine;
    }
    return symbols;
  }
  const re = /^([A-Za-z0-9_.-]+)\s*:/;
  for (let i = 0;i < lines.length; i++) {
    const m = re.exec(lines[i]);
    if (m && m[1]) {
      symbols.push({
        depth: 0,
        endLine: i + 1,
        kind: "key",
        name: m[1],
        startLine: i + 1
      });
    }
  }
  for (let idx = 0;idx < symbols.length; idx++) {
    const cur = symbols[idx];
    let endLine = idx + 1 < symbols.length ? symbols[idx + 1].startLine - 1 : lines.length;
    while (endLine > cur.startLine && !(lines[endLine - 1] ?? "").trim()) {
      endLine--;
    }
    cur.endLine = Math.max(cur.startLine, endLine);
  }
  return symbols;
}
function extractCssSymbols(lines, compactOnly = false) {
  const symbols = [];
  const state = {
    inBacktick: false,
    inBlockComment: false,
    templateExprStack: []
  };
  let braceDepth = 0;
  const atRuleRe = /^@(layer|media|keyframes|supports|container|font-face|theme)\b([^{;]*)/i;
  const tokenBlockRe = /^(:root\b|html(?:\[[^\]]+\]|\.[A-Za-z_-][\w-]*)?(?=\s|[,{])|\[data-theme[^\]]*\]|body\b)[^{;]*\{/;
  const sectionCommentRe = /^\/\*\s*[=\-*#]*\s*([^*/=][^*/]{1,70}?)\s*[=\-*#]*\s*\*\/$/;
  for (let i = 0;i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const wasInComment = state.inBlockComment;
    if (!wasInComment && braceDepth === 0 && trimmed) {
      const cm = sectionCommentRe.exec(trimmed);
      if (cm && cm[1] && /[A-Za-z0-9\u4e00-\u9fff]/.test(cm[1])) {
        symbols.push({
          depth: 0,
          endLine: i + 1,
          kind: "section",
          name: cm[1].trim().slice(0, 64),
          startLine: i + 1
        });
      } else {
        const am = atRuleRe.exec(trimmed);
        if (am && am[1]) {
          const endLine = trimmed.includes("{") ? findBraceBlockEnd(lines, i, "c") : i + 1;
          const rest = (am[2] ?? "").trim().replace(/\s+/g, " ").slice(0, 56);
          symbols.push({
            depth: 0,
            endLine,
            kind: `@${am[1].toLowerCase()}`,
            name: rest || `@${am[1].toLowerCase()}`,
            startLine: i + 1
          });
        } else {
          const tm = tokenBlockRe.exec(trimmed);
          if (tm && tm[1]) {
            const endLine = findBraceBlockEnd(lines, i, "c");
            const header = trimmed.slice(0, trimmed.indexOf("{")).trim().replace(/\s+/g, " ").slice(0, 60);
            symbols.push({
              depth: 0,
              endLine,
              kind: "tokens",
              name: header || tm[1],
              startLine: i + 1
            });
          }
        }
      }
    }
    const { open, close } = scanBracesOnLine(line, state, "c");
    braceDepth = Math.max(0, braceDepth + open - close);
  }
  if (!compactOnly && symbols.length < 10) {
    const fallbackState = {
      inBacktick: false,
      inBlockComment: false,
      templateExprStack: []
    };
    let d = 0;
    let lastAddedLine = -999;
    const seen = new Set(symbols.map((s) => s.startLine));
    for (let i = 0;i < lines.length && symbols.length < 40; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      const wasInComment = fallbackState.inBlockComment;
      if (!wasInComment && d === 0 && !seen.has(i + 1) && i - lastAddedLine >= 10 && /^[.#[a-zA-Z*:]/.test(trimmed) && trimmed.includes("{") && !trimmed.startsWith("@")) {
        const sel = trimmed.slice(0, trimmed.indexOf("{")).trim().replace(/\s+/g, " ").slice(0, 60);
        if (sel) {
          const endLine = findBraceBlockEnd(lines, i, "c");
          symbols.push({
            depth: 0,
            endLine,
            kind: "rule",
            name: sel,
            startLine: i + 1
          });
          lastAddedLine = i;
        }
      }
      const { open, close } = scanBracesOnLine(line, fallbackState, "c");
      d = Math.max(0, d + open - close);
    }
    symbols.sort((a, b) => a.startLine - b.startLine);
  }
  return symbols;
}
var HTML_VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);
var HTML_RAW_SKIP_TAGS = new Set([
  "textarea",
  "title",
  "xmp",
  "noembed",
  "noframes"
]);
var HTML_SEMANTIC_TAGS = new Set([
  "head",
  "body",
  "header",
  "nav",
  "main",
  "aside",
  "section",
  "article",
  "footer",
  "form",
  "dialog",
  "template"
]);
var HTML_CONTAINER_TAGS = new Set([
  "div",
  "ul",
  "ol",
  "table",
  "fieldset",
  "details"
]);
var COMPONENT_LANDMARK_RE = /^(?:[A-Z][A-Za-z0-9]*\.)?(?:[A-Z][A-Za-z0-9]*)?(?:Modal|Drawer|Dialog|Panel|Tabs?|View|Page|Form)$/;
var MAX_HTML_DEPTH = 2;
var MAX_TAG_HEADER_SCAN = 8192;
function leadingWhitespaceCols(line, tabWidth = 4) {
  let cols = 0;
  for (let i = 0;i < line.length; i++) {
    const ch = line[i];
    if (ch === " ")
      cols += 1;
    else if (ch === "\t")
      cols += tabWidth;
    else
      break;
  }
  return cols;
}
function stripLeadingCols(line, colsToStrip, tabWidth = 4) {
  if (colsToStrip <= 0)
    return line;
  let cols = 0;
  let idx = 0;
  while (idx < line.length && cols < colsToStrip) {
    const ch = line[idx];
    if (ch === " ") {
      cols += 1;
      idx++;
    } else if (ch === "\t") {
      cols += tabWidth;
      idx++;
    } else {
      break;
    }
  }
  if (cols > colsToStrip) {
    return " ".repeat(cols - colsToStrip) + line.slice(idx);
  }
  return line.slice(idx);
}
function dedentBlockLines(lines, skipFirstLineForIndent = false) {
  const startIdx = skipFirstLineForIndent ? 1 : 0;
  let firstNonEmptyIndent = -1;
  let minPosCols = Infinity;
  for (let i = startIdx;i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim())
      continue;
    const cols = leadingWhitespaceCols(line);
    if (firstNonEmptyIndent === -1)
      firstNonEmptyIndent = cols;
    if (cols > 0 && cols < minPosCols)
      minPosCols = cols;
  }
  if (firstNonEmptyIndent <= 0 || !Number.isFinite(minPosCols) || minPosCols <= 0) {
    return lines;
  }
  return lines.map((line, idx) => {
    if (idx < startIdx || !line.trim())
      return line;
    return stripLeadingCols(line, minPosCols);
  });
}
function findMatchingBrace2(text, start, maxLookahead = 2000) {
  const limit = Math.min(text.length, start + maxLookahead);
  let depth = 0;
  let quote = null;
  let escape = false;
  for (let i = start;i < limit; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") {
        escape = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0)
        return i;
    }
  }
  return -1;
}
function findClosingMustache(text, start, maxLookahead = 2000) {
  const limit = Math.min(text.length, start + maxLookahead);
  let quote = null;
  let escape = false;
  for (let i = start + 2;i + 1 < limit; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (quote) {
      if (ch === "\\") {
        escape = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "}" && text[i + 1] === "}") {
      return i;
    }
  }
  return -1;
}
function parseHtmlAttrs(attrText) {
  const attrs = new Map;
  let vueSlot;
  let i = 0;
  const len = attrText.length;
  while (i < len) {
    while (i < len && /[\s/]/.test(attrText[i]))
      i++;
    if (i >= len)
      break;
    const nameStart = i;
    while (i < len && !/[\s=/>"'`]/.test(attrText[i]))
      i++;
    const rawName = attrText.slice(nameStart, i);
    if (!rawName) {
      i++;
      continue;
    }
    const lowerName = rawName.toLowerCase();
    if (!vueSlot && rawName.startsWith("#") && rawName.length > 1) {
      vueSlot = rawName.slice(1);
    } else if (!vueSlot && lowerName.startsWith("v-slot:") && rawName.length > 7) {
      vueSlot = rawName.slice(7);
    }
    while (i < len && /\s/.test(attrText[i]))
      i++;
    let value = "";
    if (i < len && attrText[i] === "=") {
      i++;
      while (i < len && /\s/.test(attrText[i]))
        i++;
      if (i < len) {
        const ch = attrText[i];
        if (ch === '"' || ch === "'") {
          const quote = ch;
          i++;
          const valStart = i;
          while (i < len && attrText[i] !== quote)
            i++;
          value = attrText.slice(valStart, i);
          if (i < len)
            i++;
        } else if (ch === "{") {
          const endBrace = findMatchingBrace2(attrText, i);
          if (endBrace >= 0) {
            value = attrText.slice(i, endBrace + 1);
            i = endBrace + 1;
          } else {
            const valStart = i;
            while (i < len && !/[\s/>]/.test(attrText[i]))
              i++;
            value = attrText.slice(valStart, i);
          }
        } else {
          const valStart = i;
          while (i < len && !/[\s/>]/.test(attrText[i]))
            i++;
          value = attrText.slice(valStart, i);
        }
      }
    }
    if (!attrs.has(lowerName)) {
      attrs.set(lowerName, value);
    }
  }
  return { attrs, vueSlot };
}
function normalizeInlineAttr(value, maxChars) {
  if (!value)
    return "";
  const compact = value.replace(/\s+/g, " ").trim();
  return compact ? sliceSafeChars(compact, maxChars) : "";
}
function formatHtmlTagLabel(displayTag, lowerTag, rawAttrs, parsed) {
  if (lowerTag === "script" || lowerTag === "style") {
    const compact = normalizeInlineAttr(rawAttrs, 40);
    return compact ? `<${lowerTag} ${compact}>` : `<${lowerTag}>`;
  }
  const idVal = normalizeInlineAttr(parsed.attrs.get("id"), 36);
  if (idVal) {
    return `<${displayTag} #${idVal}>`;
  }
  const testIdVal = normalizeInlineAttr(parsed.attrs.get("data-testid"), 36);
  if (testIdVal) {
    return `<${displayTag} data-testid="${testIdVal}">`;
  }
  const roleVal = normalizeInlineAttr(parsed.attrs.get("role"), 36);
  if (roleVal) {
    return `<${displayTag} role="${roleVal}">`;
  }
  const slotVal = normalizeInlineAttr(parsed.vueSlot, 36);
  if (lowerTag === "template" && slotVal) {
    return `<template #${slotVal}>`;
  }
  return `<${displayTag}>`;
}
function isJsScriptType(typeAttr) {
  if (typeAttr === undefined)
    return true;
  const mime = typeAttr.trim().toLowerCase().split(";")[0]?.trim() ?? "";
  return !mime || mime === "module" || mime === "text/javascript" || mime === "application/javascript" || mime === "text/ecmascript" || mime === "application/ecmascript" || mime === "text/typescript" || mime === "ts" || mime === "tsx" || mime === "jsx";
}
function isCommentDecorChar(ch) {
  return ch === "=" || ch === "-" || ch === "*" || ch === "#" || ch === "~" || ch === ":" || ch === " " || ch === "\t" || ch === "\r" || ch === `
`;
}
function extractCommentLandmark(inner) {
  let start = 0;
  let end = inner.length;
  while (start < end && isCommentDecorChar(inner[start]))
    start++;
  while (end > start && isCommentDecorChar(inner[end - 1]))
    end--;
  const cleaned = inner.slice(start, end);
  if (cleaned.length < 2 || cleaned.length > 60)
    return null;
  if (/[<>]/.test(cleaned))
    return null;
  if (/^(?:eslint|prettier|istanbul|c8|v8|@ts-)/i.test(cleaned))
    return null;
  if (!/[A-Za-z0-9\u4e00-\u9fff]/.test(cleaned))
    return null;
  return cleaned;
}
function extractTemplateSymbols(rawLines, mode = "html") {
  if (rawLines.length === 0)
    return [];
  const lines = rawLines[0].startsWith("\uFEFF") ? [rawLines[0].slice(1), ...rawLines.slice(1)] : rawLines;
  const text = lines.join(`
`);
  const lineStarts = new Array(lines.length);
  let acc = 0;
  for (let idx = 0;idx < lines.length; idx++) {
    lineStarts[idx] = acc;
    acc += lines[idx].length + 1;
  }
  const offsetToLineIdx = (pos) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (lineStarts[mid] <= pos)
        lo = mid;
      else
        hi = mid - 1;
    }
    return lo;
  };
  const symbols = [];
  const stack = [];
  const stackTagCounts = new Map;
  const pushFrame = (frame) => {
    stack.push(frame);
    stackTagCounts.set(frame.lowerTag, (stackTagCounts.get(frame.lowerTag) ?? 0) + 1);
  };
  const popFrame = () => {
    const frame = stack.pop();
    const prev = stackTagCounts.get(frame.lowerTag) ?? 0;
    if (prev <= 1)
      stackTagCounts.delete(frame.lowerTag);
    else
      stackTagCounts.set(frame.lowerTag, prev - 1);
    return frame;
  };
  let emittedCount = 0;
  let noCloseSingle = false;
  let noCloseDouble = false;
  let noCloseScript = false;
  let noCloseStyle = false;
  let noCloseBodyBrace = false;
  let noCloseMustache = false;
  const noCloseRawSkip = new Set;
  let nextRightBrace = text.indexOf("}");
  let nextCloseMustache = mode === "vue" ? text.indexOf("}}") : -1;
  let i = 0;
  const len = text.length;
  while (i < len) {
    const lt = text.indexOf("<", i);
    if (lt < 0)
      break;
    if (mode === "svelte" && !noCloseBodyBrace) {
      const bracePos = text.indexOf("{", i);
      if (bracePos >= 0 && bracePos < lt) {
        if (nextRightBrace !== -1 && nextRightBrace < bracePos) {
          nextRightBrace = text.indexOf("}", bracePos);
        }
        if (nextRightBrace === -1) {
          noCloseBodyBrace = true;
        } else if (nextRightBrace < bracePos + 2000) {
          const endBrace = findMatchingBrace2(text, bracePos);
          if (endBrace >= 0) {
            i = endBrace + 1;
            continue;
          }
          i = bracePos + 1;
          continue;
        } else if (nextRightBrace < lt) {
          i = nextRightBrace + 1;
          continue;
        }
      }
    } else if (mode === "vue" && !noCloseMustache) {
      const mustachePos = text.indexOf("{{", i);
      if (mustachePos >= 0 && mustachePos < lt) {
        if (nextCloseMustache !== -1 && nextCloseMustache < mustachePos + 2) {
          nextCloseMustache = text.indexOf("}}", mustachePos + 2);
        }
        if (nextCloseMustache === -1) {
          noCloseMustache = true;
        } else if (nextCloseMustache < mustachePos + 2000) {
          const endMustache = findClosingMustache(text, mustachePos);
          if (endMustache >= 0) {
            i = endMustache + 2;
            continue;
          }
          i = mustachePos + 2;
          continue;
        } else if (nextCloseMustache < lt) {
          i = nextCloseMustache + 2;
          continue;
        }
      }
    }
    i = lt;
    if (text.startsWith("<!--", i)) {
      if (text.startsWith("<!-->", i)) {
        i += 5;
        continue;
      }
      if (text.startsWith("<!--->", i)) {
        i += 6;
        continue;
      }
      const startLineIdx = offsetToLineIdx(i);
      const stdClose = text.indexOf("-->", i + 4);
      const bangClose = text.indexOf("--!>", i + 4);
      let closePos = -1;
      let closeLen = 3;
      if (stdClose >= 0 && (bangClose < 0 || stdClose <= bangClose)) {
        closePos = stdClose;
        closeLen = 3;
      } else if (bangClose >= 0) {
        closePos = bangClose;
        closeLen = 4;
      }
      if (closePos < 0) {
        break;
      }
      const endLineIdx = offsetToLineIdx(closePos + closeLen - 1);
      if (startLineIdx === endLineIdx && closeLen === 3) {
        const lineTrim = lines[startLineIdx].trim();
        if (lineTrim.startsWith("<!--") && lineTrim.endsWith("-->") && lineTrim.indexOf("-->", 4) === lineTrim.length - 3) {
          const landmark = extractCommentLandmark(text.slice(i + 4, closePos));
          if (landmark) {
            const ln = startLineIdx + 1;
            symbols.push({
              depth: Math.min(MAX_HTML_DEPTH, emittedCount),
              endLine: ln,
              kind: "section",
              name: landmark,
              startLine: ln
            });
          }
        }
      }
      i = closePos + closeLen;
      continue;
    }
    if (text.startsWith("<![CDATA[", i)) {
      const closePos = text.indexOf("]]>", i + 9);
      i = closePos < 0 ? len : closePos + 3;
      continue;
    }
    const nextCh = text[i + 1];
    if (nextCh === "?") {
      const closePi = text.indexOf("?>", i + 2);
      if (closePi >= 0) {
        i = closePi + 2;
      } else {
        const closeGt = text.indexOf(">", i + 2);
        i = closeGt >= 0 ? closeGt + 1 : len;
      }
      continue;
    }
    if (nextCh === "!") {
      let quote = null;
      let j = i + 2;
      while (j < len) {
        const c = text[j];
        if (quote) {
          if (c === quote || c === `
`)
            quote = null;
        } else if (c === '"' || c === "'") {
          quote = c;
        } else if (c === ">") {
          j++;
          break;
        }
        j++;
      }
      i = j;
      continue;
    }
    if (nextCh === "/") {
      const nameStart = i + 2;
      if (nameStart >= len || !/[A-Za-z]/.test(text[nameStart])) {
        i += 2;
        continue;
      }
      let j = nameStart + 1;
      while (j < len && /[A-Za-z0-9:._-]/.test(text[j]))
        j++;
      const closeLowerTag = text.slice(nameStart, j).toLowerCase();
      while (j < len && text[j] !== ">")
        j++;
      if (j < len && text[j] === ">")
        j++;
      const closeLine = offsetToLineIdx(Math.max(i, j - 1)) + 1;
      if ((stackTagCounts.get(closeLowerTag) ?? 0) > 0) {
        let matchIdx = -1;
        for (let s = stack.length - 1;s >= 0; s--) {
          if (stack[s].lowerTag === closeLowerTag) {
            matchIdx = s;
            break;
          }
        }
        if (matchIdx >= 0) {
          for (let s = stack.length - 1;s > matchIdx; s--) {
            const unclosed = popFrame();
            if (unclosed.emitted) {
              emittedCount = Math.max(0, emittedCount - 1);
              if (unclosed.symbol) {
                unclosed.symbol.endLine = Math.max(unclosed.symbol.endLine, closeLine > unclosed.startLine ? closeLine - 1 : unclosed.startLine);
              }
            }
          }
          const matched = popFrame();
          if (matched.emitted) {
            emittedCount = Math.max(0, emittedCount - 1);
            if (matched.symbol) {
              matched.symbol.endLine = Math.max(matched.symbol.endLine, closeLine);
            }
          }
        }
      }
      i = j;
      continue;
    }
    if (!nextCh || !/[A-Za-z]/.test(nextCh)) {
      i++;
      continue;
    }
    const tagStart = i;
    let nameEnd = i + 1;
    while (nameEnd < len && /[A-Za-z0-9:._-]/.test(text[nameEnd]))
      nameEnd++;
    const afterNameCh = text[nameEnd];
    if (afterNameCh !== undefined && !/[\s/>]/.test(afterNameCh)) {
      i = nameEnd;
      continue;
    }
    const rawTag = text.slice(i + 1, nameEnd);
    const lowerTag = rawTag.toLowerCase();
    const headerLimit = Math.min(len, nameEnd + MAX_TAG_HEADER_SCAN);
    let j = nameEnd;
    let quote = null;
    let braceDepth = 0;
    let braceQuote = null;
    let braceEscape = false;
    let lastUnquotedNonWs = "";
    let foundGt = false;
    while (j < headerLimit) {
      const c = text[j];
      if (braceDepth > 0) {
        if (braceEscape) {
          braceEscape = false;
        } else if (braceQuote) {
          if (c === "\\")
            braceEscape = true;
          else if (c === braceQuote)
            braceQuote = null;
        } else if (c === '"' || c === "'" || c === "`") {
          braceQuote = c;
        } else if (c === "{") {
          braceDepth++;
        } else if (c === "}") {
          braceDepth--;
          if (braceDepth === 0)
            lastUnquotedNonWs = "}";
        }
        j++;
        continue;
      }
      if (quote) {
        if (c === quote)
          quote = null;
        j++;
        continue;
      }
      if ((c === '"' || c === "'") && lastUnquotedNonWs === "=") {
        if (c === '"' && !noCloseDouble || c === "'" && !noCloseSingle) {
          quote = c;
        }
        lastUnquotedNonWs = c;
        j++;
        continue;
      }
      if (c === "{") {
        if (nextRightBrace !== -1 && nextRightBrace < j) {
          nextRightBrace = text.indexOf("}", j);
        }
        if (nextRightBrace === -1 || nextRightBrace >= headerLimit) {
          foundGt = false;
          break;
        }
        braceDepth = 1;
        braceQuote = null;
        braceEscape = false;
        j++;
        continue;
      }
      if (c === "<") {
        foundGt = false;
        break;
      }
      if (c === "&" && text[j + 1] === "&" || c === "|" && text[j + 1] === "|" || c === "=" && text[j + 1] === ">") {
        foundGt = false;
        break;
      }
      if (c === ">") {
        foundGt = true;
        break;
      }
      if (!/\s/.test(c)) {
        lastUnquotedNonWs = c;
      }
      j++;
    }
    if (!foundGt) {
      if (j === len) {
        if (quote === '"')
          noCloseDouble = true;
        else if (quote === "'")
          noCloseSingle = true;
      }
      i = tagStart + 1;
      continue;
    }
    const gtPos = j;
    const selfClosing = lastUnquotedNonWs === "/";
    const rawAttrSlice = text.slice(nameEnd, selfClosing ? text.lastIndexOf("/", gtPos) : gtPos);
    const startLineIdx = offsetToLineIdx(tagStart);
    const openEndLineIdx = offsetToLineIdx(gtPos);
    const startLine = startLineIdx + 1;
    const openEndLine = openEndLineIdx + 1;
    if (HTML_RAW_SKIP_TAGS.has(lowerTag)) {
      if (selfClosing || noCloseRawSkip.has(lowerTag)) {
        i = gtPos + 1;
        continue;
      }
      const closeRe = new RegExp(`</${lowerTag}\\s*>`, "gi");
      closeRe.lastIndex = gtPos + 1;
      const closeMatch = closeRe.exec(text);
      if (closeMatch) {
        i = closeMatch.index + closeMatch[0].length;
      } else {
        noCloseRawSkip.add(lowerTag);
        i = gtPos + 1;
      }
      continue;
    }
    if (lowerTag === "script" || lowerTag === "style") {
      const parsed = parseHtmlAttrs(rawAttrSlice);
      const tagDepth = Math.min(MAX_HTML_DEPTH, emittedCount);
      const label = formatHtmlTagLabel(lowerTag, lowerTag, rawAttrSlice, parsed);
      if (selfClosing) {
        symbols.push({
          depth: tagDepth,
          endLine: openEndLine,
          kind: lowerTag,
          name: label,
          startLine
        });
        i = gtPos + 1;
        continue;
      }
      const noCloseLatch = lowerTag === "script" ? noCloseScript : noCloseStyle;
      let closeMatch = null;
      if (!noCloseLatch) {
        const closeRe = new RegExp(`</${lowerTag}\\s*>`, "gi");
        closeRe.lastIndex = gtPos + 1;
        closeMatch = closeRe.exec(text);
        if (!closeMatch) {
          if (lowerTag === "script")
            noCloseScript = true;
          else
            noCloseStyle = true;
        }
      }
      let closeStart;
      let endLine;
      let nextPos;
      if (closeMatch) {
        closeStart = closeMatch.index;
        const closeEndPos = closeMatch.index + closeMatch[0].length;
        endLine = Math.max(startLine, offsetToLineIdx(closeEndPos - 1) + 1);
        nextPos = closeEndPos;
      } else if (lowerTag === "script" && parsed.attrs.has("src")) {
        closeStart = gtPos + 1;
        endLine = openEndLine;
        nextPos = gtPos + 1;
      } else {
        closeStart = len;
        endLine = Math.max(startLine, lines.length);
        nextPos = len;
      }
      symbols.push({
        depth: tagDepth,
        endLine,
        kind: lowerTag,
        name: label,
        startLine
      });
      const shouldRecurse = closeStart > gtPos + 1 && (lowerTag === "style" || !parsed.attrs.has("src") && isJsScriptType(parsed.attrs.get("type")));
      if (shouldRecurse) {
        const closeLineIdx = offsetToLineIdx(closeStart < len ? closeStart : Math.max(0, len - 1));
        const innerLines = [];
        let innerBaseLineIdx;
        let hasFirstRest = false;
        if (openEndLineIdx === closeLineIdx) {
          innerBaseLineIdx = openEndLineIdx;
          const singleInner = text.slice(gtPos + 1, closeStart);
          if (singleInner.trim()) {
            innerLines.push(singleInner);
          }
        } else {
          const openLineEnd = openEndLineIdx + 1 < lineStarts.length ? lineStarts[openEndLineIdx + 1] - 1 : len;
          const firstRest = text.slice(gtPos + 1, openLineEnd);
          if (firstRest.trim()) {
            innerBaseLineIdx = openEndLineIdx;
            innerLines.push(firstRest.trimStart());
            hasFirstRest = true;
          } else {
            innerBaseLineIdx = openEndLineIdx + 1;
          }
          for (let li = openEndLineIdx + 1;li < closeLineIdx; li++) {
            innerLines.push(lines[li]);
          }
          if (closeStart < len) {
            const lastPrefix = text.slice(lineStarts[closeLineIdx], closeStart);
            if (lastPrefix.trim()) {
              innerLines.push(lastPrefix);
            }
          } else if (closeLineIdx >= openEndLineIdx + 1) {
            innerLines.push(lines[closeLineIdx]);
          }
        }
        if (innerLines.some((l) => l.trim().length > 0)) {
          const dedented = dedentBlockLines(innerLines, hasFirstRest);
          const innerSyms = lowerTag === "script" ? extractTsJsSymbols(dedented) : extractCssSymbols(dedented, true);
          for (const s of innerSyms) {
            const childStart = s.startLine + innerBaseLineIdx;
            const childEnd = Math.max(childStart, s.endLine + innerBaseLineIdx);
            symbols.push({
              depth: Math.min(MAX_HTML_DEPTH, tagDepth + 1 + s.depth),
              endLine: childEnd,
              kind: s.kind,
              name: s.name,
              startLine: childStart
            });
          }
        }
      }
      i = nextPos;
      continue;
    }
    const isVoid = HTML_VOID_ELEMENTS.has(lowerTag);
    const isComponent = COMPONENT_LANDMARK_RE.test(rawTag);
    const isSemantic = HTML_SEMANTIC_TAGS.has(lowerTag);
    const isContainer = HTML_CONTAINER_TAGS.has(lowerTag);
    let shouldEmit = false;
    let emittedSymbol;
    if (isComponent || isSemantic || isContainer) {
      const parsed = parseHtmlAttrs(rawAttrSlice);
      const hasIdentityAttr = Boolean(parsed.attrs.get("id")?.trim()) || Boolean(parsed.attrs.get("data-testid")?.trim()) || Boolean(parsed.attrs.get("role")?.trim());
      const keepTemplate = lowerTag !== "template" || emittedCount === 0 || Boolean(parsed.vueSlot) || hasIdentityAttr;
      if (keepTemplate && (isComponent || isSemantic || isContainer && hasIdentityAttr)) {
        shouldEmit = true;
        const displayTag = isComponent ? rawTag : lowerTag;
        const kind = lowerTag === "template" ? "template" : isComponent ? "component" : "block";
        emittedSymbol = {
          depth: Math.min(MAX_HTML_DEPTH, emittedCount),
          endLine: openEndLine,
          kind,
          name: formatHtmlTagLabel(displayTag, lowerTag, rawAttrSlice, parsed),
          startLine
        };
        symbols.push(emittedSymbol);
      }
    }
    if (!selfClosing && !isVoid) {
      pushFrame({
        emitted: shouldEmit,
        lowerTag,
        startLine,
        symbol: emittedSymbol
      });
      if (shouldEmit)
        emittedCount++;
    }
    i = gtPos + 1;
  }
  const eofLine = lines.length;
  while (stack.length > 0) {
    const frame = popFrame();
    if (frame.emitted && frame.symbol) {
      frame.symbol.endLine = Math.max(frame.symbol.endLine, eofLine);
    }
  }
  return symbols;
}
function extractHtmlSymbols(lines) {
  return extractTemplateSymbols(lines, "html");
}
function extractSfcSymbols(lines, mode) {
  const symbols = extractTemplateSymbols(lines, mode);
  return symbols.length > 0 ? symbols : extractTsJsSymbols(lines);
}
function extractSymbolsFromLines(filePath, lines) {
  const ext = path5.extname(filePath).toLowerCase();
  switch (ext) {
    case ".ts":
    case ".tsx":
    case ".mts":
    case ".cts":
    case ".js":
    case ".jsx":
    case ".mjs":
    case ".cjs":
      return extractTsJsSymbols(lines);
    case ".html":
    case ".htm":
      return extractHtmlSymbols(lines);
    case ".vue":
      return extractSfcSymbols(lines, "vue");
    case ".svelte":
      return extractSfcSymbols(lines, "svelte");
    case ".css":
    case ".scss":
    case ".less":
    case ".pcss":
      return extractCssSymbols(lines);
    case ".py":
    case ".pyi":
      return extractPythonSymbols(lines);
    case ".gd":
      return extractGdScriptSymbols(lines);
    case ".go":
      return extractGoSymbols(lines);
    case ".rs":
      return extractRustSymbols(lines);
    case ".java":
    case ".kt":
    case ".kts":
    case ".cs":
    case ".swift":
    case ".c":
    case ".cc":
    case ".cpp":
    case ".h":
    case ".hpp":
      return extractCLikeSymbols(lines);
    case ".sh":
    case ".bash":
    case ".zsh":
      return extractShellSymbols(lines);
    case ".md":
    case ".mdx":
      return extractMarkdownSymbols(lines);
    case ".json":
      return extractJsonYamlSymbols(lines, true);
    case ".yaml":
    case ".yml":
      return extractJsonYamlSymbols(lines, false);
    default:
      return extractTsJsSymbols(lines);
  }
}
var MAX_OUTLINES = 40;
var MAX_SLICE_FILES = 30;
var SLICE_TRUNCATION_TIP = `
[tip: MCP responses are hard-capped <=8.8KB inline; for >150 lines across files, use parallel read_file(StartLine, EndLine) (46KB/call, 0 remote check)]`;
var OUTLINE_BATCH_TIP = `
[tip: outlining >20 files splits the 8.8KB cap thinly; batch 10-20 files per call for fuller outlines]`;
function formatSymbolLine(s) {
  const indent = "  ".repeat(s.depth);
  const span = s.endLine > s.startLine ? `L${s.startLine}-L${s.endLine}` : `L${s.startLine}`;
  return `${indent}${span} [${s.kind}] ${s.name}`;
}
function formatNestedOmissionFooter(omittedNested, compact = false) {
  return compact ? `
... (+${omittedNested} nested)` : `
... (+${omittedNested} nested symbols omitted)`;
}
function pickTopLevelOmissionFooter(omittedTop, minStart, maxEnd, hasOmittedNested, availChars, availBytes) {
  const candidates = [
    hasOmittedNested ? `
... (+${omittedTop} more top-level symbols in L${minStart}-L${maxEnd} omitted, plus nested; use batch_search or read_file)` : `
... (+${omittedTop} more top-level symbols in L${minStart}-L${maxEnd} omitted; use batch_search or read_file)`,
    `
... (+${omittedTop} more in L${minStart}-L${maxEnd} omitted)`,
    `
... (+${omittedTop} L${minStart}-L${maxEnd})`
  ];
  for (const cand of candidates) {
    if (cand.length <= availChars && Buffer.byteLength(cand, "utf8") <= availBytes) {
      return cand;
    }
  }
  return null;
}
function packOutlineToBudget(header, symbols, charBudget, byteBudget) {
  const items = symbols.map((sym) => {
    const line = formatSymbolLine(sym);
    return {
      bytes: Buffer.byteLength(line, "utf8") + 1,
      chars: line.length + 1,
      line
    };
  });
  const headerChars = header.length;
  const headerBytes = Buffer.byteLength(header, "utf8");
  let fullChars = headerChars;
  let fullBytes = headerBytes;
  for (const item of items) {
    fullChars += item.chars;
    fullBytes += item.bytes;
  }
  if (fullChars <= charBudget && fullBytes <= byteBudget) {
    return `${header}
${items.map((it) => it.line).join(`
`)}`;
  }
  const byDepth = new Map;
  for (let idx = 0;idx < symbols.length; idx++) {
    const d = symbols[idx].depth;
    let list = byDepth.get(d);
    if (!list) {
      list = [];
      byDepth.set(d, list);
    }
    list.push(idx);
  }
  const depths = [...byDepth.keys()].sort((a, b) => a - b);
  const topDepth = depths[0] ?? 0;
  const topIndices = byDepth.get(topDepth) ?? [];
  const nestedTotalCount = symbols.length - topIndices.length;
  let topChars = headerChars;
  let topBytes = headerBytes;
  for (const idx of topIndices) {
    topChars += items[idx].chars;
    topBytes += items[idx].bytes;
  }
  if (nestedTotalCount > 0) {
    const fullNestedFooterLen = formatNestedOmissionFooter(nestedTotalCount, false).length;
    const compactNestedFooterLen = formatNestedOmissionFooter(nestedTotalCount, true).length;
    const fitsFullNested = topChars + fullNestedFooterLen <= charBudget && topBytes + fullNestedFooterLen <= byteBudget;
    const fitsCompactNested = !fitsFullNested && topChars + compactNestedFooterLen <= charBudget && topBytes + compactNestedFooterLen <= byteBudget;
    if (fitsFullNested || fitsCompactNested) {
      const useCompact = !fitsFullNested;
      const selected = new Set(topIndices);
      let usedChars = topChars;
      let usedBytes = topBytes;
      let omittedNested = nestedTotalCount;
      let stopped = false;
      for (const d of depths) {
        if (d === topDepth)
          continue;
        if (stopped)
          break;
        const indices = byDepth.get(d);
        for (const idx of indices) {
          const item = items[idx];
          const nextOmitted = omittedNested - 1;
          const nextFooterLen = nextOmitted > 0 ? formatNestedOmissionFooter(nextOmitted, useCompact).length : 0;
          if (usedChars + item.chars + nextFooterLen <= charBudget && usedBytes + item.bytes + nextFooterLen <= byteBudget) {
            selected.add(idx);
            usedChars += item.chars;
            usedBytes += item.bytes;
            omittedNested = nextOmitted;
          } else {
            stopped = true;
            break;
          }
        }
      }
      const ordered = [...selected].sort((a, b) => a - b);
      const footer = omittedNested > 0 ? formatNestedOmissionFooter(omittedNested, useCompact) : "";
      if (ordered.length === 0) {
        return `${header}${footer}`;
      }
      return `${header}
${ordered.map((idx) => items[idx].line).join(`
`)}${footer}`;
    }
  }
  const m = topIndices.length;
  const suffixMinStart = new Array(m);
  const suffixMaxEnd = new Array(m);
  for (let k = m - 1;k >= 0; k--) {
    const sym = symbols[topIndices[k]];
    if (k === m - 1) {
      suffixMinStart[k] = sym.startLine;
      suffixMaxEnd[k] = sym.endLine;
    } else {
      suffixMinStart[k] = Math.min(sym.startLine, suffixMinStart[k + 1]);
      suffixMaxEnd[k] = Math.max(sym.endLine, suffixMaxEnd[k + 1]);
    }
  }
  const tryPackPrefixWithTier = (tier) => {
    let usedChars = headerChars;
    let usedBytes = headerBytes;
    let pickedCount = 0;
    let chosenFooter = "";
    for (let k = 0;k < m; k++) {
      const nextOmitted = m - (k + 1);
      const item = items[topIndices[k]];
      if (nextOmitted === 0) {
        if (usedChars + item.chars <= charBudget && usedBytes + item.bytes <= byteBudget) {
          pickedCount = k + 1;
          chosenFooter = "";
        }
        break;
      }
      const remChars = charBudget - (usedChars + item.chars);
      const remBytes = byteBudget - (usedBytes + item.bytes);
      const candFooter = tier === "full" ? (() => {
        const full = nestedTotalCount > 0 ? `
... (+${nextOmitted} more top-level symbols in L${suffixMinStart[k + 1]}-L${suffixMaxEnd[k + 1]} omitted, plus nested; use batch_search or read_file)` : `
... (+${nextOmitted} more top-level symbols in L${suffixMinStart[k + 1]}-L${suffixMaxEnd[k + 1]} omitted; use batch_search or read_file)`;
        return full.length <= remChars && Buffer.byteLength(full, "utf8") <= remBytes ? full : null;
      })() : pickTopLevelOmissionFooter(nextOmitted, suffixMinStart[k + 1], suffixMaxEnd[k + 1], nestedTotalCount > 0, remChars, remBytes);
      if (candFooter !== null) {
        usedChars += item.chars;
        usedBytes += item.bytes;
        pickedCount = k + 1;
        chosenFooter = candFooter;
      } else {
        break;
      }
    }
    return { footer: chosenFooter, pickedCount };
  };
  let packed = tryPackPrefixWithTier("full");
  if (packed.pickedCount === 0) {
    packed = tryPackPrefixWithTier("compact");
  }
  if (packed.pickedCount > 0) {
    const pickedLines = topIndices.slice(0, packed.pickedCount).map((idx) => items[idx].line);
    return `${header}
${pickedLines.join(`
`)}${packed.footer}`;
  }
  const fallbackFooter = m > 0 ? pickTopLevelOmissionFooter(m, suffixMinStart[0], suffixMaxEnd[0], nestedTotalCount > 0, charBudget - headerChars, byteBudget - headerBytes) : null;
  return fallbackFooter ? `${header}${fallbackFooter}` : header;
}
async function runReadSlices(input) {
  const corruptedItems = [];
  let outlines = [];
  let sliceFormatError = null;
  if (input?.outlines !== undefined) {
    const parsedOutlines = parseMaybeStringOrJsonArray(input.outlines);
    if (!parsedOutlines.ok) {
      if (parsedOutlines.kind === "corrupted_literal" || input.outlines === null || typeof input.outlines === "boolean") {
        corruptedItems.push({
          expected: "an array of file path strings",
          label: "outlines",
          value: parsedOutlines.kind === "corrupted_literal" ? parsedOutlines.value : input.outlines
        });
      } else {
        sliceFormatError = withValidationExample(`Error: 'outlines' must be an array of non-empty file path strings (${parsedOutlines.detail}).`, TOOL_VALIDATION_EXAMPLES.read_slices);
      }
    } else {
      for (let i = 0;i < parsedOutlines.value.length; i++) {
        const item = parsedOutlines.value[i];
        if (item === null || typeof item === "boolean") {
          corruptedItems.push({
            expected: "a non-empty file path string",
            label: `outlines[${i}]`,
            value: item
          });
        } else if (typeof item !== "string" || !item.trim()) {
          if (sliceFormatError === null) {
            sliceFormatError = withValidationExample(`Error: outlines[${i}] must be a non-empty file path string.`, TOOL_VALIDATION_EXAMPLES.read_slices);
          }
        }
      }
      if (corruptedItems.length === 0 && sliceFormatError === null) {
        outlines = parsedOutlines.value;
      }
    }
  }
  const slices = [];
  const parseSliceShorthand = (raw, label) => {
    const trimmed = raw.trim();
    const match = /^(.+):(\d+(?:-\d+)?(?:\s*,\s*\d+(?:-\d+)?)*)$/.exec(trimmed);
    if (!match || !match[1].trim()) {
      if (sliceFormatError === null) {
        sliceFormatError = withValidationExample(`Error: ${label} must use 'path:start-end' or 'path:start1-end1,start2-end2' format (got ${JSON.stringify(raw)}).`, TOOL_VALIDATION_EXAMPLES.read_slices_line_range);
      }
      return null;
    }
    const filePath = match[1].trim();
    const ranges = match[2].split(",").map((part) => {
      const seg = part.trim();
      const dash = seg.indexOf("-");
      if (dash === -1) {
        const n = Number(seg);
        return [n, n];
      }
      return [Number(seg.slice(0, dash)), Number(seg.slice(dash + 1))];
    });
    return { path: filePath, ranges };
  };
  if (input?.slices !== undefined) {
    const parsedSlices = parseMaybeJsonArray(input.slices);
    if (!parsedSlices.ok) {
      if (parsedSlices.kind === "corrupted_literal" || input.slices === null || typeof input.slices === "boolean") {
        corruptedItems.push({
          expected: "an array of slice objects ({ path, ranges }) or 'path:start-end' strings",
          label: "slices",
          value: parsedSlices.kind === "corrupted_literal" ? parsedSlices.value : input.slices
        });
      } else if (sliceFormatError === null) {
        sliceFormatError = withValidationExample(`Error: 'slices' must be an array of slice objects ({ path, ranges }) or 'path:start-end' strings (${parsedSlices.detail}).`, TOOL_VALIDATION_EXAMPLES.read_slices);
      }
    } else {
      const normalizedSlices = [];
      for (let i = 0;i < parsedSlices.value.length; i++) {
        const item = parsedSlices.value[i];
        if (typeof item === "string") {
          const parsed = parseSliceShorthand(item, `slices[${i}]`);
          if (parsed)
            normalizedSlices.push(parsed);
          continue;
        }
        if (item === null || typeof item === "boolean") {
          corruptedItems.push({
            expected: "a slice object ({ path, ranges }) or 'path:start-end' string",
            label: `slices[${i}]`,
            value: item
          });
          continue;
        }
        if (!isPlainObject(item)) {
          if (sliceFormatError === null) {
            sliceFormatError = withValidationExample(`Error: slices[${i}] must be a slice object ({ path, ranges }) or 'path:start-end' string.`, TOOL_VALIDATION_EXAMPLES.read_slices);
          }
          continue;
        }
        if (item.ranges === null || typeof item.ranges === "boolean") {
          corruptedItems.push({
            expected: "an array of [startLine, endLine] pairs",
            label: `slices[${i}].ranges`,
            value: item.ranges
          });
        } else if (item.ranges !== undefined && !Array.isArray(item.ranges)) {
          if (sliceFormatError === null) {
            sliceFormatError = withValidationExample(`Error: slices[${i}].ranges must be an array of [startLine, endLine] pairs.`, TOOL_VALIDATION_EXAMPLES.read_slices);
          }
        } else if (Array.isArray(item.ranges)) {
          for (let j = 0;j < item.ranges.length; j++) {
            const r = item.ranges[j];
            if (typeof r === "boolean" || r === null) {
              corruptedItems.push({
                expected: "a [startLine, endLine] pair",
                label: `slices[${i}].ranges[${j}]`,
                value: r
              });
            }
          }
        }
        normalizedSlices.push(item);
      }
      if (corruptedItems.length === 0) {
        slices.push(...normalizedSlices);
      }
    }
  }
  if (input?.lineRanges !== undefined) {
    const parsedSpecs = parseMaybeStringOrJsonArray(input.lineRanges);
    if (!parsedSpecs.ok) {
      if (parsedSpecs.kind === "corrupted_literal" || input.lineRanges === null || typeof input.lineRanges === "boolean") {
        corruptedItems.push({
          expected: "an array of 'path:start-end' strings",
          label: "lineRanges",
          value: parsedSpecs.kind === "corrupted_literal" ? parsedSpecs.value : input.lineRanges
        });
      } else if (sliceFormatError === null) {
        sliceFormatError = withValidationExample(`Error: 'lineRanges' must be an array of 'path:start-end' strings (${parsedSpecs.detail}).`, TOOL_VALIDATION_EXAMPLES.read_slices_line_range);
      }
    } else {
      const normalizedSpecs = [];
      for (let i = 0;i < parsedSpecs.value.length; i++) {
        const item = parsedSpecs.value[i];
        if (item === null || typeof item === "boolean") {
          corruptedItems.push({
            expected: "a 'path:start-end' string",
            label: `lineRanges[${i}]`,
            value: item
          });
        } else if (typeof item !== "string" || !item.trim()) {
          if (sliceFormatError === null) {
            sliceFormatError = withValidationExample(`Error: lineRanges[${i}] must be a non-empty 'path:start-end' string.`, TOOL_VALIDATION_EXAMPLES.read_slices_line_range);
          }
        } else {
          const parsed = parseSliceShorthand(item, `lineRanges[${i}]`);
          if (parsed)
            normalizedSpecs.push(parsed);
        }
      }
      if (corruptedItems.length === 0) {
        slices.push(...normalizedSpecs);
      }
    }
  }
  if (corruptedItems.length > 0) {
    return {
      isError: true,
      text: formatCorruptedArrayError({
        fallbackAdvice: "immediately fall back to parallel built-in read_file(StartLine, EndLine) calls.",
        header: "Validation failed",
        items: corruptedItems,
        toolName: "read_slices"
      })
    };
  }
  if (sliceFormatError !== null) {
    return { isError: true, text: sliceFormatError };
  }
  if (outlines.length === 0 && slices.length === 0) {
    return {
      isError: true,
      text: withValidationExample("Error: provide at least one entry in 'outlines', 'slices', or 'lineRanges'.", TOOL_VALIDATION_EXAMPLES.read_slices)
    };
  }
  if (outlines.length > MAX_OUTLINES || slices.length > MAX_SLICE_FILES) {
    return {
      isError: true,
      text: `Error: limits exceeded (max ${MAX_OUTLINES} outlines and ${MAX_SLICE_FILES} slice files per call).`
    };
  }
  const baseCwd = resolvePath(input.cwd || process.cwd());
  const rawMaxChars = Number(input.maxChars ?? 8500);
  const maxChars = Number.isFinite(rawMaxChars) ? Math.max(1000, Math.min(DEFAULT_INLINE_MAX_BYTES, Math.trunc(rawMaxChars))) : 8500;
  const maxBytes = DEFAULT_INLINE_MAX_BYTES;
  const fileCache = new Map;
  async function loadLines(absPath) {
    const cached = fileCache.get(absPath);
    if (cached)
      return cached;
    const data = await readTextFile(absPath);
    const lines = data.content.replace(/\r\n/g, `
`).split(`
`);
    const entry = { lines, size: data.size };
    fileCache.set(absPath, entry);
    return entry;
  }
  const sectionEntries = [];
  const HEADER_SKIP_EXTS = new Set([
    ".md",
    ".mdx",
    ".markdown",
    ".txt",
    ".json",
    ".jsonc"
  ]);
  function detectHeaderRange(filePath, lines, symbols) {
    if (symbols.length === 0)
      return null;
    if (HEADER_SKIP_EXTS.has(path5.extname(filePath).toLowerCase()))
      return null;
    let firstStart = Number.POSITIVE_INFINITY;
    for (const sym of symbols) {
      if (sym.startLine < firstStart)
        firstStart = sym.startLine;
    }
    if (!Number.isFinite(firstStart) || firstStart <= 3)
      return null;
    let inBlockComment = false;
    let lastCodeLine = 0;
    const limit = Math.min(firstStart - 1, lines.length);
    for (let i = 0;i < limit; i++) {
      let line = lines[i]?.trim() ?? "";
      if (!line)
        continue;
      if (i === 0 && line.startsWith("#!"))
        continue;
      while (line.length > 0) {
        if (inBlockComment) {
          const endIdx = line.indexOf("*/");
          const htmlEndIdx = line.indexOf("-->");
          if (endIdx >= 0 && (htmlEndIdx < 0 || endIdx <= htmlEndIdx)) {
            line = line.slice(endIdx + 2).trim();
            inBlockComment = false;
            continue;
          }
          if (htmlEndIdx >= 0) {
            line = line.slice(htmlEndIdx + 3).trim();
            inBlockComment = false;
            continue;
          }
          line = "";
          break;
        }
        if (line.startsWith("/*")) {
          inBlockComment = true;
          line = line.slice(2).trim();
          continue;
        }
        if (line.startsWith("<!--")) {
          inBlockComment = true;
          line = line.slice(4).trim();
          continue;
        }
        if (line.startsWith("//") || line.startsWith("#") || line.startsWith("--")) {
          line = "";
          break;
        }
        break;
      }
      if (line.length > 0) {
        lastCodeLine = i + 1;
      }
    }
    return lastCodeLine >= 1 ? { end: lastCodeLine, start: 1 } : null;
  }
  if (outlines.length > 0) {
    const outlineResults = await Promise.all(outlines.map(async (rawPath) => {
      const absPath = resolvePath(rawPath, baseCwd);
      const relPath = toPosixPath(path5.relative(baseCwd, absPath)) || path5.basename(absPath);
      try {
        const { lines } = await loadLines(absPath);
        const symbols = extractSymbolsFromLines(absPath, lines);
        const headerRange = detectHeaderRange(absPath, lines, symbols);
        const header = headerRange ? `## Outline: ${relPath} (${lines.length} lines) [header L1-L${headerRange.end}]` : `## Outline: ${relPath} (${lines.length} lines)`;
        if (symbols.length === 0) {
          return {
            fullText: `${header}
(no top-level symbols detected)`,
            kind: "static"
          };
        }
        const formatted = symbols.map(formatSymbolLine);
        return {
          fullText: `${header}
${formatted.join(`
`)}`,
          header,
          kind: "outline",
          symbols
        };
      } catch (err) {
        return {
          fullText: `## Outline: ${relPath}
ERROR: ${err instanceof Error ? err.message : String(err)}`,
          kind: "static"
        };
      }
    }));
    sectionEntries.push(...outlineResults);
  }
  if (slices.length > 0) {
    const sliceResults = await Promise.all(slices.map(async (req) => {
      if (!req || typeof req.path !== "string" || !req.path.trim()) {
        return {
          fullText: `## Slice: (invalid)
ERROR: 'path' must be a non-empty string`,
          kind: "static"
        };
      }
      const absPath = resolvePath(req.path, baseCwd);
      const relPath = toPosixPath(path5.relative(baseCwd, absPath)) || path5.basename(absPath);
      if (!Array.isArray(req.ranges) || req.ranges.length === 0) {
        return {
          fullText: `## Slice: ${relPath}
ERROR: 'ranges' must be a non-empty array of [startLine, endLine] pairs`,
          kind: "static"
        };
      }
      try {
        const { lines } = await loadLines(absPath);
        const totalLines = lines.length;
        const blocks = [];
        for (const range of req.ranges) {
          if (!Array.isArray(range) || range.length < 2) {
            blocks.push("ERROR: each range must be [startLine, endLine]");
            continue;
          }
          const rawStart = Math.trunc(Number(range[0]));
          const rawEnd = Math.trunc(Number(range[1]));
          if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) {
            blocks.push(`ERROR: invalid range [${String(range[0])}, ${String(range[1])}]`);
            continue;
          }
          const start = Math.max(1, rawStart);
          const end = Math.min(totalLines, rawEnd);
          if (start > totalLines) {
            blocks.push(`--- L${rawStart}-L${rawEnd} (out of bounds; file has ${totalLines} lines) ---`);
            continue;
          }
          if (end < start) {
            blocks.push(`ERROR: startLine (${rawStart}) > endLine (${rawEnd})`);
            continue;
          }
          const width = String(end).length;
          const snippet = [
            `--- L${start}-L${end} (of ${totalLines}) ---`
          ];
          for (let ln = start;ln <= end; ln++) {
            const num = String(ln).padStart(width, " ");
            snippet.push(`${num}: ${lines[ln - 1] ?? ""}`);
          }
          blocks.push(snippet.join(`
`));
        }
        return {
          fullText: `## Slice: ${relPath} (${totalLines} lines)
${blocks.join(`
`)}`,
          kind: "static"
        };
      } catch (err) {
        return {
          fullText: `## Slice: ${relPath}
ERROR: ${err instanceof Error ? err.message : String(err)}`,
          kind: "static"
        };
      }
    }));
    sectionEntries.push(...sliceResults);
  }
  const separator = `

`;
  const sepChars = separator.length * Math.max(0, sectionEntries.length - 1);
  const sepBytes = Buffer.byteLength(separator, "utf8") * Math.max(0, sectionEntries.length - 1);
  const charSizes = sectionEntries.map((s) => s.fullText.length);
  const byteSizes = sectionEntries.map((s) => Buffer.byteLength(s.fullText, "utf8"));
  const rawChars = charSizes.reduce((sum, n) => sum + n, 0) + sepChars;
  const rawBytes = byteSizes.reduce((sum, n) => sum + n, 0) + sepBytes;
  const isOverBudget = rawChars > maxChars || rawBytes > maxBytes;
  if (!isOverBudget) {
    return {
      isError: false,
      text: sectionEntries.map((s) => s.fullText).join(separator)
    };
  }
  const activeTip = slices.length > 0 ? SLICE_TRUNCATION_TIP : outlines.length > 20 ? OUTLINE_BATCH_TIP : null;
  const applyTip = activeTip !== null && maxChars > activeTip.length + 200;
  const tipChars = applyTip ? activeTip.length : 0;
  const tipBytes = applyTip ? Buffer.byteLength(activeTip, "utf8") : 0;
  const bodyMaxChars = maxChars - tipChars;
  const bodyMaxBytes = maxBytes - tipBytes;
  const availChars = Math.max(0, bodyMaxChars - sepChars);
  const availBytes = Math.max(0, bodyMaxBytes - sepBytes);
  const charBudgets = computeWaterFillBudgets(charSizes, availChars);
  const byteBudgets = computeWaterFillBudgets(byteSizes, availBytes);
  const sections = sectionEntries.map((entry, idx) => {
    if (entry.kind === "outline" && (charSizes[idx] > charBudgets[idx] || byteSizes[idx] > byteBudgets[idx])) {
      return packOutlineToBudget(entry.header, entry.symbols, charBudgets[idx], byteBudgets[idx]);
    }
    return entry.fullText;
  });
  const body = fitSectionsToByteBudget(sections, bodyMaxChars, bodyMaxBytes, separator);
  return {
    isError: false,
    text: applyTip ? `${body}${activeTip}` : body
  };
}
async function runQuickOutline(input) {
  const rawInput = input;
  const rawPaths = rawInput?.paths !== undefined ? rawInput.paths : rawInput?.outlines !== undefined ? rawInput.outlines : rawInput?.files;
  if (rawPaths === undefined) {
    return {
      isError: true,
      text: withValidationExample("Error: provide at least one file path in 'paths'.", TOOL_VALIDATION_EXAMPLES.quick_outline)
    };
  }
  const parsedPaths = parseMaybeStringOrJsonArray(rawPaths);
  const corruptedItems = [];
  let firstInvalidError = null;
  if (!parsedPaths.ok) {
    if (parsedPaths.kind === "corrupted_literal" || rawPaths === null || typeof rawPaths === "boolean") {
      corruptedItems.push({
        expected: "an array of file path strings",
        label: "paths",
        value: parsedPaths.kind === "corrupted_literal" ? parsedPaths.value : rawPaths
      });
    } else {
      firstInvalidError = withValidationExample(`Error: 'paths' must be an array of non-empty file path strings (${parsedPaths.detail}).`, TOOL_VALIDATION_EXAMPLES.quick_outline);
    }
  } else {
    for (let i = 0;i < parsedPaths.value.length; i++) {
      const item = parsedPaths.value[i];
      if (item === null || typeof item === "boolean") {
        corruptedItems.push({
          expected: "a non-empty file path string",
          label: `paths[${i}]`,
          value: item
        });
      } else if (typeof item !== "string" || !item.trim()) {
        if (firstInvalidError === null) {
          firstInvalidError = withValidationExample(`Error: paths[${i}] must be a non-empty file path string.`, TOOL_VALIDATION_EXAMPLES.quick_outline);
        }
      }
    }
  }
  if (corruptedItems.length > 0) {
    return {
      isError: true,
      text: formatCorruptedArrayError({
        fallbackAdvice: "immediately fall back to parallel built-in read_file(StartLine, EndLine) calls.",
        header: "Validation failed",
        items: corruptedItems,
        toolName: "quick_outline"
      })
    };
  }
  if (firstInvalidError !== null) {
    return { isError: true, text: firstInvalidError };
  }
  const paths = parsedPaths.value;
  if (paths.length === 0) {
    return {
      isError: true,
      text: withValidationExample("Error: provide at least one file path in 'paths'.", TOOL_VALIDATION_EXAMPLES.quick_outline)
    };
  }
  if (paths.length > MAX_OUTLINES) {
    return {
      isError: true,
      text: `Error: limit exceeded (max ${MAX_OUTLINES} paths per call).`
    };
  }
  return runReadSlices({
    cwd: input?.cwd,
    maxChars: input?.maxChars,
    outlines: paths
  });
}

// src/tools/batch-search.ts
var MAX_CONTEXT_LINES = 10;
var DEFAULT_BATCH_SEARCH_CALL_TIMEOUT_MS = 60000;
var DEFAULT_WALK_TIMEOUT_MS = 12000;
var DEFAULT_WALK_MAX_DIRS = 20000;
function getRemainingMs(deadline) {
  return Math.max(0, deadline - Date.now());
}
function getEffectiveWalkTimeoutMs(budget) {
  return Math.min(budget.walkTimeoutMs, getRemainingMs(budget.callDeadline));
}
var READONLY_GIT_SUBCOMMANDS = new Set([
  "status",
  "diff",
  "log",
  "show",
  "branch",
  "rev-parse",
  "ls-files",
  "blame",
  "shortlog",
  "describe",
  "tag",
  "remote"
]);
var FORBIDDEN_GIT_GLOBAL_FLAGS = new Set([
  "-c",
  "--config",
  "--config-env",
  "--exec-path",
  "--ext-diff",
  "--textconv",
  "--output",
  "--exec",
  "--upload-pack",
  "--git-dir",
  "--work-tree"
]);
var ALLOWED_BRANCH_BOOL_FLAGS = new Set([
  "--all",
  "--remotes",
  "--verbose",
  "--list",
  "--show-current",
  "--no-abbrev",
  "--no-color",
  "--ignore-case",
  "--omit-empty",
  "--no-column",
  "--quiet"
]);
var ALLOWED_BRANCH_EQ_ONLY_OPTIONAL_FLAGS = new Set([
  "--abbrev",
  "--color",
  "--column"
]);
var ALLOWED_BRANCH_COMMIT_OPTIONAL_FLAGS = new Set([
  "--merged",
  "--no-merged"
]);
var ALLOWED_BRANCH_COMMIT_VALUE_FLAGS = new Set([
  "--contains",
  "--no-contains",
  "--points-at"
]);
var ALLOWED_BRANCH_VALUE_FLAGS = new Set([
  "--contains",
  "--no-contains",
  "--points-at",
  "--sort",
  "--format"
]);
var ALLOWED_BRANCH_SHORT_CHARS = new Set(["a", "r", "v", "l", "q", "i"]);
var ALLOWED_TAG_BOOL_FLAGS = new Set([
  "--list",
  "--no-color",
  "--ignore-case",
  "--omit-empty",
  "--no-column"
]);
var ALLOWED_TAG_EQ_ONLY_OPTIONAL_FLAGS = new Set(["--color", "--column"]);
var ALLOWED_TAG_COMMIT_OPTIONAL_FLAGS = new Set(["--merged", "--no-merged"]);
var ALLOWED_TAG_COMMIT_VALUE_FLAGS = new Set([
  "--contains",
  "--no-contains",
  "--points-at"
]);
var ALLOWED_TAG_VALUE_FLAGS = new Set([
  "--contains",
  "--no-contains",
  "--points-at",
  "--sort",
  "--format"
]);
var ALLOWED_TAG_SHORT_CHARS = new Set(["l", "i"]);
var ALLOWED_REMOTE_SUBCOMMANDS = new Set(["show", "get-url"]);
function tokenizeArgs(input) {
  const tokens = [];
  let current = "";
  let quote = null;
  let escape = false;
  for (let i = 0;i < input.length; i++) {
    const ch = input[i];
    if (escape) {
      current += ch;
      escape = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escape = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (quote) {
    throw new Error("Unterminated quote in git query");
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}
function validateReadonlyGitArgs(pattern) {
  const rawTokens = tokenizeArgs(pattern.trim());
  const tokens = rawTokens[0] === "git" ? rawTokens.slice(1) : rawTokens;
  if (tokens.length === 0) {
    throw new Error("Empty git query. Example: 'status --short' or 'log -n 5 --oneline'");
  }
  const subcmd = tokens[0];
  if (subcmd.startsWith("-")) {
    throw new Error(`Git query must start with a read-only subcommand (got '${subcmd}')`);
  }
  if (!READONLY_GIT_SUBCOMMANDS.has(subcmd)) {
    throw new Error(`Git subcommand '${subcmd}' is not allowed in batch_search (read-only only: ${[...READONLY_GIT_SUBCOMMANDS].join(", ")})`);
  }
  const rest = tokens.slice(1);
  for (const arg of rest) {
    if (arg === "&&" || arg === "||" || arg === ";" || arg === "|") {
      throw new Error(`Shell operator '${arg}' is not supported in git queries; split chained commands into separate batch_search queries`);
    }
    const flagName = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
    if (FORBIDDEN_GIT_GLOBAL_FLAGS.has(flagName) || arg.startsWith("--output=") || flagName === "--ext" || flagName.startsWith("--ext-") || flagName.startsWith("--textc") || arg.startsWith("-c") && arg.length > 2) {
      throw new Error(`Flag '${arg}' is not allowed in read-only git query`);
    }
  }
  if (subcmd === "status") {
    for (const arg of rest) {
      if (arg === "--")
        break;
      if (arg.startsWith("--")) {
        const flagName = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
        if (flagName.startsWith("--v")) {
          throw new Error(`Flag '${arg}' is not allowed in read-only git status query (verbose status executes diff textconv; use 'diff' instead)`);
        }
      } else if (arg.startsWith("-") && arg.length > 1) {
        for (const ch of arg.slice(1)) {
          if (ch === "u" || ch === "M")
            break;
          if (ch === "v") {
            throw new Error(`Flag '${arg}' is not allowed in read-only git status query (verbose status executes diff textconv; use 'diff' instead)`);
          }
        }
      }
    }
  } else if (subcmd === "branch") {
    let hasListFlag = false;
    let expectValue = false;
    let expectNonFlagCommit = false;
    for (const arg of rest) {
      if (expectValue) {
        expectValue = false;
        continue;
      }
      if (expectNonFlagCommit) {
        expectNonFlagCommit = false;
        if (arg.startsWith("-")) {
          throw new Error(`Expected commit ref after commit filter flag (got '${arg}')`);
        }
        continue;
      }
      if (arg === "--") {
        if (!hasListFlag) {
          throw new Error("Positional branch arguments are only allowed with --list in read-only mode");
        }
        break;
      }
      if (arg.startsWith("--")) {
        const eqIdx = arg.indexOf("=");
        const flagName = eqIdx !== -1 ? arg.slice(0, eqIdx) : arg;
        if (eqIdx !== -1) {
          if (!ALLOWED_BRANCH_VALUE_FLAGS.has(flagName) && !ALLOWED_BRANCH_EQ_ONLY_OPTIONAL_FLAGS.has(flagName) && !ALLOWED_BRANCH_COMMIT_OPTIONAL_FLAGS.has(flagName)) {
            throw new Error(`Flag '${arg}' is not allowed in read-only git branch query`);
          }
        } else if (ALLOWED_BRANCH_COMMIT_VALUE_FLAGS.has(flagName)) {
          expectNonFlagCommit = true;
          hasListFlag = true;
        } else if (ALLOWED_BRANCH_COMMIT_OPTIONAL_FLAGS.has(flagName)) {
          expectNonFlagCommit = true;
          hasListFlag = true;
        } else if (ALLOWED_BRANCH_VALUE_FLAGS.has(flagName)) {
          expectValue = true;
        } else if (!ALLOWED_BRANCH_BOOL_FLAGS.has(flagName) && !ALLOWED_BRANCH_EQ_ONLY_OPTIONAL_FLAGS.has(flagName)) {
          throw new Error(`Flag '${arg}' is not allowed in read-only git branch query`);
        }
        if (flagName === "--list" || ALLOWED_BRANCH_COMMIT_OPTIONAL_FLAGS.has(flagName) || ALLOWED_BRANCH_COMMIT_VALUE_FLAGS.has(flagName)) {
          hasListFlag = true;
        }
      } else if (arg.startsWith("-") && arg.length > 1) {
        for (const ch of arg.slice(1)) {
          if (!ALLOWED_BRANCH_SHORT_CHARS.has(ch)) {
            throw new Error(`Flag '${arg}' is not allowed in read-only git branch query`);
          }
          if (ch === "l")
            hasListFlag = true;
        }
      } else if (!hasListFlag) {
        throw new Error(`Positional branch argument '${arg}' is only allowed with --list in read-only mode`);
      }
    }
  } else if (subcmd === "tag") {
    let allowsPositionals = false;
    let expectValue = false;
    let expectNonFlagCommit = false;
    for (const arg of rest) {
      if (expectValue) {
        expectValue = false;
        continue;
      }
      if (expectNonFlagCommit) {
        expectNonFlagCommit = false;
        if (arg.startsWith("-")) {
          throw new Error(`Expected commit ref after commit filter flag (got '${arg}')`);
        }
        continue;
      }
      if (arg === "--") {
        if (!allowsPositionals) {
          throw new Error("Positional tag arguments are only allowed with --list in read-only mode");
        }
        break;
      }
      if (arg.startsWith("--")) {
        const eqIdx = arg.indexOf("=");
        const flagName = eqIdx !== -1 ? arg.slice(0, eqIdx) : arg;
        if (eqIdx !== -1) {
          if (!ALLOWED_TAG_VALUE_FLAGS.has(flagName) && !ALLOWED_TAG_EQ_ONLY_OPTIONAL_FLAGS.has(flagName) && !ALLOWED_TAG_COMMIT_OPTIONAL_FLAGS.has(flagName)) {
            throw new Error(`Flag '${arg}' is not allowed in read-only git tag query`);
          }
        } else if (ALLOWED_TAG_COMMIT_VALUE_FLAGS.has(flagName)) {
          expectNonFlagCommit = true;
          allowsPositionals = true;
        } else if (ALLOWED_TAG_COMMIT_OPTIONAL_FLAGS.has(flagName)) {
          expectNonFlagCommit = true;
          allowsPositionals = true;
        } else if (ALLOWED_TAG_VALUE_FLAGS.has(flagName)) {
          expectValue = true;
        } else if (!ALLOWED_TAG_BOOL_FLAGS.has(flagName) && !ALLOWED_TAG_EQ_ONLY_OPTIONAL_FLAGS.has(flagName)) {
          throw new Error(`Flag '${arg}' is not allowed in read-only git tag query`);
        }
        if (flagName === "--list" || ALLOWED_TAG_COMMIT_OPTIONAL_FLAGS.has(flagName) || ALLOWED_TAG_COMMIT_VALUE_FLAGS.has(flagName)) {
          allowsPositionals = true;
        }
      } else if (arg.startsWith("-") && arg.length > 1) {
        if (/^-n\d*$/.test(arg)) {
          allowsPositionals = true;
        } else {
          for (const ch of arg.slice(1)) {
            if (!ALLOWED_TAG_SHORT_CHARS.has(ch)) {
              throw new Error(`Flag '${arg}' is not allowed in read-only git tag query`);
            }
            if (ch === "l")
              allowsPositionals = true;
          }
        }
      } else if (!allowsPositionals) {
        throw new Error(`Positional tag argument '${arg}' is only allowed with --list in read-only mode`);
      }
    }
  } else if (subcmd === "remote") {
    let remoteSubcmd = null;
    for (const arg of rest) {
      if (!remoteSubcmd) {
        if (arg === "-v" || arg === "--verbose")
          continue;
        if (arg.startsWith("-")) {
          throw new Error(`Flag '${arg}' is not allowed in read-only git remote query`);
        }
        if (!ALLOWED_REMOTE_SUBCOMMANDS.has(arg)) {
          throw new Error(`Mutating git remote subcommand '${arg}' is not allowed`);
        }
        remoteSubcmd = arg;
      } else if (arg.startsWith("-")) {
        const okFlag = remoteSubcmd === "show" && arg === "-n" || remoteSubcmd === "get-url" && (arg === "--push" || arg === "--all");
        if (!okFlag) {
          throw new Error(`Flag '${arg}' is not allowed for read-only git remote ${remoteSubcmd}`);
        }
      } else if (arg.includes("://") || arg.includes(":") || arg.includes("/") || arg.includes("\\")) {
        throw new Error(`Remote target '${arg}' must be a configured remote name, not a URL or path`);
      }
    }
  }
  return ["--no-pager", subcmd, ...rest];
}
var FILE_TYPE_GLOBS = {
  c: ["*.c", "*.h"],
  cpp: ["*.cc", "*.cpp", "*.cxx", "*.hpp", "*.hh", "*.hxx", "*.h"],
  cs: ["*.cs"],
  csharp: ["*.cs"],
  css: ["*.css", "*.scss", "*.sass", "*.less"],
  gd: ["*.gd"],
  gdscript: ["*.gd"],
  go: ["*.go"],
  html: ["*.html", "*.htm"],
  java: ["*.java"],
  javascript: ["*.js", "*.jsx", "*.mjs", "*.cjs"],
  js: ["*.js", "*.jsx", "*.mjs", "*.cjs"],
  json: ["*.json", "*.jsonc"],
  kotlin: ["*.kt", "*.kts"],
  kt: ["*.kt", "*.kts"],
  markdown: ["*.md", "*.mdx", "*.markdown"],
  md: ["*.md", "*.mdx", "*.markdown"],
  php: ["*.php"],
  py: ["*.py", "*.pyi"],
  python: ["*.py", "*.pyi"],
  rb: ["*.rb"],
  rs: ["*.rs"],
  ruby: ["*.rb"],
  rust: ["*.rs"],
  sh: ["*.sh", "*.bash", "*.zsh"],
  shell: ["*.sh", "*.bash", "*.zsh"],
  sql: ["*.sql"],
  svelte: ["*.svelte"],
  swift: ["*.swift"],
  toml: ["*.toml"],
  ts: ["*.ts", "*.tsx", "*.mts", "*.cts"],
  typescript: ["*.ts", "*.tsx", "*.mts", "*.cts"],
  vue: ["*.vue"],
  xml: ["*.xml"],
  yaml: ["*.yml", "*.yaml"],
  yml: ["*.yml", "*.yaml"]
};
function resolveFileTypeGlobs(fileType) {
  if (fileType === undefined)
    return null;
  if (typeof fileType !== "string")
    throw new Error("fileType must be a string");
  const key = fileType.trim().toLowerCase().replace(/^\./, "");
  if (!key)
    return null;
  const mapped = FILE_TYPE_GLOBS[key];
  if (Object.hasOwn(FILE_TYPE_GLOBS, key))
    return mapped;
  if (/^[a-z0-9]+$/i.test(key))
    return [`*.${key}`];
  throw new Error(`Unsupported fileType '${fileType}'`);
}
function fileTypeMatcher(fileType) {
  const matchers = (resolveFileTypeGlobs(fileType) ?? []).map(globToRegExp);
  return (file) => matchers.length === 0 || matchers.some((matcher) => matcher.test(path6.basename(file)));
}
function parseRgJsonIntoMap(stdout, baseCwd, matchesType, multiline, byFile) {
  for (const rawLine of stdout.split(`
`)) {
    if (!rawLine || !rawLine.includes('"type":"match"') && !rawLine.includes('"type":"context"')) {
      continue;
    }
    let ev;
    try {
      ev = JSON.parse(rawLine);
    } catch {
      continue;
    }
    if (ev.type !== "match" && ev.type !== "context")
      continue;
    const rawFile = ev.data?.path?.text ?? (ev.data?.path?.bytes ? Buffer.from(ev.data.path.bytes, "base64").toString("utf8") : undefined);
    const lineNumber = ev.data?.line_number;
    const rawBuf = ev.data?.lines?.bytes ? Buffer.from(ev.data.lines.bytes, "base64") : null;
    const rawText = ev.data?.lines?.text ?? (rawBuf ? rawBuf.toString("utf8") : "");
    if (!rawFile || typeof lineNumber !== "number" || !matchesType(rawFile))
      continue;
    const relFile = relativeFile(baseCwd, rawFile);
    let lineMap = byFile.get(relFile);
    if (!lineMap) {
      lineMap = new Map;
      byFile.set(relFile, lineMap);
    }
    const isMatch = ev.type === "match";
    const submatchRanges = [];
    if (isMatch && Array.isArray(ev.data?.submatches) && ev.data.submatches.length > 0) {
      let utf8Buf = rawBuf;
      const isAsciiOnly = !utf8Buf && Buffer.byteLength(rawText, "utf8") === rawText.length;
      const byteToChar = (byteOffset) => {
        if (byteOffset <= 0)
          return 0;
        if (isAsciiOnly)
          return Math.min(byteOffset, rawText.length);
        if (!utf8Buf)
          utf8Buf = Buffer.from(rawText, "utf8");
        const clamped = Math.min(byteOffset, utf8Buf.length);
        return utf8Buf.subarray(0, clamped).toString("utf8").length;
      };
      for (const sm of ev.data.submatches) {
        if (typeof sm?.start !== "number")
          continue;
        const start = byteToChar(sm.start);
        const end = typeof sm.end === "number" ? Math.max(start, byteToChar(sm.end)) : start;
        submatchRanges.push({ end, start });
      }
    }
    const lineText = rawText.replace(/\r?\n$/, "");
    const segments = isMatch && multiline ? lineText.split(/\r?\n/) : [lineText];
    let segStart = 0;
    for (const [offset, text] of segments.entries()) {
      const segEnd = segStart + text.length;
      const line = lineNumber + offset;
      if (!lineMap.get(line)?.isMatch) {
        let matchStart;
        let matchEnd;
        if (isMatch && submatchRanges.length > 0) {
          const hit = submatchRanges.find((r) => r.start === r.end ? r.start >= segStart && r.start <= segEnd : r.start <= segEnd && r.end > segStart);
          if (hit) {
            matchStart = Math.max(0, Math.min(hit.start - segStart, text.length));
            matchEnd = Math.max(matchStart, Math.min(hit.end - segStart, text.length));
          }
        }
        lineMap.set(line, {
          isMatch,
          lineNumber: line,
          text,
          ...matchStart !== undefined ? { matchEnd, matchStart } : {}
        });
      }
      segStart = segEnd;
      if (rawText[segStart] === "\r" && rawText[segStart + 1] === `
`) {
        segStart += 2;
      } else if (rawText[segStart] === `
`) {
        segStart += 1;
      }
    }
  }
}
async function runTextOrRegexWithRg(query, searchRoot, baseCwd, budget) {
  const maxResults = clampInt(query.maxResults, 1, 200, 40);
  const contextLines = clampInt(query.contextLines, 0, MAX_CONTEXT_LINES, 0);
  const summary = query.outputMode === "count" || query.outputMode === "files_with_matches";
  const typeGlobs = resolveFileTypeGlobs(query.fileType);
  const matchesType = fileTypeMatcher(query.fileType);
  const fileStat = await fs6.stat(searchRoot);
  const isFileTarget = fileStat.isFile();
  if (isFileTarget) {
    if (typeGlobs && !matchesType(searchRoot)) {
      return { files: [], totalMatches: 0, truncated: false };
    }
    if (fileStat.size > 2 * 1024 * 1024) {
      return { files: [], totalMatches: 0, truncated: false };
    }
    if (query.glob) {
      const negated = query.glob.startsWith("!");
      const rawGlob = negated ? query.glob.slice(1) : query.glob;
      const globRe = globToRegExp(rawGlob);
      const relPosix = relativeFile(baseCwd, searchRoot);
      const matched = globRe.test(relPosix) || globRe.test(path6.basename(searchRoot));
      if (negated ? matched : !matched) {
        return { files: [], totalMatches: 0, truncated: false };
      }
    }
    const fh = await fs6.open(searchRoot, "r");
    try {
      const head = Buffer.alloc(Math.min(fileStat.size, 8192));
      const { bytesRead } = await fh.read(head, 0, head.length, 0);
      if (isLikelyBinary(head.subarray(0, bytesRead))) {
        return { files: [], totalMatches: 0, truncated: false };
      }
    } finally {
      await fh.close();
    }
  }
  const perFileCap = isFileTarget ? maxResults : Math.min(maxResults, 50);
  const args = [
    "--no-config",
    "--no-messages",
    "--max-filesize",
    "2M",
    "--crlf"
  ];
  if (query.multiline)
    args.push("--multiline", "--multiline-dotall");
  if (typeGlobs) {
    for (const glob of typeGlobs)
      args.push("--type-add", `agyfilter:${glob}`);
    args.push("--type", "agyfilter");
  }
  if (query.type === "text") {
    args.push("--fixed-strings");
  }
  if (query.caseSensitive === false) {
    args.push("--ignore-case");
  }
  if (query.glob) {
    args.push(`--glob=${query.glob}`);
  }
  const relNative = path6.relative(baseCwd, searchRoot);
  const relRoot = toPosixPath(relNative);
  const isInsideBaseCwd = relRoot === "" || relRoot !== ".." && !relRoot.startsWith("../") && !path6.isAbsolute(relRoot);
  const rgSearchTarget = isInsideBaseCwd ? !relNative ? "." : relNative === "-" ? `.${path6.sep}-` : relNative : searchRoot;
  const rootSegments = isInsideBaseCwd ? relRoot ? relRoot.split("/") : [] : toPosixPath(searchRoot).split("/").filter(Boolean);
  const positiveGlob = query.glob && !query.glob.startsWith("!") ? query.glob : null;
  for (const dir of [
    "node_modules",
    ".git",
    "dist",
    "build",
    "target",
    "coverage",
    "__pycache__",
    ".venv",
    ".next"
  ]) {
    if (!rootSegments.includes(dir) && !(positiveGlob && globTargetsDir(positiveGlob, dir))) {
      args.push(`--glob=!**/${dir}/**`);
    }
  }
  if (!positiveGlob || !positiveGlob.includes("tsbuildinfo")) {
    args.push("--glob=!**/*.tsbuildinfo");
  }
  let rgTimedOut = false;
  const runRg = async (runArgs, opts) => {
    const remainingMs = getRemainingMs(budget.callDeadline);
    if (remainingMs <= 0) {
      rgTimedOut = true;
      return {
        durationMs: 0,
        exitCode: null,
        signal: null,
        stderr: "",
        stdout: "",
        timedOut: true,
        truncated: false
      };
    }
    const res = await execBinaryAsync(getRipgrepBinary(), runArgs, {
      abortOnTruncate: opts?.abortOnTruncate,
      cwd: baseCwd,
      maxOutputBytes: opts?.maxOutputBytes ?? 2 * 1024 * 1024,
      timeoutMs: Math.max(250, Math.min(15000, remainingMs))
    });
    if (res.timedOut) {
      rgTimedOut = true;
    }
    if (opts?.abortOnTruncate && res.truncated) {
      return res;
    }
    if (res.error) {
      throw new Error(`rg spawn error: ${res.error}`);
    }
    if (res.exitCode === 2 && !(opts?.allowPartialError && !res.stderr.trim())) {
      throw new Error(res.stderr.trim() || `rg failed for pattern: ${query.pattern}`);
    }
    return res;
  };
  const cutShort = (res) => res.truncated || res.timedOut || res.exitCode === null;
  if (summary) {
    const res = await runRg([
      ...args,
      ...query.outputMode === "count" ? [
        query.multiline ? "--count-matches" : "--count",
        "--with-filename",
        "--null"
      ] : ["--files-with-matches", "--null"],
      "--",
      query.pattern,
      rgSearchTarget
    ]);
    const files = [];
    const out = res.stdout;
    let pos = 0;
    while (pos < out.length) {
      const nul = out.indexOf("\x00", pos);
      if (nul === -1)
        break;
      const rawFile = out.slice(pos, nul);
      let count = 0;
      if (query.outputMode === "count") {
        const nl = out.indexOf(`
`, nul + 1);
        if (nl === -1)
          break;
        const rawCount = out.slice(nul + 1, nl).trim();
        count = Number(rawCount);
        pos = nl + 1;
      } else {
        pos = nul + 1;
      }
      if (!rawFile || !matchesType(rawFile))
        continue;
      files.push({
        count: Number.isFinite(count) ? count : 0,
        file: relativeFile(baseCwd, rawFile),
        lines: []
      });
    }
    files.sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
    return {
      files: files.slice(0, maxResults),
      totalMatches: 0,
      truncated: files.length > maxResults || cutShort(res),
      ...rgTimedOut ? { budgetExceeded: true } : {}
    };
  }
  const maxCountArgs = query.multiline ? [] : ["--max-count", String(perFileCap + 1)];
  let chosen = [];
  let truncated = false;
  const byFile = new Map;
  let ranSinglePass = false;
  if (!isFileTarget) {
    const singlePassRes = await runRg([
      ...args,
      ...maxCountArgs,
      "--json",
      ...contextLines > 0 ? ["-C", String(contextLines)] : [],
      "--",
      query.pattern,
      rgSearchTarget
    ], {
      abortOnTruncate: true,
      maxOutputBytes: budget.singlePassMaxOutputBytes
    });
    if (!singlePassRes.truncated) {
      ranSinglePass = true;
      if (cutShort(singlePassRes))
        truncated = true;
      parseRgJsonIntoMap(singlePassRes.stdout, baseCwd, matchesType, Boolean(query.multiline), byFile);
      const sortedRelFiles = [...byFile.keys()].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
      chosen = sortedRelFiles.map((relFile) => ({
        count: Number.POSITIVE_INFINITY,
        rawFile: relFile,
        relFile
      }));
      if (chosen.length === 0) {
        return {
          files: [],
          totalMatches: 0,
          truncated,
          ...rgTimedOut ? { budgetExceeded: true } : {}
        };
      }
    }
  }
  if (!ranSinglePass) {
    if (isFileTarget) {
      chosen = [
        {
          count: Number.POSITIVE_INFINITY,
          rawFile: searchRoot,
          relFile: relativeFile(baseCwd, searchRoot)
        }
      ];
    } else {
      const counts = await runRg([
        ...args,
        ...maxCountArgs,
        "--count",
        "--with-filename",
        "--null",
        "--",
        query.pattern,
        rgSearchTarget
      ]);
      const counted = [];
      for (const record of counts.stdout.split(`
`).slice(0, -1)) {
        const sep = record.lastIndexOf("\x00");
        const count = Number(record.slice(sep + 1));
        if (sep <= 0 || !Number.isInteger(count) || count <= 0)
          continue;
        const rawFile = record.slice(0, sep);
        if (!matchesType(rawFile))
          continue;
        counted.push({
          count,
          rawFile,
          relFile: relativeFile(baseCwd, rawFile)
        });
      }
      counted.sort((a, b) => a.relFile < b.relFile ? -1 : a.relFile > b.relFile ? 1 : 0);
      chosen = [];
      let coveredMatches = 0;
      for (const item of counted) {
        if (coveredMatches >= maxResults)
          break;
        chosen.push(item);
        coveredMatches += query.multiline ? item.count : Math.min(item.count, perFileCap);
      }
      truncated = cutShort(counts) || chosen.length < counted.length;
      if (chosen.length === 0) {
        return {
          files: [],
          totalMatches: 0,
          truncated,
          ...rgTimedOut ? { budgetExceeded: true } : {}
        };
      }
    }
    const toRgArgPath = (rawFile) => {
      const rel = path6.relative(baseCwd, path6.resolve(baseCwd, rawFile));
      const chosenPath = rel && rel !== ".." && !rel.startsWith(`..${path6.sep}`) && !path6.isAbsolute(rel) ? rel : rawFile;
      return chosenPath === "-" ? `.${path6.sep}-` : chosenPath;
    };
    const rgChunks = [];
    let currentChunk = [];
    let currentChunkChars = 0;
    const maxArgChars = 20000;
    for (const item of chosen) {
      const argPath = toRgArgPath(item.rawFile);
      const est = argPath.length + 3;
      if (currentChunk.length > 0 && currentChunkChars + est > maxArgChars) {
        rgChunks.push(currentChunk);
        currentChunk = [];
        currentChunkChars = 0;
      }
      currentChunk.push(argPath);
      currentChunkChars += est;
    }
    if (currentChunk.length > 0)
      rgChunks.push(currentChunk);
    for (const chunk of rgChunks) {
      const res = await runRg([
        ...args,
        ...maxCountArgs,
        "--json",
        ...contextLines > 0 ? ["-C", String(contextLines)] : [],
        "--",
        query.pattern,
        ...chunk
      ], { allowPartialError: !isFileTarget });
      if (cutShort(res))
        truncated = true;
      parseRgJsonIntoMap(res.stdout, baseCwd, matchesType, Boolean(query.multiline), byFile);
    }
  }
  const files = [];
  let totalMatches = 0;
  for (const { relFile, count } of chosen) {
    if (totalMatches >= maxResults) {
      truncated = true;
      break;
    }
    const fileCap = query.multiline ? maxResults : Math.min(count, perFileCap);
    const budget = Math.min(fileCap, maxResults - totalMatches);
    const sorted = [...byFile.get(relFile)?.values() ?? []].sort((a, b) => a.lineNumber - b.lineNumber);
    const lines = [];
    let kept = 0;
    let lastKeptMatchLine = -1;
    for (const line of sorted) {
      if (line.isMatch) {
        if (kept === budget) {
          truncated = true;
          if (lastKeptMatchLine !== -1 && line.lineNumber <= lastKeptMatchLine + contextLines) {
            lines.push({
              isMatch: false,
              lineNumber: line.lineNumber,
              text: line.text
            });
          }
          continue;
        }
        kept += 1;
        lastKeptMatchLine = line.lineNumber;
        lines.push(line);
      } else if (kept < budget || line.lineNumber <= lastKeptMatchLine + contextLines) {
        lines.push(line);
      }
    }
    if (kept === 0)
      continue;
    files.push({ file: relFile, lines });
    totalMatches += kept;
  }
  return {
    files,
    totalMatches,
    truncated,
    ...rgTimedOut ? { budgetExceeded: true } : {}
  };
}
function* multilineMatches(content, regex) {
  let previousEnd = -1;
  for (const match of content.matchAll(regex)) {
    const start = match.index;
    if (start === content.length && (content.length === 0 || content.endsWith(`
`)))
      break;
    if (match[0] === "") {
      if (start === previousEnd || content[start - 1] === "\r" && content[start] === `
`)
        continue;
    }
    previousEnd = start + match[0].length;
    yield match;
  }
}
function multilineMatchLines(content, regex, limit) {
  const results = [];
  let line = 0;
  let lineStart = 0;
  let nextBreak = content.indexOf(`
`);
  for (const match of multilineMatches(content, regex)) {
    const start = match.index;
    const rawEnd = start + match[0].length;
    const end = start + Math.max(0, match[0].length - 1);
    while (nextBreak !== -1 && nextBreak < start) {
      line++;
      lineStart = nextBreak + 1;
      nextBreak = content.indexOf(`
`, lineStart);
    }
    while (true) {
      if (results.at(-1)?.lineIndex !== line) {
        const rawLineEnd = nextBreak === -1 ? content.length : nextBreak;
        const lineEnd = rawLineEnd > lineStart && content[rawLineEnd - 1] === "\r" ? rawLineEnd - 1 : rawLineEnd;
        const lineLen = lineEnd - lineStart;
        const matchStart = Math.max(0, Math.min(start - lineStart, lineLen));
        const matchEnd = Math.max(matchStart, Math.min(rawEnd - lineStart, lineLen));
        results.push({ lineIndex: line, matchEnd, matchStart });
      }
      if (results.length >= limit)
        return results;
      if (nextBreak === -1 || nextBreak >= end)
        break;
      line++;
      lineStart = nextBreak + 1;
      nextBreak = content.indexOf(`
`, lineStart);
    }
  }
  return results;
}
async function runTextOrRegexWithNode(query, searchRoot, baseCwd, budget) {
  const maxResults = clampInt(query.maxResults, 1, 200, 40);
  const contextLines = clampInt(query.contextLines, 0, MAX_CONTEXT_LINES, 0);
  const flags = (query.caseSensitive === false ? "i" : "") + (query.multiline ? "gmsu" : "");
  let regex;
  if (query.type === "regex") {
    try {
      regex = new RegExp(query.pattern, flags);
    } catch (err) {
      if (flags.includes("u")) {
        try {
          regex = new RegExp(query.pattern, flags.replace("u", ""));
        } catch {
          throw new Error(`Invalid regex '${query.pattern}': ${err instanceof Error ? err.message : String(err)}`);
        }
      } else {
        throw new Error(`Invalid regex '${query.pattern}': ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } else {
    const escaped = query.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    regex = new RegExp(escaped, flags);
  }
  const summary = query.outputMode === "count" || query.outputMode === "files_with_matches";
  const matchesType = fileTypeMatcher(query.fileType);
  let discoveryTruncated = false;
  const globNegated = Boolean(query.glob && query.glob.startsWith("!"));
  const rawGlob = query.glob ? globNegated ? query.glob.slice(1) : query.glob : null;
  const globRegex = rawGlob ? globToRegExp(rawGlob) : null;
  const skipTsBuildInfo = !rawGlob || !rawGlob.includes("tsbuildinfo");
  const globMatchesFile = (relPosix) => {
    if (skipTsBuildInfo && relPosix.endsWith(".tsbuildinfo"))
      return false;
    if (!matchesType(relPosix))
      return false;
    if (!globRegex)
      return true;
    let matched = globRegex.test(relPosix);
    if (!matched && !rawGlob.includes("/")) {
      const base = relPosix.split("/").pop() ?? relPosix;
      matched = globRegex.test(base);
    }
    return globNegated ? !matched : matched;
  };
  const stat = await fs6.stat(searchRoot);
  const perFileCap = stat.isFile() ? maxResults : Math.min(maxResults, 50);
  let targetFiles;
  let discoveryBudgetExceeded = false;
  if (stat.isFile()) {
    const relPosix = toPosixPath(path6.relative(baseCwd, searchRoot)) || path6.basename(searchRoot);
    targetFiles = globMatchesFile(relPosix) ? [{ abs: searchRoot, rel: relativeFile(baseCwd, searchRoot) }] : [];
  } else {
    const includeHidden = Boolean(rawGlob && !globNegated && patternTargetsHidden(rawGlob));
    let ignoreDirs;
    if (rawGlob && !globNegated) {
      const targeted = [...DEFAULT_IGNORE_DIRS].filter((dir) => globTargetsDir(rawGlob, dir));
      if (targeted.length > 0) {
        ignoreDirs = new Set(DEFAULT_IGNORE_DIRS);
        for (const dir of targeted)
          ignoreDirs.delete(dir);
      }
    }
    const walkRemainingMs = getEffectiveWalkTimeoutMs(budget);
    if (walkRemainingMs <= 0) {
      return {
        budgetExceeded: true,
        files: [],
        totalMatches: 0,
        truncated: true
      };
    }
    const walked = await walkFiles(searchRoot, {
      fileFilter: globMatchesFile,
      ignoreDirs,
      includeHidden,
      maxDirs: budget.walkMaxDirs,
      maxFiles: 8000,
      timeoutMs: walkRemainingMs
    });
    discoveryTruncated = walked.truncated;
    if (walked.timedOut || walked.dirsTruncated) {
      discoveryBudgetExceeded = true;
    }
    const rootRel = toPosixPath(path6.relative(baseCwd, searchRoot));
    const useFastPrefix = Boolean(rootRel === "" || !rootRel.startsWith("..") && !path6.isAbsolute(rootRel));
    targetFiles = walked.files.map((rel) => {
      const abs = path6.join(searchRoot, rel);
      const displayRel = useFastPrefix ? rootRel ? `${rootRel}/${rel}` : rel : relativeFile(baseCwd, abs);
      return { abs, rel: displayRel };
    });
    targetFiles.sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);
  }
  const canBufPrecheck = query.type === "text" && query.caseSensitive !== false && !query.multiline && query.pattern.length > 0 && !query.pattern.includes("�");
  const patternBuf = canBufPrecheck ? Buffer.from(query.pattern, "utf8") : null;
  const canTextCaseInsensitivePrecheck = query.type === "text" && query.caseSensitive === false && !query.multiline && query.pattern.length > 0;
  let wholeFileRegex = null;
  const regexHasDollar = query.type === "regex" && query.pattern.includes("$");
  const regexUnsafeForWholeFile = query.type === "regex" && /\(\?<?[=!]|\(\?[a-z]*-[a-z]*m/.test(query.pattern);
  if (query.type === "regex" && !query.multiline && !regexUnsafeForWholeFile) {
    try {
      wholeFileRegex = new RegExp(regex.source, `${query.caseSensitive === false ? "i" : ""}m`);
    } catch {
      wholeFileRegex = null;
    }
  }
  const files = [];
  let totalMatches = 0;
  let truncated = false;
  const buildFileMatches = (relFile, allLines, keptMatches) => {
    const lineMap = new Map;
    for (const match of keptMatches) {
      const mIdx = match.lineIndex;
      const from = Math.max(0, mIdx - contextLines);
      const to = Math.min(allLines.length - 1, mIdx + contextLines);
      for (let j = from;j <= to; j++) {
        const ln = j + 1;
        const prev = lineMap.get(ln);
        if (j === mIdx) {
          if (!prev?.isMatch) {
            lineMap.set(ln, {
              isMatch: true,
              lineNumber: ln,
              text: allLines[j],
              ...match.matchStart !== undefined ? { matchEnd: match.matchEnd, matchStart: match.matchStart } : {}
            });
          }
        } else if (!prev) {
          lineMap.set(ln, {
            isMatch: false,
            lineNumber: ln,
            text: allLines[j]
          });
        }
      }
    }
    return {
      file: relFile,
      lines: [...lineMap.values()].sort((a, b) => a.lineNumber - b.lineNumber)
    };
  };
  const batchSize = 16;
  let anyFileTruncated = false;
  let scanTimedOut = false;
  for (let i = 0;i < targetFiles.length && !truncated; i += batchSize) {
    if (Date.now() >= budget.callDeadline) {
      scanTimedOut = true;
      truncated = true;
      break;
    }
    const batch = targetFiles.slice(i, i + batchSize);
    const results = await Promise.all(batch.map(async ({
      abs: absFile,
      rel: relFile
    }) => {
      try {
        const st = await fs6.stat(absFile);
        if (st.size > 2 * 1024 * 1024)
          return null;
        const buf = await readFileBufferFast(absFile);
        if (isLikelyBinary(buf))
          return null;
        if (patternBuf && buf.indexOf(patternBuf) === -1)
          return null;
        const content = buf.toString("utf8");
        if (canTextCaseInsensitivePrecheck && !regex.test(content))
          return null;
        if (wholeFileRegex && (!regexHasDollar || buf.indexOf(13) === -1)) {
          if (!wholeFileRegex.test(content))
            return null;
        }
        let lines = [];
        let matchedLines = [];
        let count = 0;
        let fileTruncated = false;
        if (query.multiline && summary) {
          for (const _match of multilineMatches(content, regex)) {
            count++;
            if (query.outputMode === "files_with_matches")
              break;
          }
        } else if (query.multiline) {
          matchedLines = multilineMatchLines(content, regex, maxResults + 1);
          count = matchedLines.length;
          if (count > 0) {
            lines = content.split(/\r?\n/);
            if (lines.length > 0 && lines.at(-1) === "")
              lines.pop();
          }
        } else {
          lines = content.split(/\r?\n/);
          if (lines.length > 0 && lines.at(-1) === "")
            lines.pop();
          for (let idx = 0;idx < lines.length; idx++) {
            const line = lines[idx];
            const hit = summary ? regex.test(line) ? { index: 0, length: 0 } : null : (() => {
              const m = regex.exec(line);
              return m ? { index: m.index, length: m[0].length } : null;
            })();
            if (hit) {
              if (!summary && matchedLines.length >= perFileCap) {
                fileTruncated = true;
                break;
              }
              matchedLines.push({
                lineIndex: idx,
                matchEnd: hit.index + hit.length,
                matchStart: hit.index
              });
              if (query.outputMode === "files_with_matches")
                break;
            }
          }
          count = matchedLines.length;
        }
        if (!count)
          return null;
        return {
          count,
          fileTruncated,
          lines: summary ? [] : lines,
          matchedLines,
          relFile
        };
      } catch {
        return null;
      }
    }));
    for (const item of results) {
      if (!item)
        continue;
      if (summary) {
        if (files.length === maxResults) {
          truncated = true;
          break;
        }
        files.push({ count: item.count, file: item.relFile, lines: [] });
        continue;
      }
      if (item.fileTruncated) {
        anyFileTruncated = true;
      }
      if (totalMatches + item.matchedLines.length > maxResults) {
        const remaining = maxResults - totalMatches;
        if (remaining > 0) {
          const kept = item.matchedLines.slice(0, remaining);
          files.push(buildFileMatches(item.relFile, item.lines, kept));
          totalMatches += kept.length;
        }
        truncated = true;
        break;
      }
      files.push(buildFileMatches(item.relFile, item.lines, item.matchedLines));
      totalMatches += item.matchedLines.length;
    }
  }
  return {
    files,
    totalMatches,
    truncated: truncated || anyFileTruncated || discoveryTruncated,
    ...discoveryBudgetExceeded || scanTimedOut ? { budgetExceeded: true } : {}
  };
}
function buildGlobFallbackPlan(pattern) {
  if (!pattern.includes("{") && pattern.includes("|")) {
    const terms = pattern.split("|").map((part) => part.trim()).filter(Boolean);
    if (terms.length >= 2) {
      const termMatchers = terms.map((term) => {
        const hasGlobMeta = /[*?[\]{}]/.test(term);
        if (hasGlobMeta) {
          try {
            const re = globToRegExp(term);
            const matchBase = !term.includes("/");
            return (relPosix, base) => re.test(relPosix) || matchBase && re.test(base);
          } catch {}
        }
        const needle = term.toLowerCase();
        return (relPosix) => relPosix.toLowerCase().includes(needle);
      });
      const allBare = terms.every((t) => !/[*?[\]{}/]/.test(t));
      const label = allBare ? `**/*{${terms.join(",")}}*` : `{${terms.join(",")}}`;
      return {
        emptyMessage: "(no files matched; hint: glob uses * and {a,b}, not regex |)",
        match: (relPosix, base) => termMatchers.some((fn) => fn(relPosix, base)),
        matchedNote: `[note: exact glob matched 0 files; auto-expanded regex '|' to "${label}" (glob uses * and {a,b}, not |)]`
      };
    }
  }
  if (/^[A-Za-z0-9_-]+$/.test(pattern)) {
    const needle = pattern.toLowerCase();
    return {
      emptyMessage: "(no files matched)",
      match: (relPosix) => relPosix.toLowerCase().includes(needle),
      matchedNote: `[note: exact glob "${pattern}" matched 0 files; showing case-insensitive path matches for "*${pattern}*"]`
    };
  }
  return null;
}
async function formatGlobWalkResult(walked, searchRoot, baseCwd, maxResults, sortBy, notePrefix) {
  const relPrefix = toPosixPath(path6.relative(baseCwd, searchRoot));
  const sortedFiles = [...walked.files].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  if (sortBy === "mtime") {
    const mtimes = new Map;
    for (let i = 0;i < sortedFiles.length; i += 32) {
      await Promise.all(sortedFiles.slice(i, i + 32).map(async (file) => {
        const stat = await fs6.lstat(path6.join(searchRoot, file)).catch(() => {
          return;
        });
        mtimes.set(file, stat?.mtimeMs ?? -Infinity);
      }));
    }
    sortedFiles.sort((a, b) => mtimes.get(b) - mtimes.get(a) || (a < b ? -1 : a > b ? 1 : 0));
  }
  const items = sortedFiles.slice(0, maxResults).map((f) => {
    if (!relPrefix || relPrefix === ".")
      return f;
    return `${relPrefix}/${f}`;
  });
  const truncated = walked.truncated || sortedFiles.length > maxResults;
  const header = notePrefix ? `${notePrefix}
` : "";
  if (!truncated) {
    return `${header}${items.join(`
`)}`;
  }
  const omitted = sortedFiles.slice(maxResults);
  const dirCounts = new Map;
  for (const f of omitted) {
    const slash = f.indexOf("/");
    const bucket = slash === -1 ? "(root)" : `${f.slice(0, slash)}/`;
    dirCounts.set(bucket, (dirCounts.get(bucket) ?? 0) + 1);
  }
  const topDirs = [...dirCounts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, 6).map(([dir, cnt]) => `${dir} (${cnt})`);
  const totalLabel = walked.truncated ? `${walked.files.length}+` : String(walked.files.length);
  const dirSummary = topDirs.length > 0 ? `; omitted dirs: ${topDirs.join(", ")}` : "";
  const budgetNote = walked.timedOut || walked.dirsTruncated ? "; scan budget reached — narrow 'path' or 'glob'" : "";
  const suffix = `
... [truncated at ${maxResults} of ${totalLabel} files${dirSummary}${budgetNote}]`;
  return `${header}${items.join(`
`)}${suffix}`;
}
async function runGlobQuery(query, searchRoot, baseCwd, isFileTarget, budget) {
  const maxResults = clampInt(query.maxResults, 1, 300, 80);
  const pattern = query.pattern.trim() || "**/*";
  const matcher = globToRegExp(pattern);
  const matchBasename = !pattern.includes("/");
  const includeHidden = patternTargetsHidden(pattern);
  if (isFileTarget) {
    const rel = toPosixPath(path6.relative(baseCwd, searchRoot)) || path6.basename(searchRoot);
    const base = path6.basename(searchRoot);
    const matched = matcher.test(rel) || matchBasename && matcher.test(base);
    if (matched)
      return rel;
    const fallback = buildGlobFallbackPlan(pattern);
    if (fallback) {
      return fallback.match(rel, base) ? `${fallback.matchedNote}
${rel}` : fallback.emptyMessage;
    }
    return "(no files matched)";
  }
  const walkRemainingMs = getEffectiveWalkTimeoutMs(budget);
  if (walkRemainingMs <= 0) {
    return "(no files matched before scan budget reached — narrow 'path' or 'glob')";
  }
  const scanLimit = Math.max(maxResults + 1, 2000);
  const walked = await walkFiles(searchRoot, {
    fileFilter: (relPosix) => {
      if (matcher.test(relPosix))
        return true;
      if (matchBasename) {
        const base = relPosix.split("/").pop() ?? relPosix;
        return matcher.test(base);
      }
      return false;
    },
    includeHidden,
    maxDirs: budget.walkMaxDirs,
    maxFiles: scanLimit,
    timeoutMs: walkRemainingMs
  });
  if (walked.files.length > 0) {
    return formatGlobWalkResult(walked, searchRoot, baseCwd, maxResults, query.sortBy);
  }
  if (walked.timedOut || walked.dirsTruncated) {
    return "(no files matched before scan budget reached — narrow 'path' or 'glob')";
  }
  const fallback = buildGlobFallbackPlan(pattern);
  if (fallback) {
    const fallbackRemainingMs = getEffectiveWalkTimeoutMs(budget);
    if (fallbackRemainingMs <= 0) {
      return "(no files matched before scan budget reached — narrow 'path' or 'glob')";
    }
    const fallbackWalked = await walkFiles(searchRoot, {
      fileFilter: (relPosix) => {
        const base = relPosix.split("/").pop() ?? relPosix;
        return fallback.match(relPosix, base);
      },
      includeHidden,
      maxDirs: budget.walkMaxDirs,
      maxFiles: scanLimit,
      timeoutMs: fallbackRemainingMs
    });
    if (fallbackWalked.files.length > 0) {
      return formatGlobWalkResult(fallbackWalked, searchRoot, baseCwd, maxResults, query.sortBy, fallback.matchedNote);
    }
    if (fallbackWalked.timedOut || fallbackWalked.dirsTruncated) {
      return "(no files matched before scan budget reached — narrow 'path' or 'glob')";
    }
    return fallback.emptyMessage;
  }
  return "(no files matched)";
}
function relativeFile(baseCwd, file) {
  return toPosixPath(path6.relative(baseCwd, path6.resolve(baseCwd, file))) || path6.basename(file);
}
async function runFuzzyQuery(query, searchRoot, baseCwd, isFileTarget, budget) {
  const pattern = query.pattern.trim();
  if (!pattern)
    throw new Error("Fuzzy pattern must not be blank");
  const matchesType = fileTypeMatcher(query.fileType);
  const maxResults = clampInt(query.maxResults, 1, 200, 30);
  const walkRemainingMs = getEffectiveWalkTimeoutMs(budget);
  if (!isFileTarget && walkRemainingMs <= 0) {
    return "(no files matched before scan budget reached — narrow 'path')";
  }
  const walked = isFileTarget ? {
    dirsTruncated: false,
    files: [searchRoot],
    timedOut: false,
    truncated: false
  } : await walkFiles(searchRoot, {
    fileFilter: matchesType,
    maxDirs: budget.walkMaxDirs,
    maxFiles: 8000,
    timeoutMs: walkRemainingMs
  });
  const candidates = walked.files.filter(matchesType).map((file) => relativeFile(baseCwd, path6.resolve(searchRoot, file)));
  const { matches, totalMatched } = rankFuzzyPaths(pattern, candidates, maxResults);
  const budgetHit = Boolean(walked.timedOut || walked.dirsTruncated);
  if (matches.length === 0) {
    return budgetHit ? "(no files matched before scan budget reached — narrow 'path')" : "(no files matched)";
  }
  const body = matches.map((match) => match.path).join(`
`);
  const budgetNote = budgetHit ? "; scan budget reached — narrow 'path'" : "";
  const footer = walked.truncated || totalMatched > maxResults ? `
... [truncated; showing ${matches.length} files${budgetNote}]` : "";
  return body + footer;
}
var SHORTLOG_VALUE_FLAGS = new Set([
  "--group",
  "--format",
  "--since",
  "--after",
  "--until",
  "--before",
  "--author",
  "--committer",
  "--grep",
  "--max-count",
  "--skip"
]);
var SHORTLOG_REV_SELECTOR_FLAGS = new Set([
  "--all",
  "--branches",
  "--tags",
  "--remotes",
  "--glob",
  "--stdin"
]);
function hardenGitExecArgs(validatedArgs) {
  const subcmd = validatedArgs[1];
  const rest = validatedArgs.slice(2);
  let subArgs = rest;
  if (subcmd === "diff" || subcmd === "log" || subcmd === "show") {
    subArgs = ["--no-ext-diff", "--no-textconv", ...rest];
  } else if (subcmd === "blame") {
    subArgs = ["--no-textconv", ...rest];
  } else if (subcmd === "remote") {
    const remoteSubIdx = rest.findIndex((a) => !a.startsWith("-"));
    if (remoteSubIdx !== -1 && rest[remoteSubIdx] === "show" && !rest.includes("-n")) {
      subArgs = [
        ...rest.slice(0, remoteSubIdx + 1),
        "-n",
        ...rest.slice(remoteSubIdx + 1)
      ];
    }
  } else if (subcmd === "shortlog") {
    let hasRev = false;
    let expectVal = false;
    let dashDashIdx = -1;
    for (let i = 0;i < rest.length; i++) {
      const a = rest[i];
      if (expectVal) {
        expectVal = false;
        continue;
      }
      if (a === "--") {
        dashDashIdx = i;
        break;
      }
      if (a.startsWith("-")) {
        const flagName = a.includes("=") ? a.slice(0, a.indexOf("=")) : a;
        if (SHORTLOG_REV_SELECTOR_FLAGS.has(flagName)) {
          hasRev = true;
        } else if (!a.includes("=") && SHORTLOG_VALUE_FLAGS.has(flagName)) {
          expectVal = true;
        }
        continue;
      }
      hasRev = true;
    }
    if (!hasRev) {
      subArgs = dashDashIdx === -1 ? [...rest, "HEAD"] : [...rest.slice(0, dashDashIdx), "HEAD", ...rest.slice(dashDashIdx)];
    }
    subArgs = ["--no-ext-diff", "--no-textconv", ...subArgs];
  }
  return [
    "--no-optional-locks",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.quotePath=false",
    "-c",
    "diff.external=",
    "-c",
    "gpg.program=false",
    "-c",
    "gpg.openpgp.program=false",
    "-c",
    "gpg.ssh.program=false",
    "-c",
    "gpg.x509.program=false",
    "--no-pager",
    ...subcmd ? [subcmd, ...subArgs] : subArgs
  ];
}
async function runGitQuery(query, searchRoot, budget) {
  const gitArgs = validateReadonlyGitArgs(query.pattern);
  const execArgs = hardenGitExecArgs(gitArgs);
  const remainingMs = getRemainingMs(budget.callDeadline);
  if (remainingMs <= 0) {
    throw new Error("git query timed out");
  }
  const res = await execBinaryAsync(getGitBinary(), execArgs, {
    cwd: searchRoot,
    env: withNonInteractiveGitEnv(),
    maxOutputBytes: 512 * 1024,
    timeoutMs: Math.max(250, Math.min(1e4, remainingMs))
  });
  if (res.error) {
    throw new Error(`git execution error: ${res.error}`);
  }
  if (res.timedOut) {
    throw new Error("git query timed out");
  }
  if (res.exitCode !== 0) {
    const msg = (res.stderr || res.stdout).trim();
    throw new Error(msg || `git exited with code ${res.exitCode}`);
  }
  const out = res.stdout.trimEnd();
  return out || "(empty output)";
}
var MAX_SEARCH_LINE_CHARS = 240;
function isHighSurrogate(code) {
  return code >= 55296 && code <= 56319;
}
function isLowSurrogate(code) {
  return code >= 56320 && code <= 57343;
}
function formatLineSnippet(line, maxChars = MAX_SEARCH_LINE_CHARS) {
  const text = line.text;
  if (text.length <= maxChars)
    return text;
  if (!line.isMatch || line.matchStart === undefined) {
    return `${sliceSafeChars(text, maxChars)}...`;
  }
  const len = text.length;
  const mStart = clampInt(line.matchStart, 0, len);
  const mEnd = line.matchEnd !== undefined ? clampInt(line.matchEnd, mStart, len) : mStart;
  const prefix = sliceSafeChars(text, maxChars);
  if (mStart < prefix.length && mEnd <= prefix.length) {
    return `${prefix}...`;
  }
  const matchLen = mEnd - mStart;
  const lead = matchLen >= maxChars ? Math.min(Math.floor(maxChars * 0.1), mStart) : Math.min(Math.min(80, Math.floor(maxChars * 0.35)), Math.floor((maxChars - matchLen) / 2));
  let winStart = Math.max(0, mStart - lead);
  let winEnd = Math.min(len, winStart + maxChars);
  if (winEnd === len) {
    winStart = Math.max(0, winEnd - maxChars);
  }
  if (winStart > 0 && winStart < len && isLowSurrogate(text.charCodeAt(winStart))) {
    if (winStart === mStart && isHighSurrogate(text.charCodeAt(winStart - 1))) {
      winStart -= 1;
    } else {
      winStart += 1;
    }
  }
  if (winEnd < len && winEnd > winStart && isHighSurrogate(text.charCodeAt(winEnd - 1))) {
    winEnd -= 1;
  }
  if (winEnd < winStart)
    winEnd = winStart;
  const leadEllipsis = winStart > 0 ? "..." : "";
  const trailEllipsis = winEnd < len ? "..." : "";
  return `${leadEllipsis}${text.slice(winStart, winEnd)}${trailEllipsis}`;
}
function formatFileMatches(files, totalMatches, truncated) {
  if (files.length === 0) {
    return "(no matches)";
  }
  const blocks = [];
  for (const fm of files) {
    const lines = fm.lines.map((l) => {
      const sep = l.isMatch ? ":" : "-";
      return `  ${l.lineNumber}${sep} ${formatLineSnippet(l)}`;
    });
    blocks.push(`${fm.file}
${lines.join(`
`)}`);
  }
  const footer = truncated ? `
... [truncated at ${totalMatches} matches]` : "";
  return `${blocks.join(`
`)}${footer}`;
}
function measureCost(text) {
  return { bytes: Buffer.byteLength(text, "utf8"), chars: text.length };
}
function fileOmissionMarker(omitted) {
  if (omitted <= 0)
    return "";
  return `
  ... (+${omitted} more ${omitted === 1 ? "match" : "matches"})`;
}
function buildTruncatedNotice(shownMatches, totalMatches, shownFiles, totalFiles, maxResultsTruncated, omittedContextOnly) {
  const totalLabel = maxResultsTruncated ? `${totalMatches}+` : `${totalMatches}`;
  const filesLabel = shownFiles < totalFiles ? `across ${shownFiles} of ${totalFiles} files` : totalFiles === 1 ? "in 1 file" : `across ${totalFiles} files`;
  if (omittedContextOnly) {
    return `
... [truncated: showed all ${shownMatches} ${shownMatches === 1 ? "match" : "matches"} ${filesLabel}; omitted context lines${maxResultsTruncated ? `; capped at ${totalMatches} matches` : ""}]`;
  }
  return `
... [truncated: showed ${shownMatches} of ${totalLabel} matches ${filesLabel}]`;
}
function fitShrunkMatchLine(line, maxChars, maxBytes) {
  const prefix = `  ${line.lineNumber}: `;
  const prefixBytes = Buffer.byteLength(prefix, "utf8");
  const availChars = maxChars - prefix.length;
  const availBytes = maxBytes - prefixBytes;
  if (availChars < 24 || availBytes < 24)
    return null;
  let winBudget = Math.min(MAX_SEARCH_LINE_CHARS, Math.max(16, Math.min(availChars, availBytes) - 6));
  for (let attempt = 0;attempt < 6; attempt++) {
    const snippet = formatLineSnippet(line, winBudget);
    const full = `${prefix}${snippet}`;
    const fullBytes = Buffer.byteLength(full, "utf8");
    if (full.length <= maxChars && fullBytes <= maxBytes) {
      return full;
    }
    const ratio = Math.min(availChars / Math.max(1, snippet.length), availBytes / Math.max(1, fullBytes - prefixBytes));
    const nextWin = Math.floor(Math.min(winBudget, snippet.length) * ratio) - 4;
    if (nextWin < 16 || nextWin >= winBudget)
      break;
    winBudget = nextWin;
  }
  return null;
}
function formatBudgetedContentSection(params) {
  const {
    header,
    files,
    totalMatches,
    maxResultsTruncated,
    contextLines,
    charBudget,
    byteBudget
  } = params;
  const headerCost = measureCost(header);
  if (charBudget <= headerCost.chars + 40 || byteBudget <= headerCost.bytes + 40) {
    return null;
  }
  const states = [];
  let totalContextCount = 0;
  for (const fm of files) {
    const matchEntries = [];
    const contextEntries = [];
    let firstMatchLine;
    for (const l of fm.lines) {
      const sep = l.isMatch ? ":" : "-";
      const formatted = `  ${l.lineNumber}${sep} ${formatLineSnippet(l)}`;
      const entry = {
        cost: {
          bytes: 1 + Buffer.byteLength(formatted, "utf8"),
          chars: 1 + formatted.length
        },
        formatted,
        isMatch: l.isMatch,
        lineNumber: l.lineNumber
      };
      if (l.isMatch) {
        if (!firstMatchLine)
          firstMatchLine = l;
        matchEntries.push(entry);
      } else {
        contextEntries.push(entry);
        totalContextCount += 1;
      }
    }
    if (matchEntries.length === 0 || !firstMatchLine)
      continue;
    states.push({
      contextEntries,
      file: fm.file,
      firstMatchLine,
      headerCost: {
        bytes: 1 + Buffer.byteLength(fm.file, "utf8"),
        chars: 1 + fm.file.length
      },
      matchEntries,
      selectedContexts: [],
      selectedLineNums: new Set,
      shownMatches: 0
    });
  }
  if (states.length === 0)
    return null;
  const totalFiles = states.length;
  const effectiveTotalMatches = states.reduce((acc, s) => acc + s.matchEntries.length, 0);
  const actualTotalMatches = Math.max(totalMatches, effectiveTotalMatches);
  let usedChars = headerCost.chars;
  let usedBytes = headerCost.bytes;
  let shownMatches = 0;
  let shownContexts = 0;
  let shownFiles = 0;
  let allFilesFirstChars = headerCost.chars;
  let allFilesFirstBytes = headerCost.bytes;
  for (const st of states) {
    const first = st.matchEntries[0];
    const markerCost = measureCost(fileOmissionMarker(st.matchEntries.length - 1));
    allFilesFirstChars += st.headerCost.chars + first.cost.chars + markerCost.chars;
    allFilesFirstBytes += st.headerCost.bytes + first.cost.bytes + markerCost.bytes;
  }
  const allShownInitialNotice = measureCost(buildTruncatedNotice(totalFiles, actualTotalMatches, totalFiles, totalFiles, maxResultsTruncated, totalFiles === actualTotalMatches));
  if (allFilesFirstChars + allShownInitialNotice.chars <= charBudget && allFilesFirstBytes + allShownInitialNotice.bytes <= byteBudget) {
    for (const st of states) {
      const first = st.matchEntries[0];
      const markerCost = measureCost(fileOmissionMarker(st.matchEntries.length - 1));
      st.shownMatches = 1;
      st.selectedLineNums.add(first.lineNumber);
      usedChars += st.headerCost.chars + first.cost.chars + markerCost.chars;
      usedBytes += st.headerCost.bytes + first.cost.bytes + markerCost.bytes;
      shownMatches += 1;
      shownFiles += 1;
    }
  } else {
    const worstTruncNotice = measureCost(buildTruncatedNotice(actualTotalMatches, actualTotalMatches, totalFiles, totalFiles, maxResultsTruncated, false));
    const minOmittedNotice = totalFiles > 1 ? measureCost(`
... [+${totalFiles} more files; use outputMode: "files_with_matches"]`) : { bytes: 0, chars: 0 };
    const bodyChars = Math.max(0, charBudget - headerCost.chars - worstTruncNotice.chars);
    const bodyBytes = Math.max(0, byteBudget - headerCost.bytes - worstTruncNotice.bytes);
    const targetOmittedChars = totalFiles > 1 ? Math.max(minOmittedNotice.chars, Math.min(220, Math.floor(bodyChars * 0.25))) : 0;
    const targetOmittedBytes = totalFiles > 1 ? Math.max(minOmittedNotice.bytes, Math.min(220, Math.floor(bodyBytes * 0.25))) : 0;
    const tryAddFirstMatch = (st, reserveChars, reserveBytes) => {
      const first = st.matchEntries[0];
      const markerCost = measureCost(fileOmissionMarker(st.matchEntries.length - 1));
      const addChars = st.headerCost.chars + first.cost.chars + markerCost.chars;
      const addBytes = st.headerCost.bytes + first.cost.bytes + markerCost.bytes;
      if (usedChars + addChars + worstTruncNotice.chars + reserveChars <= charBudget && usedBytes + addBytes + worstTruncNotice.bytes + reserveBytes <= byteBudget) {
        st.shownMatches = 1;
        st.selectedLineNums.add(first.lineNumber);
        usedChars += addChars;
        usedBytes += addBytes;
        shownMatches += 1;
        shownFiles += 1;
        return true;
      }
      return false;
    };
    for (const st of states) {
      if (tryAddFirstMatch(st, targetOmittedChars, targetOmittedBytes)) {
        continue;
      }
      if (shownFiles === 0) {
        if (tryAddFirstMatch(st, minOmittedNotice.chars, minOmittedNotice.bytes)) {
          break;
        }
        const markerCost = measureCost(fileOmissionMarker(st.matchEntries.length - 1));
        const availLineChars = charBudget - usedChars - st.headerCost.chars - markerCost.chars - worstTruncNotice.chars - minOmittedNotice.chars - 1;
        const availLineBytes = byteBudget - usedBytes - st.headerCost.bytes - markerCost.bytes - worstTruncNotice.bytes - minOmittedNotice.bytes - 1;
        const shrunk = fitShrunkMatchLine(st.firstMatchLine, availLineChars, availLineBytes);
        if (shrunk) {
          const shrunkCost = {
            bytes: 1 + Buffer.byteLength(shrunk, "utf8"),
            chars: 1 + shrunk.length
          };
          st.matchEntries[0] = {
            ...st.matchEntries[0],
            cost: shrunkCost,
            formatted: shrunk
          };
          st.shownMatches = 1;
          st.selectedLineNums.add(st.matchEntries[0].lineNumber);
          usedChars += st.headerCost.chars + shrunkCost.chars + markerCost.chars;
          usedBytes += st.headerCost.bytes + shrunkCost.bytes + markerCost.bytes;
          shownMatches += 1;
          shownFiles += 1;
        }
      }
      break;
    }
    if (shownFiles === 0) {
      return null;
    }
  }
  if (shownFiles === totalFiles) {
    const matchExhausted = new Array(totalFiles).fill(false);
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (let f = 0;f < totalFiles; f++) {
        if (matchExhausted[f])
          continue;
        const st = states[f];
        if (st.shownMatches >= st.matchEntries.length) {
          matchExhausted[f] = true;
          continue;
        }
        const entry = st.matchEntries[st.shownMatches];
        const prevMarkerCost = measureCost(fileOmissionMarker(st.matchEntries.length - st.shownMatches));
        const nextMarkerCost = measureCost(fileOmissionMarker(st.matchEntries.length - (st.shownMatches + 1)));
        const deltaChars = entry.cost.chars + nextMarkerCost.chars - prevMarkerCost.chars;
        const deltaBytes = entry.cost.bytes + nextMarkerCost.bytes - prevMarkerCost.bytes;
        const nextShownMatches = shownMatches + 1;
        const nextNoticeCost = measureCost(buildTruncatedNotice(nextShownMatches, actualTotalMatches, shownFiles, totalFiles, maxResultsTruncated, nextShownMatches === actualTotalMatches));
        if (usedChars + deltaChars + nextNoticeCost.chars <= charBudget && usedBytes + deltaBytes + nextNoticeCost.bytes <= byteBudget) {
          st.shownMatches += 1;
          st.selectedLineNums.add(entry.lineNumber);
          usedChars += deltaChars;
          usedBytes += deltaBytes;
          shownMatches = nextShownMatches;
          progressed = true;
        } else {
          matchExhausted[f] = true;
        }
      }
    }
    if (contextLines > 0 && totalContextCount > 0) {
      const eligibleByFile = states.map((st) => {
        if (st.contextEntries.length === 0)
          return [];
        const renderedMatches = st.matchEntries.slice(0, st.shownMatches).map((m) => m.lineNumber);
        const unrenderedSet = new Set(st.matchEntries.slice(st.shownMatches).map((m) => m.lineNumber));
        const eligible = [];
        for (const ctx of st.contextEntries) {
          let bestDist = Number.POSITIVE_INFINITY;
          for (const mLn of renderedMatches) {
            const dist = Math.abs(ctx.lineNumber - mLn);
            if (dist > contextLines || dist >= bestDist)
              continue;
            const lo = Math.min(ctx.lineNumber, mLn);
            const hi = Math.max(ctx.lineNumber, mLn);
            let blocked = false;
            for (let ln = lo + 1;ln < hi; ln++) {
              if (unrenderedSet.has(ln)) {
                blocked = true;
                break;
              }
            }
            if (!blocked) {
              bestDist = dist;
            }
          }
          if (bestDist <= contextLines) {
            eligible.push({ dist: bestDist, entry: ctx });
          }
        }
        eligible.sort((a, b) => a.dist - b.dist || a.entry.lineNumber - b.entry.lineNumber);
        return eligible.map((e) => e.entry);
      });
      const noticeCost = measureCost(buildTruncatedNotice(shownMatches, actualTotalMatches, shownFiles, totalFiles, maxResultsTruncated, shownMatches === actualTotalMatches));
      const pickedCtxIdx = states.map(() => new Set);
      let ctxProgressed = true;
      while (ctxProgressed) {
        ctxProgressed = false;
        for (let f = 0;f < totalFiles; f++) {
          const candidates = eligibleByFile[f];
          if (candidates.length === 0)
            continue;
          const st = states[f];
          const picked = pickedCtxIdx[f];
          for (let cIdx = 0;cIdx < candidates.length; cIdx++) {
            if (picked.has(cIdx))
              continue;
            const ctx = candidates[cIdx];
            if (!st.selectedLineNums.has(ctx.lineNumber - 1) && !st.selectedLineNums.has(ctx.lineNumber + 1)) {
              continue;
            }
            if (usedChars + ctx.cost.chars + noticeCost.chars <= charBudget && usedBytes + ctx.cost.bytes + noticeCost.bytes <= byteBudget) {
              picked.add(cIdx);
              st.selectedContexts.push(ctx);
              st.selectedLineNums.add(ctx.lineNumber);
              usedChars += ctx.cost.chars;
              usedBytes += ctx.cost.bytes;
              shownContexts += 1;
              ctxProgressed = true;
              break;
            }
          }
        }
      }
    }
  }
  const parts = [header];
  for (let f = 0;f < shownFiles; f++) {
    const st = states[f];
    parts.push(`
${st.file}`);
    const chosenLines = [
      ...st.matchEntries.slice(0, st.shownMatches),
      ...st.selectedContexts
    ].sort((a, b) => a.lineNumber - b.lineNumber);
    for (const line of chosenLines) {
      parts.push(`
${line.formatted}`);
    }
    const omittedInFile = st.matchEntries.length - st.shownMatches;
    if (omittedInFile > 0) {
      parts.push(fileOmissionMarker(omittedInFile));
    }
  }
  const omittedContextOnly = shownFiles === totalFiles && shownMatches === actualTotalMatches && shownContexts < totalContextCount;
  const truncLine = shownFiles < totalFiles || shownMatches < actualTotalMatches || shownContexts < totalContextCount ? buildTruncatedNotice(shownMatches, actualTotalMatches, shownFiles, totalFiles, maxResultsTruncated, omittedContextOnly) : maxResultsTruncated ? `
... [truncated at ${totalMatches} matches]` : "";
  let omittedFilesLine = "";
  if (shownFiles < totalFiles) {
    const bodySoFar = parts.join("");
    const truncCost = measureCost(truncLine);
    const remChars = charBudget - bodySoFar.length - truncCost.chars;
    const remBytes = byteBudget - Buffer.byteLength(bodySoFar, "utf8") - truncCost.bytes;
    const unshown = states.slice(shownFiles);
    const allItems = unshown.map((st) => `${st.file} (${st.matchEntries.length})`);
    const allLine = `
... [more files: ${allItems.join(", ")}]`;
    if (allLine.length <= remChars && Buffer.byteLength(allLine, "utf8") <= remBytes) {
      omittedFilesLine = allLine;
    } else {
      const named = [];
      let bestLine = "";
      for (let i = 0;i < unshown.length; i++) {
        const item = allItems[i];
        const leftAfter = unshown.length - (i + 1);
        const list = named.length === 0 ? item : `${named.join(", ")}, ${item}`;
        const suffix = leftAfter > 0 ? `, +${leftAfter} more ${leftAfter === 1 ? "file" : "files"}; use outputMode: "files_with_matches"]` : "]";
        const candidate = `
... [more files: ${list}${suffix}`;
        if (candidate.length <= remChars && Buffer.byteLength(candidate, "utf8") <= remBytes) {
          named.push(item);
          bestLine = candidate;
        } else {
          break;
        }
      }
      if (bestLine) {
        omittedFilesLine = bestLine;
      } else {
        const fallback = `
... [+${unshown.length} more ${unshown.length === 1 ? "file" : "files"}; use outputMode: "files_with_matches"]`;
        const shortFallback = `
... [+${unshown.length} more ${unshown.length === 1 ? "file" : "files"}]`;
        if (fallback.length <= remChars && Buffer.byteLength(fallback, "utf8") <= remBytes) {
          omittedFilesLine = fallback;
        } else if (shortFallback.length <= remChars && Buffer.byteLength(shortFallback, "utf8") <= remBytes) {
          omittedFilesLine = shortFallback;
        }
      }
    }
  }
  const result = `${parts.join("")}${omittedFilesLine}${truncLine}`;
  if (result.length <= charBudget && Buffer.byteLength(result, "utf8") <= byteBudget) {
    return result;
  }
  return null;
}
function escapeRegexLiteral2(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
async function runTextOrRegexQueryAuto(query, searchRoot, baseCwd, budget, useRg) {
  if (useRg) {
    try {
      return await runTextOrRegexWithRg(query, searchRoot, baseCwd, budget);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("rg spawn error:")) {
        return await runTextOrRegexWithNode(query, searchRoot, baseCwd, budget);
      }
      throw err;
    }
  }
  return await runTextOrRegexWithNode(query, searchRoot, baseCwd, budget);
}
async function findDefHits(query, searchRoot, baseCwd, budget, useRg) {
  const maxResults = clampInt(query.maxResults, 1, 200, 40);
  const candidateQuery = {
    ...query,
    caseSensitive: query.caseSensitive ?? true,
    maxResults: Math.min(200, Math.max(40, maxResults * 2)),
    outputMode: "files_with_matches",
    type: "text"
  };
  const candidateRes = await runTextOrRegexQueryAuto(candidateQuery, searchRoot, baseCwd, budget, useRg);
  const pat = query.pattern.trim();
  const patLower = pat.toLowerCase();
  const exactHits = [];
  const ciHits = [];
  const subHits = [];
  const defLinesByFile = new Map;
  for (const fileEntry of candidateRes.files) {
    if (fileEntry.file.endsWith(".tsbuildinfo"))
      continue;
    const absFile = resolvePath(fileEntry.file, baseCwd);
    let raw;
    try {
      raw = await readFileUtf8Fast(absFile);
    } catch {
      continue;
    }
    const lines = raw.split(/\r?\n/);
    const symbols = extractSymbolsFromLines(absFile, lines);
    for (const sym of symbols) {
      const symName = sym.name.trim();
      const symLower = symName.toLowerCase();
      let bucket = null;
      if (symName === pat) {
        bucket = exactHits;
      } else if (symLower === patLower) {
        bucket = ciHits;
      } else if (symLower.includes(patLower)) {
        bucket = subHits;
      }
      if (!bucket)
        continue;
      let lineSet = defLinesByFile.get(fileEntry.file);
      if (!lineSet) {
        lineSet = new Set;
        defLinesByFile.set(fileEntry.file, lineSet);
      }
      lineSet.add(sym.startLine);
      let bodyLines;
      if (query.includeBody) {
        const startIdx = Math.max(0, sym.startLine - 1);
        const endIdx = Math.min(lines.length, sym.endLine, startIdx + 30);
        bodyLines = lines.slice(startIdx, endIdx).map((l, idx) => `${startIdx + idx + 1}: ${l}`);
      }
      bucket.push({ bodyLines, relPath: fileEntry.file, symbol: sym });
    }
  }
  const combined = [...exactHits, ...ciHits, ...subHits].slice(0, maxResults);
  return { defLinesByFile, hits: combined };
}
function formatDefHits(hits) {
  if (hits.length === 0)
    return "(no definitions found)";
  const lines = [];
  for (const h of hits) {
    lines.push(`${h.relPath}:${h.symbol.startLine}-${h.symbol.endLine} [${h.symbol.kind}] ${h.symbol.name}`);
    if (h.bodyLines && h.bodyLines.length > 0) {
      for (const bl of h.bodyLines) {
        lines.push(`  ${bl}`);
      }
    }
  }
  return lines.join(`
`);
}
async function runSinglePassSymbolAndRefs(query, searchRoot, baseCwd, budget, useRg, needDefs, needRefs) {
  const rawPat = query.pattern.trim();
  const escaped = escapeRegexLiteral2(rawPat);
  const wordRegex = /^\w+$/.test(rawPat) ? `\\b${escaped}\\b` : escaped;
  const maxResults = clampInt(query.maxResults, 1, 200, 40);
  const passQuery = {
    ...query,
    caseSensitive: query.caseSensitive ?? true,
    maxResults: Math.min(200, Math.max(40, maxResults * 2)),
    outputMode: "content",
    pattern: wordRegex,
    type: "regex"
  };
  const res = await runTextOrRegexQueryAuto(passQuery, searchRoot, baseCwd, budget, useRg);
  const patLower = rawPat.toLowerCase();
  const exactHits = [];
  const ciHits = [];
  const subHits = [];
  const defLinesByFile = new Map;
  for (const fileEntry of res.files) {
    if (fileEntry.file.endsWith(".tsbuildinfo"))
      continue;
    const absFile = resolvePath(fileEntry.file, baseCwd);
    let raw;
    try {
      raw = await readFileUtf8Fast(absFile);
    } catch {
      continue;
    }
    const lines = raw.split(/\r?\n/);
    const symbols = extractSymbolsFromLines(absFile, lines);
    for (const sym of symbols) {
      const symName = sym.name.trim();
      const symLower = symName.toLowerCase();
      let bucket = null;
      if (symName === rawPat) {
        bucket = exactHits;
      } else if (symLower === patLower) {
        bucket = ciHits;
      } else if (symLower.includes(patLower)) {
        bucket = subHits;
      }
      if (!bucket)
        continue;
      let lineSet = defLinesByFile.get(fileEntry.file);
      if (!lineSet) {
        lineSet = new Set;
        defLinesByFile.set(fileEntry.file, lineSet);
      }
      lineSet.add(sym.startLine);
      if (needDefs) {
        let bodyLines;
        if (query.includeBody) {
          const startIdx = Math.max(0, sym.startLine - 1);
          const endIdx = Math.min(lines.length, sym.endLine, startIdx + 30);
          bodyLines = lines.slice(startIdx, endIdx).map((l, idx) => `${startIdx + idx + 1}: ${l}`);
        }
        bucket.push({ bodyLines, relPath: fileEntry.file, symbol: sym });
      }
    }
  }
  const hits = needDefs ? [...exactHits, ...ciHits, ...subHits].slice(0, maxResults) : [];
  let refsBody = "";
  if (needRefs) {
    const filteredFiles = res.files.map((f) => {
      const defLines = defLinesByFile.get(f.file);
      if (!defLines || defLines.size === 0)
        return f;
      const lines = f.lines.filter((l) => !defLines.has(l.lineNumber));
      return { ...f, count: lines.length, lines };
    }).filter((f) => f.lines.length > 0);
    if (filteredFiles.length === 0) {
      refsBody = "(no references found)";
    } else {
      const total = filteredFiles.reduce((sum, f) => sum + f.lines.length, 0);
      refsBody = formatFileMatches(filteredFiles, total, res.truncated);
    }
  }
  return { hits, refsBody };
}
async function executeSingleQuery(query, index, baseCwd, useRg, budget) {
  const header = `## Query ${index + 1} [${query.type}] ${query.pattern}${query.path ? ` (in ${query.path})` : ""}`;
  try {
    if (!query.pattern || typeof query.pattern !== "string") {
      throw new Error(withValidationExample("Query 'pattern' must be a non-empty string", TOOL_VALIDATION_EXAMPLES.batch_search));
    }
    if (query.multiline !== undefined && typeof query.multiline !== "boolean") {
      throw new Error(withValidationExample("multiline must be a boolean", TOOL_VALIDATION_EXAMPLES.batch_search));
    }
    if (query.outputMode !== undefined && !["content", "files_with_matches", "count"].includes(query.outputMode)) {
      throw new Error(withValidationExample("Invalid outputMode", TOOL_VALIDATION_EXAMPLES.batch_search));
    }
    if (query.sortBy !== undefined && !["path", "mtime"].includes(query.sortBy)) {
      throw new Error(withValidationExample("Invalid sortBy", TOOL_VALIDATION_EXAMPLES.batch_search));
    }
    const searchRoot = query.path ? resolvePath(query.path, baseCwd) : baseCwd;
    let targetStat;
    try {
      targetStat = await fs6.stat(searchRoot);
    } catch {
      throw new Error(`Path does not exist: ${query.path || baseCwd}`);
    }
    if (query.type === "git") {
      const gitCwd = targetStat.isFile() ? path6.dirname(searchRoot) : searchRoot;
      const out = await runGitQuery(query, gitCwd, budget);
      return { header, text: `${header}
${out}` };
    }
    if (query.type === "glob") {
      const out = await runGlobQuery(query, searchRoot, baseCwd, targetStat.isFile(), budget);
      return { header, text: `${header}
${out}` };
    }
    if (query.type === "fuzzy") {
      const out = await runFuzzyQuery(query, searchRoot, baseCwd, targetStat.isFile(), budget);
      return { header, text: `${header}
${out}` };
    }
    if (query.type === "def") {
      const { hits } = await findDefHits(query, searchRoot, baseCwd, budget, useRg);
      return { header, text: `${header}
${formatDefHits(hits)}` };
    }
    if (query.type === "refs") {
      const { refsBody } = await runSinglePassSymbolAndRefs(query, searchRoot, baseCwd, budget, useRg, false, true);
      return { header, text: `${header}
${refsBody}` };
    }
    if (query.type === "symbol") {
      const { hits, refsBody } = await runSinglePassSymbolAndRefs(query, searchRoot, baseCwd, budget, useRg, true, true);
      return {
        header,
        text: `${header}
Defs:
${formatDefHits(hits)}

Refs:
${refsBody}`
      };
    }
    if (query.type === "text" || query.type === "regex") {
      const useInProcessSingleFile = targetStat.isFile() && targetStat.size <= 2 * 1024 * 1024;
      let res;
      if (useInProcessSingleFile) {
        res = await runTextOrRegexWithNode(query, searchRoot, baseCwd, budget);
      } else if (useRg) {
        try {
          res = await runTextOrRegexWithRg(query, searchRoot, baseCwd, budget);
        } catch (err) {
          if (err instanceof Error && err.message.startsWith("rg spawn error:")) {
            res = await runTextOrRegexWithNode(query, searchRoot, baseCwd, budget);
          } else {
            throw err;
          }
        }
      } else {
        res = await runTextOrRegexWithNode(query, searchRoot, baseCwd, budget);
      }
      const budgetNote = res.budgetExceeded ? "; scan budget reached — narrow 'path' or 'glob'" : "";
      if (query.outputMode === "count" || query.outputMode === "files_with_matches") {
        const body = res.files.map(({ file, count }) => query.outputMode === "count" ? `${file}: ${count} ${query.multiline ? "matches" : "matching lines"}` : file).join(`
`) || (res.budgetExceeded ? "(no matches before scan budget reached — narrow 'path' or 'glob')" : "(no matches)");
        const footer = res.truncated && res.files.length > 0 ? `
... [truncated; showing ${res.files.length} files${budgetNote}]` : "";
        return { header, text: `${header}
${body}${footer}` };
      }
      const formattedBody = res.files.length === 0 && res.budgetExceeded ? "(no matches before scan budget reached — narrow 'path' or 'glob')" : formatFileMatches(res.files, res.totalMatches, res.truncated) + (res.budgetExceeded && res.files.length > 0 ? `
... [scan budget reached — narrow 'path' or 'glob']` : "");
      const text = `${header}
${formattedBody}`;
      return {
        contentResult: res.files.length > 0 ? {
          contextLines: clampInt(query.contextLines, 0, MAX_CONTEXT_LINES, 0),
          files: res.files,
          totalMatches: res.totalMatches,
          truncated: res.truncated
        } : undefined,
        header,
        text
      };
    }
    throw new Error(withValidationExample(`Unsupported query type: ${String(query.type)}`, TOOL_VALIDATION_EXAMPLES.batch_search));
  } catch (err) {
    return {
      header,
      text: `${header}
ERROR: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}
async function runBatchSearch(input, options = {}) {
  const parsedQueries = parseMaybeJsonArray(input?.queries);
  if (!parsedQueries.ok) {
    if (parsedQueries.kind === "corrupted_literal" || parsedQueries.kind === "wrong_type" && (typeof input?.queries === "boolean" || input?.queries === null)) {
      return {
        isError: true,
        text: formatCorruptedArrayError({
          fallbackAdvice: "split into smaller queries or use a single compound read-only run_command.",
          header: "Validation failed",
          items: [
            {
              expected: "an array of query objects",
              label: "queries",
              value: parsedQueries.kind === "corrupted_literal" ? parsedQueries.value : input.queries
            }
          ],
          toolName: "batch_search"
        })
      };
    }
    return {
      isError: true,
      text: withValidationExample("Error: 'queries' must be a non-empty array of search queries.", TOOL_VALIDATION_EXAMPLES.batch_search)
    };
  }
  const rawQueries = parsedQueries.value;
  if (rawQueries.length === 0) {
    return {
      isError: true,
      text: withValidationExample("Error: 'queries' must be a non-empty array of search queries.", TOOL_VALIDATION_EXAMPLES.batch_search)
    };
  }
  if (rawQueries.length > 20) {
    return {
      isError: true,
      text: "Error: 'queries' supports at most 20 queries per call."
    };
  }
  const corruptedQueries = [];
  for (let i = 0;i < rawQueries.length; i++) {
    if (!isPlainObject(rawQueries[i])) {
      corruptedQueries.push({
        expected: "a query object ({ type, pattern, ... })",
        label: `queries[${i}]`,
        value: rawQueries[i]
      });
    }
  }
  if (corruptedQueries.length > 0) {
    return {
      isError: true,
      text: formatCorruptedArrayError({
        fallbackAdvice: "split into smaller queries or use a single compound read-only run_command.",
        header: "Validation failed",
        items: corruptedQueries,
        toolName: "batch_search"
      })
    };
  }
  const queries = rawQueries;
  const baseCwd = resolvePath(input.cwd || process.cwd());
  try {
    const st = await fs6.stat(baseCwd);
    if (!st.isDirectory()) {
      return {
        isError: true,
        text: `Error: cwd is not a directory: ${baseCwd}`
      };
    }
  } catch {
    return { isError: true, text: `Error: cwd does not exist: ${baseCwd}` };
  }
  const maxChars = clampInt(input.maxChars, 500, DEFAULT_INLINE_MAX_BYTES, 8500);
  const maxBytes = DEFAULT_INLINE_MAX_BYTES;
  const needsTextSearch = queries.some((q) => q.type === "text" || q.type === "regex");
  const useRg = needsTextSearch && !options.forceNodeFallback && await isRipgrepAvailable();
  const callTimeoutMs = options.callTimeoutMs !== undefined && Number.isFinite(options.callTimeoutMs) && options.callTimeoutMs > 0 ? Math.max(1, Math.trunc(options.callTimeoutMs)) : DEFAULT_BATCH_SEARCH_CALL_TIMEOUT_MS;
  const walkTimeoutMs = options.walkTimeoutMs !== undefined && Number.isFinite(options.walkTimeoutMs) && options.walkTimeoutMs > 0 ? Math.max(1, Math.trunc(options.walkTimeoutMs)) : DEFAULT_WALK_TIMEOUT_MS;
  const walkMaxDirs = options.walkMaxDirs !== undefined && Number.isFinite(options.walkMaxDirs) && options.walkMaxDirs > 0 ? Math.max(1, Math.trunc(options.walkMaxDirs)) : DEFAULT_WALK_MAX_DIRS;
  const singlePassMaxOutputBytes = options.singlePassMaxOutputBytes !== undefined && Number.isFinite(options.singlePassMaxOutputBytes) && options.singlePassMaxOutputBytes > 0 ? Math.max(64, Math.trunc(options.singlePassMaxOutputBytes)) : 2 * 1024 * 1024;
  const budget = {
    callDeadline: Date.now() + callTimeoutMs,
    singlePassMaxOutputBytes,
    walkMaxDirs,
    walkTimeoutMs
  };
  const executed = await Promise.all(queries.map((q, idx) => executeSingleQuery(q, idx, baseCwd, useRg, budget)));
  const separator = `

`;
  const rawSections = executed.map((e) => e.text);
  const joined = rawSections.join(separator);
  const joinedBytes = Buffer.byteLength(joined, "utf8");
  const sepChars = separator.length * Math.max(0, rawSections.length - 1);
  const sepBytes = Buffer.byteLength(separator, "utf8") * Math.max(0, rawSections.length - 1);
  const rawCharLens = rawSections.map((s) => s.length);
  const rawByteLens = rawSections.map((s) => Buffer.byteLength(s, "utf8"));
  const broadScanTip = `
... [tip: for broad scans, use outputMode: "files_with_matches" or "count"]`;
  const broadScanTipBytes = Buffer.byteLength(broadScanTip, "utf8");
  const overBaseChars = joined.length > maxChars;
  const overBaseBytes = joinedBytes > maxBytes;
  const hasBroadContentTruncation = executed.some((ex) => Boolean(ex.contentResult) && (ex.contentResult.truncated && ex.contentResult.totalMatches >= 40 || (overBaseChars || overBaseBytes) && (ex.contentResult.totalMatches >= 10 || ex.contentResult.totalMatches >= 4 && ex.text.length >= 1200)));
  const renderFittedSections = (targetMaxChars, targetMaxBytes) => {
    const overChars = joined.length > targetMaxChars;
    const overBytes = joinedBytes > targetMaxBytes;
    let finalSections = rawSections;
    if (overChars || overBytes) {
      const byteBudgets = overBytes ? computeWaterFillBudgets(rawByteLens, Math.max(0, targetMaxBytes - sepBytes)) : rawByteLens.map(() => targetMaxBytes);
      const charBudgets = overChars ? computeWaterFillBudgets(rawCharLens, Math.max(0, targetMaxChars - sepChars)) : computeWaterFillBudgets(rawCharLens.map((len, idx) => rawByteLens[idx] > byteBudgets[idx] ? targetMaxChars : len), Math.max(0, targetMaxChars - sepChars));
      finalSections = executed.map((ex, idx) => {
        const charBudget = charBudgets[idx] ?? 0;
        const byteBudget = byteBudgets[idx] ?? 0;
        if (!ex.contentResult || rawCharLens[idx] <= charBudget && rawByteLens[idx] <= byteBudget) {
          return ex.text;
        }
        const budgeted = formatBudgetedContentSection({
          byteBudget,
          charBudget,
          contextLines: ex.contentResult.contextLines,
          files: ex.contentResult.files,
          header: ex.header,
          maxResultsTruncated: ex.contentResult.truncated,
          totalMatches: ex.contentResult.totalMatches
        });
        return budgeted ?? ex.text;
      });
    }
    return fitSectionsToByteBudget(finalSections, targetMaxChars, targetMaxBytes, separator);
  };
  const hasInlineFilesModeHint = (text) => text.includes('use outputMode: "files_with_matches"]');
  const renderWithOptionalTip = (targetMaxChars, targetMaxBytes, allowShrinkForTip) => {
    if (!allowShrinkForTip) {
      if (hasBroadContentTruncation && !hasInlineFilesModeHint(initialFitted) && initialFitted.length + broadScanTip.length <= targetMaxChars && Buffer.byteLength(initialFitted, "utf8") + broadScanTipBytes <= targetMaxBytes) {
        return `${initialFitted}${broadScanTip}`;
      }
      return initialFitted;
    }
    if (hasBroadContentTruncation && targetMaxChars >= 400 + broadScanTip.length && targetMaxBytes >= 400 + broadScanTipBytes) {
      const fitted = renderFittedSections(targetMaxChars - broadScanTip.length, targetMaxBytes - broadScanTipBytes);
      if (!hasInlineFilesModeHint(fitted) && fitted.length + broadScanTip.length <= targetMaxChars && Buffer.byteLength(fitted, "utf8") + broadScanTipBytes <= targetMaxBytes) {
        return `${fitted}${broadScanTip}`;
      }
    }
    return renderFittedSections(targetMaxChars, targetMaxBytes);
  };
  const initialFitted = renderFittedSections(maxChars, maxBytes);
  const wasTruncated = overBaseChars || overBaseBytes || initialFitted !== joined;
  if (wasTruncated) {
    const spillContent = joined.endsWith(`
`) ? joined : `${joined}
`;
    const reservation = reserveSpill({
      availableBodyBytes: Math.max(0, maxBytes - sepBytes),
      availableBodyChars: Math.max(0, maxChars - sepChars),
      rawContent: spillContent,
      tool: "batch_search",
      totalMaxBytes: maxBytes,
      totalMaxChars: maxChars
    });
    if (reservation) {
      const footer = reservation.commit();
      if (footer) {
        const reducedText = renderWithOptionalTip(maxChars - reservation.footerChars, maxBytes - reservation.footerBytes, true);
        const withFooter = `${reducedText}${footer}`;
        if (withFooter.length <= maxChars && Buffer.byteLength(withFooter, "utf8") <= maxBytes) {
          return { isError: false, text: withFooter };
        }
      }
    }
  }
  return {
    isError: false,
    text: renderWithOptionalTip(maxChars, maxBytes, wasTruncated)
  };
}
function patternTargetsHidden(pattern) {
  const normalized = pattern.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
  return /(?:^|[/,{])\.[^./]/.test(normalized);
}
function globTargetsDir(glob, dir) {
  const normalized = glob.replace(/\\/g, "/").replace(/(^|[,{])(?:\.\/)+/g, "$1");
  const escaped = dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[/,{])${escaped}(?:$|[/},])`).test(normalized);
}
function clampInt(val, min, max, fallback = min) {
  const num = typeof val === "number" ? val : typeof val === "string" && val.trim() !== "" ? Number(val) : NaN;
  if (!Number.isFinite(num))
    return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

// src/tools/run-checks.ts
import { promises as fs7 } from "node:fs";
import { performance } from "node:perf_hooks";
async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function runWorker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length)
        return;
      results[idx] = await worker(items[idx]);
    }
  }
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}
async function runChecks(input, budgetMs = MCP_CALL_BUDGET_SEC * 1000) {
  const parsedCommands = parseMaybeJsonArray(input?.commands);
  if (!parsedCommands.ok) {
    if (parsedCommands.kind === "corrupted_literal" || parsedCommands.kind === "wrong_type" && (typeof input?.commands === "boolean" || input?.commands === null)) {
      return {
        isError: true,
        text: formatCorruptedArrayError({
          fallbackAdvice: "immediately fall back to a single compound run_command call.",
          header: "Validation failed",
          items: [
            {
              expected: "an array of command specs",
              label: "commands",
              value: parsedCommands.kind === "corrupted_literal" ? parsedCommands.value : input.commands
            }
          ],
          toolName: "run_checks"
        })
      };
    }
    return {
      isError: true,
      text: withValidationExample("Error: 'commands' must be a non-empty array of check commands.", TOOL_VALIDATION_EXAMPLES.run_checks)
    };
  }
  const rawCommands = parsedCommands.value;
  if (rawCommands.length === 0) {
    return {
      isError: true,
      text: withValidationExample("Error: 'commands' must be a non-empty array of check commands.", TOOL_VALIDATION_EXAMPLES.run_checks)
    };
  }
  if (rawCommands.length > 12) {
    return {
      isError: true,
      text: "Error: 'commands' supports at most 12 commands per call."
    };
  }
  const corruptedCommands = [];
  for (let i = 0;i < rawCommands.length; i++) {
    const raw = rawCommands[i];
    if (typeof raw !== "string" && !isPlainObject(raw)) {
      corruptedCommands.push({
        expected: "a command string or object ({ name?, command, cwd?, timeoutSec? })",
        label: `commands[${i}]`,
        value: raw
      });
    }
  }
  if (corruptedCommands.length > 0) {
    return {
      isError: true,
      text: formatCorruptedArrayError({
        fallbackAdvice: "immediately fall back to a single compound run_command call.",
        header: "Validation failed",
        items: corruptedCommands,
        toolName: "run_checks"
      })
    };
  }
  const baseCwd = resolvePath(input.cwd || process.cwd());
  try {
    const st = await fs7.stat(baseCwd);
    if (!st.isDirectory()) {
      return {
        isError: true,
        text: `Error: cwd is not a directory: ${baseCwd}`
      };
    }
  } catch {
    return { isError: true, text: `Error: cwd does not exist: ${baseCwd}` };
  }
  const concurrency = clampInt2(input.concurrency, 1, 8, 4);
  const defaultTimeoutSec = clampInt2(input.timeoutSec, 1, MCP_CALL_BUDGET_SEC, 60);
  const outputMode = input.outputMode === "full" ? "full" : "compact";
  const maxChars = clampInt2(input.maxChars, 500, DEFAULT_INLINE_MAX_BYTES, 8000);
  const maxBytes = DEFAULT_INLINE_MAX_BYTES;
  const normalized = [];
  for (let i = 0;i < rawCommands.length; i++) {
    const raw = rawCommands[i];
    const spec = typeof raw === "string" ? { command: raw } : raw;
    if (!spec || typeof spec.command !== "string" || !spec.command.trim()) {
      return {
        isError: true,
        text: withValidationExample(`Error: commands[${i}] must contain a non-empty 'command' string.`, TOOL_VALIDATION_EXAMPLES.run_checks)
      };
    }
    if (spec.cwd !== undefined && spec.cwd !== null && typeof spec.cwd !== "string") {
      return {
        isError: true,
        text: `Error: commands[${i}].cwd must be a string path.`
      };
    }
    const trimmedSpecCwd = spec.cwd?.trim() || "";
    const cmdCwd = trimmedSpecCwd ? resolvePath(trimmedSpecCwd, baseCwd) : baseCwd;
    if (trimmedSpecCwd) {
      try {
        const st = await fs7.stat(cmdCwd);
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
    const cmdTimeoutSec = clampInt2(spec.timeoutSec, 1, MCP_CALL_BUDGET_SEC, defaultTimeoutSec);
    normalized.push({
      command: spec.command.trim(),
      cwd: cmdCwd,
      index: i,
      name: spec.name?.trim() || `check-${i + 1}`,
      timeoutMs: cmdTimeoutSec * 1000
    });
  }
  const safeBudgetMs = Number.isFinite(budgetMs) && budgetMs > 0 ? Math.max(100, Math.trunc(budgetMs)) : MCP_CALL_BUDGET_SEC * 1000;
  const wallStart = performance.now();
  const deadline = wallStart + safeBudgetMs;
  const outcomes = await mapWithConcurrency(normalized, concurrency, async (spec) => {
    const remainingMs = deadline - performance.now();
    if (remainingMs < 100)
      return { passed: false, result: null, spec };
    const result = await runShellCommandAsync(spec.command, {
      cwd: spec.cwd,
      timeoutMs: Math.min(spec.timeoutMs, remainingMs)
    });
    const passed = !result.error && !result.timedOut && result.exitCode === 0;
    return { passed, result, spec };
  });
  const wallMs = Math.round(performance.now() - wallStart);
  const passedCount = outcomes.filter((o) => o.passed).length;
  const notRunCount = outcomes.filter((o) => !o.result).length;
  const failedCount = outcomes.length - passedCount - notRunCount;
  const counts = [`${passedCount}/${outcomes.length} passed`];
  if (failedCount > 0)
    counts.push(`${failedCount} failed`);
  if (notRunCount > 0) {
    counts.push(`${notRunCount} not run (call time budget of ${Math.round(safeBudgetMs / 1000)}s used up; run them in another call)`);
  }
  const summaryHeader = `Checks: ${counts.join(", ")} (wall: ${wallMs}ms)`;
  const separator = `

`;
  const capCmdDisplay = (cmd, maxCmdChars, maxCmdBytes) => {
    if (cmd.length <= maxCmdChars && Buffer.byteLength(cmd, "utf8") <= maxCmdBytes) {
      return cmd;
    }
    const charCap = Math.max(8, maxCmdChars - 3);
    const byteCap = Math.max(8, maxCmdBytes - 3);
    return `${sliceUtf8Bytes(sliceSafeChars(cmd, charCap), byteCap)}...`;
  };
  const formatNotRunBlock = (spec, availChars) => {
    const baseHeader = `## [NOT RUN] ${spec.name}`;
    const notRunBudgetTotal = failedCount > 0 ? Math.min(availChars, Math.floor(availChars * 0.35)) : availChars;
    const perNotRunShare = Math.floor(notRunBudgetTotal / Math.max(1, notRunCount));
    const cmdRoom = perNotRunShare - baseHeader.length - 3;
    if (cmdRoom < 16) {
      return baseHeader.length <= perNotRunShare || perNotRunShare < 16 ? baseHeader : `${sliceSafeChars(baseHeader, perNotRunShare - 3)}...`;
    }
    const perNotRunCap = Math.min(180, cmdRoom);
    const shortCmd = capCmdDisplay(spec.command, perNotRunCap, perNotRunCap);
    return `${baseHeader}
$ ${shortCmd}`;
  };
  const formatCmdHeaderPrefix = (headerLine, cmd, blockCharShare, blockByteShare) => {
    const fullPrefix = `${headerLine}
$ ${cmd}
`;
    const headerLineBytes = Buffer.byteLength(headerLine, "utf8");
    const fullPrefixBytes = Buffer.byteLength(fullPrefix, "utf8");
    const maxPrefixChars = Math.max(headerLine.length + 24, Math.floor(blockCharShare * 0.35));
    const maxPrefixBytes = Math.max(headerLineBytes + 24, Math.floor(blockByteShare * 0.35));
    if (fullPrefix.length <= maxPrefixChars && fullPrefixBytes <= maxPrefixBytes) {
      return fullPrefix;
    }
    const remChars = blockCharShare - headerLine.length - 1;
    const remBytes = blockByteShare - headerLineBytes - 1;
    if (remChars < 48 || remBytes < 48) {
      return `${headerLine}
`;
    }
    const maxCmdChars = Math.max(20, maxPrefixChars - headerLine.length - 4);
    const maxCmdBytes = Math.max(20, maxPrefixBytes - headerLineBytes - 4);
    const displayCmd = capCmdDisplay(cmd, maxCmdChars, maxCmdBytes);
    return `${headerLine}
$ ${displayCmd}
`;
  };
  const fullModeTip = `
Tip: omit outputMode (defaults to "compact") for pass/fail checks to preserve failure logs.`;
  const fullModeTipBytes = Buffer.byteLength(fullModeTip, "utf8");
  const fullPreparedEntries = outputMode === "full" ? outcomes.map(({ spec, result, passed }) => {
    if (!result) {
      return { notRun: true, spec };
    }
    const badge = result.error ? "ERROR" : result.timedOut ? "TIMEOUT" : passed ? "PASS" : `FAIL (${formatExitFailureLabel(result.exitCode, result.signal)})`;
    const headerLine = `## [${badge}] ${spec.name} (${result.durationMs}ms)`;
    const fullPrefix = `${headerLine}
$ ${spec.command}
`;
    const combined = [
      normalizeTerminalOutput(result.stdout),
      normalizeTerminalOutput(result.stderr)
    ].filter(Boolean).join(`
`);
    const rawBody = result.error ? `spawn error: ${result.error}` : combined || "(no output)";
    const fullBlock = `${fullPrefix}${rawBody}`;
    return {
      byteSize: Buffer.byteLength(fullBlock, "utf8"),
      charSize: fullBlock.length,
      fullBlock,
      fullPrefix,
      headerLine,
      notRun: false,
      rawBody,
      spec
    };
  }) : null;
  const hasPassingOutputInFullMode = outputMode === "full" && fullPreparedEntries !== null && fullPreparedEntries.some((entry, idx) => Boolean(outcomes[idx]?.passed) && !entry.notRun && entry.rawBody !== "(no output)");
  let compactPassPrepared = null;
  let compactFailPrepared = null;
  if (outputMode !== "full") {
    compactPassPrepared = [];
    compactFailPrepared = [];
    for (let i = 0;i < outcomes.length; i++) {
      const { spec, result, passed } = outcomes[i];
      if (!result)
        continue;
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
      const badge = result.error ? "ERROR" : result.timedOut ? "TIMEOUT" : `FAIL (${formatExitFailureLabel(result.exitCode, result.signal)})`;
      const badgeLine = `## [${badge} ${result.durationMs}ms] ${spec.name}`;
      const header = `${badgeLine}
$ ${spec.command}
`;
      const prepared = prepareCompactCommandOutput({
        error: result.error,
        exitCode: result.exitCode,
        signal: result.signal,
        stderr: result.stderr,
        stdout: result.stdout,
        timedOut: result.timedOut
      });
      const pass1Ceiling = Math.max(maxChars, prepared.bodyText.length + 256);
      const pass1Meta = renderPreparedCompactCommandOutput(prepared, pass1Ceiling);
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
  const renderOutput = (targetMaxChars, targetMaxBytes) => {
    const bodyBudget = Math.max(0, targetMaxChars - summaryHeader.length - separator.length);
    const bodyByteBudget = Math.max(0, targetMaxBytes - Buffer.byteLength(summaryHeader, "utf8") - Buffer.byteLength(separator, "utf8"));
    const totalSepChars = separator.length * Math.max(0, outcomes.length - 1);
    const totalSepBytes = Buffer.byteLength(separator, "utf8") * Math.max(0, outcomes.length - 1);
    const availChars = Math.max(0, bodyBudget - totalSepChars);
    const availBytes = Math.max(0, bodyByteBudget - totalSepBytes);
    let truncated = false;
    let fullModeTruncated = false;
    let blocks;
    if (outputMode === "full" && fullPreparedEntries) {
      const rawEntries = fullPreparedEntries.map((entry) => {
        if (entry.notRun) {
          const block = formatNotRunBlock(entry.spec, availChars);
          return {
            block,
            byteSize: Buffer.byteLength(block, "utf8"),
            charSize: block.length,
            notRun: true
          };
        }
        return entry;
      });
      const totalRawFullChars = rawEntries.reduce((sum, e) => sum + e.charSize, 0);
      const totalRawFullBytes = rawEntries.reduce((sum, e) => sum + e.byteSize, 0);
      const willTruncateFull = totalRawFullChars > availChars || totalRawFullBytes > availBytes;
      const canReserveFullTip = willTruncateFull && hasPassingOutputInFullMode && bodyBudget >= 400 + fullModeTip.length && bodyByteBudget >= 400 + fullModeTipBytes;
      const reserveTipChars = canReserveFullTip ? fullModeTip.length : 0;
      const reserveTipBytes = canReserveFullTip ? fullModeTipBytes : 0;
      const fullCharBudgets = computeWaterFillBudgets(rawEntries.map((e) => e.charSize), Math.max(0, availChars - reserveTipChars));
      const fullByteBudgets = computeWaterFillBudgets(rawEntries.map((e) => e.byteSize), Math.max(0, availBytes - reserveTipBytes));
      blocks = rawEntries.map((entry, idx) => {
        if (entry.notRun)
          return entry.block;
        const charShare = fullCharBudgets[idx] ?? 0;
        const byteShare = fullByteBudgets[idx] ?? 0;
        if (entry.charSize <= charShare && entry.byteSize <= byteShare) {
          return entry.fullBlock;
        }
        truncated = true;
        fullModeTruncated = true;
        const prefix = formatCmdHeaderPrefix(entry.headerLine, entry.spec.command, charShare, byteShare);
        const allowedChars = Math.max(0, charShare - prefix.length);
        const allowedBytes = Math.max(0, byteShare - Buffer.byteLength(prefix, "utf8"));
        let body = entry.rawBody;
        if (Buffer.byteLength(body, "utf8") > allowedBytes) {
          body = truncateHeadTailWithByteNotice(body, allowedBytes);
        }
        if (body.length > allowedChars) {
          body = truncateHeadTailWithNotice(body, allowedChars);
        }
        return `${prefix}${body}`;
      });
    } else {
      blocks = new Array(outcomes.length);
      const passEntries = compactPassPrepared ?? [];
      const failEntries = compactFailPrepared ?? [];
      let notRunChars = 0;
      let notRunBytes = 0;
      let passChars = 0;
      let passBytes = 0;
      for (let i = 0;i < outcomes.length; i++) {
        const { spec, result } = outcomes[i];
        if (!result) {
          const block = formatNotRunBlock(spec, availChars);
          blocks[i] = block;
          notRunChars += block.length;
          notRunBytes += Buffer.byteLength(block, "utf8");
        }
      }
      for (const p of passEntries) {
        if (p.truncated)
          truncated = true;
        blocks[p.index] = p.fullBlock;
        passChars += p.fullBlock.length;
        passBytes += Buffer.byteLength(p.fullBlock, "utf8");
      }
      if (failEntries.length > 0) {
        const availAfterNotRunChars = Math.max(0, availChars - notRunChars);
        const availAfterNotRunBytes = Math.max(0, availBytes - notRunBytes);
        const rawFailPoolChars = Math.max(0, availAfterNotRunChars - passChars);
        const rawFailPoolBytes = Math.max(0, availAfterNotRunBytes - passBytes);
        if (passEntries.length > 0) {
          const totalFailDemandChars = failEntries.reduce((sum, f) => sum + f.pass1Block.length, 0);
          const totalFailDemandBytes = failEntries.reduce((sum, f) => sum + Buffer.byteLength(f.pass1Block, "utf8"), 0);
          const maxFailCeilingChars = Math.floor(availAfterNotRunChars * 0.85);
          const maxFailCeilingBytes = Math.floor(availAfterNotRunBytes * 0.85);
          const failFloorChars = Math.min(maxFailCeilingChars, Math.max(failEntries.reduce((sum, f) => sum + Math.min(f.header.length, 120) + Math.min(f.pass1Body.length, 160), 0), Math.floor(availAfterNotRunChars * 0.6)));
          const failFloorBytes = Math.min(maxFailCeilingBytes, Math.max(failEntries.reduce((sum, f) => sum + Math.min(Buffer.byteLength(f.header, "utf8"), 120) + Math.min(Buffer.byteLength(f.pass1Body, "utf8"), 160), 0), Math.floor(availAfterNotRunBytes * 0.6)));
          const desiredFailChars = Math.min(totalFailDemandChars, failFloorChars);
          const desiredFailBytes = Math.min(totalFailDemandBytes, failFloorBytes);
          if (rawFailPoolChars < desiredFailChars || rawFailPoolBytes < desiredFailBytes) {
            const passPoolChars = Math.max(0, availAfterNotRunChars - Math.max(rawFailPoolChars, desiredFailChars));
            const passPoolBytes = Math.max(0, availAfterNotRunBytes - Math.max(rawFailPoolBytes, desiredFailBytes));
            const passCharShares = computeWaterFillBudgets(passEntries.map((p) => p.fullBlock.length), passPoolChars);
            const passByteShares = computeWaterFillBudgets(passEntries.map((p) => Buffer.byteLength(p.fullBlock, "utf8")), passPoolBytes);
            passChars = 0;
            passBytes = 0;
            for (let pIdx = 0;pIdx < passEntries.length; pIdx++) {
              const p = passEntries[pIdx];
              const shareChars = passCharShares[pIdx] ?? 0;
              const shareBytes = passByteShares[pIdx] ?? 0;
              let shrunk = p.fullBlock;
              if (shrunk.length > shareChars || Buffer.byteLength(shrunk, "utf8") > shareBytes) {
                truncated = true;
                const noCmd = `${p.compactHeader}: ${p.body}`;
                if (noCmd.length <= shareChars && Buffer.byteLength(noCmd, "utf8") <= shareBytes) {
                  shrunk = noCmd;
                } else {
                  const hdrBytes = Buffer.byteLength(p.compactHeader, "utf8");
                  const bodyCharsAvail = shareChars - p.compactHeader.length - 2;
                  const bodyBytesAvail = shareBytes - hdrBytes - 2;
                  if (bodyCharsAvail >= 8 && bodyBytesAvail >= 8) {
                    const trimmedBody = sliceUtf8Bytes(sliceSafeChars(p.body, bodyCharsAvail - 3), bodyBytesAvail - 3);
                    shrunk = `${p.compactHeader}: ${trimmedBody}...`;
                  } else if (p.compactHeader.length <= shareChars && hdrBytes <= shareBytes) {
                    shrunk = p.compactHeader;
                  } else {
                    shrunk = sliceUtf8Bytes(sliceSafeChars(p.compactHeader, shareChars), shareBytes);
                  }
                }
              }
              blocks[p.index] = shrunk;
              passChars += shrunk.length;
              passBytes += Buffer.byteLength(shrunk, "utf8");
            }
          }
        }
        const failPoolChars = Math.max(0, availAfterNotRunChars - passChars);
        const failPoolBytes = Math.max(0, availAfterNotRunBytes - passBytes);
        const charBlockBudgets = computeWaterFillBudgets(failEntries.map((entry) => entry.pass1Block.length), failPoolChars);
        const byteBlockBudgets = computeWaterFillBudgets(failEntries.map((entry) => Buffer.byteLength(entry.pass1Block, "utf8")), failPoolBytes);
        for (let j = 0;j < failEntries.length; j++) {
          const entry = failEntries[j];
          if (entry.pass1Truncated)
            truncated = true;
          const blockCharBudget = charBlockBudgets[j] ?? 0;
          const blockByteBudget = byteBlockBudgets[j] ?? 0;
          const pass1BodyBytes = Buffer.byteLength(entry.pass1Body, "utf8");
          const effectiveHeader = formatCmdHeaderPrefix(entry.badgeLine, entry.spec.command, blockCharBudget, blockByteBudget);
          const headerChars = effectiveHeader.length;
          const headerBytes = Buffer.byteLength(effectiveHeader, "utf8");
          const allowedBodyChars = Math.max(0, blockCharBudget - headerChars);
          const allowedBodyBytes = Math.max(0, blockByteBudget - headerBytes);
          if (entry.pass1Body.length <= allowedBodyChars && pass1BodyBytes <= allowedBodyBytes) {
            blocks[entry.index] = `${effectiveHeader}${entry.pass1Body}`;
            continue;
          }
          truncated = true;
          const bytesPerChar = pass1BodyBytes / Math.max(1, entry.pass1Body.length);
          let targetChars = Math.min(allowedBodyChars, Math.floor(allowedBodyBytes / Math.max(1, bytesPerChar)));
          let compactedBody = targetChars > 0 ? renderPreparedCompactCommandOutput(entry.prepared, targetChars).text : "";
          for (let iter = 0;iter < 4 && targetChars > 1; iter++) {
            const curBytes = Buffer.byteLength(compactedBody, "utf8");
            if (curBytes <= allowedBodyBytes)
              break;
            const basisChars = Math.min(targetChars, compactedBody.length);
            if (basisChars <= 1) {
              targetChars = 1;
              compactedBody = renderPreparedCompactCommandOutput(entry.prepared, 1).text;
              break;
            }
            targetChars = Math.max(1, Math.min(basisChars - 1, Math.floor(basisChars * (allowedBodyBytes / curBytes) * 0.98)));
            compactedBody = renderPreparedCompactCommandOutput(entry.prepared, targetChars).text;
          }
          blocks[entry.index] = `${effectiveHeader}${compactedBody}`;
        }
      }
    }
    const appendFullTip = outputMode === "full" && fullModeTruncated && hasPassingOutputInFullMode && bodyBudget >= 400 + fullModeTip.length && bodyByteBudget >= 400 + fullModeTipBytes;
    const nonEmptyBlocks = blocks.filter((b) => b.length > 0);
    const rawJoined = nonEmptyBlocks.join(separator);
    const fittedBlocks = fitSectionsToByteBudget(nonEmptyBlocks, appendFullTip ? Math.max(0, bodyBudget - fullModeTip.length) : bodyBudget, appendFullTip ? Math.max(0, bodyByteBudget - fullModeTipBytes) : bodyByteBudget, separator, "head-tail");
    if (fittedBlocks !== rawJoined)
      truncated = true;
    let assembled = `${summaryHeader}${separator}${fittedBlocks}`;
    if (appendFullTip && assembled.length + fullModeTip.length <= targetMaxChars && Buffer.byteLength(assembled, "utf8") + fullModeTipBytes <= targetMaxBytes) {
      assembled = `${assembled}${fullModeTip}`;
    }
    let text = truncateWithNotice(assembled, targetMaxChars);
    if (text !== assembled)
      truncated = true;
    const byteCapped = truncateWithByteNotice(text, targetMaxBytes);
    if (byteCapped !== text)
      truncated = true;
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
      tool: "run_checks",
      totalMaxBytes: maxBytes,
      totalMaxChars: maxChars
    });
    if (reservation) {
      const footer = reservation.commit();
      if (footer) {
        const reduced = renderOutput(maxChars - reservation.footerChars, maxBytes - reservation.footerBytes);
        const withFooter = `${reduced.text}${footer}`;
        if (withFooter.length <= maxChars && Buffer.byteLength(withFooter, "utf8") <= maxBytes) {
          return { isError: false, text: withFooter };
        }
      }
    }
  }
  return { isError: false, text: initial.text };
}
function buildRunChecksSpillContent(summaryHeader, outcomes) {
  const sections = [summaryHeader];
  for (const { spec, result, passed } of outcomes) {
    if (!result) {
      sections.push(`## [NOT RUN] ${spec.name}
$ ${spec.command}`);
      continue;
    }
    const badge = result.error ? "ERROR" : result.timedOut ? "TIMEOUT" : passed ? "PASS" : `FAIL (${formatExitFailureLabel(result.exitCode, result.signal)})`;
    const headerLine = `## [${badge} ${result.durationMs}ms] ${spec.name}
$ ${spec.command}`;
    if (result.error) {
      sections.push(`${headerLine}
spawn error: ${result.error}`);
      continue;
    }
    const out = normalizeTerminalOutput(result.stdout);
    const err = normalizeTerminalOutput(result.stderr);
    const combined = [out, err].filter(Boolean).join(`
`);
    const body = result.timedOut ? combined ? `TIMED OUT
${combined}` : "TIMED OUT (no output)" : combined || "(no output)";
    sections.push(`${headerLine}
${body}`);
  }
  return `${sections.join(`

`)}
`;
}
function clampInt2(val, min, max, fallback) {
  if (typeof val !== "number" && typeof val !== "string")
    return fallback;
  if (typeof val === "string" && val.trim() === "")
    return fallback;
  const num = Number(val);
  if (!Number.isFinite(num))
    return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

// src/cli-runner.ts
var MAX_CLI_STDIN_BYTES = 2 * 1024 * 1024;
var IMPLICIT_STDIN_FIRST_BYTE_TIMEOUT_MS = 500;
var TOOL_ALIASES = {
  apply_edits: "apply_edits",
  batch_search: "batch_search",
  check: "run_checks",
  checks: "run_checks",
  edit: "apply_edits",
  outline: "quick_outline",
  quick_outline: "quick_outline",
  read_slices: "read_slices",
  run_checks: "run_checks",
  search: "batch_search",
  slice: "read_slices",
  slices: "read_slices"
};
function resolveCliToolAlias(name) {
  if (!name)
    return null;
  return TOOL_ALIASES[name.trim().toLowerCase()] ?? null;
}
function formatCliUsage() {
  return [
    "agy-fast direct CLI mode (for Swarm workers, scripts, and non-MCP environments)",
    "",
    "Usage:",
    "  node <plugin>/dist/mcp-server.mjs --cli <command> [options] [args...]",
    "",
    "Commands (aliases):",
    "  outline | quick_outline <file...> [--cwd <dir>] [--max-chars <N>]",
    "  slice   | read_slices   <path:start-end,...> [--outline <file>] [--cwd <dir>]",
    "  search  | batch_search  [--text <p>] [--regex <p>] [--glob <p>] [--fuzzy <p>] [--git <cmd>]",
    "                          [--pattern|--query <p>] [--type text|regex|glob|fuzzy|git]",
    "                          [--path <dir>] [--file-type <t>] [--glob-filter <g>]",
    "                          [--output-mode content|files_with_matches|count] [--sort-by path|mtime]",
    "                          [--context <0..10>] [--max-results <N>] [-i|--ignore-case] [--multiline]",
    "                          (modifiers before a query scope only to that query; trailing modifiers apply to all)",
    "  check   | run_checks    <cmd...> [--compact|--full] [--concurrency <N>] [--timeout <sec>]",
    "  edit    | apply_edits   [--best-effort] [--dry-run] [--diff] [--verify <cmd>] (JSON via --json, --file/--from-file, or stdin)",
    "",
    "JSON input (works for every command using the exact MCP tool schema):",
    "  --json '<json>'         Pass tool arguments JSON object (or shorthand array) inline",
    "  --file|--from-file <p>  Read tool arguments JSON from a UTF-8 file",
    "  --stdin                 Read tool arguments JSON from stdin (or pipe/heredoc with no positional args)",
    "  --cwd <dir>             Override working directory (defaults to shell CWD)",
    "  --max-chars <N>         Override output character cap (hard UTF-8 ceiling <= 8800 bytes)"
  ].join(`
`);
}
function parseIntFlag(flag, raw) {
  if (raw === undefined || !/^-?\d+$/.test(raw.trim())) {
    throw new Error(`Expected integer value after ${flag}`);
  }
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid integer value after ${flag}: ${raw}`);
  }
  return n;
}
async function readStdinText(stream, explicitStdin) {
  if (!explicitStdin && stream.isTTY) {
    return "";
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;
    let firstByteTimer;
    const cleanup = () => {
      if (firstByteTimer !== undefined) {
        clearTimeout(firstByteTimer);
        firstByteTimer = undefined;
      }
      stream.removeListener("data", onData);
      stream.removeListener("end", onEnd);
      stream.removeListener("error", onError);
    };
    const finish = (text) => {
      if (settled)
        return;
      settled = true;
      cleanup();
      resolve(text);
    };
    const fail = (err) => {
      if (settled)
        return;
      settled = true;
      cleanup();
      if (typeof stream.pause === "function") {
        stream.pause();
      }
      const maybeUnref = stream.unref;
      if (typeof maybeUnref === "function") {
        maybeUnref.call(stream);
      }
      reject(err);
    };
    const onData = (chunk) => {
      if (firstByteTimer !== undefined) {
        clearTimeout(firstByteTimer);
        firstByteTimer = undefined;
      }
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_CLI_STDIN_BYTES) {
        fail(new Error(`stdin payload exceeds ${MAX_CLI_STDIN_BYTES} bytes limit`));
        return;
      }
      chunks.push(buf);
    };
    const onEnd = () => {
      finish(Buffer.concat(chunks).toString("utf8"));
    };
    const onError = (err) => {
      fail(err);
    };
    if (!explicitStdin) {
      firstByteTimer = setTimeout(() => {
        if (totalBytes === 0) {
          if (typeof stream.pause === "function") {
            stream.pause();
          }
          finish("");
        }
      }, IMPLICIT_STDIN_FIRST_BYTE_TIMEOUT_MS);
    }
    stream.on("data", onData);
    stream.on("end", onEnd);
    stream.on("error", onError);
    if (typeof stream.resume === "function") {
      stream.resume();
    }
  });
}
function parseJsonPayload(rawText, tool) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`Invalid JSON input for '${tool}': ${err instanceof Error ? err.message : String(err)}`);
  }
  if (Array.isArray(parsed)) {
    if (tool === "batch_search")
      return { queries: parsed };
    if (tool === "apply_edits")
      return { edits: parsed };
    if (tool === "quick_outline")
      return { paths: parsed };
    if (tool === "read_slices") {
      if (parsed.every((item) => typeof item === "string")) {
        return { lineRanges: parsed };
      }
      return { slices: parsed };
    }
    if (tool === "run_checks") {
      return {
        commands: parsed.map((item) => typeof item === "string" ? { command: item } : item)
      };
    }
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    return { ...parsed };
  }
  throw new Error(`JSON input for '${tool}' must be an object (or shorthand array).`);
}
function applySearchModifiers(q, mods) {
  return {
    ...q,
    ...mods.path !== undefined && q.path === undefined ? { path: mods.path } : {},
    ...mods.fileType !== undefined && q.fileType === undefined ? { fileType: mods.fileType } : {},
    ...mods.glob !== undefined && q.glob === undefined ? { glob: mods.glob } : {},
    ...mods.outputMode !== undefined && q.outputMode === undefined ? { outputMode: mods.outputMode } : {},
    ...mods.sortBy !== undefined && q.sortBy === undefined ? { sortBy: mods.sortBy } : {},
    ...mods.contextLines !== undefined && q.contextLines === undefined ? { contextLines: mods.contextLines } : {},
    ...mods.maxResults !== undefined && q.maxResults === undefined ? { maxResults: mods.maxResults } : {},
    ...mods.caseSensitive !== undefined && q.caseSensitive === undefined ? { caseSensitive: mods.caseSensitive } : {},
    ...mods.multiline !== undefined && q.multiline === undefined ? { multiline: mods.multiline } : {}
  };
}
var SEARCH_QUERY_TYPES = new Set([
  "text",
  "regex",
  "glob",
  "fuzzy",
  "git"
]);
var VALUE_LONG_FLAGS = new Set([
  "--cwd",
  "--max-chars",
  "--json",
  "--file",
  "--from-file",
  "--text",
  "--regex",
  "--glob",
  "--fuzzy",
  "--git",
  "--pattern",
  "--query",
  "--type",
  "--path",
  "--paths",
  "--file-type",
  "--glob-filter",
  "--output-mode",
  "--sort-by",
  "--context",
  "--max-results",
  "--outline",
  "--concurrency",
  "--timeout",
  "--verify",
  "--verify-timeout",
  "--max-verify-chars"
]);
var VALID_FLAGS_HINT = {
  apply_edits: "--cwd --best-effort --dry-run --diff --verify --verify-timeout --max-verify-chars --max-chars --json --file --from-file --stdin",
  batch_search: "--cwd --text -t --regex -r --glob -g --fuzzy -f --git --pattern --query -q --type --path --paths -p --file-type --glob-filter --output-mode --sort-by --context -C --max-results -i --ignore-case --multiline --max-chars --json --file --from-file --stdin",
  quick_outline: "--cwd --max-chars --json --file --from-file --stdin",
  read_slices: "--cwd --outline -o --max-chars --json --file --from-file --stdin",
  run_checks: "--cwd --compact --full --output-mode --concurrency --timeout --max-chars --json --file --from-file --stdin"
};
function parseToolFlags(tool, rawArgs) {
  const opts = {
    explicitStdin: false,
    implicitTypeQueryIndices: new Set,
    outlineFiles: [],
    positionals: [],
    searchQueries: [],
    showHelp: false,
    trailingSearchMods: {}
  };
  let pendingMods = {};
  let pendingType;
  const pushScopedQuery = (base, explicitType) => {
    const idx = opts.searchQueries.length;
    opts.searchQueries.push(applySearchModifiers(base, pendingMods));
    if (!explicitType) {
      opts.implicitTypeQueryIndices.add(idx);
    }
    pendingMods = {};
    pendingType = undefined;
  };
  let afterDoubleDash = false;
  for (let i = 0;i < rawArgs.length; i++) {
    const rawArg = rawArgs[i];
    if (afterDoubleDash) {
      if (tool === "batch_search") {
        const explicit = pendingType !== undefined;
        pushScopedQuery({ pattern: rawArg, type: pendingType ?? "text" }, explicit);
      } else {
        opts.positionals.push(rawArg);
      }
      continue;
    }
    if (rawArg === "--") {
      afterDoubleDash = true;
      continue;
    }
    let arg = rawArg;
    let inlineValue;
    if (rawArg.startsWith("--")) {
      const eqIdx = rawArg.indexOf("=");
      if (eqIdx > 2) {
        const candidateFlag = rawArg.slice(0, eqIdx);
        if (VALUE_LONG_FLAGS.has(candidateFlag)) {
          arg = candidateFlag;
          inlineValue = rawArg.slice(eqIdx + 1);
        }
      }
    }
    const consumeValue = () => {
      if (inlineValue !== undefined) {
        return inlineValue;
      }
      const next = rawArgs[i + 1];
      if (next === undefined) {
        throw new Error(`Missing value after ${arg}`);
      }
      i += 1;
      return next;
    };
    if (arg === "--help" || arg === "-h") {
      opts.showHelp = true;
      continue;
    }
    if (arg === "--cwd") {
      opts.cwd = consumeValue();
      continue;
    }
    if (arg === "--max-chars") {
      opts.maxChars = parseIntFlag(arg, consumeValue());
      continue;
    }
    if (arg === "--json") {
      if (opts.jsonRaw !== undefined) {
        throw new Error("Cannot pass '--json' more than once.");
      }
      opts.jsonRaw = consumeValue();
      continue;
    }
    if (arg === "--file" || arg === "--from-file") {
      if (opts.inputFile !== undefined) {
        throw new Error("Cannot pass '--file'/'--from-file' more than once.");
      }
      const val = consumeValue();
      if (!val.trim()) {
        throw new Error(`Missing file path after ${arg}`);
      }
      opts.inputFile = val;
      continue;
    }
    if (arg === "--stdin") {
      opts.explicitStdin = true;
      continue;
    }
    if (tool === "batch_search") {
      if (arg === "--text" || arg === "-t") {
        pushScopedQuery({ pattern: consumeValue(), type: "text" }, true);
        continue;
      }
      if (arg === "--regex" || arg === "-r") {
        pushScopedQuery({ pattern: consumeValue(), type: "regex" }, true);
        continue;
      }
      if (arg === "--glob" || arg === "-g") {
        pushScopedQuery({ pattern: consumeValue(), type: "glob" }, true);
        continue;
      }
      if (arg === "--fuzzy" || arg === "-f") {
        pushScopedQuery({ pattern: consumeValue(), type: "fuzzy" }, true);
        continue;
      }
      if (arg === "--git") {
        pushScopedQuery({ pattern: consumeValue(), type: "git" }, true);
        continue;
      }
      if (arg === "--type") {
        const rawType = consumeValue().trim().toLowerCase();
        if (!SEARCH_QUERY_TYPES.has(rawType)) {
          throw new Error(`Invalid --type: ${rawType} (expected text, regex, glob, fuzzy, or git)`);
        }
        pendingType = rawType;
        continue;
      }
      if (arg === "--pattern" || arg === "--query" || arg === "-q") {
        const explicit = pendingType !== undefined;
        pushScopedQuery({ pattern: consumeValue(), type: pendingType ?? "text" }, explicit);
        continue;
      }
      if (arg === "--path" || arg === "--paths" || arg === "-p") {
        pendingMods.path = consumeValue();
        continue;
      }
      if (arg === "--file-type") {
        pendingMods.fileType = consumeValue();
        continue;
      }
      if (arg === "--glob-filter") {
        pendingMods.glob = consumeValue();
        continue;
      }
      if (arg === "--output-mode") {
        const mode = consumeValue();
        if (mode !== "content" && mode !== "files_with_matches" && mode !== "count") {
          throw new Error(`Invalid --output-mode: ${mode}`);
        }
        pendingMods.outputMode = mode;
        continue;
      }
      if (arg === "--sort-by") {
        const sortBy = consumeValue();
        if (sortBy !== "path" && sortBy !== "mtime") {
          throw new Error(`Invalid --sort-by: ${sortBy}`);
        }
        pendingMods.sortBy = sortBy;
        continue;
      }
      if (arg === "--context" || arg === "-C") {
        pendingMods.contextLines = parseIntFlag(arg, consumeValue());
        continue;
      }
      if (arg === "--max-results") {
        pendingMods.maxResults = parseIntFlag(arg, consumeValue());
        continue;
      }
      if (arg === "--ignore-case" || arg === "-i") {
        pendingMods.caseSensitive = false;
        continue;
      }
      if (arg === "--multiline") {
        pendingMods.multiline = true;
        continue;
      }
    } else if (tool === "read_slices") {
      if (arg === "--outline" || arg === "-o") {
        opts.outlineFiles.push(consumeValue());
        continue;
      }
    } else if (tool === "run_checks") {
      if (arg === "--compact") {
        opts.outputMode = "compact";
        continue;
      }
      if (arg === "--full") {
        opts.outputMode = "full";
        continue;
      }
      if (arg === "--output-mode") {
        const mode = consumeValue();
        if (mode !== "compact" && mode !== "full") {
          throw new Error(`Invalid --output-mode for check: ${mode}`);
        }
        opts.outputMode = mode;
        continue;
      }
      if (arg === "--concurrency") {
        opts.concurrency = parseIntFlag(arg, consumeValue());
        continue;
      }
      if (arg === "--timeout") {
        opts.timeoutSec = parseIntFlag(arg, consumeValue());
        continue;
      }
    } else if (tool === "apply_edits") {
      if (arg === "--best-effort") {
        opts.bestEffort = true;
        continue;
      }
      if (arg === "--dry-run") {
        opts.dryRun = true;
        continue;
      }
      if (arg === "--diff") {
        opts.diff = true;
        continue;
      }
      if (arg === "--verify") {
        opts.verify = consumeValue();
        continue;
      }
      if (arg === "--verify-timeout") {
        opts.verifyTimeoutSec = parseIntFlag(arg, consumeValue());
        continue;
      }
      if (arg === "--max-verify-chars") {
        opts.maxVerifyChars = parseIntFlag(arg, consumeValue());
        continue;
      }
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option '${rawArg}' for '${tool}'. Valid flags: ${VALID_FLAGS_HINT[tool]}. Run with '--cli --help' for usage.`);
    }
    if (tool === "batch_search") {
      const explicit = pendingType !== undefined;
      pushScopedQuery({ pattern: rawArg, type: pendingType ?? "text" }, explicit);
    } else {
      opts.positionals.push(rawArg);
    }
  }
  opts.trailingSearchType = pendingType;
  opts.trailingSearchMods = pendingMods;
  return opts;
}
async function runAgyFastCli(argv, io = {}) {
  const stdin = io.stdin ?? process.stdin;
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const defaultCwd = io.cwd ?? process.cwd();
  const cmdArg = argv[0];
  if (!cmdArg || cmdArg === "--help" || cmdArg === "-h" || cmdArg === "help") {
    stdout.write(`${formatCliUsage()}
`);
    return 0;
  }
  const rest = argv.slice(1);
  const tool = resolveCliToolAlias(cmdArg);
  if (!tool) {
    stderr.write(`Error: unknown --cli command '${cmdArg}'. Expected one of: search, outline, slice, edit, check (or --help).
`);
    return 1;
  }
  let opts;
  try {
    opts = parseToolFlags(tool, rest);
  } catch (err) {
    stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}
`);
    return 1;
  }
  if (opts.showHelp) {
    stdout.write(`${formatCliUsage()}
`);
    return 0;
  }
  const hasShorthandArgs = opts.positionals.length > 0 || opts.searchQueries.length > 0 || opts.outlineFiles.length > 0 || opts.trailingSearchType !== undefined || Object.keys(opts.trailingSearchMods).length > 0;
  let jsonInput = null;
  try {
    const explicitJsonSources = [
      opts.jsonRaw !== undefined,
      opts.inputFile !== undefined,
      opts.explicitStdin
    ].filter(Boolean).length;
    if (explicitJsonSources > 1) {
      throw new Error("Cannot combine '--json', '--file'/'--from-file', and '--stdin'.");
    }
    if (explicitJsonSources > 0 && hasShorthandArgs) {
      throw new Error("Cannot combine JSON input ('--json'/'--file'/'--from-file'/'--stdin') with positional arguments or shorthand query/outline flags.");
    }
    if (opts.jsonRaw !== undefined) {
      jsonInput = parseJsonPayload(opts.jsonRaw.replace(/^\uFEFF/, ""), tool);
    } else if (opts.inputFile !== undefined) {
      const trimmedInputFile = opts.inputFile.trim();
      const fileBaseDir = opts.cwd?.trim() ? resolvePath(opts.cwd.trim(), defaultCwd) : defaultCwd;
      let resolvedFile = resolvePath(trimmedInputFile, fileBaseDir);
      const fallbackFile = resolvePath(trimmedInputFile, defaultCwd);
      if (fallbackFile !== resolvedFile) {
        try {
          await fs8.access(resolvedFile);
        } catch (err) {
          const code = err?.code;
          if (code === "ENOENT") {
            try {
              await fs8.access(fallbackFile);
              resolvedFile = fallbackFile;
            } catch {}
          }
        }
      }
      const preStat = await fs8.stat(resolvedFile);
      if (!preStat.isFile()) {
        throw new Error(`--file path is not a regular file: ${opts.inputFile}`);
      }
      if (preStat.size > MAX_CLI_STDIN_BYTES) {
        throw new Error(`--file payload exceeds ${MAX_CLI_STDIN_BYTES} bytes limit`);
      }
      let fh;
      try {
        fh = await fs8.open(resolvedFile, "r");
      } catch (err) {
        if (err?.code === "EISDIR") {
          throw new Error(`--file path is not a regular file: ${opts.inputFile}`);
        }
        throw err;
      }
      let rawBuf;
      try {
        const st = await fh.stat();
        if (!st.isFile()) {
          throw new Error(`--file path is not a regular file: ${opts.inputFile}`);
        }
        if (st.size > MAX_CLI_STDIN_BYTES) {
          throw new Error(`--file payload exceeds ${MAX_CLI_STDIN_BYTES} bytes limit`);
        }
        const chunks = [];
        let total = 0;
        const chunkBuf = Buffer.allocUnsafe(65536);
        while (true) {
          const { bytesRead } = await fh.read(chunkBuf, 0, chunkBuf.length, null);
          if (bytesRead === 0)
            break;
          total += bytesRead;
          if (total > MAX_CLI_STDIN_BYTES) {
            throw new Error(`--file payload exceeds ${MAX_CLI_STDIN_BYTES} bytes limit`);
          }
          chunks.push(Buffer.from(chunkBuf.subarray(0, bytesRead)));
        }
        rawBuf = Buffer.concat(chunks, total);
      } finally {
        await fh.close();
      }
      const utf16 = detectUtf16Bom(rawBuf);
      if (utf16) {
        throw new Error(`--file payload is encoded as ${utf16}; save as UTF-8 (e.g. Set-Content -Encoding utf8 in PowerShell): ${opts.inputFile}`);
      }
      const fileText = rawBuf.toString("utf8").replace(/^\uFEFF/, "").trim();
      if (!fileText) {
        throw new Error(`--file payload is empty: ${opts.inputFile}`);
      }
      jsonInput = parseJsonPayload(fileText, tool);
    } else if (opts.explicitStdin || !hasShorthandArgs) {
      const stdinText = (await readStdinText(stdin, opts.explicitStdin)).replace(/^\uFEFF/, "").trim();
      if (stdinText) {
        jsonInput = parseJsonPayload(stdinText, tool);
      }
    }
  } catch (err) {
    stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}
`);
    return 1;
  }
  let result;
  const jsonCwd = typeof jsonInput?.cwd === "string" && jsonInput.cwd.trim().length > 0 ? jsonInput.cwd.trim() : undefined;
  const rawCwd = opts.cwd?.trim() || jsonCwd;
  const effectiveCwd = rawCwd ? resolvePath(rawCwd, defaultCwd) : defaultCwd;
  if (tool === "batch_search") {
    let payload;
    if (jsonInput) {
      payload = {
        ...jsonInput,
        cwd: effectiveCwd,
        ...opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}
      };
    } else {
      const queries = [
        ...opts.searchQueries.map((q, idx) => opts.trailingSearchType !== undefined && opts.implicitTypeQueryIndices.has(idx) ? { ...q, type: opts.trailingSearchType } : q),
        ...opts.positionals.map((pattern) => ({
          pattern,
          type: opts.trailingSearchType ?? "text"
        }))
      ].map((q) => applySearchModifiers(q, opts.trailingSearchMods));
      if (queries.length === 0) {
        stderr.write(`Error: 'search' requires at least one query (--text/--regex/--glob/--fuzzy/--git/--pattern, --json, --file, or JSON on stdin).
`);
        return 1;
      }
      payload = {
        cwd: effectiveCwd,
        queries,
        ...opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}
      };
    }
    result = await runBatchSearch(payload);
  } else if (tool === "quick_outline") {
    let payload;
    if (jsonInput) {
      payload = {
        ...jsonInput,
        cwd: effectiveCwd,
        ...opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}
      };
    } else {
      if (opts.positionals.length === 0) {
        stderr.write(`Error: 'outline' requires one or more file paths (e.g. --cli outline src/a.ts src/b.ts) or JSON input.
`);
        return 1;
      }
      payload = {
        cwd: effectiveCwd,
        paths: opts.positionals,
        ...opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}
      };
    }
    result = await runQuickOutline(payload);
  } else if (tool === "read_slices") {
    let payload;
    if (jsonInput) {
      payload = {
        ...jsonInput,
        cwd: effectiveCwd,
        ...opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}
      };
    } else {
      if (opts.positionals.length === 0 && opts.outlineFiles.length === 0) {
        stderr.write(`Error: 'slice' requires lineRanges specs (e.g. src/a.ts:1-60), --outline <file>, or JSON input.
`);
        return 1;
      }
      payload = {
        cwd: effectiveCwd,
        ...opts.outlineFiles.length > 0 ? { outlines: opts.outlineFiles } : {},
        ...opts.positionals.length > 0 ? { lineRanges: opts.positionals } : {},
        ...opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}
      };
    }
    result = await runReadSlices(payload);
  } else if (tool === "apply_edits") {
    if (!jsonInput) {
      stderr.write(`Error: 'edit' requires JSON input via --json, --file, or stdin (e.g. {"edits":[...],"bestEffort":true}).
`);
      return 1;
    }
    const effectiveMaxVerifyChars = opts.maxVerifyChars ?? (opts.maxChars !== undefined ? Math.max(300, Math.min(7500, opts.maxChars)) : undefined);
    const payload = {
      ...jsonInput,
      cwd: effectiveCwd,
      ...opts.bestEffort !== undefined ? { bestEffort: opts.bestEffort } : {},
      ...opts.dryRun !== undefined ? { dryRun: opts.dryRun } : {},
      ...opts.diff !== undefined ? { diff: opts.diff } : {},
      ...opts.verify !== undefined ? { verify: opts.verify } : {},
      ...opts.verifyTimeoutSec !== undefined ? { verifyTimeoutSec: opts.verifyTimeoutSec } : {},
      ...effectiveMaxVerifyChars !== undefined ? { maxVerifyChars: effectiveMaxVerifyChars } : {}
    };
    result = await runApplyEdits(payload);
  } else {
    let payload;
    if (jsonInput) {
      payload = {
        ...jsonInput,
        cwd: effectiveCwd,
        ...opts.outputMode !== undefined ? { outputMode: opts.outputMode } : {},
        ...opts.concurrency !== undefined ? { concurrency: opts.concurrency } : {},
        ...opts.timeoutSec !== undefined ? { timeoutSec: opts.timeoutSec } : {},
        ...opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}
      };
    } else {
      if (opts.positionals.length === 0) {
        stderr.write(`Error: 'check' requires one or more shell command strings (e.g. --cli check "npm run typecheck" "npm test") or JSON input.
`);
        return 1;
      }
      payload = {
        commands: opts.positionals.map((command) => ({ command })),
        cwd: effectiveCwd,
        ...opts.outputMode !== undefined ? { outputMode: opts.outputMode } : {},
        ...opts.concurrency !== undefined ? { concurrency: opts.concurrency } : {},
        ...opts.timeoutSec !== undefined ? { timeoutSec: opts.timeoutSec } : {},
        ...opts.maxChars !== undefined ? { maxChars: opts.maxChars } : {}
      };
    }
    result = await runChecks(payload);
  }
  stdout.write(result.text.endsWith(`
`) ? result.text : `${result.text}
`);
  return shouldCliExitNonZero(tool, result) ? 1 : 0;
}
function shouldCliExitNonZero(tool, result) {
  return result.isError || tool === "run_checks" && /^Checks:\s+\d+\/\d+\s+passed,\s+(?:[1-9]\d*\s+failed|[1-9]\d*\s+not run)\b/.test(result.text) || tool === "apply_edits" && /(?:^|\n)Verify \[(?:FAIL|TIMEOUT|ERROR)\b/.test(result.text);
}

// src/mcp-server-core.ts
import fs12 from "node:fs";
import os5 from "node:os";
import path10 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// src/protocol/mcp.ts
import { fileURLToPath } from "node:url";
var SUPPORTED_PROTOCOL_VERSIONS = new Set([
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05"
]);
var DEFAULT_PROTOCOL_VERSION = "2025-03-26";
var ROOTS_REQUEST_TIMEOUT_MS = 1000;
var MAX_KNOWN_ROOTS_IDS = 64;
var MAX_FRAME_BYTES = 64 * 1024 * 1024;

class McpStdioServer {
  tools = new Map;
  serverName;
  serverVersion;
  inFlight = 0;
  stdinEnded = false;
  onDrainExit;
  onWorkspaceRoots;
  shouldRequestRoots;
  onInitialize;
  sendToClient;
  clientSupportsRoots = false;
  rootsDirty = false;
  rootsRequestCount = 0;
  lastAppliedRootsSeq = 0;
  pendingRoots = new Map;
  knownRootsIds = new Map;
  rootsWaiters = new Set;
  activeOutgoingQueue = null;
  initWriteInFlight = 0;
  postInitOutgoingQueue = [];
  rootsTimeoutMs;
  maxFrameBytes;
  constructor(options) {
    this.serverName = options.name;
    this.serverVersion = options.version;
    this.onWorkspaceRoots = options.onWorkspaceRoots;
    this.shouldRequestRoots = options.shouldRequestRoots;
    this.onInitialize = options.onInitialize;
    this.rootsTimeoutMs = typeof options.rootsTimeoutMs === "number" && Number.isFinite(options.rootsTimeoutMs) && options.rootsTimeoutMs > 0 ? Math.trunc(options.rootsTimeoutMs) : ROOTS_REQUEST_TIMEOUT_MS;
    this.maxFrameBytes = typeof options.maxFrameBytes === "number" && Number.isFinite(options.maxFrameBytes) && options.maxFrameBytes > 0 ? Math.trunc(options.maxFrameBytes) : MAX_FRAME_BYTES;
  }
  flushRootsWaiters() {
    for (const waiter of this.rootsWaiters) {
      let stillWaiting = false;
      for (const pending of this.pendingRoots.values()) {
        if (pending.seq <= waiter.minSeq) {
          stillWaiting = true;
          break;
        }
      }
      if (!stillWaiting) {
        this.rootsWaiters.delete(waiter);
        waiter.resolve();
      }
    }
  }
  settleAllPendingRoots() {
    for (const pending of this.pendingRoots.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingRoots.clear();
    for (const waiter of this.rootsWaiters) {
      waiter.resolve();
    }
    this.rootsWaiters.clear();
  }
  waitForRoots() {
    if (this.pendingRoots.size === 0 || this.stdinEnded) {
      return Promise.resolve();
    }
    if (this.activeOutgoingQueue && this.activeOutgoingQueue.length > 0) {
      const tasks = this.activeOutgoingQueue.splice(0, this.activeOutgoingQueue.length);
      if (this.initWriteInFlight > 0) {
        this.postInitOutgoingQueue.push(...tasks);
      } else {
        for (const task of tasks) {
          try {
            task();
          } catch {}
        }
      }
    }
    const minSeq = this.rootsRequestCount;
    return new Promise((resolve) => {
      this.rootsWaiters.add({ minSeq, resolve });
    });
  }
  pruneKnownRootsIds() {
    if (this.knownRootsIds.size <= MAX_KNOWN_ROOTS_IDS)
      return;
    for (const key of this.knownRootsIds.keys()) {
      if (this.knownRootsIds.size <= MAX_KNOWN_ROOTS_IDS)
        break;
      if (!this.pendingRoots.has(key)) {
        this.knownRootsIds.delete(key);
      }
    }
  }
  requestRoots(useContentLength) {
    if (this.stdinEnded || !this.clientSupportsRoots || !this.onWorkspaceRoots || !this.sendToClient) {
      return;
    }
    this.rootsRequestCount += 1;
    const seq = this.rootsRequestCount;
    const id = `agy-fast-roots-${seq}`;
    const timer = setTimeout(() => {
      if (this.pendingRoots.delete(id)) {
        this.pruneKnownRootsIds();
        this.flushRootsWaiters();
      }
    }, this.rootsTimeoutMs);
    timer.unref();
    this.pendingRoots.set(id, { seq, timer });
    this.knownRootsIds.set(id, seq);
    this.pruneKnownRootsIds();
    const send = this.sendToClient;
    const sendTask = () => {
      if (this.stdinEnded)
        return;
      send({ id, jsonrpc: "2.0", method: "roots/list" }, useContentLength);
    };
    if (this.activeOutgoingQueue) {
      this.activeOutgoingQueue.push(sendTask);
    } else {
      sendTask();
    }
  }
  receiveRoots(result) {
    if (!result || typeof result !== "object")
      return;
    const rawRoots = result.roots;
    if (!Array.isArray(rawRoots))
      return;
    const paths = [];
    for (const root of rawRoots) {
      if (!root || typeof root !== "object")
        continue;
      const uri = root.uri;
      if (typeof uri !== "string" || !/^file:/i.test(uri))
        continue;
      try {
        paths.push(fileURLToPath(uri));
      } catch {}
    }
    if (paths.length > 0) {
      try {
        this.onWorkspaceRoots?.(paths);
      } catch {}
    }
  }
  registerTool(definition, handler) {
    const name = typeof definition === "function" ? definition().name : definition.name;
    this.tools.set(name, { definition, handler });
  }
  async handleMessage(raw, useContentLength = false) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {
        error: { code: -32600, message: "Invalid Request" },
        id: null,
        jsonrpc: "2.0"
      };
    }
    const msg = raw;
    const hasId = Object.hasOwn(msg, "id") && msg.id !== undefined;
    const id = hasId ? msg.id ?? null : null;
    const method = typeof msg.method === "string" ? msg.method : "";
    if (!method && typeof id === "string" && this.knownRootsIds.has(id)) {
      const seq = this.knownRootsIds.get(id);
      this.knownRootsIds.delete(id);
      const pending = this.pendingRoots.get(id);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingRoots.delete(id);
      }
      const errField = msg.error;
      const hasError = errField !== undefined && errField !== null;
      try {
        if (!hasError && seq >= this.lastAppliedRootsSeq) {
          this.lastAppliedRootsSeq = seq;
          for (const [oldId, oldPending] of this.pendingRoots.entries()) {
            if (oldPending.seq < seq) {
              clearTimeout(oldPending.timer);
              this.pendingRoots.delete(oldId);
            }
          }
          this.receiveRoots(msg.result);
        }
      } finally {
        this.pruneKnownRootsIds();
        this.flushRootsWaiters();
      }
      return null;
    }
    if (!method) {
      return {
        error: { code: -32600, message: "Invalid Request: missing method" },
        id,
        jsonrpc: "2.0"
      };
    }
    if (!hasId) {
      if (method === "notifications/initialized" || method === "notifications/roots/list_changed") {
        if (this.clientSupportsRoots) {
          this.rootsDirty = true;
        }
      }
      return null;
    }
    if (method === "initialize") {
      const requested = typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion.trim() : "";
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : DEFAULT_PROTOCOL_VERSION;
      const capabilities = msg.params?.capabilities;
      this.clientSupportsRoots = capabilities?.roots !== null && typeof capabilities?.roots === "object" && !Array.isArray(capabilities?.roots);
      this.rootsDirty = this.clientSupportsRoots;
      const rawClientInfo = msg.params?.clientInfo;
      let clientInfo;
      if (rawClientInfo !== null && typeof rawClientInfo === "object" && !Array.isArray(rawClientInfo)) {
        const ci = rawClientInfo;
        clientInfo = {
          name: typeof ci.name === "string" ? ci.name : undefined,
          version: typeof ci.version === "string" ? ci.version : undefined
        };
      }
      try {
        this.onInitialize?.({ clientInfo, protocolVersion });
      } catch {}
      return {
        id,
        jsonrpc: "2.0",
        result: {
          capabilities: {
            tools: {}
          },
          protocolVersion,
          serverInfo: {
            name: this.serverName,
            version: this.serverVersion
          }
        }
      };
    }
    if (method === "ping") {
      return { id, jsonrpc: "2.0", result: {} };
    }
    if (method === "tools/list") {
      const definitions = [...this.tools.values()].map((t) => typeof t.definition === "function" ? t.definition() : t.definition);
      return { id, jsonrpc: "2.0", result: { tools: definitions } };
    }
    if (method === "resources/list") {
      return { id, jsonrpc: "2.0", result: { resources: [] } };
    }
    if (method === "resources/templates/list") {
      return { id, jsonrpc: "2.0", result: { resourceTemplates: [] } };
    }
    if (method === "prompts/list") {
      return { id, jsonrpc: "2.0", result: { prompts: [] } };
    }
    if (method === "tools/call") {
      const name = typeof msg.params?.name === "string" ? msg.params.name : "";
      const tool = this.tools.get(name);
      if (!tool) {
        return {
          error: { code: -32602, message: `Unknown tool: ${name}` },
          id,
          jsonrpc: "2.0"
        };
      }
      const rawArgs = msg.params?.arguments;
      let args;
      if (rawArgs === undefined || rawArgs === null) {
        args = {};
      } else if (typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
        args = rawArgs;
      } else if (typeof rawArgs === "string" && rawArgs.trim().startsWith("{")) {
        try {
          const parsedArgs = JSON.parse(rawArgs);
          if (parsedArgs && typeof parsedArgs === "object" && !Array.isArray(parsedArgs)) {
            args = parsedArgs;
          } else {
            return {
              error: {
                code: -32602,
                message: `Invalid params: 'arguments' for '${name}' must be a JSON object`
              },
              id,
              jsonrpc: "2.0"
            };
          }
        } catch {
          return {
            error: {
              code: -32602,
              message: `Invalid params: malformed JSON string in 'arguments' for '${name}'`
            },
            id,
            jsonrpc: "2.0"
          };
        }
      } else {
        return {
          error: {
            code: -32602,
            message: `Invalid params: 'arguments' for '${name}' must be an object (received ${Array.isArray(rawArgs) ? "array" : typeof rawArgs})`
          },
          id,
          jsonrpc: "2.0"
        };
      }
      try {
        const needRoots = this.clientSupportsRoots && Boolean(this.onWorkspaceRoots) && (this.shouldRequestRoots ? this.shouldRequestRoots(name, args) : true);
        if (needRoots) {
          if (this.rootsDirty && !this.stdinEnded) {
            this.rootsDirty = false;
            this.requestRoots(useContentLength);
          }
          await this.waitForRoots();
        }
        const res = await tool.handler(args);
        return {
          id,
          jsonrpc: "2.0",
          result: {
            content: [{ text: res.text, type: "text" }],
            isError: Boolean(res.isError)
          }
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          id,
          jsonrpc: "2.0",
          result: {
            content: [{ text: `Tool error: ${message}`, type: "text" }],
            isError: true
          }
        };
      }
    }
    return {
      error: { code: -32601, message: `Method not found: ${method}` },
      id,
      jsonrpc: "2.0"
    };
  }
  listen(input = process.stdin, output = process.stdout, onExit) {
    this.onDrainExit = onExit;
    const maxFrameBytes = this.maxFrameBytes;
    let buffer = Buffer.alloc(0);
    let discardingOversizedLine = false;
    const writeResponse = (payload, useContentLength) => {
      const serialized = JSON.stringify(payload);
      if (useContentLength) {
        const len = Buffer.byteLength(serialized, "utf8");
        output.write(`Content-Length: ${len}\r
\r
${serialized}`);
      } else {
        output.write(`${serialized}
`);
      }
    };
    this.sendToClient = (request, useContentLength) => writeResponse(request, useContentLength);
    let drainExitCalled = false;
    const triggerDrainExit = () => {
      if (drainExitCalled)
        return;
      drainExitCalled = true;
      this.onDrainExit?.();
    };
    const dispatchRawJson = (jsonText, useContentLength) => {
      let parsed;
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        writeResponse({
          error: { code: -32700, message: "Parse error" },
          id: null,
          jsonrpc: "2.0"
        }, useContentLength);
        return;
      }
      this.inFlight += 1;
      const finish = () => {
        this.inFlight -= 1;
        if (this.stdinEnded && this.inFlight === 0) {
          triggerDrainExit();
        }
      };
      const outgoingForCall = [];
      const flushOutgoingForCall = () => {
        for (const task of outgoingForCall) {
          task();
        }
      };
      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          writeResponse({
            error: { code: -32600, message: "Invalid Request: empty batch" },
            id: null,
            jsonrpc: "2.0"
          }, useContentLength);
          finish();
          return;
        }
        const prevQueue = this.activeOutgoingQueue;
        this.activeOutgoingQueue = outgoingForCall;
        let promises;
        try {
          promises = parsed.map((item) => this.handleMessage(item, useContentLength));
        } finally {
          this.activeOutgoingQueue = prevQueue;
        }
        const isInitOnlyBatch = parsed.some((item) => item !== null && typeof item === "object" && item.method === "initialize") && !parsed.some((item) => item !== null && typeof item === "object" && item.method === "tools/call");
        if (isInitOnlyBatch) {
          this.initWriteInFlight += 1;
        }
        const releaseInitFlush = () => {
          if (!isInitOnlyBatch)
            return;
          this.initWriteInFlight = Math.max(0, this.initWriteInFlight - 1);
          if (this.initWriteInFlight === 0 && this.postInitOutgoingQueue.length > 0) {
            const queued = this.postInitOutgoingQueue.splice(0, this.postInitOutgoingQueue.length);
            for (const task of queued) {
              try {
                task();
              } catch {}
            }
          }
        };
        Promise.all(promises).then((responses) => {
          const nonNull = responses.filter((r) => r !== null);
          if (nonNull.length > 0) {
            writeResponse(nonNull, useContentLength);
          }
          flushOutgoingForCall();
          releaseInitFlush();
        }).catch(() => {
          releaseInitFlush();
        }).finally(finish);
        return;
      }
      const isSingleInit = parsed !== null && typeof parsed === "object" && parsed.method === "initialize";
      if (isSingleInit) {
        this.initWriteInFlight += 1;
      }
      const releaseSingleInitFlush = () => {
        if (!isSingleInit)
          return;
        this.initWriteInFlight = Math.max(0, this.initWriteInFlight - 1);
        if (this.initWriteInFlight === 0 && this.postInitOutgoingQueue.length > 0) {
          const queued = this.postInitOutgoingQueue.splice(0, this.postInitOutgoingQueue.length);
          for (const task of queued) {
            try {
              task();
            } catch {}
          }
        }
      };
      const prevQueue = this.activeOutgoingQueue;
      this.activeOutgoingQueue = outgoingForCall;
      let promise;
      try {
        promise = this.handleMessage(parsed, useContentLength);
      } finally {
        this.activeOutgoingQueue = prevQueue;
      }
      promise.then((response) => {
        if (response !== null) {
          writeResponse(response, useContentLength);
        }
        flushOutgoingForCall();
        releaseSingleInitFlush();
      }).catch(() => {
        releaseSingleInitFlush();
      }).finally(finish);
    };
    const drainBuffer = () => {
      while (buffer.length > 0) {
        if (discardingOversizedLine) {
          const nlIdx = buffer.indexOf(10);
          if (nlIdx === -1) {
            buffer = Buffer.alloc(0);
            break;
          }
          discardingOversizedLine = false;
          buffer = nlIdx + 1 >= buffer.length ? Buffer.alloc(0) : Buffer.from(buffer.subarray(nlIdx + 1));
          continue;
        }
        let offset = 0;
        while (offset < buffer.length && (buffer[offset] === 10 || buffer[offset] === 13)) {
          offset++;
        }
        if (offset > 0) {
          buffer = buffer.subarray(offset);
          if (buffer.length === 0)
            break;
        }
        const headerProbe = buffer.subarray(0, 16).toString("latin1").toLowerCase();
        if (headerProbe.startsWith("content-length:") || headerProbe.startsWith("content-type:")) {
          const headerScan = buffer.subarray(0, Math.min(buffer.length, 16384)).toString("latin1");
          const sepMatch = /\r?\n\r?\n/.exec(headerScan);
          if (!sepMatch) {
            if (buffer.length >= 16384) {
              writeResponse({
                error: {
                  code: -32600,
                  message: "Invalid Request: header too large"
                },
                id: null,
                jsonrpc: "2.0"
              }, true);
              buffer = Buffer.alloc(0);
            }
            break;
          }
          const sepIdx = sepMatch.index;
          const sepLen = sepMatch[0].length;
          const headerText = headerScan.slice(0, sepIdx);
          const clMatches = [
            ...headerText.matchAll(/^content-length:[ \t]*(\d+)[ \t]*\r?$/gim)
          ];
          if (clMatches.length !== 1) {
            writeResponse({
              error: {
                code: -32600,
                message: "Invalid Request: invalid Content-Length header"
              },
              id: null,
              jsonrpc: "2.0"
            }, true);
            buffer = buffer.subarray(sepIdx + sepLen);
            continue;
          }
          const contentLength = Number(clMatches[0][1]);
          if (!Number.isSafeInteger(contentLength) || contentLength < 0 || contentLength > maxFrameBytes) {
            writeResponse({
              error: {
                code: -32600,
                message: "Invalid Request: Content-Length out of bounds"
              },
              id: null,
              jsonrpc: "2.0"
            }, true);
            buffer = Buffer.alloc(0);
            break;
          }
          const bodyStart = sepIdx + sepLen;
          if (buffer.length < bodyStart + contentLength) {
            break;
          }
          const bodyText = buffer.subarray(bodyStart, bodyStart + contentLength).toString("utf8");
          buffer = buffer.subarray(bodyStart + contentLength);
          dispatchRawJson(bodyText, true);
          continue;
        }
        const newlineIdx = buffer.indexOf(10);
        if (newlineIdx === -1) {
          const pendingLen = buffer.length > 0 && buffer[buffer.length - 1] === 13 ? buffer.length - 1 : buffer.length;
          if (pendingLen > maxFrameBytes) {
            writeResponse({
              error: {
                code: -32600,
                message: "Invalid Request: NDJSON message exceeds maximum allowed size"
              },
              id: null,
              jsonrpc: "2.0"
            }, false);
            discardingOversizedLine = true;
            buffer = Buffer.alloc(0);
          }
          break;
        }
        const lineLen = newlineIdx > 0 && buffer[newlineIdx - 1] === 13 ? newlineIdx - 1 : newlineIdx;
        if (lineLen > maxFrameBytes) {
          writeResponse({
            error: {
              code: -32600,
              message: "Invalid Request: NDJSON message exceeds maximum allowed size"
            },
            id: null,
            jsonrpc: "2.0"
          }, false);
          buffer = newlineIdx + 1 >= buffer.length ? Buffer.alloc(0) : Buffer.from(buffer.subarray(newlineIdx + 1));
          continue;
        }
        const lineBuf = buffer.subarray(0, newlineIdx);
        buffer = buffer.subarray(newlineIdx + 1);
        const line = lineBuf.toString("utf8").trim();
        if (line.length > 0) {
          dispatchRawJson(line, false);
        }
      }
    };
    input.on("data", (chunk) => {
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      buffer = buffer.length === 0 ? buf : Buffer.concat([buffer, buf]);
      drainBuffer();
    });
    const handleInputClosed = (flushTrailing) => {
      if (this.stdinEnded)
        return;
      const wasDiscarding = discardingOversizedLine;
      discardingOversizedLine = false;
      const remaining = flushTrailing && !wasDiscarding ? buffer.toString("utf8").trim() : "";
      buffer = Buffer.alloc(0);
      this.stdinEnded = true;
      if (flushTrailing && remaining.length > 0) {
        const lowerRem = remaining.toLowerCase();
        if (!lowerRem.startsWith("content-length:") && !lowerRem.startsWith("content-type:")) {
          dispatchRawJson(remaining, false);
        }
      }
      this.settleAllPendingRoots();
      if (this.inFlight === 0) {
        triggerDrainExit();
      }
    };
    input.on("end", () => handleInputClosed(true));
    input.on("close", () => handleInputClosed(false));
    input.on("error", () => handleInputClosed(false));
  }
}

// src/utils/host-compat.ts
import fs9, { promises as fsp } from "node:fs";
import os4 from "node:os";
import path7 from "node:path";
var HOST_COMPAT_RULES = [
  {
    editsFormat: "string",
    id: "agy-cli-1.5-call-mcp-tool-empty-edits",
    maxVersionExclusive: "1.5.8",
    minVersion: "1.5.0",
    reason: "Pre-eager Antigravity CLI 1.5.0-1.5.7 loads tools lazily via call_mcp_tool where long native edits arrays can drop to []; JSON array string avoids payload loss",
    surface: "cli"
  }
];
function parseHostSemverParts(raw) {
  const m = /(?:^|[^0-9.])v?(\d+)\.(\d+)\.(\d+)(?:\.\d+)?(?:-([0-9A-Za-z.-]+))?(?:$|[^0-9.])/.exec(raw.trim());
  if (!m)
    return null;
  const major = Number.parseInt(m[1], 10);
  const minor = Number.parseInt(m[2], 10);
  const patch = Number.parseInt(m[3], 10);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch) || major > 999999 || minor > 999999 || patch > 999999) {
    return null;
  }
  return { major, minor, patch, prerelease: m[4] ?? null };
}
function formatHostSemverParts(parts) {
  const base = `${parts.major}.${parts.minor}.${parts.patch}`;
  return parts.prerelease ? `${base}-${parts.prerelease}` : base;
}
function comparePrerelease(a, b) {
  const aParts = a.split(".");
  const bParts = b.split(".");
  const len = Math.max(aParts.length, bParts.length);
  for (let i = 0;i < len; i++) {
    const ai = aParts[i];
    const bi = bParts[i];
    if (ai === undefined)
      return -1;
    if (bi === undefined)
      return 1;
    if (ai === bi)
      continue;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number.parseInt(ai, 10) - Number.parseInt(bi, 10);
      if (diff !== 0)
        return diff > 0 ? 1 : -1;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}
function compareHostSemver(a, b) {
  const pa = parseHostSemverParts(a);
  const pb = parseHostSemverParts(b);
  if (!pa || !pb)
    return a.localeCompare(b);
  if (pa.major !== pb.major)
    return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor)
    return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch)
    return pa.patch > pb.patch ? 1 : -1;
  if (pa.prerelease === pb.prerelease)
    return 0;
  if (pa.prerelease === null)
    return 1;
  if (pb.prerelease === null)
    return -1;
  return comparePrerelease(pa.prerelease, pb.prerelease);
}
function parseEditsFormatMode(raw) {
  if (typeof raw !== "string")
    return null;
  const v = raw.trim().toLowerCase();
  if (v === "auto" || v === "array" || v === "string")
    return v;
  return null;
}
function parseHostOverride(raw) {
  if (typeof raw !== "string")
    return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed)
    return null;
  const m = /^(cli|desktop|app|antigravity|ide|unknown)(?:[@\-/\s](.+))?$/.exec(trimmed);
  if (!m)
    return null;
  const surface = m[1] === "app" || m[1] === "antigravity" ? "desktop" : m[1];
  if (m[2] !== undefined) {
    const parts = parseHostSemverParts(m[2]);
    if (!parts)
      return null;
    return { surface, version: formatHostSemverParts(parts) };
  }
  return { surface, version: null };
}
var EXPLICIT_THIRD_PARTY_CLIENT_RE = /^(?:claude(?:[-_\s]|$)|cursor(?:[-_\s]|$)|windsurf(?:[-_\s]|$)|vscode(?:[-_\s]|$)|visual[\s_-]+studio[\s_-]+code|codex(?:[-_\s]|$)|chatgpt(?:[-_\s]|$)|pi(?:[-_\s]|$)|zed(?:[-_\s]|$)|cline(?:[-_\s]|$)|roo[-_\s]?code|continue(?:[-_\s]|$)|opencode(?:[-_\s]|$)|aider(?:[-_\s]|$)|goose(?:[-_\s]|$)|jetbrains(?:[-_\s]|$)|neovim(?:[-_\s]|$)|nvim(?:[-_\s]|$)|emacs(?:[-_\s]|$)|mcp[-_\s]?inspector(?:[-_\s]|$))/i;
function isExplicitThirdPartyClient(rawName) {
  if (typeof rawName !== "string")
    return false;
  return EXPLICIT_THIRD_PARTY_CLIENT_RE.test(rawName.trim());
}
function parseSurfaceFromClientName(rawName) {
  if (typeof rawName !== "string")
    return null;
  const s = rawName.trim().toLowerCase();
  if (!s || s.startsWith("agy-fast"))
    return null;
  if (/^(?:google[-_\s]?)?antigravity[-_\s]?cli$/.test(s) || /^agy(?:[-_\s]?cli)?$/.test(s)) {
    return "cli";
  }
  if (/^(?:google[-_\s]?)?antigravity[-_\s]?ide$/.test(s)) {
    return "ide";
  }
  if (/^(?:google[-_\s]?)?antigravity(?:[-_\s]?(?:2\.0|app|desktop))?$/.test(s)) {
    return "desktop";
  }
  return null;
}
function parseLsVersion(raw) {
  if (typeof raw !== "string")
    return null;
  const trimmed = raw.trim();
  if (!trimmed)
    return null;
  const parts = parseHostSemverParts(trimmed);
  const version = parts ? formatHostSemverParts(parts) : null;
  if (/^(?:antigravity[-_\s]?)?cli(?:[-_/@\s]|$)/i.test(trimmed)) {
    return { surface: "cli", version };
  }
  if (/^(?:antigravity[-_\s]?)?ide(?:[-_/@\s]|$)/i.test(trimmed)) {
    return { surface: "ide", version };
  }
  if (/^(?:antigravity[-_\s]?)?(?:desktop|app)(?:[-_/@\s]|$)/i.test(trimmed)) {
    return { surface: "desktop", version };
  }
  if (/^antigravity(?:[-_/@\s]|$)/i.test(trimmed)) {
    return { surface: "desktop", version };
  }
  if (version) {
    return { surface: null, version };
  }
  return null;
}
function parseSurfaceFromPath(rawPath, allowTrailingAppDir = false) {
  if (typeof rawPath !== "string" || !rawPath.trim())
    return null;
  const segs = rawPath.trim().replace(/\\/g, "/").split("/").filter(Boolean).map((s) => s.toLowerCase());
  for (let i = 0;i < segs.length - 1; i++) {
    if (segs[i] !== ".gemini")
      continue;
    const next = segs[i + 1];
    if (next === "antigravity-cli")
      return "cli";
    if (next === "antigravity-ide")
      return "ide";
    if (next === "antigravity")
      return "desktop";
  }
  if (allowTrailingAppDir && segs.length > 0) {
    const tail = segs[segs.length - 1];
    if (tail === "antigravity-cli")
      return "cli";
    if (tail === "antigravity-ide")
      return "ide";
    if (tail === "antigravity")
      return "desktop";
  }
  return null;
}
function detectHostIdentity(signals = {}) {
  const env = signals.env ?? process.env;
  const rawClientName = typeof signals.clientInfo?.name === "string" && signals.clientInfo.name.trim() ? signals.clientInfo.name.trim() : undefined;
  const rawClientVersion = typeof signals.clientInfo?.version === "string" && signals.clientInfo.version.trim() ? signals.clientInfo.version.trim() : undefined;
  const modelName = typeof signals.modelName === "string" && signals.modelName.trim() ? signals.modelName.trim() : undefined;
  const override = parseHostOverride(getFastEnv(env, "HOST"));
  if (override) {
    return {
      modelName,
      rawClientName,
      rawClientVersion,
      source: "override",
      surface: override.surface,
      version: override.version
    };
  }
  if (isExplicitThirdPartyClient(rawClientName)) {
    return {
      modelName,
      rawClientName,
      rawClientVersion,
      source: "mcp:client-info",
      surface: "unknown",
      version: null
    };
  }
  const clientSurface = parseSurfaceFromClientName(rawClientName);
  const clientVerParts = clientSurface && rawClientVersion ? parseHostSemverParts(rawClientVersion) : null;
  const clientVersion = clientVerParts ? formatHostSemverParts(clientVerParts) : null;
  const hookSurface = parseSurfaceFromPath(signals.transcriptPath) ?? parseSurfaceFromPath(signals.artifactDirectoryPath);
  const lsInfo = parseLsVersion(env.ANTIGRAVITY_LS_VERSION);
  const appDataSurface = parseSurfaceFromPath(env.ANTIGRAVITY_APP_DATA_DIR, true);
  let surface = "unknown";
  let source = "unknown";
  if (clientSurface) {
    surface = clientSurface;
    source = "mcp:client-info";
  } else if (hookSurface) {
    surface = hookSurface;
    source = "hook:path";
  } else if (lsInfo?.surface) {
    surface = lsInfo.surface;
    source = "env:ls-version";
  } else if (appDataSurface) {
    surface = appDataSurface;
    source = "env:app-data-dir";
  }
  let version = null;
  if (clientSurface === surface && clientVersion) {
    version = clientVersion;
  } else if (surface !== "unknown" && lsInfo?.version && (lsInfo.surface === null || lsInfo.surface === surface)) {
    version = lsInfo.version;
  }
  return {
    modelName,
    rawClientName,
    rawClientVersion,
    source,
    surface,
    version
  };
}
function ruleMatchesIdentity(rule, identity) {
  if (rule.surface !== identity.surface)
    return false;
  if (rule.minVersion !== undefined || rule.maxVersionExclusive !== undefined) {
    if (!identity.version)
      return false;
    if (rule.minVersion !== undefined && compareHostSemver(identity.version, rule.minVersion) < 0) {
      return false;
    }
    if (rule.maxVersionExclusive !== undefined && compareHostSemver(identity.version, rule.maxVersionExclusive) >= 0) {
      return false;
    }
  }
  return true;
}
function resolveHostCompat(signals = {}, rules = HOST_COMPAT_RULES) {
  const env = signals.env ?? process.env;
  const identity = detectHostIdentity(signals);
  let ruleEditsFormat;
  let callBudgetSec = MCP_CALL_BUDGET_SEC;
  let inlineMaxBytes = DEFAULT_INLINE_MAX_BYTES;
  const matchedRuleIds = [];
  const reasons = [];
  for (const rule of rules) {
    if (!ruleMatchesIdentity(rule, identity))
      continue;
    matchedRuleIds.push(rule.id);
    if (rule.editsFormat !== undefined)
      ruleEditsFormat = rule.editsFormat;
    if (rule.callBudgetSec !== undefined)
      callBudgetSec = rule.callBudgetSec;
    if (rule.inlineMaxBytes !== undefined)
      inlineMaxBytes = rule.inlineMaxBytes;
    if (rule.reason)
      reasons.push(rule.reason);
  }
  const envMode = parseEditsFormatMode(getFastEnv(env, "EDITS_FORMAT"));
  const cfgMode = parseEditsFormatMode(signals.configEditsFormat);
  let editsFormat = "array";
  let editsFormatSource = "token-saving-default";
  let reason = reasons[0] ?? "Defaulting to native array edits for lower output token usage (~2.6-3.3x cheaper than double-escaped JSON strings)";
  if (envMode === "array" || envMode === "string") {
    editsFormat = envMode;
    editsFormatSource = "env-override";
    reason = `Forced by AGY_FAST_EDITS_FORMAT=${envMode}`;
  } else if (envMode !== "auto" && (cfgMode === "array" || cfgMode === "string")) {
    editsFormat = cfgMode;
    editsFormatSource = "config-override";
    reason = `Configured in agy-fast config.json (editsFormat=${cfgMode})`;
  } else if (ruleEditsFormat !== undefined) {
    editsFormat = ruleEditsFormat;
    editsFormatSource = "compat-rule";
  }
  return {
    callBudgetSec,
    editsFormat,
    editsFormatSource,
    identity,
    inlineMaxBytes,
    matchedRuleIds,
    reason
  };
}
function getConfigPath(env = process.env) {
  const custom = getFastEnv(env, "CACHE_DIR")?.trim();
  const home = process.platform === "win32" ? env.USERPROFILE || env.HOME || os4.homedir() : env.HOME || env.USERPROFILE || os4.homedir();
  const cacheDir = custom ? path7.resolve(custom) : path7.join(home, ".gemini", "cache", "agy-fast");
  return path7.join(cacheDir, "config.json");
}
function readSavedEditsFormatSync(env = process.env) {
  try {
    const raw = fs9.readFileSync(getConfigPath(env), "utf8");
    const parsed = JSON.parse(raw);
    return parseEditsFormatMode(parsed?.editsFormat) ?? undefined;
  } catch {
    return;
  }
}

// src/utils/path-boundary.ts
import fs10 from "node:fs";
import path8 from "node:path";
function parseWorkspaceBoundaryMode(raw) {
  if (typeof raw !== "string")
    return null;
  const norm = raw.trim().toLowerCase();
  if (norm === "auto" || norm === "strict" || norm === "off") {
    return norm;
  }
  return null;
}
function parseBooleanFlagEnvStrict(raw) {
  if (typeof raw !== "string")
    return null;
  const norm = raw.trim().toLowerCase();
  if (norm === "1" || norm === "true" || norm === "yes" || norm === "on") {
    return true;
  }
  if (norm === "0" || norm === "false" || norm === "no" || norm === "off") {
    return false;
  }
  return null;
}
function isUncOrDevicePath(inputPath) {
  const trimmed = inputPath.trim();
  return trimmed.startsWith("\\\\") || trimmed.startsWith("//") || /^\\\\[?.]\\/.test(trimmed);
}
function isAbsoluteAllowedRootEntry(rawEntry, platform = process.platform) {
  if (platform === "win32") {
    return /^(?:[A-Za-z]:[\\/]|\\\\[^\\?][^\\]*\\[^\\]+)/.test(rawEntry);
  }
  return path8.posix.isAbsolute(rawEntry);
}
function parseAllowedRootsList(raw, delimiter = path8.delimiter, platform = process.platform) {
  if (!raw || !raw.trim())
    return [];
  const pathImpl = platform === "win32" ? path8.win32 : path8.posix;
  const seen = new Set;
  const roots = [];
  for (const part of raw.split(delimiter)) {
    const trimmed = part.trim();
    if (!trimmed)
      continue;
    const expanded = expandHome(trimmed);
    if (!isAbsoluteAllowedRootEntry(expanded, platform)) {
      throw new Error(`Allowed root must be an absolute path (got ${JSON.stringify(trimmed)}).`);
    }
    const resolved = pathImpl.resolve(expanded);
    const key = normalizeCompareKey(resolved, platform);
    if (seen.has(key))
      continue;
    seen.add(key);
    roots.push(resolved);
  }
  return roots;
}
function normalizeCompareKey(p, platform = process.platform) {
  const pathImpl = platform === "win32" ? path8.win32 : path8.posix;
  const resolved = pathImpl.resolve(p);
  const root = pathImpl.parse(resolved).root;
  const trimmed = resolved.length > root.length ? resolved.replace(platform === "win32" ? /[\\/]+$/ : /\/+$/, "") : resolved;
  return platform === "win32" || platform === "darwin" ? trimmed.toLowerCase() : trimmed;
}
function realpathOrNearestAncestor(targetPath) {
  const resolved = path8.resolve(expandHome(targetPath));
  const realpathFn = typeof fs10.realpathSync.native === "function" ? fs10.realpathSync.native : fs10.realpathSync;
  const suffixParts = [];
  let cursor = resolved;
  while (true) {
    try {
      const real = realpathFn(cursor);
      return suffixParts.length > 0 ? path8.join(real, ...suffixParts.reverse()) : real;
    } catch (err) {
      const code = err?.code;
      if (code !== "ENOENT" && code !== "ENOTDIR") {
        return resolved;
      }
      const parent = path8.dirname(cursor);
      if (parent === cursor) {
        return resolved;
      }
      suffixParts.push(path8.basename(cursor));
      cursor = parent;
    }
  }
}
function isSameOrSubpath(candidateReal, rootReal, platform = process.platform) {
  const pathImpl = platform === "win32" ? path8.win32 : path8.posix;
  const candKey = normalizeCompareKey(candidateReal, platform);
  const rootKey = normalizeCompareKey(rootReal, platform);
  const rel = pathImpl.relative(rootKey, candKey);
  return rel === "" || rel !== ".." && !rel.startsWith(`..${pathImpl.sep}`) && !pathImpl.isAbsolute(rel);
}
function assertPathWithinRoots(targetPath, allowedRoots, label = "path", baseCwd) {
  if (allowedRoots.length === 0) {
    throw new Error(`Workspace boundary check failed for ${label}: no allowed roots configured.`);
  }
  const trimmed = targetPath.trim();
  if (!trimmed) {
    throw new Error(`Workspace boundary check failed: empty ${label}.`);
  }
  if (isUncOrDevicePath(trimmed)) {
    throw new Error(`Workspace boundary rejected UNC/device ${label}: ${JSON.stringify(targetPath)}.`);
  }
  const expanded = expandHome(trimmed);
  const resolved = path8.isAbsolute(expanded) ? path8.resolve(expanded) : path8.resolve(baseCwd ?? process.cwd(), expanded);
  const realCandidate = realpathOrNearestAncestor(resolved);
  for (const root of allowedRoots) {
    const realRoot = realpathOrNearestAncestor(root);
    if (isSameOrSubpath(realCandidate, realRoot)) {
      return realCandidate;
    }
  }
  throw new Error(`Workspace boundary rejected ${label} ${JSON.stringify(targetPath)} (outside allowed roots: ${allowedRoots.join(", ")}).`);
}

// src/utils/session-workspace.ts
import fs11 from "node:fs";
import path9 from "node:path";

// src/utils/snapshot.ts
var SNAPSHOT_COLLAPSE_DIRS = new Set([
  "tmp",
  "temp",
  "output",
  "outputs",
  "artifacts",
  "ssl",
  "SSL",
  "playwright-report",
  "test-results",
  "coverage",
  "logs"
]);
var SNAPSHOT_PRIORITY_SUBDIRS = new Set([
  "src",
  "app",
  "lib",
  "packages",
  "server",
  "web",
  "client",
  "api",
  "tests",
  "test",
  "scripts"
]);
var SNAPSHOT_ALWAYS_SKIP_DIRS = new Set([
  "appdata",
  "application data",
  "application support",
  "local settings",
  "program files",
  "program files (x86)",
  "programdata",
  "$recycle.bin",
  "system volume information",
  "onedrive",
  "icloud drive",
  "mobile documents",
  "creative cloud files",
  "msocache",
  "perflogs",
  "system32",
  "syswow64",
  "winsxs"
]);
var SNAPSHOT_HOME_ROOT_SKIP_DIRS = new Set([
  "desktop",
  "documents",
  "downloads",
  "pictures",
  "photos",
  "movies",
  "videos",
  "music",
  "library",
  "applications",
  "public",
  "favorites",
  "contacts",
  "links",
  "saved games",
  "searches",
  "3d objects",
  "my documents",
  "my music",
  "my pictures",
  "my videos",
  "nethood",
  "printhood",
  "recent",
  "sendto",
  "start menu",
  "templates",
  "cookies",
  "documents and settings",
  "all users",
  "default user",
  "recovery",
  "windows",
  "users",
  "intel",
  "dropbox",
  "google drive",
  "parallels",
  "virtualbox vms",
  "trash",
  "proc",
  "sys",
  "dev",
  "mnt",
  "media",
  "run",
  "volumes",
  "private",
  "system"
]);
var DEFAULT_IGNORE_DIRS_LOWER = new Set([...DEFAULT_IGNORE_DIRS].map((d) => d.toLowerCase()));
var SNAPSHOT_COLLAPSE_DIRS_LOWER = new Set([...SNAPSHOT_COLLAPSE_DIRS].map((d) => d.toLowerCase()));
var SNAPSHOT_SKIP_FILES = new Set([
  ".ds_store",
  "thumbs.db",
  "desktop.ini",
  "ntuser.dat",
  "ntuser.ini"
]);
var TIMEOUT_SENTINEL = Symbol("snapshot-timeout");
var MANIFEST_SKIP_SUBDIRS_LOWER = new Set([
  "docs",
  "doc",
  "assets",
  "scripts",
  "test",
  "tests",
  "fixtures",
  "examples",
  ...SNAPSHOT_COLLAPSE_DIRS
].map((d) => d.toLowerCase()));

// src/utils/session-workspace.ts
function isFullAbsolutePath(dirPath) {
  return process.platform === "win32" ? /^(?:[A-Za-z]:[\\/]|\\\\[^\\])/.test(dirPath) : path9.isAbsolute(dirPath);
}
function canonicalizeDirSync(dirPath) {
  const resolved = path9.resolve(dirPath);
  try {
    return typeof fs11.realpathSync.native === "function" ? fs11.realpathSync.native(resolved) : fs11.realpathSync(resolved);
  } catch {
    return resolved;
  }
}
function isSameOrSubdir(candidate, root) {
  const caseInsensitive = process.platform === "win32" || process.platform === "darwin";
  const normCandidate = caseInsensitive ? candidate.toLowerCase() : candidate;
  const normRoot = caseInsensitive ? root.toLowerCase() : root;
  const rel = path9.relative(normRoot, normCandidate);
  return rel === "" || rel !== ".." && !rel.startsWith(`..${path9.sep}`) && !path9.isAbsolute(rel);
}
function isInstalledPluginPath(dirPath) {
  const posix = dirPath.replace(/\\/g, "/");
  return /(?:^|\/)(?:\.gemini\/(?:config\/|antigravity[^/]*\/)?plugins|\.agents\/plugins)\/[^/]+(?:\/|$)/i.test(posix);
}
function detectPluginInstallDir(candidateDir, scriptPluginRoot, env = process.env, options = {}) {
  const allowLinkedDevCheckout = options.allowLinkedDevCheckout === true;
  const resolvedCandidate = path9.resolve(candidateDir);
  const canonCandidate = canonicalizeDirSync(resolvedCandidate);
  for (const envRoot of [
    env.PLUGIN_ROOT,
    env.AGY_PLUGIN_ROOT,
    env.CLAUDE_PLUGIN_ROOT
  ]) {
    if (typeof envRoot === "string" && envRoot.trim()) {
      const trimmedEnvRoot = envRoot.trim();
      const resolvedEnvRoot = path9.resolve(trimmedEnvRoot);
      const canonEnvRoot = canonicalizeDirSync(resolvedEnvRoot);
      if (isSameOrSubdir(canonCandidate, canonEnvRoot)) {
        if (!allowLinkedDevCheckout) {
          return trimmedEnvRoot;
        }
        const isDevCheckout = fs11.existsSync(path9.join(canonEnvRoot, "src", "mcp-server.ts"));
        if (!isDevCheckout || isSameOrSubdir(resolvedCandidate, resolvedEnvRoot) || isInstalledPluginPath(resolvedCandidate)) {
          return trimmedEnvRoot;
        }
      }
    }
  }
  const resolvedScriptRoot = path9.resolve(scriptPluginRoot);
  const canonScriptRoot = canonicalizeDirSync(resolvedScriptRoot);
  if (isSameOrSubdir(canonCandidate, canonScriptRoot)) {
    const isRuntimeOnlyInstall = fs11.existsSync(path9.join(canonScriptRoot, "plugin.json")) && !fs11.existsSync(path9.join(canonScriptRoot, "src", "mcp-server.ts"));
    if (isInstalledPluginPath(resolvedCandidate) || isInstalledPluginPath(canonScriptRoot) || isRuntimeOnlyInstall) {
      return scriptPluginRoot;
    }
  }
  return null;
}

// src/mcp-server-core.ts
var SERVER_VERSION = "0.2.1-agy";
var DEFAULT_PLUGIN_ROOT = path10.resolve(path10.dirname(fileURLToPath2(import.meta.url)), "..");
var ALL_MCP_TOOLS = [
  "batch_search",
  "apply_edits",
  "read_slices",
  "quick_outline",
  "run_checks"
];
var ALL_MCP_TOOL_SET = new Set(ALL_MCP_TOOLS);
function parseToolFilter(raw, sourceLabel = "--tools") {
  const parts = raw.split(",").map((s) => s.trim());
  if (parts.length === 0 || parts.some((p) => p.length === 0)) {
    throw new Error(`Invalid ${sourceLabel} value "${raw}". Expected comma-separated tool names from: ${ALL_MCP_TOOLS.join(", ")}.`);
  }
  const invalid = parts.filter((p) => !ALL_MCP_TOOL_SET.has(p));
  if (invalid.length > 0) {
    throw new Error(`Unknown tool(s) in ${sourceLabel}: ${invalid.join(", ")}. Valid tools: ${ALL_MCP_TOOLS.join(", ")}.`);
  }
  return new Set(parts);
}
function normalizeProvidedTools(tools) {
  const list = [...tools];
  if (list.length === 0) {
    throw new Error(`Invalid options.tools value (empty). Expected at least one tool from: ${ALL_MCP_TOOLS.join(", ")}.`);
  }
  const invalid = list.filter((name) => !ALL_MCP_TOOL_SET.has(name));
  if (invalid.length > 0) {
    throw new Error(`Unknown tool(s) in options.tools: ${invalid.join(", ")}. Valid tools: ${ALL_MCP_TOOLS.join(", ")}.`);
  }
  return new Set(list);
}
var MINIMAL_SCHEMA_STRIPPED_KEYWORDS = new Set([
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "pattern",
  "multipleOf"
]);
function parseSchemaCompatMode(raw) {
  if (typeof raw !== "string")
    return null;
  const v = raw.trim().toLowerCase();
  if (v === "standard" || v === "minimal")
    return v;
  return null;
}
function sanitizeSchemaToMinimalSubset(node) {
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (MINIMAL_SCHEMA_STRIPPED_KEYWORDS.has(key))
      continue;
    if (key === "properties" && value !== null && typeof value === "object" && !Array.isArray(value)) {
      const props = {};
      for (const [propName, propSchema] of Object.entries(value)) {
        props[propName] = propSchema !== null && typeof propSchema === "object" && !Array.isArray(propSchema) ? sanitizeSchemaToMinimalSubset(propSchema) : propSchema;
      }
      out.properties = props;
    } else if (key === "items" && value !== null && typeof value === "object" && !Array.isArray(value)) {
      out.items = sanitizeSchemaToMinimalSubset(value);
    } else if (Array.isArray(value)) {
      out[key] = value.map((item) => item !== null && typeof item === "object" && !Array.isArray(item) ? sanitizeSchemaToMinimalSubset(item) : item);
    } else if (value !== null && typeof value === "object") {
      out[key] = sanitizeSchemaToMinimalSubset(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}
function parseMcpServerCliArgs(argv, env = process.env) {
  let schemaCompat;
  let tools;
  let workspaceBoundary;
  let allowedRoots;
  let disableVerify;
  for (let i = 0;i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      return { help: true, ok: true };
    }
    if (arg === "--tools" || arg.startsWith("--tools=")) {
      let rawTools;
      if (arg.startsWith("--tools=")) {
        rawTools = arg.slice("--tools=".length);
      } else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith("-")) {
          return {
            error: `Missing value after --tools. Valid tools: ${ALL_MCP_TOOLS.join(", ")}.`,
            ok: false
          };
        }
        rawTools = next;
        i++;
      }
      try {
        tools = parseToolFilter(rawTools, "--tools");
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : String(err),
          ok: false
        };
      }
      continue;
    }
    if (arg === "--schema-compat" || arg.startsWith("--schema-compat=")) {
      const rawValue = arg.startsWith("--schema-compat=") ? arg.slice("--schema-compat=".length) : argv[++i];
      if (rawValue === undefined || !rawValue.trim()) {
        return {
          error: "Missing value for --schema-compat (expected: standard | minimal).",
          ok: false
        };
      }
      const parsed = parseSchemaCompatMode(rawValue);
      if (!parsed) {
        return {
          error: `Invalid --schema-compat value ${JSON.stringify(rawValue)} (expected: standard | minimal).`,
          ok: false
        };
      }
      schemaCompat = parsed;
      continue;
    }
    if (arg === "--workspace-boundary" || arg.startsWith("--workspace-boundary=")) {
      const rawValue = arg.startsWith("--workspace-boundary=") ? arg.slice("--workspace-boundary=".length) : argv[++i];
      if (rawValue === undefined || !rawValue.trim()) {
        return {
          error: "Missing value for --workspace-boundary (expected: auto | strict | off).",
          ok: false
        };
      }
      const parsed = parseWorkspaceBoundaryMode(rawValue);
      if (!parsed) {
        return {
          error: `Invalid --workspace-boundary value ${JSON.stringify(rawValue)} (expected: auto | strict | off).`,
          ok: false
        };
      }
      workspaceBoundary = parsed;
      continue;
    }
    if (arg === "--allowed-roots" || arg.startsWith("--allowed-roots=")) {
      const rawValue = arg.startsWith("--allowed-roots=") ? arg.slice("--allowed-roots=".length) : argv[++i];
      if (rawValue === undefined || !rawValue.trim()) {
        return {
          error: "Missing value for --allowed-roots.",
          ok: false
        };
      }
      try {
        allowedRoots = parseAllowedRootsList(rawValue);
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : String(err),
          ok: false
        };
      }
      continue;
    }
    if (arg === "--disable-verify") {
      disableVerify = true;
      continue;
    }
    return {
      error: `Unknown argument ${JSON.stringify(arg)}. Run with --help for usage.`,
      ok: false
    };
  }
  if (tools === undefined) {
    const envTools = getFastEnv(env, "TOOLS")?.trim();
    if (envTools) {
      try {
        tools = parseToolFilter(envTools, "BATCH_FAST_TOOLS");
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : String(err),
          ok: false
        };
      }
    }
  }
  const rawBoundary = getFastEnv(env, "WORKSPACE_BOUNDARY")?.trim();
  if (workspaceBoundary === undefined && rawBoundary) {
    const parsedBoundary = parseWorkspaceBoundaryMode(rawBoundary);
    if (!parsedBoundary) {
      return {
        error: `Invalid BATCH_FAST_WORKSPACE_BOUNDARY value ${JSON.stringify(rawBoundary)} (expected: auto | strict | off).`,
        ok: false
      };
    }
    workspaceBoundary = parsedBoundary;
  }
  const rawAllowedRoots = getFastEnv(env, "ALLOWED_ROOTS")?.trim();
  if (allowedRoots === undefined && rawAllowedRoots) {
    try {
      allowedRoots = parseAllowedRootsList(rawAllowedRoots);
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : String(err),
        ok: false
      };
    }
  }
  const rawDisableVerify = getFastEnv(env, "DISABLE_VERIFY")?.trim();
  if (disableVerify === undefined && rawDisableVerify) {
    const parsedDisable = parseBooleanFlagEnvStrict(rawDisableVerify);
    if (parsedDisable === null) {
      return {
        error: `Invalid BATCH_FAST_DISABLE_VERIFY value ${JSON.stringify(rawDisableVerify)} (expected boolean).`,
        ok: false
      };
    }
    disableVerify = parsedDisable;
  }
  return {
    help: false,
    ok: true,
    schemaCompat,
    tools,
    ...workspaceBoundary !== undefined ? { workspaceBoundary } : {},
    ...allowedRoots !== undefined ? { allowedRoots } : {},
    ...disableVerify !== undefined ? { disableVerify } : {}
  };
}
function parseServerCliArgs(argv, env = process.env) {
  const parsed = parseMcpServerCliArgs(argv, env);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  if (parsed.help) {
    return { help: true };
  }
  return {
    help: false,
    schemaCompat: parsed.schemaCompat,
    tools: parsed.tools
  };
}
function printMcpServerHelp() {
  process.stdout.write([
    "agy-fast MCP stdio server",
    "",
    "Usage:",
    "  agy-fast-mcp [--tools <tool1,tool2,...>] [--schema-compat <standard|minimal>]",
    "  agy-fast mcp [--tools <tool1,tool2,...>] [--schema-compat <standard|minimal>]",
    "  agy-fast-mcp --cli <search|outline|slice|edit|check> [args...]",
    "",
    "Options:",
    "  --tools <list>",
    "      Comma-separated subset of MCP tools to expose",
    `      (valid: ${ALL_MCP_TOOLS.join(", ")}; env: BATCH_FAST_TOOLS).`,
    "  --schema-compat <standard|minimal>",
    "      Schema keyword profile for tools/list (env: BATCH_FAST_SCHEMA_COMPAT).",
    "      'minimal' strips numeric/array range keywords (minimum/maximum/minItems/maxItems)",
    "      for strict JSON Schema subset hosts while keeping all runtime checks intact.",
    "  --workspace-boundary <auto|strict|off>",
    "      Enforce workspace boundary checks on tool paths (env: BATCH_FAST_WORKSPACE_BOUNDARY).",
    "  --allowed-roots <paths>",
    "      Delimiter-separated absolute workspace roots (env: BATCH_FAST_ALLOWED_ROOTS).",
    "  --disable-verify",
    "      Disable apply_edits.verify shell execution (env: BATCH_FAST_DISABLE_VERIFY).",
    "  -h, --help",
    "      Show this help message.",
    ""
  ].join(`
`));
}
function isSameDir(a, b) {
  const caseInsensitive = process.platform === "win32" || process.platform === "darwin";
  return caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
}
function detectNonWorkspaceCwd(env, currentCwd) {
  const canonCwd = canonicalizeDirSync(currentCwd);
  if (path10.parse(canonCwd).root === canonCwd) {
    return { dir: canonCwd, place: "the filesystem root" };
  }
  const driveHome = process.platform === "win32" && typeof env.HOMEDRIVE === "string" && typeof env.HOMEPATH === "string" && env.HOMEDRIVE.trim() && env.HOMEPATH.trim() ? `${env.HOMEDRIVE.trim()}${env.HOMEPATH.trim()}` : "";
  const homes = [env.HOME, env.USERPROFILE, driveHome].map((h) => typeof h === "string" ? h.trim() : "").filter((h) => h && isFullAbsolutePath(h));
  if (homes.length === 0 && env === process.env) {
    try {
      const osHome = os5.homedir();
      if (isFullAbsolutePath(osHome))
        homes.push(osHome);
    } catch {}
  }
  for (const home of homes) {
    if (home && isSameDir(canonCwd, canonicalizeDirSync(home))) {
      return { dir: canonCwd, place: "the home directory" };
    }
  }
  return null;
}
function detectPluginInstallCwd(env, currentCwd, scriptPluginRoot) {
  return detectPluginInstallDir(currentCwd, scriptPluginRoot, env);
}
function parseMaybeArrayForCwdCheck(raw, allowBareString = false) {
  if (Array.isArray(raw))
    return raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed)
      return null;
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }
    if (allowBareString)
      return [trimmed];
  }
  return null;
}
function extractLineRangePathPrefix(spec) {
  const trimmed = spec.trim();
  const colonIdx = trimmed.lastIndexOf(":");
  if (colonIdx <= 0)
    return "";
  const suffix = trimmed.slice(colonIdx + 1);
  if (!/^\d+(?:-\d+)?(?:\s*,\s*\d+(?:-\d+)?)*$/.test(suffix))
    return "";
  return trimmed.slice(0, colonIdx).trim();
}
function nearestExistingDirSync(targetPath) {
  let cur = path10.resolve(targetPath);
  for (let depth = 0;depth < 32; depth++) {
    try {
      const st = fs12.statSync(cur);
      if (st.isDirectory())
        return cur;
      const parent = path10.dirname(cur);
      if (parent === cur)
        return null;
      cur = parent;
    } catch {
      const parent = path10.dirname(cur);
      if (parent === cur)
        return null;
      cur = parent;
    }
  }
  return null;
}
function inferCwdFromExplicitAbsoluteTargets(toolName, args) {
  const absTargets = [];
  if (toolName === "quick_outline") {
    const rawPaths = args.paths !== undefined ? args.paths : args.outlines !== undefined ? args.outlines : args.files;
    const paths = parseMaybeArrayForCwdCheck(rawPaths, true);
    if (!paths || paths.length === 0)
      return null;
    for (const item of paths) {
      if (typeof item !== "string" || !isFullAbsolutePath(item.trim()))
        return null;
      absTargets.push(item.trim());
    }
  } else if (toolName === "read_slices") {
    const outlines = args.outlines !== undefined ? parseMaybeArrayForCwdCheck(args.outlines, true) : [];
    const slices = args.slices !== undefined ? parseMaybeArrayForCwdCheck(args.slices, false) : [];
    const lineRanges = args.lineRanges !== undefined ? parseMaybeArrayForCwdCheck(args.lineRanges, true) : [];
    if (!outlines || !slices || !lineRanges)
      return null;
    if (outlines.length === 0 && slices.length === 0 && lineRanges.length === 0)
      return null;
    for (const o of outlines) {
      if (typeof o !== "string" || !isFullAbsolutePath(o.trim()))
        return null;
      absTargets.push(o.trim());
    }
    for (const s of slices) {
      if (typeof s === "string") {
        const p = extractLineRangePathPrefix(s);
        if (!p || !isFullAbsolutePath(p))
          return null;
        absTargets.push(p);
        continue;
      }
      if (!s || typeof s !== "object" || Array.isArray(s))
        return null;
      const p = s.path;
      if (typeof p !== "string" || !isFullAbsolutePath(p.trim()))
        return null;
      absTargets.push(p.trim());
    }
    for (const lr of lineRanges) {
      if (typeof lr !== "string")
        return null;
      const p = extractLineRangePathPrefix(lr);
      if (!p || !isFullAbsolutePath(p))
        return null;
      absTargets.push(p);
    }
  } else if (toolName === "apply_edits") {
    const hasVerify = args.verify !== undefined && args.verify !== null && (typeof args.verify !== "string" || args.verify.trim() !== "");
    if (hasVerify) {
      if (typeof args.verify === "object" && !Array.isArray(args.verify) && typeof args.verify.cwd === "string" && isFullAbsolutePath(args.verify.cwd.trim())) {
        absTargets.push(args.verify.cwd.trim());
      } else {
        return null;
      }
    }
    const edits = parseMaybeArrayForCwdCheck(args.edits, false);
    if (!edits || edits.length === 0)
      return null;
    for (const e of edits) {
      if (!e || typeof e !== "object" || Array.isArray(e))
        return null;
      const p = e.path;
      if (typeof p !== "string" || !isFullAbsolutePath(p.trim()))
        return null;
      absTargets.push(p.trim());
    }
  } else if (toolName === "batch_search") {
    const queries = parseMaybeArrayForCwdCheck(args.queries, false);
    if (!queries || queries.length === 0)
      return null;
    for (const q of queries) {
      if (!q || typeof q !== "object" || Array.isArray(q))
        return null;
      const p = q.path;
      if (typeof p !== "string" || !isFullAbsolutePath(p.trim()))
        return null;
      absTargets.push(p.trim());
    }
  } else if (toolName === "run_checks") {
    const commands = parseMaybeArrayForCwdCheck(args.commands, false);
    if (!commands || commands.length === 0)
      return null;
    for (const c of commands) {
      if (!c || typeof c !== "object" || Array.isArray(c))
        return null;
      const cCwd = c.cwd;
      if (typeof cCwd !== "string" || !isFullAbsolutePath(cCwd.trim()))
        return null;
      absTargets.push(cCwd.trim());
    }
  }
  if (absTargets.length === 0)
    return null;
  for (const target of absTargets) {
    const dir = nearestExistingDirSync(target);
    if (dir)
      return dir;
  }
  return null;
}
function buildApplyEditsToolDefinition(compat, disableVerify = false) {
  const preferStringEdits = compat.editsFormat === "string";
  const editsSchema = preferStringEdits ? {
    description: 'JSON array string (1-50 files): [{"path","hunks"?:[{"target"?,"replacement","startLine"?,"endLine"?,"anchorStart"?,"anchorEnd"?,"replaceAll"?}],"create"?,"overwrite"?,"delete"?,"moveTo"?}]. Exact target or guarded startLine/endLine+anchor. Mutually exclusive create/hunks/delete/moveTo. Native arrays also work, but call_mcp_tool can turn long ones into [].',
    type: "string"
  } : {
    items: {
      properties: {
        create: { type: "string" },
        delete: { type: "boolean" },
        hunks: {
          items: {
            properties: {
              anchorEnd: { type: "string" },
              anchorStart: { type: "string" },
              endLine: { minimum: 1, type: "integer" },
              replaceAll: { type: "boolean" },
              replacement: { type: "string" },
              startLine: { minimum: 1, type: "integer" },
              target: { type: "string" }
            },
            required: ["replacement"],
            type: "object"
          },
          type: "array"
        },
        moveTo: { type: "string" },
        overwrite: { type: "boolean" },
        path: { type: "string" }
      },
      required: ["path"],
      type: "object"
    },
    maxItems: 50,
    minItems: 1,
    type: "array"
  };
  const verifyClause = disableVerify ? "" : ` verify cmd in cwd (${MCP_CALL_BUDGET_SEC}s max).`;
  const baseDesc = `Atomic multi-file edits. One edits entry per file; copy target or line bounds+anchor. Omit line bounds for a unique target. bestEffort commits valid files. dryRun validates.${verifyClause} diff=+-2 lines. 8800B max.`;
  const experimentalTuning = isExperimentalBatchTuningEnabled();
  const properties = {
    bestEffort: { type: "boolean" },
    cwd: { type: "string" },
    diff: { type: "boolean" },
    dryRun: { type: "boolean" },
    edits: editsSchema
  };
  if (experimentalTuning) {
    properties.patternEdits = preferStringEdits ? { type: "string" } : { items: { type: "object" }, type: "array" };
  }
  if (!disableVerify) {
    properties.verify = { type: "string" };
    properties.verifyTimeoutSec = {
      maximum: MCP_CALL_BUDGET_SEC,
      minimum: 1,
      type: "integer"
    };
    properties.maxVerifyChars = {
      maximum: 7500,
      minimum: 300,
      type: "integer"
    };
  }
  return {
    description: preferStringEdits ? baseDesc : experimentalTuning ? `${baseDesc} patternEdits:[{pattern,replacement,glob,regex}].` : `${baseDesc} create/hunks/delete/moveTo are mutually exclusive; overwrite replaces; replaceAll covers scope.`,
    inputSchema: {
      properties,
      ...experimentalTuning ? {} : { required: ["edits"] },
      type: "object"
    },
    name: "apply_edits"
  };
}
function getCoreToolDefinitions(options) {
  const schemaCompat = options?.schemaCompat ?? "standard";
  const applySchemaCompat = (def) => schemaCompat === "minimal" ? { ...def, inputSchema: sanitizeSchemaToMinimalSubset(def.inputSchema) } : def;
  const shouldInclude = (name) => !options?.tools || options.tools.has(name);
  const defs = [];
  if (shouldInclude("batch_search")) {
    defs.push(applySchemaCompat({
      description: "Parallel search: symbol/def/refs, text, regex, fuzzy, glob (*/{a,b}), read-only git. Absolute cwd if no roots/list. path rel/abs; glob/fileType filter; multiline spans lines. Defaults: outputMode=content, caseSensitive=true, contextLines=0, maxResults=40, maxChars=8500 (8800B max); glob sortBy=path.",
      inputSchema: {
        properties: {
          cwd: { type: "string" },
          maxChars: { maximum: 8800, minimum: 500, type: "integer" },
          queries: {
            items: {
              properties: {
                caseSensitive: { type: "boolean" },
                contextLines: { maximum: 10, minimum: 0, type: "integer" },
                fileType: { type: "string" },
                glob: { type: "string" },
                includeBody: { type: "boolean" },
                maxResults: { maximum: 200, minimum: 1, type: "integer" },
                multiline: { type: "boolean" },
                outputMode: {
                  enum: ["content", "files_with_matches", "count"],
                  type: "string"
                },
                path: { type: "string" },
                pattern: { type: "string" },
                sortBy: { enum: ["path", "mtime"], type: "string" },
                type: {
                  enum: [
                    "symbol",
                    "def",
                    "refs",
                    "text",
                    "regex",
                    "glob",
                    "fuzzy",
                    "git"
                  ],
                  type: "string"
                }
              },
              required: ["type", "pattern"],
              type: "object"
            },
            maxItems: 20,
            minItems: 1,
            type: "array"
          }
        },
        required: ["queries"],
        type: "object"
      },
      name: "batch_search"
    }));
  }
  if (shouldInclude("apply_edits")) {
    defs.push(applySchemaCompat(buildApplyEditsToolDefinition({
      callBudgetSec: MCP_CALL_BUDGET_SEC,
      editsFormat: "array",
      editsFormatSource: "token-saving-default",
      identity: { source: "unknown", surface: "unknown", version: null },
      inlineMaxBytes: 8800,
      matchedRuleIds: [],
      reason: ""
    })));
  }
  if (shouldInclude("read_slices")) {
    defs.push(applySchemaCompat({
      description: "Batch outlines (TS/JS/HTML/Vue/Svelte/CSS/Py/GDScript/Go/Rust/Java/MD/JSON/YAML; prefer 10-20, max 40) + tiny <=120-line slices. For >150 known lines total, prefer parallel read_file(StartLine, EndLine) if available (agy: 46KB/call, no remote check). Absolute cwd if no roots/list (Desktop 2.0 Hub). slices: 1-based inclusive [start,end]; lineRanges: 'path:start-end,s2-e2'. maxChars default 8500; 8800 UTF-8 bytes total.",
      inputSchema: {
        properties: {
          cwd: { type: "string" },
          lineRanges: {
            items: { type: "string" },
            maxItems: 30,
            type: "array"
          },
          maxChars: { maximum: 8800, minimum: 1000, type: "integer" },
          outlines: {
            items: { type: "string" },
            maxItems: 40,
            type: "array"
          },
          slices: {
            items: {
              properties: {
                path: { type: "string" },
                ranges: {
                  items: {
                    items: { minimum: 1, type: "integer" },
                    maxItems: 2,
                    minItems: 2,
                    type: "array"
                  },
                  minItems: 1,
                  type: "array"
                }
              },
              required: ["path", "ranges"],
              type: "object"
            },
            maxItems: 30,
            type: "array"
          }
        },
        type: "object"
      },
      name: "read_slices"
    }));
  }
  if (shouldInclude("quick_outline")) {
    defs.push(applySchemaCompat({
      description: "Fast symbol/section line-range outlines for large files (TS/JS/HTML/Vue/Svelte/CSS/Py/GDScript/Go/Rust/Java/MD/JSON/YAML; prefer 10-20, max 40) before parallel ranged read_file(StartLine, EndLine). Flat paths-only schema. Absolute cwd if no roots/list (Desktop 2.0 Hub). maxChars default 8500; 8800 UTF-8 bytes total.",
      inputSchema: {
        properties: {
          cwd: { type: "string" },
          maxChars: { maximum: 8800, minimum: 1000, type: "integer" },
          paths: {
            items: { type: "string" },
            maxItems: 40,
            minItems: 1,
            type: "array"
          }
        },
        required: ["paths"],
        type: "object"
      },
      name: "quick_outline"
    }));
  }
  if (shouldInclude("run_checks")) {
    defs.push(applySchemaCompat({
      description: `Batch >=2 independent non-interactive shell commands concurrently (for 1 lightweight command, prefer run_command). outputMode 'compact' (default) hides pass logs, keeps failures; 'full' keeps passing stdout. concurrency default 4. Per-cmd timeoutSec default 60; shared ${MCP_CALL_BUDGET_SEC}s budget (agy drops results at 180s; commands that cannot start are marked not run). Absolute cwd if no roots/list (Desktop 2.0 Hub); command.cwd overrides; name is label. maxChars default 8000; 8800 UTF-8 bytes total.`,
      inputSchema: {
        properties: {
          commands: {
            items: {
              properties: {
                command: { type: "string" },
                cwd: { type: "string" },
                name: { type: "string" },
                timeoutSec: {
                  maximum: MCP_CALL_BUDGET_SEC,
                  minimum: 1,
                  type: "integer"
                }
              },
              required: ["command"],
              type: "object"
            },
            maxItems: 12,
            minItems: 1,
            type: "array"
          },
          concurrency: { maximum: 8, minimum: 1, type: "integer" },
          cwd: { type: "string" },
          maxChars: { maximum: 8800, minimum: 500, type: "integer" },
          outputMode: { enum: ["compact", "full"], type: "string" },
          timeoutSec: {
            maximum: MCP_CALL_BUDGET_SEC,
            minimum: 1,
            type: "integer"
          }
        },
        required: ["commands"],
        type: "object"
      },
      name: "run_checks"
    }));
  }
  return defs;
}
function createAgyFastServer(options = {}) {
  const env = options.env ?? process.env;
  const getProcessCwd = options.processCwd ?? (() => process.cwd());
  const scriptPluginRoot = options.pluginRoot ?? DEFAULT_PLUGIN_ROOT;
  const savedEditsFormat = options.configEditsFormat ?? readSavedEditsFormatSync(env);
  const selectedTools = options.tools !== undefined ? normalizeProvidedTools(options.tools) : undefined;
  const shouldRegister = (name) => !selectedTools || selectedTools.has(name);
  const schemaCompat = options.schemaCompat ?? parseSchemaCompatMode(getFastEnv(env, "SCHEMA_COMPAT")) ?? "standard";
  const applySchemaCompat = (def) => schemaCompat === "minimal" ? { ...def, inputSchema: sanitizeSchemaToMinimalSubset(def.inputSchema) } : def;
  let hostCompat = resolveHostCompat({
    configEditsFormat: savedEditsFormat,
    env
  });
  const rawEnvAllowedRoots = getFastEnv(env, "ALLOWED_ROOTS")?.trim();
  const explicitAllowedRoots = options.allowedRoots ? options.allowedRoots.map((r) => path10.resolve(r)) : rawEnvAllowedRoots ? parseAllowedRootsList(rawEnvAllowedRoots) : [];
  const boundaryMode = options.workspaceBoundary ?? parseWorkspaceBoundaryMode(getFastEnv(env, "WORKSPACE_BOUNDARY")) ?? (explicitAllowedRoots.length > 0 ? "auto" : "off");
  const rawEnvDisableVerify = getFastEnv(env, "DISABLE_VERIFY")?.trim();
  const disableVerify = options.disableVerify ?? (rawEnvDisableVerify ? parseBooleanFlagEnvStrict(rawEnvDisableVerify) === true : false);
  const trustedMcpRoots = [];
  let defaultCwd = explicitAllowedRoots[0];
  const collectToolTargetPaths = (toolName, args) => {
    const out = [];
    if (toolName === "batch_search") {
      for (const q of parseMaybeArrayForCwdCheck(args.queries, false) ?? []) {
        if (q && typeof q === "object" && !Array.isArray(q)) {
          const p = q.path;
          if (typeof p === "string" && p.trim())
            out.push({ label: "queries[].path", path: p });
        }
      }
    } else if (toolName === "apply_edits") {
      for (const e of parseMaybeArrayForCwdCheck(args.edits, false) ?? []) {
        if (e && typeof e === "object" && !Array.isArray(e)) {
          const rec = e;
          if (typeof rec.path === "string" && rec.path.trim()) {
            out.push({ label: "edits[].path", path: rec.path });
          }
          if (typeof rec.moveTo === "string" && rec.moveTo.trim()) {
            out.push({ label: "edits[].moveTo", path: rec.moveTo });
          }
        }
      }
      if (args.verify && typeof args.verify === "object" && !Array.isArray(args.verify)) {
        const vCwd = args.verify.cwd;
        if (typeof vCwd === "string" && vCwd.trim()) {
          out.push({ label: "verify.cwd", path: vCwd });
        }
      }
    } else if (toolName === "quick_outline") {
      for (const p of parseMaybeArrayForCwdCheck(args.paths, true) ?? []) {
        if (typeof p === "string" && p.trim())
          out.push({ label: "paths[]", path: p });
      }
    } else if (toolName === "read_slices") {
      for (const p of parseMaybeArrayForCwdCheck(args.outlines, true) ?? []) {
        if (typeof p === "string" && p.trim())
          out.push({ label: "outlines[]", path: p });
      }
      for (const s of parseMaybeArrayForCwdCheck(args.slices, false) ?? []) {
        if (s && typeof s === "object" && !Array.isArray(s)) {
          const p = s.path;
          if (typeof p === "string" && p.trim())
            out.push({ label: "slices[].path", path: p });
        }
      }
      for (const lr of parseMaybeArrayForCwdCheck(args.lineRanges, true) ?? []) {
        if (typeof lr === "string" && lr.trim()) {
          const p = extractLineRangePathPrefix(lr);
          if (p)
            out.push({ label: "lineRanges[]", path: p });
        }
      }
    } else if (toolName === "run_checks") {
      for (const c of parseMaybeArrayForCwdCheck(args.commands, false) ?? []) {
        if (c && typeof c === "object" && !Array.isArray(c)) {
          const cCwd = c.cwd;
          if (typeof cCwd === "string" && cCwd.trim()) {
            out.push({ label: "commands[].cwd", path: cCwd });
          }
        }
      }
    }
    return out;
  };
  const enforceWorkspaceBoundary = (toolName, resolvedArgs) => {
    if (boundaryMode === "off")
      return { ok: true };
    const activeRoots = [...explicitAllowedRoots, ...trustedMcpRoots];
    if (activeRoots.length === 0) {
      if (boundaryMode === "strict") {
        return {
          error: "Error: Workspace boundary is in 'strict' mode, but no trusted roots were provided via MCP roots/list or --allowed-roots / BATCH_FAST_ALLOWED_ROOTS.",
          ok: false
        };
      }
      return { ok: true };
    }
    const baseCwd = typeof resolvedArgs.cwd === "string" && resolvedArgs.cwd.trim() ? resolvedArgs.cwd.trim() : getProcessCwd();
    try {
      assertPathWithinRoots(baseCwd, activeRoots, "cwd", getProcessCwd());
      for (const item of collectToolTargetPaths(toolName, resolvedArgs)) {
        assertPathWithinRoots(item.path, activeRoots, item.label, baseCwd);
      }
      return { ok: true };
    } catch (err) {
      return {
        error: `Error: ${err instanceof Error ? err.message : String(err)}`,
        ok: false
      };
    }
  };
  const resolveToolArgs = (toolName, args) => {
    if (args.cwd !== undefined && args.cwd !== null && typeof args.cwd !== "string") {
      return {
        error: `Error: 'cwd' must be a string path (received ${Array.isArray(args.cwd) ? "array" : typeof args.cwd}).`,
        ok: false
      };
    }
    const rawCwd = typeof args.cwd === "string" ? args.cwd.trim() : "";
    const isHomePath = rawCwd === "~" || rawCwd.startsWith("~/") || rawCwd.startsWith("~\\");
    if (!rawCwd) {
      if (defaultCwd) {
        return {
          ok: true,
          value: { ...args, cwd: defaultCwd }
        };
      }
      const pluginFallbackDir = detectPluginInstallCwd(env, getProcessCwd(), scriptPluginRoot);
      if (pluginFallbackDir) {
        const inferred = inferCwdFromExplicitAbsoluteTargets(toolName, args);
        if (inferred) {
          return {
            ok: true,
            value: { ...args, cwd: inferred }
          };
        }
        return {
          error: `Error: 'cwd' is required because this host did not report a workspace root via MCP roots/list and the MCP server started inside the plugin directory (${pluginFallbackDir}). Pass the active workspace root explicitly in 'cwd'.`,
          ok: false
        };
      }
      const nonWorkspace = detectNonWorkspaceCwd(env, getProcessCwd());
      if (nonWorkspace) {
        const inferred = inferCwdFromExplicitAbsoluteTargets(toolName, args);
        if (inferred) {
          return {
            ok: true,
            value: { ...args, cwd: inferred }
          };
        }
        return {
          error: `Error: 'cwd' is required because this host did not report a workspace root via MCP roots/list and the MCP server started in ${nonWorkspace.place} (${nonWorkspace.dir}), which is not a workspace. Pass the active workspace root explicitly in 'cwd'.`,
          ok: false
        };
      }
      return {
        ok: true,
        value: { ...args, cwd: undefined }
      };
    }
    if (!path10.isAbsolute(rawCwd) && !isHomePath) {
      if (defaultCwd) {
        return {
          ok: true,
          value: {
            ...args,
            cwd: path10.resolve(defaultCwd, rawCwd)
          }
        };
      }
      const pluginFallbackDir = detectPluginInstallCwd(env, getProcessCwd(), scriptPluginRoot);
      if (pluginFallbackDir) {
        return {
          error: `Error: 'cwd' must be an absolute workspace path because this host did not report a workspace root via MCP roots/list and the MCP server started inside the plugin directory (${pluginFallbackDir}). Received relative cwd: ${JSON.stringify(rawCwd)}.`,
          ok: false
        };
      }
      const nonWorkspace = detectNonWorkspaceCwd(env, getProcessCwd());
      if (nonWorkspace) {
        return {
          error: `Error: 'cwd' must be an absolute workspace path because this host did not report a workspace root via MCP roots/list and the MCP server started in ${nonWorkspace.place} (${nonWorkspace.dir}), which is not a workspace. Received relative cwd: ${JSON.stringify(rawCwd)}.`,
          ok: false
        };
      }
    }
    return { ok: true, value: { ...args, cwd: rawCwd } };
  };
  const server = new McpStdioServer({
    name: "agy-fast",
    onInitialize: ({ clientInfo }) => {
      hostCompat = resolveHostCompat({
        clientInfo,
        configEditsFormat: savedEditsFormat,
        env
      });
    },
    onWorkspaceRoots: (paths) => {
      trustedMcpRoots.length = 0;
      let updatedDefault = false;
      for (const candidate of paths) {
        try {
          if (fs12.statSync(candidate).isDirectory()) {
            trustedMcpRoots.push(candidate);
            if (!updatedDefault) {
              defaultCwd = candidate;
              updatedDefault = true;
            }
          }
        } catch {}
      }
    },
    shouldRequestRoots: (_toolName, args) => {
      const rawCwd = args.cwd;
      if (rawCwd !== undefined && rawCwd !== null && typeof rawCwd !== "string") {
        return false;
      }
      if (typeof rawCwd !== "string" || !rawCwd.trim())
        return true;
      const trimmed = rawCwd.trim();
      const isHome = trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\");
      return !path10.isAbsolute(trimmed) && !isHome;
    },
    version: SERVER_VERSION
  });
  const coreDefs = new Map(getCoreToolDefinitions({ schemaCompat }).map((def) => [def.name, def]));
  if (shouldRegister("batch_search")) {
    server.registerTool(coreDefs.get("batch_search"), async (args) => {
      const resolved = resolveToolArgs("batch_search", args);
      if (!resolved.ok)
        return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary("batch_search", resolved.value);
      if (!boundary.ok)
        return { isError: true, text: boundary.error };
      return runBatchSearch(resolved.value);
    });
  }
  if (shouldRegister("apply_edits")) {
    server.registerTool(() => applySchemaCompat(buildApplyEditsToolDefinition(hostCompat, disableVerify)), async (args) => {
      if (disableVerify && args.verify !== undefined) {
        return {
          isError: true,
          text: "Error: verify is disabled by server policy (--disable-verify)."
        };
      }
      const resolved = resolveToolArgs("apply_edits", args);
      if (!resolved.ok)
        return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary("apply_edits", resolved.value);
      if (!boundary.ok)
        return { isError: true, text: boundary.error };
      return runApplyEdits(resolved.value);
    });
  }
  if (shouldRegister("read_slices")) {
    server.registerTool(coreDefs.get("read_slices"), async (args) => {
      const resolved = resolveToolArgs("read_slices", args);
      if (!resolved.ok)
        return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary("read_slices", resolved.value);
      if (!boundary.ok)
        return { isError: true, text: boundary.error };
      return runReadSlices(resolved.value);
    });
  }
  if (shouldRegister("quick_outline")) {
    server.registerTool(coreDefs.get("quick_outline"), async (args) => {
      const resolved = resolveToolArgs("quick_outline", args);
      if (!resolved.ok)
        return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary("quick_outline", resolved.value);
      if (!boundary.ok)
        return { isError: true, text: boundary.error };
      return runQuickOutline(resolved.value);
    });
  }
  if (shouldRegister("run_checks")) {
    server.registerTool(coreDefs.get("run_checks"), async (args) => {
      const resolved = resolveToolArgs("run_checks", args);
      if (!resolved.ok)
        return { isError: true, text: resolved.error };
      const boundary = enforceWorkspaceBoundary("run_checks", resolved.value);
      if (!boundary.ok)
        return { isError: true, text: boundary.error };
      return runChecks(resolved.value);
    });
  }
  return server;
}

// src/mcp-server.ts
function main() {
  if (process.argv[2] === "--cli") {
    runAgyFastCli(process.argv.slice(3)).then((code) => {
      process.exitCode = code;
    }).catch((err) => {
      process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}
`);
      process.exitCode = 1;
    });
    return;
  }
  const cliParsed = parseMcpServerCliArgs(process.argv.slice(2), process.env);
  if (!cliParsed.ok) {
    process.stderr.write(`Error: ${cliParsed.error}
`);
    process.exitCode = 1;
    return;
  }
  if (cliParsed.help) {
    printMcpServerHelp();
    return;
  }
  const server = createAgyFastServer({
    allowedRoots: cliParsed.allowedRoots,
    disableVerify: cliParsed.disableVerify,
    schemaCompat: cliParsed.schemaCompat,
    tools: cliParsed.tools,
    workspaceBoundary: cliParsed.workspaceBoundary
  });
  let flushing = false;
  const exitImmediately = () => {
    process.exit(0);
  };
  const flushAndExit = () => {
    if (flushing)
      return;
    flushing = true;
    const failsafe = setTimeout(() => {
      process.exit(0);
    }, 150);
    failsafe.unref();
    try {
      process.stdout.end(() => {
        process.exit(0);
      });
    } catch {
      process.exit(0);
    }
  };
  process.stdout.on("error", (err) => {
    if (flushing || err.code === "EPIPE" || err.code === "EOF" || err.code === "ECONNRESET" || err.code === "ERR_STREAM_DESTROYED" || err.code === "ERR_STREAM_WRITE_AFTER_END") {
      exitImmediately();
    }
  });
  process.on("SIGINT", exitImmediately);
  process.on("SIGTERM", exitImmediately);
  if (process.platform === "win32") {
    process.on("SIGBREAK", exitImmediately);
  }
  server.listen(process.stdin, process.stdout, flushAndExit);
}
main();
export {
  ALL_MCP_TOOLS,
  createAgyFastServer,
  parseMcpServerCliArgs,
  parseSchemaCompatMode,
  parseServerCliArgs,
  parseToolFilter,
  printMcpServerHelp,
  sanitizeSchemaToMinimalSubset
};
