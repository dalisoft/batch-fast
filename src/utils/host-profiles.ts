import type { McpClientInfoSignal } from "./host-compat.js";

/**
 * Third-party MCP hosts `batch-fast` ships first-class support for, next to Google Antigravity.
 * `generic` covers any other standard MCP client.
 */
export type HostKind =
  | "antigravity"
  | "claude-code"
  | "claude-desktop"
  | "claude-chat"
  | "codex"
  | "opencode"
  | "pi"
  | "generic";

export const PORTED_HOSTS = [
  "claude-code",
  "claude-desktop",
  "codex",
  "opencode",
  "pi",
] as const satisfies readonly HostKind[];

export type PortedHost = (typeof PORTED_HOSTS)[number];

export type HostToolName =
  | "batch_search"
  | "apply_edits"
  | "read_slices"
  | "quick_outline"
  | "run_checks";

export interface HostNativeTools {
  read: string;
  search: string;
  edit: string;
  shell: string;
}

export interface HostProfile {
  id: HostKind;
  label: string;
  /**
   * Native tools (as the model sees them) that single, small operations should stay on,
   * or `null` when the host has no file tools of its own (then batch-fast serves single
   * operations too).
   */
  native: HostNativeTools | null;
  /** Line count above which an unknown file should be outlined before it is read. */
  outlineAboveLines: number;
  /**
   * The host answers MCP `roots/list` or starts the server in the workspace, so a relative
   * or omitted tool `cwd` resolves correctly. When false the model must pass an absolute `cwd`.
   */
  resolvesWorkspace: boolean;
  /** The host shows the MCP `initialize` result `instructions` to the model. */
  readsInstructions: boolean;
}

// Grep/Glob are not registered on every platform; Claude then searches through Bash
const CLAUDE_NATIVE: HostNativeTools = {
  read: "`Read`",
  search: "`Grep` or one `Bash` search",
  edit: "`Edit`",
  shell: "`Bash`",
};

const GENERIC_NATIVE: HostNativeTools = {
  read: "the native file read tool",
  search: "the native search tool",
  edit: "the native edit tool",
  shell: "the native shell tool",
};

export const HOST_PROFILES: Readonly<Record<HostKind, HostProfile>> = {
  antigravity: {
    id: "antigravity",
    label: "Google Antigravity",
    native: {
      read: "`read_file`",
      search: "the built-in search tool",
      edit: "`edit_file`",
      shell: "`run_command`",
    },
    outlineAboveLines: 800,
    resolvesWorkspace: false,
    // Antigravity loads rules/AGENTS.md from the plugin instead
    readsInstructions: false,
  },
  // Claude Code CLI, IDE extensions, and the Code tab of the Claude desktop app
  // (CLAUDE_CODE_ENTRYPOINT=claude-desktop): all identify as `claude-code`.
  "claude-code": {
    id: "claude-code",
    label: "Claude Code",
    native: CLAUDE_NATIVE,
    outlineAboveLines: 500,
    resolvesWorkspace: true,
    readsInstructions: true,
  },
  // Claude desktop app agent sessions (Cowork / local agent mode, client name
  // `local-agent-mode-<server>`): Claude Code-style tools. The app only advertises MCP roots
  // for some sessions, so the absolute-`cwd` note stays.
  "claude-desktop": {
    id: "claude-desktop",
    label: "Claude Desktop",
    native: CLAUDE_NATIVE,
    outlineAboveLines: 500,
    resolvesWorkspace: false,
    readsInstructions: true,
  },
  // Claude desktop app Chat tab (client name `claude-ai`): no file tools and no project
  // directory, so batch-fast is the only way to touch the filesystem.
  "claude-chat": {
    id: "claude-chat",
    label: "Claude Desktop (Chat)",
    native: null,
    outlineAboveLines: 500,
    resolvesWorkspace: false,
    readsInstructions: true,
  },
  codex: {
    id: "codex",
    label: "Codex CLI / ChatGPT desktop",
    // Codex has no native read/search tool: both go through the shell tool
    native: {
      read: "`exec_command` (`sed -n`/`cat`)",
      search: "one `exec_command` `rg`",
      edit: "`apply_patch`",
      shell: "`exec_command`",
    },
    outlineAboveLines: 500,
    // No roots/list, but the server starts in the session directory
    resolvesWorkspace: true,
    readsInstructions: true,
  },
  opencode: {
    id: "opencode",
    label: "OpenCode",
    native: {
      read: "`read`",
      search: "`grep`/`glob`",
      edit: "`edit`",
      shell: "`shell`",
    },
    outlineAboveLines: 500,
    resolvesWorkspace: true,
    readsInstructions: true,
  },
  pi: {
    id: "pi",
    label: "Pi",
    // grep/find/ls are off by default in Pi
    native: {
      read: "`read`",
      search: "one `bash` `rg`",
      edit: "`edit`",
      shell: "`bash`",
    },
    outlineAboveLines: 500,
    resolvesWorkspace: true,
    // Pi only summarizes instructions for codemode/deferred servers; the Pi extension
    // adds the same guidance as prompt guidelines instead.
    readsInstructions: false,
  },
  generic: {
    id: "generic",
    label: "MCP host",
    native: GENERIC_NATIVE,
    outlineAboveLines: 500,
    resolvesWorkspace: false,
    readsInstructions: true,
  },
};

