import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { truncateWithByteNotice } from "./utils/output-filter.js";
import {
  formatSessionStartCompatNotice,
  readSavedEditsFormat,
  resolveHostCompat,
} from "./utils/host-compat.js";
import { buildWorkspaceSnapshot } from "./utils/snapshot.js";
import { resolveSessionWorkspaceDir } from "./utils/session-workspace.js";
import {
  consumeSnapshotUpdateNotice,
  readInstalledVersion,
  readUpdateState,
  resolveUpdaterSettings,
  shouldTriggerBackgroundCheck,
  spawnBackgroundUpdateCheck,
  writeUpdateState,
} from "./utils/updater-core.js";

interface SessionStartPayload {
  cwd?: string;
  workspacePaths?: string[];
  workspace_paths?: string[];
  workspaceRoots?: string[];
  workspace_roots?: string[];
  transcriptPath?: string;
  transcript_path?: string;
  artifactDirectoryPath?: string;
  artifact_directory_path?: string;
  modelName?: string;
  model_name?: string;
  hookEventName?: string;
  hook_event_name?: string;
}

const MAX_STDIN_BYTES = 256 * 1024;
const MAX_SNAPSHOT_BYTES = 1500;

/**
 * Output envelope for the snapshot:
 * - `antigravity` (default): `{ injectSteps: [{ systemMessage }] }` for Antigravity `SessionStart`.
 * - `hook-context`: `{ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } }`,
 *   the shape shared by Claude Code and Codex CLI `SessionStart` command hooks.
 * - `text`: the bare snapshot, for in-process adapters (Pi extension, OpenCode plugin).
 */
type OutputFormat = "antigravity" | "hook-context" | "text";

function resolveOutputFormat(argv: readonly string[]): OutputFormat {
  let raw = "";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--format=")) {
      raw = arg.slice("--format=".length);
    } else if (arg === "--format" && typeof argv[i + 1] === "string") {
      raw = argv[++i]!;
    }
  }
  switch (raw.trim().toLowerCase()) {
    case "hook-context":
    case "claude":
    case "claude-code":
    case "codex":
      return "hook-context";
    case "text":
    case "plain":
    case "pi":
    case "opencode":
      return "text";
    default:
      return "antigravity";
  }
}

function emptyOutput(format: OutputFormat): string {
  return format === "text" ? "" : "{}\n";
}

function renderOutput(format: OutputFormat, messageText: string): string {
  if (format === "text") return `${messageText}\n`;
  if (format === "hook-context") {
    return `${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: messageText,
      },
    })}\n`;
  }
  return `${JSON.stringify({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: messageText,
        },
      },
    ],
  })}\n`;
}

async function readStdin(timeoutMs = 1500): Promise<string> {
  return new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const endsWithCloseBrace = (buf: Buffer): boolean => {
      for (let i = buf.length - 1; i >= 0; i--) {
        const b = buf[i]!;
        if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) continue;
        return b === 0x7d;
      }
      return false;
    };

    const hasCompleteJsonObject = (): boolean => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text.startsWith("{") || !text.endsWith("}")) return false;
      try {
        const parsed = JSON.parse(text) as unknown;
        return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
      } catch {
        return false;
      }
    };

    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      const remaining = MAX_STDIN_BYTES - totalBytes;
      if (remaining <= 0) {
        finish();
        return;
      }
      if (buf.length > remaining) {
        chunks.push(buf.subarray(0, remaining));
        totalBytes += remaining;
        finish();
      } else {
        chunks.push(buf);
        totalBytes += buf.length;
        // Return immediately once a complete JSON object arrives instead of waiting
        // the full readStdin timeout when a host keeps stdin open without EOF.
        if (endsWithCloseBrace(buf) && hasCompleteJsonObject()) {
          finish();
        }
      }
    };

    const onEnd = () => finish();
    const onError = () => finish();
    const ignoreLateError = () => {};

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.off("data", onData);
      process.stdin.off("end", onEnd);
      process.stdin.off("close", onEnd);
      process.stdin.off("error", onError);
      // Keep a no-op error listener so late pipe resets never crash fail-open exit
      process.stdin.on("error", ignoreLateError);
      // Release stdin handle so a parent that omits EOF never hangs the hook process
      process.stdin.pause();
      if (typeof (process.stdin as { unref?: () => void }).unref === "function") {
        (process.stdin as { unref: () => void }).unref();
      }
      resolve(Buffer.concat(chunks).toString("utf8"));
    };

    const timer = setTimeout(finish, timeoutMs);
    timer.unref();

    process.stdin.on("data", onData);
    process.stdin.on("end", onEnd);
    process.stdin.on("close", onEnd);
    process.stdin.on("error", onError);
  });
}

