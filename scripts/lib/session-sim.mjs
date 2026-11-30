// Building blocks of scripts/bench-sessions.mjs: the scripted workload, the per-agent tool
// profiles, the transcript builder that removes identifiers while it builds, the token model and
// the result tables. Nothing here starts a process or reads a file; the script does that.

/** Bytes of UTF-8 text per token: upstream's measured sessions (35.6 KB per 10,413 tokens). */
export const BYTES_PER_TOKEN = 3.42;

export const DEFAULTS = Object.freeze({
  /** System prompt and built-in tool schemas; the same in every arm and for every agent */
  baseTokens: 12000,
  /** Tokens the model writes per turn besides its tool calls */
  thinkTokens: 40,
  /** Tokens of the closing answer (a turn without tool calls) */
  answerTokens: 150,
  /** Built-in tool calls the baseline sends in one turn */
  baselineParallel: 2,
  /** Lines and bytes a built-in file read returns at most */
  readCapLines: 800,
  readCapBytes: 46 * 1024,
  /** Lines a built-in search or file listing returns at most */
  searchCapLines: 100,
  /** Quota weights: uncached input, cached input, output */
  quotaWeights: Object.freeze([1, 0.1, 5]),
});

export const utf8Bytes = (text) => Buffer.byteLength(text, "utf8");
export const tokensOf = (bytes) => Math.ceil(bytes / BYTES_PER_TOKEN);

// --- Agents ------------------------------------------------------------------------------------

const shellQuote = (text) => `'${String(text).replace(/'/g, "'\\''")}'`;

/**
 * What differs between agents in the simulation: the names and argument shapes of the built-in
 * tools, the line-number prefix their file read adds, the name the model sees a server tool
 * under, the client name the server receives (batch-fast adapts its guidance to it), and whether
 * the agent checks tool calls remotely before running them (Antigravity).
 */
export const AGENTS = Object.freeze([
  {
    id: "antigravity",
    label: "Antigravity",
    client: "antigravity-client",
    snapshotFormat: "text",
    remoteChecks: true,
    linePrefix: (n) => `${n}: `,
    mcpName: (server, tool) => `mcp_${server}_fast_${tool}`,
    read: (p, start, end) => ["read_file", { AbsolutePath: p, StartLine: start, EndLine: end }],
    search: (q) => [
      "grep_search",
      { Query: q.pattern, SearchPath: q.path ?? ".", IsRegex: q.type === "regex" },
    ],
    glob: (q) => ["find_by_name", { Pattern: q.pattern, SearchDirectory: "." }],
    edit: (p, h) => [
      "edit_file",
      { TargetFile: p, TargetContent: h.target, ReplacementContent: h.replacement },
    ],
    shell: (command) => ["run_command", { CommandLine: command }],
  },
  {
    id: "claude-code",
    label: "Claude Code",
    client: "claude-code",
    snapshotFormat: "text",
    remoteChecks: false,
    linePrefix: (n) => `${String(n).padStart(6)}\t`,
    mcpName: (server, tool) => `mcp__plugin_${server}_fast__${tool}`,
    read: (p, start, end) => ["Read", { file_path: p, offset: start, limit: end - start + 1 }],
    search: (q) => [
      "Grep",
      { pattern: q.pattern, path: q.path ?? ".", output_mode: "content", "-n": true },
    ],
    glob: (q) => ["Glob", { pattern: q.pattern }],
    edit: (p, h) => ["Edit", { file_path: p, old_string: h.target, new_string: h.replacement }],
    shell: (command) => ["Bash", { command }],
  },
  {
    id: "codex",
    label: "Codex",
    client: "codex-mcp-client",
    snapshotFormat: "text",
    remoteChecks: false,
    linePrefix: () => "",
    mcpName: (server, tool) => `mcp__${server}__${tool}`,
    read: (p, start, end) => ["shell", { command: `sed -n '${start},${end}p' ${shellQuote(p)}` }],
    search: (q) => [
      "shell",
      {
        command: `rg -n ${q.type === "regex" ? "" : "-F "}${shellQuote(q.pattern)} ${shellQuote(q.path ?? ".")}`,
      },
    ],
    glob: (q) => ["shell", { command: `rg --files -g ${shellQuote(q.pattern)}` }],
    edit: (p, h) => ["apply_patch", { path: p, target: h.target, replacement: h.replacement }],
    shell: (command) => ["shell", { command }],
  },
  {
    id: "opencode",
    label: "OpenCode",
    client: "opencode",
    snapshotFormat: "text",
    remoteChecks: false,
    linePrefix: (n) => `${String(n).padStart(5, "0")}| `,
    mcpName: (server, tool) => `${server}_${tool}`,
    read: (p, start, end) => ["read", { filePath: p, offset: start, limit: end - start + 1 }],
    search: (q) => ["grep", { pattern: q.pattern, path: q.path ?? "." }],
    glob: (q) => ["glob", { pattern: q.pattern }],
    edit: (p, h) => ["edit", { filePath: p, oldString: h.target, newString: h.replacement }],
    shell: (command) => ["bash", { command }],
  },
  {
    id: "pi",
    label: "Pi",
    client: "pi-mcp-adapter",
    snapshotFormat: "text",
    remoteChecks: false,
    linePrefix: () => "",
    mcpName: (server, tool) => `${server}_${tool}`,
    read: (p, start, end) => ["read", { path: p, offset: start, limit: end - start + 1 }],
    search: (q) => [
      "bash",
      {
        command: `rg -n ${q.type === "regex" ? "" : "-F "}${shellQuote(q.pattern)} ${shellQuote(q.path ?? ".")}`,
      },
    ],
    glob: (q) => ["bash", { command: `rg --files -g ${shellQuote(q.pattern)}` }],
    edit: (p, h) => ["edit", { path: p, oldText: h.target, newText: h.replacement }],
    shell: (command) => ["bash", { command }],
  },
]);