const HOST_ALIASES: Readonly<Record<string, HostKind>> = {
  antigravity: "antigravity",
  agy: "antigravity",
  "claude-code": "claude-code",
  claudecode: "claude-code",
  claude: "claude-code",
  "claude-desktop": "claude-desktop",
  claudedesktop: "claude-desktop",
  cowork: "claude-desktop",
  "claude-chat": "claude-chat",
  "claude-ai": "claude-chat",
  codex: "codex",
  "codex-cli": "codex",
  chatgpt: "codex",
  opencode: "opencode",
  "opencode-v2": "opencode",
  pi: "pi",
  "pi-coding-agent": "pi",
  "chatgpt-desktop": "codex",
  generic: "generic",
  json: "generic",
  "mcp-only": "generic",
};

/** Resolves a user-supplied host name (CLI flag or `BATCH_FAST_HOST`) to a host kind. */
export function parseHostKind(raw: unknown): HostKind | null {
  if (typeof raw !== "string") return null;
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
  return HOST_ALIASES[key] ?? null;
}

/**
 * Maps MCP `initialize` `clientInfo.name` to a ported host. Returns `null` for Antigravity
 * and for clients that are not recognized (callers decide between `antigravity` and `generic`).
 *
 * Observed names: `claude-code` (CLI, IDE, desktop Code tab); `local-agent-mode-<server>`
 * (desktop agent sessions); `claude-ai` (desktop Chat tab);
 * `codex-mcp-client` (Codex CLI and the ChatGPT desktop app); `opencode`; `pi`.
 */
export function detectPortedHost(
  clientInfo: McpClientInfoSignal | null | undefined,
): PortedHost | "claude-chat" | null {
  const rawName = clientInfo?.name;
  if (typeof rawName !== "string") return null;
  const name = rawName.trim().toLowerCase();
  if (!name) return null;
  if (/^claude[-_\s]?code(?:[-_\s]|$)/.test(name)) return "claude-code";
  if (
    /^claude[-_\s]?desktop(?:[-_\s]|$)/.test(name) ||
    /^local[-_\s]agent[-_\s]mode(?:[-_\s]|$)/.test(name)
  ) {
    return "claude-desktop";
  }
  if (/^claude[-_\s]?ai(?:[-_\s]|$)/.test(name)) return "claude-chat";
  if (/^(?:codex|chatgpt)(?:[-_\s]|$)/.test(name)) return "codex";
  if (/^opencode(?:[-_\s]|$)/.test(name)) return "opencode";
  if (/^pi(?:[-_\s]coding[-_\s]agent)?$/.test(name)) return "pi";
  return null;
}

export function getHostProfile(kind: HostKind): HostProfile {
  return HOST_PROFILES[kind];
}

const ALL_HOST_TOOLS: readonly HostToolName[] = [
  "batch_search",
  "quick_outline",
  "read_slices",
  "apply_edits",
  "run_checks",
];

const TOOL_SUMMARIES: Readonly<Record<HostToolName, string>> = {
  batch_search: "batch_search = many searches and read-only git queries",
  quick_outline: "quick_outline = symbol line ranges of large files",
  read_slices: "read_slices = many small line ranges",
  apply_edits: "apply_edits = multi-hunk/multi-file edits plus verify",
  run_checks: "run_checks = concurrent shell commands",
};

function selectTools(enabledTools?: Iterable<string>): HostToolName[] {
  if (enabledTools === undefined) return [...ALL_HOST_TOOLS];
  const enabled = new Set<string>(enabledTools);
  return ALL_HOST_TOOLS.filter((tool) => enabled.has(tool));
}

/**
 * One-paragraph summary of the enabled tools. Kept under 512 characters so hosts that only
 * show the start of the server instructions (Codex deferred tool namespaces) still get the gist.
 */
export function renderHostSummary(enabledTools?: Iterable<string>): string {
  const tools = selectTools(enabledTools);
  if (tools.length === 0) return "";
  return `batch-fast batches local work into single calls (each result <=8.8 KB): ${tools
    .map((tool) => TOOL_SUMMARIES[tool])
    .join("; ")}. Prefer one batched call over several serial tool calls.`;
}

export interface HostGuideline {
  /** Tool the bullet is about, or `cwd` for the workspace note. */
  tool: HostToolName | "cwd";
  text: string;
}