function writeAndExit(payload: string): void {
  // Explicitly exit after stdout flushes so any abandoned libuv fs.readdir/fs.readFile
  // threadpool call after scanTimeoutMs cannot keep the SessionStart subprocess alive.
  let exited = false;
  const done = () => {
    if (exited) return;
    exited = true;
    process.exit(0);
  };
  const failsafe = setTimeout(done, 150);
  failsafe.unref();
  process.stdout.on("error", done);
  try {
    process.stdout.write(payload, done);
  } catch {
    done();
  }
}

async function main(): Promise<void> {
  const format = resolveOutputFormat(process.argv.slice(2));
  const empty = emptyOutput(format);
  // The self-updater and the edits-format notice only apply to Antigravity plugin installs;
  // other hosts update through their own package manager (plugin marketplace, npm, pi install).
  const isAntigravity = format === "antigravity";
  try {
    // BATCH_FAST_SNAPSHOT=off|0|false turns the snapshot off on every host
    const snapshotSwitch = process.env.BATCH_FAST_SNAPSHOT?.trim().toLowerCase();
    if (
      snapshotSwitch === "off" ||
      snapshotSwitch === "0" ||
      snapshotSwitch === "false" ||
      snapshotSwitch === "no"
    ) {
      writeAndExit(empty);
      return;
    }
    const raw = (await readStdin()).trim();
    if (!raw) {
      writeAndExit(empty);
      return;
    }

    let payload: SessionStartPayload;
    try {
      payload = JSON.parse(raw) as SessionStartPayload;
    } catch {
      writeAndExit(empty);
      return;
    }

    const pluginDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
    );
    const workspaceDir = await resolveSessionWorkspaceDir(
      payload,
      pluginDir,
      process.env,
    );

    if (!workspaceDir) {
      writeAndExit(empty);
      return;
    }

    const snapshot = await buildWorkspaceSnapshot(workspaceDir, {
      maxChars: MAX_SNAPSHOT_BYTES,
      maxBytes: MAX_SNAPSHOT_BYTES,
      gitTimeoutMs: 800,
    });

    if (!snapshot) {
      writeAndExit(empty);
      return;
    }

    let updateNotice: string | null = null;
    try {
      const settings = isAntigravity ? await resolveUpdaterSettings() : null;
      if (settings && settings.mode !== "off") {
        const [currentVersion, state] = await Promise.all([
          readInstalledVersion(pluginDir),
          readUpdateState(process.env, pluginDir),
        ]);
        updateNotice = await consumeSnapshotUpdateNotice(
          pluginDir,
          currentVersion,
          process.env,
        );
        if (shouldTriggerBackgroundCheck(state, Date.now(), settings.checkIntervalMs)) {
          const updaterPath = path.join(pluginDir, "dist", "updater.mjs");
          const hasUpdater = await fs
            .access(updaterPath)
            .then(() => true)
            .catch(() => false);
          if (hasUpdater) {
            await writeUpdateState(
              {
                lastCheckAttemptAt: new Date().toISOString(),
              },
              process.env,
              pluginDir,
            ).catch(() => {});
            spawnBackgroundUpdateCheck(pluginDir);
          }
        }
      }
    } catch {
      // Never block or break SessionStart on updater errors
    }

    let compatNotice: string | null = null;
    if (isAntigravity) {
      try {
        const configEditsFormat = await readSavedEditsFormat(process.env);
        const hostCompat = resolveHostCompat({
          transcriptPath:
            typeof payload.transcriptPath === "string"
              ? payload.transcriptPath
              : typeof payload.transcript_path === "string"
                ? payload.transcript_path
                : undefined,
          artifactDirectoryPath:
            typeof payload.artifactDirectoryPath === "string"
              ? payload.artifactDirectoryPath
              : typeof payload.artifact_directory_path === "string"
                ? payload.artifact_directory_path
                : undefined,
          modelName:
            typeof payload.modelName === "string"
              ? payload.modelName
              : typeof payload.model_name === "string"
                ? payload.model_name
                : undefined,
          env: process.env,
          configEditsFormat,
        });
        compatNotice = formatSessionStartCompatNotice(hostCompat);
      } catch {
        // Never block SessionStart on host-compat inspection
      }
    }

    const trailingNotices = [compatNotice, updateNotice].filter(
      (n): n is string => Boolean(n),
    );
    let messageText = snapshot;
    if (trailingNotices.length > 0) {
      const suffix = trailingNotices.join("\n");
      const combined = `${snapshot}\n${suffix}`;
      if (Buffer.byteLength(combined, "utf8") <= MAX_SNAPSHOT_BYTES) {
        messageText = combined;
      } else {
        const noticeBytes = Buffer.byteLength(suffix, "utf8") + 1;
        const snapshotBudget = MAX_SNAPSHOT_BYTES - noticeBytes;
        messageText =
          snapshotBudget >= 64
            ? `${truncateWithByteNotice(snapshot, snapshotBudget)}\n${suffix}`
            : truncateWithByteNotice(combined, MAX_SNAPSHOT_BYTES);
      }
    }

    writeAndExit(renderOutput(format, messageText));
  } catch {
    // Always fail open so session startup is never blocked
    writeAndExit(empty);
  }
}

void main();