// --- Workload ----------------------------------------------------------------------------------

const SOURCE_EXT = /\.(?:ts|tsx|mts|js|mjs|jsx|py|go|rs|java|kt|rb|php|c|cc|cpp|h|cs|swift)$/;
const COMMENT_HASH_EXT = /\.(?:py|rb)$/;
const SYMBOL_RE =
  /(?:^|\n)[ \t]*(?:export\s+)?(?:async\s+)?(?:function\s+|def\s+|func\s+|fn\s+|class\s+|const\s+|interface\s+|type\s+)([A-Za-z_][A-Za-z0-9_]{6,})/g;

function countOccurrences(haystack, needle) {
  let count = 0;
  for (
    let at = haystack.indexOf(needle);
    at >= 0;
    at = haystack.indexOf(needle, at + needle.length)
  )
    count += 1;
  return count;
}

/**
 * Picks, from the files of a repository, what the scripted tasks work on: the largest source
 * files, names defined in them that occur a handful of times, and lines to edit. The same files
 * always give the same plan.
 *
 * @param {Array<{ path: string, content: string }>} files  repository files, relative paths with `/`
 */
export function planWorkload(files) {
  const sources = files
    .filter((f) => SOURCE_EXT.test(f.path) && utf8Bytes(f.content) >= 4096)
    .sort((a, b) => utf8Bytes(b.content) - utf8Bytes(a.content) || a.path.localeCompare(b.path))
    .slice(0, 8)
    .map((f) => ({ ...f, lines: f.content.split("\n") }));
  if (sources.length < 4)
    throw new Error("the repository needs at least four source files of 4 KB or more");
  const corpus = files
    .filter((f) => SOURCE_EXT.test(f.path))
    .map((f) => f.content)
    .join("\n");

  // Names defined in the chosen files that occur 2 to 20 times in the sources: a search for one
  // returns a result a person would read, not one line and not a flood
  const symbols = [];
  const seen = new Set();
  for (const file of sources) {
    let taken = 0;
    for (const match of file.content.matchAll(SYMBOL_RE)) {
      const name = match[1];
      if (seen.has(name) || taken >= 4) continue;
      const hits = countOccurrences(corpus, name);
      if (hits < 2 || hits > 20) continue;
      seen.add(name);
      taken += 1;
      const line = file.content.slice(0, (match.index ?? 0) + match[0].length).split("\n").length;
      symbols.push({
        name,
        path: file.path,
        line,
        dir: file.path.includes("/") ? file.path.slice(0, file.path.indexOf("/")) : ".",
      });
    }
  }
  if (symbols.length < 12)
    throw new Error("too few distinct names found in the largest source files");

  // Lines to edit: unique in their file, of ordinary length, spread through the file
  const anchors = [];
  for (const file of sources) {
    const counts = new Map();
    for (const line of file.lines) counts.set(line, (counts.get(line) ?? 0) + 1);
    for (const share of [0.2, 0.45, 0.7]) {
      const from = Math.floor(file.lines.length * share);
      for (let i = from; i < file.lines.length; i++) {
        const line = file.lines[i];
        const trimmed = line.trim();
        if (trimmed.length < 24 || trimmed.length > 110 || counts.get(line) !== 1) continue;
        if (
          /^(?:\/\/|#|\*|\/\*)/.test(trimmed) ||
          /[`\\]$/.test(trimmed) ||
          anchors.some((a) => a.path === file.path && a.target === line)
        )
          continue;
        const indent = line.slice(0, line.length - line.trimStart().length);
        const comment = COMMENT_HASH_EXT.test(file.path) ? "#" : "//";
        anchors.push({
          path: file.path,
          target: line,
          replacement: `${line}\n${indent}${comment} simulated edit ${anchors.length + 1}`,
        });
        break;
      }
    }
  }
  if (anchors.length < 9)
    throw new Error("too few lines to edit found in the largest source files");

  const text = (s) => ({ kind: "search", type: "text", pattern: s.name, path: s.dir });
  const regex = (s) => ({ kind: "search", type: "regex", pattern: `\\b${s.name}\\(`, path: s.dir });
  const glob = (pattern) => ({ kind: "glob", type: "glob", pattern });
  const outline = (f) => ({ kind: "outline", path: f.path, lines: f.lines.length });
  const read = (s) => {
    const total = sources.find((f) => f.path === s.path).lines.length;
    const start = Math.max(1, s.line - 10);
    return { kind: "read", path: s.path, start, end: Math.min(total, start + 69) };
  };
  const edit = (a) => ({
    kind: "edit",
    path: a.path,
    target: a.target,
    replacement: a.replacement,
  });
  const check = (name, command) => ({ kind: "check", name, command });
  const marker = "simulated edit";
  const grepCheck = (paths) =>
    check("edits", `grep -c ${shellQuote(marker)} ${paths.map(shellQuote).join(" ")}`);
  const wcCheck = (paths) => check("lines", `wc -l ${paths.map(shellQuote).join(" ")}`);
  const extOf = (p) => p.slice(p.lastIndexOf("."));
  const sym = (i) => symbols[i % symbols.length];
  const anc = (i) => anchors[i % anchors.length];
  const uniquePaths = (items) => [...new Set(items.map((x) => x.path))];

  const step = (family, actions) => ({ family, actions });
  const change = (edits) => step("change", [...edits, grepCheck(uniquePaths(edits))]);

  const tasks = [
    {
      id: "trace-and-patch",
      steps: [
        step("lookup", [
          text(sym(0)),
          text(sym(1)),
          text(sym(2)),
          text(sym(3)),
          regex(sym(4)),
          glob(`**/*${extOf(sources[0].path)}`),
        ]),
        step("read", [outline(sources[0]), outline(sources[1]), outline(sources[2])]),
        step("read", [read(sym(0)), read(sym(1)), read(sym(2)), read(sym(4))]),
        change([edit(anc(0)), edit(anc(1)), edit(anc(3))]),
        step("lookup", [text(sym(0)), text(sym(5))]),
      ],
    },
    {
      id: "bug-hunt",
      steps: [
        step("lookup", [
          text(sym(6)),
          text(sym(7)),
          text(sym(8)),
          regex(sym(9)),
          text(sym(10)),
          text(sym(11)),
        ]),
        step("read", [read(sym(6)), read(sym(7)), read(sym(8)), read(sym(9)), read(sym(10))]),
        step("lookup", [text(sym(1)), regex(sym(6)), text(sym(3))]),
        step("read", [outline(sources[3]), outline(sources[1]), read(sym(11)), read(sym(3))]),
        change([edit(anc(4))]),
        step("checks", [wcCheck(sources.slice(0, 3).map((f) => f.path)), grepCheck([anc(4).path])]),
      ],
    },
    {
      id: "refactor",
      steps: [
        step("read", [
          outline(sources[0]),
          outline(sources[1]),
          outline(sources[2]),
          outline(sources[3]),
        ]),
        step("lookup", [text(sym(2)), text(sym(5)), glob(`**/*${extOf(sources[1].path)}`)]),
        step("read", [
          read(sym(0)),
          read(sym(2)),
          read(sym(4)),
          read(sym(5)),
          read(sym(7)),
          read(sym(9)),
        ]),
        change([
          edit(anc(0)),
          edit(anc(2)),
          edit(anc(3)),
          edit(anc(5)),
          edit(anc(6)),
          edit(anc(8)),
        ]),
        step("lookup", [text(sym(2)), regex(sym(5))]),
        change([edit(anc(1)), edit(anc(7))]),
        step("checks", [
          wcCheck(sources.slice(0, 4).map((f) => f.path)),
          grepCheck(uniquePaths(anchors)),
        ]),
      ],
    },
  ];
  for (const task of tasks) task.actions = task.steps.reduce((sum, s) => sum + s.actions.length, 0);
  return { tasks, sources: sources.map((f) => f.path) };
}

function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The turns of one task without a server: every action is one built-in tool call, at most
 * `parallel` of them per turn. Edits come before the command that checks them.
 */
export function baselineTurns(task, agent, parallel) {
  const turns = [];
  for (const step of task.steps) {
    const calls = step.actions.map((action) => {
      let call;
      if (action.kind === "search") call = agent.search(action);
      else if (action.kind === "glob") call = agent.glob(action);
      else if (action.kind === "outline") call = agent.read(action.path, 1, action.lines);
      else if (action.kind === "read") call = agent.read(action.path, action.start, action.end);
      else if (action.kind === "edit") call = agent.edit(action.path, action);
      else call = agent.shell(action.command);
      return { name: call[0], args: call[1], action, actions: 1 };
    });
    const edits = calls.filter((c) => c.action.kind === "edit");
    const rest = calls.filter((c) => c.action.kind !== "edit");
    for (const group of [edits, rest])
      for (const part of chunk(group, Math.max(1, parallel))) turns.push(part);
  }
  return turns;
}

/** The turns of one task with a batching server: one server call per step. */
export function batchedTurns(task, agent, serverName) {
  return task.steps.map((step) => {
    const kinds = (kind) => step.actions.filter((a) => a.kind === kind);
    let tool;
    let args;
    if (step.family === "lookup") {
      tool = "batch_search";
      args = {
        queries: step.actions.map((a) =>
          a.kind === "glob"
            ? { type: "glob", pattern: a.pattern }
            : { type: a.type, pattern: a.pattern, path: a.path },
        ),
      };
    } else if (step.family === "read") {
      const outlines = kinds("outline").map((a) => a.path);
      const ranges = kinds("read").map((a) => `${a.path}:${a.start}-${a.end}`);
      if (ranges.length === 0) {
        tool = "quick_outline";
        args = { paths: outlines };
      } else {
        tool = "read_slices";
        args = { ...(outlines.length > 0 ? { outlines } : {}), lineRanges: ranges };
      }
    } else if (step.family === "change") {
      const byPath = new Map();
      for (const a of kinds("edit")) {
        if (!byPath.has(a.path)) byPath.set(a.path, []);
        byPath.get(a.path).push({ target: a.target, replacement: a.replacement });
      }
      tool = "apply_edits";
      args = {
        edits: [...byPath].map(([path, hunks]) => ({ path, hunks })),
        verify: kinds("check")[0].command,
      };
    } else {
      tool = "run_checks";
      args = { commands: step.actions.map((a) => ({ name: a.name, command: a.command })) };
    }
    return [
      {
        name: agent.mcpName(serverName, tool),
        tool,
        args,
        actions: step.actions.length,
        mcp: true,
      },
    ];
  });
}

// --- De-identification -------------------------------------------------------------------------

// Markers the transcript analyzer looks for in step content; they name no project
const KEPT_MARKERS =
  /\[(?:batch|agy)-fast startup snapshot\]|<\/?USER_REQUEST>|\.\.\. \[truncated:|Verify \[(?:PASS|FAIL|TIMEOUT|ERROR)\b|output\.txt/g;
const PATH_KEYS = new Set([
  "path",
  "paths",
  "cwd",
  "file",
  "files",
  "outlines",
  "linerange",
  "lineranges",
  "file_path",
  "filepath",
  "absolutepath",
  "targetfile",
  "searchpath",
  "searchdirectory",
]);
const COMMAND_KEYS = new Set(["command", "commandline", "verify"]);
const KEPT_KEYS = new Set(["type", "output_mode"]);

function maskPlain(text) {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code > 0x7f) out += "x".repeat(utf8Bytes(ch));
    else if (code >= 0x30 && code <= 0x39) out += "0";
    else if (code >= 0x41 && code <= 0x5a) out += "X";
    else if (code >= 0x61 && code <= 0x7a) out += "x";
    else out += ch;
  }
  return out;
}

/**
 * Removes what identifies a project from everything that goes into a transcript, as it is added:
 * file and folder names become numbered placeholders, and every other text keeps only its shape
 * (letters become `x`, digits `0`, with line breaks, spacing, punctuation and its length in bytes
 * unchanged). Tool names, argument names, numbers and the analyzer's own markers stay.
 */
export function createDeidentifier() {
  const names = new Map();
  const segment = (name, isLast) => {
    if (name === "" || name === "." || name === "..") return name;
    const dot = name.lastIndexOf(".");
    const ext =
      isLast && dot > 0 && /^\.[A-Za-z0-9]{1,5}$/.test(name.slice(dot)) ? name.slice(dot) : "";
    const key = `${ext ? "f" : "d"}:${name}`;
    if (!names.has(key)) names.set(key, `${ext ? "f" : "d"}${names.size + 1}${ext}`);
    return names.get(key);
  };
  const filePath = (raw) => {
    // "src/a.ts:10-20" keeps its line range
    const range = /:(\d+(?:-\d+)?)$/.exec(raw);
    const body = range ? raw.slice(0, range.index) : raw;
    const parts = body.split(/[\\/]/);
    return (
      parts.map((p, i) => segment(p, i === parts.length - 1)).join("/") +
      (range ? `:${range[1]}` : "")
    );
  };
  const text = (raw) => {
    let out = "";
    let last = 0;
    for (const m of raw.matchAll(KEPT_MARKERS)) {
      out += maskPlain(raw.slice(last, m.index)) + m[0];
      last = m.index + m[0].length;
    }
    return out + maskPlain(raw.slice(last));
  };
  // The program stays (rg, sed, git, ...): the analyzer tells read-only commands from others by it
  const command = (raw) => {
    const m = /^([a-z][a-z0-9_.-]*)(?=\s|$)/.exec(raw);
    return m ? m[1] + maskPlain(raw.slice(m[1].length)) : maskPlain(raw);
  };
  const value = (raw, key = "") => {
    const k = key.toLowerCase();
    if (typeof raw === "string") {
      if (KEPT_KEYS.has(k)) return raw;
      if (PATH_KEYS.has(k)) return filePath(raw);
      if (COMMAND_KEYS.has(k)) return command(raw);
      return text(raw);
    }
    if (Array.isArray(raw)) return raw.map((item) => value(item, key));
    if (raw !== null && typeof raw === "object") {
      return Object.fromEntries(
        Object.entries(raw).map(([childKey, child]) => [childKey, value(child, childKey)]),
      );
    }
    return raw;
  };
  return { path: filePath, text, command, value };
}

// --- Transcript builder ------------------------------------------------------------------------

/**
 * Builds one session in the transcript format the analyzer reads (src/benchmark-core.ts). Text
 * is de-identified when a step is added, so nothing that names the project is ever held or
 * written. Timestamps come from a clock that starts at a fixed date.
 */
export class TranscriptBuilder {
  constructor({ deidentify = createDeidentifier(), model = "simulated" } = {}) {
    this.deid = deidentify;
    this.model = model;
    this.steps = [];
    this.clockMs = Date.UTC(2000, 0, 1);
    this.callSeq = 0;
  }
  advance(ms) {
    this.clockMs += Math.max(0, Math.round(ms));
  }
  push(step) {
    this.steps.push({
      step_index: this.steps.length,
      created_at: new Date(this.clockMs).toISOString(),
      ...step,
    });
  }
  system(content) {
    this.push({ type: "SYSTEM_MESSAGE", source: "SYSTEM", content: this.deid.text(content) });
  }
  user(content) {
    this.push({
      type: "USER_INPUT",
      source: "USER",
      content: `<USER_REQUEST>${this.deid.text(content)}</USER_REQUEST>`,
    });
  }
  /** @returns {string[]} the ids given to the calls, in order */
  planner({ inputTokens, cacheReadTokens, outputTokens, calls = [] }) {
    const ids = calls.map(() => `call-${++this.callSeq}`);
    this.push({
      type: "PLANNER_RESPONSE",
      source: "MODEL",
      status: "DONE",
      model: this.model,
      input_tokens: inputTokens,
      cache_read_tokens: cacheReadTokens,
      output_tokens: outputTokens,
      tool_calls: calls.map((call, i) => ({
        id: ids[i],
        name: call.name,
        args: this.deid.value(call.args),
      })),
    });
    return ids;
  }
  toolResult(callId, content) {
    this.push({
      type: "GENERIC",
      source: "TOOL",
      status: "DONE",
      tool_call_id: callId,
      content: this.deid.text(content),
    });
  }
  toJsonl() {
    return `${this.steps.map((step) => JSON.stringify(step)).join("\n")}\n`;
  }
}

// --- Token model and session playback ----------------------------------------------------------

/**
 * Plays the turns of one task and records them. `execute(call)` runs one tool call and returns
 * `{ text, ms }`. The token model: the context of a turn is everything sent so far; what an
 * earlier turn already sent is a cache read, the rest is uncached input; the first turn has no
 * cache.
 *
 * @returns the transcript builder and the totals of the session
 */
export async function playSession({
  agent,
  turns,
  execute,
  overheadBytes = 0,
  snapshot = "",
  prompt,
  options = DEFAULTS,
  builder = new TranscriptBuilder(),
}) {
  const totals = {
    actions: 0,
    llmTurns: 0,
    toolCalls: 0,
    remoteChecks: 0,
    uncachedTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    contextTokens: 0,
    toolReturnBytes: 0,
    toolMs: 0,
  };
  if (snapshot) builder.system(snapshot);
  builder.user(prompt);
  let context =
    options.baseTokens + tokensOf(overheadBytes + utf8Bytes(snapshot) + utf8Bytes(prompt));
  let cached = 0;
  const turn = async (calls, extraOutputTokens) => {
    const output =
      extraOutputTokens +
      tokensOf(
        calls.reduce(
          (sum, c) => sum + utf8Bytes(JSON.stringify({ name: c.name, arguments: c.args })),
          0,
        ),
      );
    builder.advance(1000);
    const ids = builder.planner({
      inputTokens: context - cached,
      cacheReadTokens: cached,
      outputTokens: output,
      calls,
    });
    totals.llmTurns += 1;
    totals.uncachedTokens += context - cached;
    totals.cacheReadTokens += cached;
    totals.contextTokens += context;
    totals.outputTokens += output;
    cached = context;
    context += output;
    for (let i = 0; i < calls.length; i++) {
      const call = calls[i];
      const result = await execute(call);
      builder.advance(result.ms);
      builder.toolResult(ids[i], result.text);
      const bytes = utf8Bytes(result.text);
      totals.toolCalls += 1;
      totals.actions += call.actions;
      totals.toolReturnBytes += bytes;
      totals.toolMs += result.ms;
      // Antigravity checks edits, shell commands and server tools remotely before running them;
      // its own read and search tools are not checked (docs/ANALYSIS_REPORT.md)
      if (
        agent.remoteChecks &&
        (call.mcp || call.action?.kind === "edit" || call.action?.kind === "check")
      )
        totals.remoteChecks += 1;
      context += tokensOf(bytes);
    }
  };
  for (const calls of turns) await turn(calls, options.thinkTokens);
  await turn([], options.answerTokens);
  return { builder, totals };
}

export function addTotals(a, b) {
  const out = { ...a };
  for (const [key, val] of Object.entries(b)) out[key] = (out[key] ?? 0) + val;
  return out;
}

/** The rows of the Real-World Benchmarks table, per logical action. */
export function metricsOf(totals, weights = DEFAULTS.quotaWeights) {
  const per = (n) => n / totals.actions;
  const quota =
    weights[0] * totals.uncachedTokens +
    weights[1] * totals.cacheReadTokens +
    weights[2] * totals.outputTokens;
  return {
    turnsPer10: per(totals.llmTurns) * 10,
    requestsPer10: per(totals.llmTurns + totals.remoteChecks) * 10,
    cacheHitRate: totals.cacheReadTokens / totals.contextTokens,
    uncachedPerAction: per(totals.uncachedTokens),
    quotaPerAction: per(quota),
    toolReturnKbPerAction: per(totals.toolReturnBytes) / 1024,
    incrementalKbPerAction: (per(totals.uncachedTokens) * BYTES_PER_TOKEN) / 1024,
    fullContextKbPerAction: (per(totals.contextTokens) * BYTES_PER_TOKEN) / 1024,
    toolMsPerAction: per(totals.toolMs),
  };
}

/**
 * One arm's metrics divided by another's, row by row (cache hit rate: the difference). Used to
 * carry a difference seen in the simulation over to numbers measured in real sessions.
 */
export function ratioOf(metrics, reference) {
  const out = {};
  for (const key of Object.keys(metrics))
    out[key] =
      key === "cacheHitRate" ? metrics[key] - reference[key] : metrics[key] / reference[key];
  return out;
}

// --- Tables ------------------------------------------------------------------------------------

const int = (n) => Math.round(n).toLocaleString("en-US");
const delta = (base, val) => {
  const pct = ((val - base) / base) * 100;
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
};

export const TABLE_ROWS = Object.freeze([
  { key: "turnsPer10", label: "LLM turns / 10 actions", format: (n) => n.toFixed(2) },
  {
    key: "requestsPer10",
    label: "Upstream requests / 10 actions (LLM + remote checks)",
    format: (n) => n.toFixed(2),
    onlyRemoteChecks: true,
  },
  {
    key: "cacheHitRate",
    label: "Prompt Cache hit rate (modelled)",
    format: (n) => `${(n * 100).toFixed(1)}%`,
    points: true,
  },
  {
    key: "uncachedPerAction",
    label: "Uncached fresh input / action",
    format: (n) => `${int(n)} tok`,
  },
  {
    key: "quotaPerAction",
    label: "Est. billable quota / action (1 : 0.1 : 5)",
    format: (n) => `${int(n)} eq`,
  },
  {
    key: "toolReturnKbPerAction",
    label: "Tool-return upload / action (actual bytes)",
    format: (n) => `${n.toFixed(2)} KB`,
  },
  {
    key: "incrementalKbPerAction",
    label: "Incremental text upload / action",
    format: (n) => `${n.toFixed(1)} KB`,
  },
  {
    key: "fullContextKbPerAction",
    label: "Full-context text upload / action",
    format: (n) => `${n.toFixed(1)} KB`,
  },
]);

/**
 * One agent's table: a column per arm (the first is the baseline) and, for every other arm, its
 * change against the baseline.
 *
 * @param {{ label: string, remoteChecks: boolean }} agent
 * @param {Array<{ name: string, metrics: ReturnType<typeof metricsOf> }>} arms
 * @param {(key: string, fallback: string) => string} [label]  translates row labels and headers
 */
export function formatAgentTable(agent, arms, label = (_key, fallback) => fallback) {
  const [base, ...others] = arms;
  const head = [
    label("metric", "Metric *(per logical action)*"),
    ...arms.map((arm) => label(`arm:${arm.name}`, arm.name)),
    ...others.map((arm) => `Δ ${label(`arm:${arm.name}`, arm.name)}`),
  ];
  const lines = [`| ${head.join(" | ")} |`, `| :--- |${" ---: |".repeat(head.length - 1)}`];
  for (const row of TABLE_ROWS) {
    if (row.onlyRemoteChecks && !agent.remoteChecks) continue;
    const cells = arms.map((arm, i) =>
      i === 0 ? row.format(arm.metrics[row.key]) : `**${row.format(arm.metrics[row.key])}**`,
    );
    const deltas = others.map((arm) =>
      row.points
        ? `${((arm.metrics[row.key] - base.metrics[row.key]) * 100).toFixed(1)} pp`.replace(
            /^(?=\d)/,
            "+",
          )
        : delta(base.metrics[row.key], arm.metrics[row.key]),
    );
    lines.push(
      `| **${label(`row:${row.key}`, row.label)}** | ${[...cells, ...deltas].join(" | ")} |`,
    );
  }
  return lines.join("\n");
}