/**
 * Compact routing guidelines for a host, one self-contained bullet per enabled tool. Every
 * bullet names its tool, so hosts that flatten bullets into a shared rules list stay readable.
 */
export function renderHostGuidelineEntries(
  kind: HostKind,
  enabledTools?: Iterable<string>,
): HostGuideline[] {
  const profile = getHostProfile(kind);
  const enabled = new Set<string>(selectTools(enabledTools));
  const native = profile.native;
  const out: HostGuideline[] = [];
  if (enabled.has("batch_search")) {
    out.push({
      tool: "batch_search",
      text:
        'batch-fast `batch_search`: pack >=2 text/regex/glob/fuzzy/read-only git queries into one call (max 20; `def`/`refs` queries find where a symbol is defined or used; start broad scans with outputMode "files_with_matches" or "count").' +
        (native ? ` Keep a single lookup on ${native.search}.` : ""),
    });
  }
  if (enabled.has("quick_outline")) {
    out.push({
      tool: "quick_outline",
      text:
        `batch-fast \`quick_outline\`: before reading an unknown file >${profile.outlineAboveLines} lines (or >=3 unknown large files), get symbol line ranges in one call (max 40 paths), then read only the needed ranges` +
        (native ? ` with ${native.read}.` : "."),
    });
  }
  if (enabled.has("read_slices")) {
    out.push({
      tool: "read_slices",
      text:
        'batch-fast `read_slices`: fetch several small ranges (<=120 lines each, <=150 total) across files in one call via lineRanges ["path:start-end"].' +
        (native ? ` Larger reads stay on ${native.read}.` : ""),
    });
  }
  if (enabled.has("apply_edits")) {
    out.push({
      tool: "apply_edits",
      text:
        "batch-fast `apply_edits`: use for >=2 hunks in a file, >=2 files, or an edit plus an inline verify command. Copy the exact current text into target, omit startLine/endLine for unique blocks, pass bestEffort:true for >=3 files." +
        (native ? ` Keep a single one-hunk edit on ${native.edit}.` : ""),
    });
  }
  if (enabled.has("run_checks")) {
    out.push({
      tool: "run_checks",
      text:
        "batch-fast `run_checks`: run >=2 independent non-interactive commands (typecheck, lint, tests) concurrently in one call (max 12, 150s total)." +
        (native ? ` Keep a single short command on ${native.shell}.` : ""),
    });
  }
  if (out.length > 0 && !profile.resolvesWorkspace) {
    out.push({
      tool: "cwd",
      text: "batch-fast `cwd`: pass an absolute workspace `cwd` on every call; this host may not report the workspace to MCP servers.",
    });
  }
  return out;
}

export function renderHostGuidelines(kind: HostKind, enabledTools?: Iterable<string>): string[] {
  return renderHostGuidelineEntries(kind, enabledTools).map((entry) => entry.text);
}

/**
 * MCP `initialize` `instructions` for a host, or `undefined` when the host gets its routing
 * rules another way (Antigravity plugin rules, Pi extension prompt guidelines).
 */
export function renderHostInstructions(
  kind: HostKind,
  enabledTools?: Iterable<string>,
): string | undefined {
  if (!getHostProfile(kind).readsInstructions) return undefined;
  const guidelines = renderHostGuidelines(kind, enabledTools);
  if (guidelines.length === 0) return undefined;
  return [renderHostSummary(enabledTools), ...guidelines.map((g) => `- ${g}`)].join("\n");
}

/** Markdown rules block for a host's always-on rules file (AGENTS.md, CLAUDE.md). */
export function renderHostRulesMarkdown(kind: HostKind, enabledTools?: Iterable<string>): string {
  const profile = getHostProfile(kind);
  const guidelines = renderHostGuidelines(kind, enabledTools);
  return [
    `# batch-fast Tool Routing Rules (${profile.label})`,
    "",
    renderHostSummary(enabledTools),
    "",
    ...guidelines.map((g) => `- ${g}`),
    "",
  ].join("\n");
}

export interface ResolveHostKindSignals {
  clientInfo?: McpClientInfoSignal | null;
  /** `BATCH_FAST_HOST` value; accepts the ported host names next to the Antigravity surfaces. */
  hostOverride?: unknown;
  /** Any Antigravity signal: a recognized client name, `ANTIGRAVITY_*` env, a plugin-dir install. */
  antigravityDetected?: boolean;
}

/**
 * Decides which host profile applies to an MCP session. An explicit third-party client name
 * always wins over ambient Antigravity signals (e.g. Claude Code launched from an `agy` shell).
 */
export function resolveHostKind(signals: ResolveHostKindSignals): HostKind {
  const override = parseHostKind(signals.hostOverride);
  if (override) return override;
  const ported = detectPortedHost(signals.clientInfo);
  if (ported) return ported;
  return signals.antigravityDetected ? "antigravity" : "generic";
}
