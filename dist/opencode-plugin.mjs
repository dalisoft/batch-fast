// agy-fast OpenCode V2 Plugin (bundled zero-dependency ESM)
// src/utils/snapshot.ts
import { promises as fs2 } from "node:fs";
import os from "node:os";
import path2 from "node:path";
import { performance } from "node:perf_hooks";

// src/utils/exec-utils.ts
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// src/utils/bun-runtime.ts
var isBunRuntime = typeof Bun === "object" && Bun !== null;
function bunSpawn(cmd, opts) {
  return Bun.spawn(cmd, opts);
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
function resolveBinaryFromPathSync(binName, env = process.env) {
  const rawPath = getEnvPath(env);
  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? (env.PATHEXT || process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean) : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const cand = path.join(dir, binName.endsWith(ext) ? binName : `${binName}${ext}`);
      try {
        const st = fs.statSync(cand);
        if (st.isFile())
          return cand;
      } catch {}
    }
  }
  return null;
}

// src/utils/fs-utils.ts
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

// src/utils/output-filter.ts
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

// src/utils/snapshot.ts
var DEFAULT_SCAN_TIMEOUT_MS = 250;
var HARDENED_GIT_BASE_ARGS = [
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
  "--no-pager"
];
async function findGitEntry(workspaceDir) {
  let cur = path2.resolve(workspaceDir);
  while (true) {
    const candidate = path2.join(cur, ".git");
    try {
      await fs2.lstat(candidate);
      return candidate;
    } catch {}
    const parent = path2.dirname(cur);
    if (parent === cur)
      return null;
    cur = parent;
  }
}
async function readBranchFromGitEntry(gitEntry) {
  if (!gitEntry)
    return null;
  try {
    const st = await fs2.stat(gitEntry);
    let gitDir = gitEntry;
    if (st.isFile()) {
      const ptr = await fs2.readFile(gitEntry, "utf8");
      const m = /^gitdir:\s*(.+)$/im.exec(ptr.trim());
      if (!m?.[1])
        return null;
      gitDir = path2.resolve(path2.dirname(gitEntry), m[1].trim());
    }
    const headRaw = (await fs2.readFile(path2.join(gitDir, "HEAD"), "utf8")).trim();
    const refMatch = /^ref:\s*refs\/heads\/(.+)$/.exec(headRaw);
    return refMatch?.[1]?.trim() || "HEAD";
  } catch {
    return null;
  }
}
function parsePorcelainBranchHeader(headerLine) {
  const body = headerLine.slice(3).trim();
  const unbornMatch = /^(?:No commits yet|Initial commit) on (.+)$/.exec(body);
  if (unbornMatch?.[1]) {
    const branchOnly = unbornMatch[1].split("...")[0]?.trim() || "HEAD";
    return { branch: branchOnly, isUnborn: true };
  }
  if (/^HEAD\s*\(no branch\)$/i.test(body)) {
    return { branch: "HEAD", isUnborn: false };
  }
  const branchOnly = body.split("...")[0]?.trim() || "HEAD";
  return { branch: branchOnly, isUnborn: false };
}
async function resolveNestedRepoInfo(workspaceDir, gitEntry) {
  if (path2.dirname(gitEntry) === path2.resolve(workspaceDir)) {
    return { effectiveGitEntry: gitEntry, nestingDepth: 0 };
  }
  const realWorkspace = await fs2.realpath(workspaceDir).catch(() => path2.resolve(workspaceDir));
  const realEntry = await findGitEntry(realWorkspace);
  if (!realEntry) {
    return { effectiveGitEntry: gitEntry, nestingDepth: 0 };
  }
  const rel = path2.relative(path2.dirname(realEntry), realWorkspace);
  if (!rel || rel.startsWith("..") || path2.isAbsolute(rel)) {
    return { effectiveGitEntry: realEntry, nestingDepth: 0 };
  }
  return {
    effectiveGitEntry: realEntry,
    nestingDepth: rel.split(path2.sep).filter(Boolean).length
  };
}
function toWorkspaceRelativeStatusLine(line, nestingDepth) {
  if (nestingDepth <= 0 || line.length < 4)
    return line;
  let containsWorkspace = false;
  const strip = (p) => {
    const quoted = p.startsWith('"');
    const segs = (quoted ? p.slice(1) : p).split("/");
    const last = segs[segs.length - 1] ?? "";
    const isDirEntry = last === "" || last === '"';
    const nameCount = isDirEntry ? segs.length - 1 : segs.length;
    if (nameCount <= nestingDepth) {
      containsWorkspace = isDirEntry;
      return p;
    }
    return `${quoted ? '"' : ""}${segs.slice(nestingDepth).join("/")}`;
  };
  const code = line.slice(0, 2);
  const rawBody = line.slice(3);
  const isRenameOrCopy = code[0] === "R" || code[0] === "C";
  const rest = isRenameOrCopy ? rawBody.split(" -> ").map(strip).join(" -> ") : strip(rawBody);
  if (containsWorkspace && (code === "??" || code === "!!"))
    return null;
  return `${line.slice(0, 3)}${rest}`;
}
async function getGitSummary(workspaceDir, timeoutMs, gitExec = execBinaryAsync) {
  const hasExplicitGitEnv = Boolean(process.env.GIT_DIR || process.env.GIT_WORK_TREE);
  const gitEntry = hasExplicitGitEnv ? null : await findGitEntry(workspaceDir);
  if (!hasExplicitGitEnv && !gitEntry) {
    return null;
  }
  const { nestingDepth, effectiveGitEntry } = gitEntry ? await resolveNestedRepoInfo(workspaceDir, gitEntry) : { effectiveGitEntry: null, nestingDepth: 0 };
  const isNested = nestingDepth > 0;
  const gitEnv = withNonInteractiveGitEnv();
  const [statusRes, logRes, headTreeRes] = await Promise.all([
    gitExec("git", [
      ...HARDENED_GIT_BASE_ARGS,
      "status",
      "--porcelain=v1",
      "--branch",
      ...isNested ? ["--", "."] : []
    ], {
      cwd: workspaceDir,
      env: gitEnv,
      maxOutputBytes: 32768,
      timeoutMs
    }),
    gitExec("git", [...HARDENED_GIT_BASE_ARGS, "log", "-n", "3", "--format=%h %s"], {
      cwd: workspaceDir,
      env: gitEnv,
      maxOutputBytes: 8192,
      timeoutMs
    }),
    isNested ? gitExec("git", [
      ...HARDENED_GIT_BASE_ARGS,
      "rev-parse",
      "--verify",
      "--quiet",
      "HEAD:./"
    ], { cwd: workspaceDir, env: gitEnv, maxOutputBytes: 256, timeoutMs }) : null
  ]);
  const statusOk = !statusRes.error && !statusRes.timedOut && statusRes.exitCode === 0;
  const logOk = !logRes.error && !logRes.timedOut && logRes.exitCode === 0;
  const headConfirmedMissing = Boolean(headTreeRes && !headTreeRes.error && !headTreeRes.timedOut && headTreeRes.exitCode !== 0);
  const fallbackBranch = !statusOk && effectiveGitEntry ? await readBranchFromGitEntry(effectiveGitEntry) : null;
  if (!statusOk && !logOk && !(statusRes.timedOut && fallbackBranch)) {
    return null;
  }
  if (isNested && !statusOk && headConfirmedMissing) {
    return null;
  }
  let branch = "HEAD";
  let isUnborn = false;
  let statusLines = [];
  if (statusOk) {
    let rawLines = statusRes.stdout.split(/\r?\n/);
    if (statusRes.truncated && rawLines.length > 1) {
      rawLines.pop();
    }
    const headerIdx = rawLines.findIndex((l) => l.startsWith("## "));
    if (headerIdx !== -1) {
      const parsed = parsePorcelainBranchHeader(rawLines[headerIdx]);
      branch = parsed.branch;
      isUnborn = parsed.isUnborn;
      rawLines.splice(headerIdx, 1);
    } else {
      branch = await readBranchFromGitEntry(effectiveGitEntry) ?? "HEAD";
    }
    if (isNested) {
      const relLines = rawLines.map((l) => toWorkspaceRelativeStatusLine(l, nestingDepth));
      const workspaceReportedUntracked = relLines.some((l) => l === null);
      const hasTrackedChange = relLines.some((l) => l !== null && l.trim() !== "" && !/^(?:\?\?|!!) /.test(l));
      if ((headConfirmedMissing || workspaceReportedUntracked) && !hasTrackedChange)
        return null;
      rawLines = relLines.filter((l) => l !== null);
    }
    statusLines = rawLines.filter((l) => {
      const trimmed = l.trim();
      if (!trimmed)
        return false;
      if (trimmed.startsWith("?? ")) {
        const rawPath = trimmed.slice(3).replace(/^"/, "");
        const topSeg = rawPath.split("/")[0]?.replace(/\/$/, "");
        if (topSeg && DEFAULT_IGNORE_DIRS.has(topSeg))
          return false;
      }
      return true;
    });
  } else {
    branch = fallbackBranch ?? "HEAD";
  }
  const logLines = logOk ? logRes.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
  const branchNotes = [];
  if (isUnborn)
    branchNotes.push("unborn, no commits yet");
  if (isNested) {
    branchNotes.push(`repo root: ${Array.from({ length: nestingDepth }, () => "..").join("/")}`);
  }
  const parts = [
    `Git: branch \`${branch}\`${branchNotes.length > 0 ? ` (${branchNotes.join("; ")})` : ""}`
  ];
  if (!statusOk) {
    parts.push(statusRes.timedOut ? "Working tree: unknown (git status timed out)" : "Working tree: unknown (git status failed)");
  } else if (statusLines.length === 0) {
    parts.push("Working tree: clean");
  } else {
    const countLabel = statusRes.truncated ? `${statusLines.length}+` : `${statusLines.length}`;
    const prefix = `Modified (${countLabel}): `;
    const maxModifiedChars = 260;
    const maxItems = 8;
    const shown = [];
    let currentLen = prefix.length;
    for (let i = 0;i < Math.min(statusLines.length, maxItems); i++) {
      const raw = statusLines[i].trim();
      const item = raw.length > 100 ? `${sliceSafeChars(raw, 97)}...` : raw;
      const sepLen = shown.length > 0 ? 2 : 0;
      const remainingAfter = statusLines.length - (i + 1);
      const moreReserve = remainingAfter > 0 || statusRes.truncated ? ` (+${remainingAfter} more)`.length : 0;
      if (shown.length > 0 && currentLen + sepLen + item.length + moreReserve > maxModifiedChars) {
        break;
      }
      shown.push(item);
      currentLen += sepLen + item.length;
    }
    const more = shown.length < statusLines.length ? ` (+${statusLines.length - shown.length}${statusRes.truncated ? "+" : ""} more)` : statusRes.truncated ? " (+more)" : "";
    parts.push(`${prefix}${shown.join(", ")}${more}`);
  }
  if (logLines.length > 0) {
    parts.push(`Recent commits:
${logLines.map((l) => `  - ${sliceSafeChars(l, 72)}`).join(`
`)}`);
  }
  return parts.join(`
`);
}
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
function isSystemUserParentPath(p) {
  const lowerPosix = p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return lowerPosix === "/users" || lowerPosix === "/home" || /^[a-z]:\/users$/i.test(lowerPosix) || /^[a-z]:\/documents and settings$/i.test(lowerPosix);
}
function normalizePathForCompare(p) {
  const resolved = path2.resolve(p);
  const root = path2.parse(resolved).root;
  const trimmed = resolved.length > root.length ? resolved.replace(/[\\/]+$/, "") : resolved;
  return process.platform === "win32" || process.platform === "darwin" ? trimmed.toLowerCase() : trimmed;
}
async function boundedRealpath(p, deadlineMs) {
  if (deadlineMs === undefined) {
    return fs2.realpath(p).catch(() => p);
  }
  const res = await raceWithDeadline(fs2.realpath(p), deadlineMs);
  return res.ok ? res.value : p;
}
async function isHomeOrSystemRoot(workspaceDir, deadlineMs, env = process.env) {
  const resolved = path2.resolve(workspaceDir);
  if (path2.parse(resolved).root === resolved)
    return true;
  if (isSystemUserParentPath(resolved))
    return true;
  const isFullAbsPath = (p) => process.platform === "win32" ? /^(?:[A-Za-z]:[\\/]|\\\\[^\\])/.test(p) : path2.isAbsolute(p);
  const driveHome = process.platform === "win32" && typeof env.HOMEDRIVE === "string" && typeof env.HOMEPATH === "string" && env.HOMEDRIVE.trim() && env.HOMEPATH.trim() ? `${env.HOMEDRIVE.trim()}${env.HOMEPATH.trim()}` : "";
  const homeCandidates = new Set;
  for (const cand of [env.HOME, env.USERPROFILE, driveHome]) {
    if (typeof cand === "string" && cand.trim() && isFullAbsPath(cand.trim())) {
      homeCandidates.add(path2.resolve(cand.trim()));
    }
  }
  if (homeCandidates.size === 0 || env === process.env) {
    try {
      const osHome = os.homedir();
      if (osHome && isFullAbsPath(osHome)) {
        homeCandidates.add(path2.resolve(osHome));
      }
    } catch {}
  }
  const resolvedKey = normalizePathForCompare(resolved);
  for (const cand of homeCandidates) {
    if (normalizePathForCompare(cand) === resolvedKey)
      return true;
  }
  const candList = [...homeCandidates];
  const [realWorkspace, ...realCands] = await Promise.all([
    boundedRealpath(resolved, deadlineMs),
    ...candList.map((cand) => boundedRealpath(cand, deadlineMs))
  ]);
  if (path2.parse(realWorkspace).root === realWorkspace)
    return true;
  if (isSystemUserParentPath(realWorkspace))
    return true;
  const wsKeys = new Set([resolvedKey, normalizePathForCompare(realWorkspace)]);
  for (const realCand of realCands) {
    if (wsKeys.has(normalizePathForCompare(realCand)))
      return true;
  }
  return false;
}
function isAlwaysSkippedDirName(name) {
  const lower = name.toLowerCase();
  return SNAPSHOT_ALWAYS_SKIP_DIRS.has(lower) || lower.startsWith("onedrive - ") || lower.startsWith("$recycle");
}
function isSkippedMetadataFile(name) {
  const lower = name.toLowerCase();
  return SNAPSHOT_SKIP_FILES.has(lower) || lower.startsWith("ntuser.dat");
}
function shouldSkipSnapshotEntry(name, isDir, isSymlink, isHomeRoot) {
  const lower = name.toLowerCase();
  if (isSkippedMetadataFile(name)) {
    return true;
  }
  if (isDir || isSymlink) {
    if (isAlwaysSkippedDirName(name))
      return true;
    if (isHomeRoot && SNAPSHOT_HOME_ROOT_SKIP_DIRS.has(lower))
      return true;
  }
  if (isDir) {
    if (name.startsWith("."))
      return true;
    if (DEFAULT_IGNORE_DIRS_LOWER.has(lower))
      return true;
  }
  return false;
}
var TIMEOUT_SENTINEL = Symbol("snapshot-timeout");
async function raceWithDeadline(promise, deadlineMs) {
  const remaining = deadlineMs - performance.now();
  if (remaining <= 0) {
    promise.catch(() => {});
    return { ok: false, timedOut: true };
  }
  let timer;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT_SENTINEL), remaining);
  });
  try {
    const res = await Promise.race([promise, timeoutPromise]);
    if (res === TIMEOUT_SENTINEL) {
      promise.catch(() => {});
      return { ok: false, timedOut: true };
    }
    return { ok: true, value: res };
  } catch {
    return { ok: false, timedOut: false };
  } finally {
    if (timer !== undefined)
      clearTimeout(timer);
  }
}
function isIgnoredSnapshotSubdir(name) {
  const lower = name.toLowerCase();
  if (name.startsWith(".") || DEFAULT_IGNORE_DIRS_LOWER.has(lower))
    return true;
  if (isAlwaysSkippedDirName(name))
    return true;
  if (lower === "playwright-report" || lower === "test-results" || lower.startsWith("dist-") || lower.startsWith("build-")) {
    return true;
  }
  return false;
}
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
function shortEntryName(name, maxLen = 28) {
  return name.length > maxLen ? `${sliceSafeChars(name, maxLen - 3)}...` : name;
}
async function getTwoLevelTree(workspaceDir, topRes, isHomeRoot, deadlineMs) {
  if (!topRes.ok) {
    return topRes.timedOut ? `Layout (2 levels):
  ... (scan timed out)` : null;
  }
  const topEntries = topRes.value;
  const filteredTop = topEntries.filter((e) => !shouldSkipSnapshotEntry(e.name, e.isDirectory(), e.isSymbolicLink(), isHomeRoot)).sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory())
      return a.isDirectory() ? -1 : 1;
    const aCollapse = a.isDirectory() && SNAPSHOT_COLLAPSE_DIRS_LOWER.has(a.name.toLowerCase());
    const bCollapse = b.isDirectory() && SNAPSHOT_COLLAPSE_DIRS_LOWER.has(b.name.toLowerCase());
    if (aCollapse !== bCollapse)
      return aCollapse ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
  if (filteredTop.length === 0)
    return null;
  const lines = [];
  const maxTop = 20;
  const shownTop = filteredTop.slice(0, maxTop);
  if (isHomeRoot) {
    for (const entry of shownTop) {
      lines.push(entry.isDirectory() ? `  ${entry.name}/` : `  ${shortEntryName(entry.name)}`);
    }
    if (filteredTop.length > maxTop) {
      lines.push(`  ... (+${filteredTop.length - maxTop} more top-level entries)`);
    }
    return `Layout (1 level):
${lines.join(`
`)}`;
  }
  const subResults = new Array(shownTop.length);
  let nextIdx = 0;
  const workerCount = Math.min(4, shownTop.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= shownTop.length)
        break;
      const entry = shownTop[idx];
      if (!entry.isDirectory()) {
        subResults[idx] = {
          children: [],
          collapsedCount: null,
          isDir: false,
          more: 0,
          name: shortEntryName(entry.name),
          timedOut: false
        };
        continue;
      }
      if (performance.now() >= deadlineMs) {
        subResults[idx] = {
          children: [],
          collapsedCount: null,
          isDir: true,
          more: 0,
          name: `${entry.name}/`,
          timedOut: true
        };
        continue;
      }
      const subRes = await raceWithDeadline(fs2.readdir(path2.join(workspaceDir, entry.name), {
        withFileTypes: true
      }), deadlineMs);
      if (!subRes.ok) {
        subResults[idx] = {
          children: [],
          collapsedCount: null,
          isDir: true,
          more: 0,
          name: `${entry.name}/`,
          timedOut: subRes.timedOut
        };
        continue;
      }
      const valid = subRes.value.filter((s) => !isSkippedMetadataFile(s.name) && !(s.isDirectory() && isIgnoredSnapshotSubdir(s.name)) && !(s.isSymbolicLink() && isAlwaysSkippedDirName(s.name))).sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory())
          return a.isDirectory() ? -1 : 1;
        if (a.isDirectory() && b.isDirectory()) {
          const aPrio = SNAPSHOT_PRIORITY_SUBDIRS.has(a.name);
          const bPrio = SNAPSHOT_PRIORITY_SUBDIRS.has(b.name);
          if (aPrio !== bPrio)
            return aPrio ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });
      if (SNAPSHOT_COLLAPSE_DIRS_LOWER.has(entry.name.toLowerCase())) {
        subResults[idx] = {
          children: [],
          collapsedCount: valid.length,
          isDir: true,
          more: 0,
          name: `${entry.name}/`,
          timedOut: false
        };
        continue;
      }
      const maxSub = 6;
      const children = valid.slice(0, maxSub).map((s) => {
        const base = shortEntryName(s.name);
        return s.isDirectory() ? `${base}/` : base;
      });
      subResults[idx] = {
        children,
        collapsedCount: null,
        isDir: true,
        more: Math.max(0, valid.length - maxSub),
        name: `${entry.name}/`,
        timedOut: false
      };
    }
  }));
  let timedOutDirs = 0;
  for (const item of subResults) {
    if (item.timedOut)
      timedOutDirs++;
    if (!item.isDir) {
      lines.push(`  ${item.name}`);
    } else if (item.collapsedCount !== null) {
      lines.push(`  ${item.name} (${item.collapsedCount} entries)`);
    } else if (item.children.length === 0) {
      lines.push(`  ${item.name}`);
    } else {
      const more = item.more > 0 ? `, +${item.more}` : "";
      lines.push(`  ${item.name} (${item.children.join(", ")}${more})`);
    }
  }
  if (filteredTop.length > maxTop) {
    lines.push(`  ... (+${filteredTop.length - maxTop} more top-level entries)`);
  }
  if (timedOutDirs > 0) {
    lines.push(`  ... (${timedOutDirs} dir${timedOutDirs === 1 ? "" : "s"} skipped; scan timed out)`);
  }
  return `Layout (2 levels):
${lines.join(`
`)}`;
}
async function detectManifestsInDir(dirPath, prefix, knownFiles) {
  const hints = [];
  const hasFile = (name) => !knownFiles || knownFiles.has(name);
  await Promise.all([
    (async () => {
      if (!hasFile("package.json"))
        return;
      try {
        const raw = await fs2.readFile(path2.join(dirPath, "package.json"), "utf8");
        const pkg = JSON.parse(raw);
        const pkgName = typeof pkg.name === "string" ? pkg.name.trim() : "";
        const scriptNames = pkg.scripts && typeof pkg.scripts === "object" && !Array.isArray(pkg.scripts) ? Object.keys(pkg.scripts).slice(0, 12) : [];
        const label = pkgName ? `${prefix}package.json (${pkgName})` : `${prefix}package.json`;
        hints.push(scriptNames.length > 0 ? `${label} scripts: ${scriptNames.join(", ")}` : label);
      } catch {}
    })(),
    (async () => {
      if (prefix)
        return;
      for (const name of ["Makefile", "makefile"]) {
        if (!hasFile(name))
          continue;
        try {
          const raw = await fs2.readFile(path2.join(dirPath, name), "utf8");
          const targets = [];
          for (const line of raw.split(/\r?\n/)) {
            const m = /^([A-Za-z0-9_.-]+)\s*:(?!=)/.exec(line);
            if (m && m[1] && !m[1].startsWith(".")) {
              if (!targets.includes(m[1]))
                targets.push(m[1]);
              if (targets.length >= 10)
                break;
            }
          }
          hints.push(targets.length > 0 ? `${name} targets: ${targets.join(", ")}` : name);
          break;
        } catch {}
      }
    })(),
    (async () => {
      if (!hasFile("pom.xml"))
        return;
      try {
        const raw = await fs2.readFile(path2.join(dirPath, "pom.xml"), "utf8");
        const stripped = raw.replace(/<parent>[\s\S]*?<\/parent>/i, "");
        const m = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/i.exec(stripped);
        hints.push(m?.[1] ? `${prefix}pom.xml (${m[1]}, maven)` : `${prefix}pom.xml (maven)`);
      } catch {}
    })(),
    (async () => {
      for (const name of ["build.gradle.kts", "build.gradle"]) {
        if (!hasFile(name))
          continue;
        try {
          await fs2.access(path2.join(dirPath, name));
          hints.push(`${prefix}${name} (gradle)`);
          break;
        } catch {}
      }
    })(),
    (async () => {
      if (!hasFile("pyproject.toml"))
        return;
      try {
        const raw = await fs2.readFile(path2.join(dirPath, "pyproject.toml"), "utf8");
        const tools = [];
        if (/\[tool\.pytest/.test(raw))
          tools.push("pytest");
        if (/\[tool\.ruff/.test(raw))
          tools.push("ruff");
        if (/\[tool\.mypy/.test(raw))
          tools.push("mypy");
        if (/\[tool\.poetry/.test(raw))
          tools.push("poetry");
        if (/\[tool\.uv/.test(raw))
          tools.push("uv");
        hints.push(tools.length > 0 ? `${prefix}pyproject.toml (${tools.join(", ")})` : `${prefix}pyproject.toml`);
      } catch {}
    })(),
    (async () => {
      if (!hasFile("Cargo.toml"))
        return;
      try {
        const raw = await fs2.readFile(path2.join(dirPath, "Cargo.toml"), "utf8");
        const isWorkspace = /\[workspace\]/.test(raw);
        hints.push(isWorkspace ? `${prefix}Cargo.toml (workspace)` : `${prefix}Cargo.toml`);
      } catch {}
    })(),
    (async () => {
      if (!hasFile("go.mod"))
        return;
      try {
        const raw = await fs2.readFile(path2.join(dirPath, "go.mod"), "utf8");
        const m = /^module\s+(\S+)/m.exec(raw);
        hints.push(m?.[1] ? `${prefix}go.mod (${m[1]})` : `${prefix}go.mod`);
      } catch {}
    })()
  ]);
  return hints;
}
async function getProjectManifestSummary(workspaceDir, topRes, isHomeRoot, deadlineMs) {
  const rootKnownFiles = topRes.ok ? new Set(topRes.value.filter((e) => !e.isDirectory()).map((e) => e.name)) : undefined;
  const rootRes = await raceWithDeadline(detectManifestsInDir(workspaceDir, "", rootKnownFiles), deadlineMs);
  const rootHints = rootRes.ok ? [...rootRes.value].sort() : [];
  const subHints = [];
  if (!isHomeRoot && performance.now() < deadlineMs && topRes.ok) {
    const subdirs = topRes.value.filter((e) => e.isDirectory() && !shouldSkipSnapshotEntry(e.name, true, false, isHomeRoot) && !MANIFEST_SKIP_SUBDIRS_LOWER.has(e.name.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8);
    let nextIdx = 0;
    const workerCount = Math.min(4, subdirs.length);
    await Promise.all(Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= subdirs.length || performance.now() >= deadlineMs)
          break;
        const d = subdirs[idx];
        const res = await raceWithDeadline(detectManifestsInDir(path2.join(workspaceDir, d.name), `${d.name}/`), deadlineMs);
        if (res.ok) {
          subHints.push(...res.value);
        }
      }
    }));
  }
  subHints.sort();
  const allHints = [...rootHints, ...subHints];
  if (allHints.length === 0)
    return null;
  return `Project:
${allHints.slice(0, 6).map((h) => `  - ${h}`).join(`
`)}`;
}
function fitSectionToChars(section, budget, marker) {
  if (!Number.isFinite(budget) || budget <= 0)
    return "";
  const limit = Math.trunc(budget);
  if (limit <= 0)
    return "";
  if (section.length <= limit)
    return section;
  if (limit <= marker.length + 1) {
    return sliceSafeChars(section, limit);
  }
  const cutoff = limit - marker.length - 1;
  let trimmed = sliceSafeChars(section, cutoff);
  const lastNl = trimmed.lastIndexOf(`
`);
  if (lastNl > 0) {
    trimmed = trimmed.slice(0, lastNl);
  }
  return `${trimmed}
${marker}`;
}
function fitSectionToBytes(section, budgetBytes, marker) {
  if (!Number.isFinite(budgetBytes) || budgetBytes <= 0)
    return "";
  const limit = Math.trunc(budgetBytes);
  if (limit <= 0)
    return "";
  if (Buffer.byteLength(section, "utf8") <= limit)
    return section;
  const markerBytes = Buffer.byteLength(marker, "utf8");
  if (limit <= markerBytes + 1) {
    return sliceUtf8Bytes(section, limit);
  }
  const cutoffBytes = limit - markerBytes - 1;
  let trimmed = sliceUtf8Bytes(section, cutoffBytes);
  const lastNl = trimmed.lastIndexOf(`
`);
  if (lastNl > 0) {
    trimmed = trimmed.slice(0, lastNl);
  }
  const result = `${trimmed}
${marker}`;
  return Buffer.byteLength(result, "utf8") <= limit ? result : sliceUtf8Bytes(result, limit);
}
async function buildWorkspaceSnapshot(workspaceDir, options = {}) {
  const maxChars = typeof options.maxChars === "number" && Number.isFinite(options.maxChars) ? Math.max(0, Math.trunc(options.maxChars)) : 1500;
  const maxBytes = typeof options.maxBytes === "number" && Number.isFinite(options.maxBytes) ? Math.max(0, Math.trunc(options.maxBytes)) : maxChars;
  const gitTimeoutMs = options.gitTimeoutMs ?? 800;
  const scanTimeoutMs = typeof options.scanTimeoutMs === "number" && Number.isFinite(options.scanTimeoutMs) ? Math.max(1, Math.trunc(options.scanTimeoutMs)) : DEFAULT_SCAN_TIMEOUT_MS;
  const scanDeadline = performance.now() + scanTimeoutMs;
  const statRes = await raceWithDeadline(fs2.stat(workspaceDir), scanDeadline);
  if (!statRes.ok || !statRes.value.isDirectory())
    return null;
  const gitPromise = getGitSummary(workspaceDir, gitTimeoutMs, options.gitExec);
  const [isHomeRoot, topRes] = await Promise.all([
    isHomeOrSystemRoot(workspaceDir, scanDeadline),
    raceWithDeadline(fs2.readdir(workspaceDir, { withFileTypes: true }), scanDeadline)
  ]);
  const [gitSummary, treeSummary, projectSummary] = await Promise.all([
    gitPromise,
    getTwoLevelTree(workspaceDir, topRes, isHomeRoot, scanDeadline),
    getProjectManifestSummary(workspaceDir, topRes, isHomeRoot, scanDeadline)
  ]);
  const header = `[agy-fast startup snapshot] Workspace: ${workspaceDir}`;
  const sections = [header, gitSummary, projectSummary, treeSummary].filter((s) => Boolean(s));
  if (sections.length <= 1)
    return null;
  const full = sections.join(`
`);
  if (full.length <= maxChars && Buffer.byteLength(full, "utf8") <= maxBytes) {
    return full;
  }
  const suffix = "... [snapshot capped]";
  const headerBytes = Buffer.byteLength(header, "utf8");
  const suffixBytes = Buffer.byteLength(suffix, "utf8");
  if (maxChars <= header.length + suffix.length + 4 || maxBytes <= headerBytes + suffixBytes + 4) {
    const charCapped = fitSectionToChars(full, maxChars, suffix);
    return Buffer.byteLength(charCapped, "utf8") <= maxBytes ? charCapped : truncateWithByteNotice(charCapped, maxBytes);
  }
  const remainingAfterHeader = maxBytes - headerBytes;
  const nonEmptyCount = (gitSummary ? 1 : 0) + (projectSummary ? 1 : 0) + (treeSummary ? 1 : 0);
  const availableForBodies = remainingAfterHeader - nonEmptyCount;
  let projectPart = "";
  let gitPart = "";
  let treePart = "";
  let budgetLeft = availableForBodies;
  if (projectSummary) {
    const otherPresent = Boolean(gitSummary || treeSummary);
    const projectBytes = Buffer.byteLength(projectSummary, "utf8");
    const projectCap = otherPresent ? Math.min(projectBytes, Math.max(80, Math.floor(availableForBodies * 0.25))) : budgetLeft;
    projectPart = fitSectionToBytes(projectSummary, Math.min(budgetLeft, projectCap), "  ... [project capped]");
    budgetLeft -= Buffer.byteLength(projectPart, "utf8");
  }
  if (gitSummary && budgetLeft > 0) {
    const gitBytes = Buffer.byteLength(gitSummary, "utf8");
    const gitCap = treeSummary ? Math.min(gitBytes, Math.max(100, Math.floor(budgetLeft * 0.48))) : budgetLeft;
    gitPart = fitSectionToBytes(gitSummary, Math.min(budgetLeft, gitCap), "  ... [git capped]");
    budgetLeft -= Buffer.byteLength(gitPart, "utf8");
  }
  if (treeSummary && budgetLeft > 0) {
    treePart = fitSectionToBytes(treeSummary, budgetLeft, suffix);
    budgetLeft -= Buffer.byteLength(treePart, "utf8");
  }
  let assembled = [header, gitPart, projectPart, treePart].filter(Boolean).join(`
`);
  if (assembled.length > maxChars) {
    assembled = fitSectionToChars(assembled, maxChars, suffix);
  }
  if (Buffer.byteLength(assembled, "utf8") > maxBytes) {
    assembled = fitSectionToBytes(assembled, maxBytes, suffix);
  }
  return assembled;
}

// src/adapters/opencode-plugin.ts
var MAX_SNAPSHOT_BYTES = 1500;
var OPENCODE_ROUTING_RULES = [
  "## batch-fast Routing (OpenCode)",
  "Batch >=2 independent operations into one `batch-fast` MCP call (output capped at <=8.8 KB UTF-8):",
  "- `quick_outline`: map symbol/section line ranges in unknown large files (>800 lines, or >=3 >300-line files; max 40) before targeted `read`.",
  "- `read_slices`: read multiple <=120-line ranges (`lineRanges: ['path:s-e']`, <=150 lines total); use native `read` for single files or >150-line ranges.",
  "- `batch_search`: pack >=2 text/regex/glob/fuzzy/read-only git queries into 1 call (`pattern` required; glob uses `*`/`{a,b}`, no `|`).",
  "- `apply_edits`: apply >=2 hunks/files atomically (`create` XOR `hunks`; omit bounds on unique blocks; `bestEffort: true` for >=3 files) + optional inline `verify`.",
  '- `run_checks`: run >=2 independent non-interactive shell commands concurrently (`outputMode: "compact"` default; single short commands stay on `bash`).'
].join(`
`);
var AgyFastPlugin = async (ctx = {}) => {
  const snapshotCache = new Map;
  const defaultDir = typeof ctx?.directory === "string" && ctx.directory.trim() || typeof ctx?.worktree === "string" && ctx.worktree.trim() || process.cwd();
  return {
    "experimental.chat.system.transform": async (_input, output) => {
      if (!output || !Array.isArray(output.system))
        return;
      let snapshot = snapshotCache.get(defaultDir);
      if (snapshot === undefined) {
        snapshot = await buildWorkspaceSnapshot(defaultDir, {
          gitTimeoutMs: 800,
          maxBytes: MAX_SNAPSHOT_BYTES,
          maxChars: MAX_SNAPSHOT_BYTES
        }).catch(() => null) ?? "";
        snapshotCache.set(defaultDir, snapshot);
      }
      const block = snapshot ? `${OPENCODE_ROUTING_RULES}

${snapshot}` : OPENCODE_ROUTING_RULES;
      output.system.push(block);
    }
  };
};
var opencode_plugin_default = AgyFastPlugin;
export {
  AgyFastPlugin,
  opencode_plugin_default as default
};
