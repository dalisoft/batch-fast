#!/usr/bin/env sh
set -eu

# batch-fast (-agy) one-command installer for macOS / Linux
#
# Standalone AoT binary + AI Agent MCP install (no Bun / Node / git required):
#   curl -fsSL https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.sh | sh -s -- --agent claude,antigravity,codex,opencode
#   curl -fsSL https://raw.githubusercontent.com/dalisoft/batch-fast/agy-port/install.sh | sh -s -- --no-agent
#
# Local plugin subcommands (when run from a verified checkout or existing plugin install):
#   ./install.sh doctor
#   ./install.sh --project /path/to/repo
#   ./install.sh mcp-config --host generic --quiet

PLUGIN_NAME="agy-fast"
if [ -n "${HOME:-}" ]; then
  DEFAULT_TARGET="${HOME}/.gemini/config/plugins/${PLUGIN_NAME}"
else
  DEFAULT_TARGET=""
fi

# Detect whether the user explicitly requested binary/MCP-agent mode
FORCE_BIN_MODE=0
HAS_PLUGIN_SUBCMD=0
HAS_PLUGIN_FLAG=0
case "${1:-}" in
  install|update|config|mcp|mcp-config|uninstall|status|doctor)
    HAS_PLUGIN_SUBCMD=1
    ;;
esac
for _arg in "$@"; do
  case "${_arg}" in
    --agent|--agent=*|--no-agent|--skip-agent|--bin-dir|--bin-dir=*|--version|--version=*|--repo|--repo=*|--bin|-y|--yes|--uninstall)
      FORCE_BIN_MODE=1
      ;;
    --project|--project=*|--plugin|--target|--target=*|--link)
      HAS_PLUGIN_FLAG=1
      ;;
  esac
done

# In `curl ... | sh`, $0 is the shell name rather than the installer path.
# Never infer a local plugin from the current workspace in that case.
SCRIPT_DIR=""
case "$0" in
  */*|*.sh)
    if [ -f "$0" ]; then
      case "$0" in
        */*) script_parent=${0%/*} ;;
        *)   script_parent=. ;;
      esac
      SCRIPT_DIR="$(CDPATH= cd -P "${script_parent:-/}" 2>/dev/null && pwd -P)" || SCRIPT_DIR=""
    fi
    ;;
esac

JS_RUNTIME=""
if command -v bun >/dev/null 2>&1; then
  JS_RUNTIME="bun"
elif command -v node >/dev/null 2>&1; then
  JS_RUNTIME="node"
fi

is_verified_local_plugin() {
  [ -n "${SCRIPT_DIR}" ] &&
  [ -f "${SCRIPT_DIR}/plugin.json" ] &&
  [ -f "${SCRIPT_DIR}/scripts/install.mjs" ] &&
  [ -n "${JS_RUNTIME}" ] &&
  "${JS_RUNTIME}" -e 'const fs = require("node:fs"); try { if (JSON.parse(fs.readFileSync(process.argv[1], "utf8")).name !== "agy-fast") process.exit(1); } catch { process.exit(1); }' "${SCRIPT_DIR}/plugin.json"
}

# Forward local plugin subcommands / --project / --help on a verified checkout
if [ "${FORCE_BIN_MODE}" -eq 0 ]; then
  if [ "${HAS_PLUGIN_SUBCMD}" -eq 1 ] || [ "${HAS_PLUGIN_FLAG}" -eq 1 ] || [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
    if is_verified_local_plugin; then
      if [ "${HAS_PLUGIN_SUBCMD}" -eq 1 ] || [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
        exec "${JS_RUNTIME}" "${SCRIPT_DIR}/scripts/install.mjs" "$@"
      else
        exec "${JS_RUNTIME}" "${SCRIPT_DIR}/scripts/install.mjs" install "$@"
      fi
    fi
    if [ "${HAS_PLUGIN_SUBCMD}" -eq 1 ] && [ "${1:-}" != "install" ] && [ -n "${DEFAULT_TARGET}" ] && [ -f "${DEFAULT_TARGET}/scripts/install.mjs" ] && [ -n "${JS_RUNTIME}" ]; then
      exec "${JS_RUNTIME}" "${DEFAULT_TARGET}/scripts/install.mjs" "$@"
    fi
  fi
fi

# ==============================================================================
# Standalone AoT Binary + Multi-Agent MCP Installer
# ==============================================================================

REPO="${BATCH_FAST_REPO:-dalisoft/batch-fast}"
BIN_DIR="${BATCH_FAST_BIN_DIR:-${HOME:-}/.local/bin}"
VERSION="${BATCH_FAST_VERSION:-}"
DOWNLOAD_BASE="${BATCH_FAST_DOWNLOAD_URL:-}"
AGENTS_ARG=""
NO_AGENT=0
AUTO_YES=0
UNINSTALL=0

usage() {
  cat <<'EOF'
batch-fast (-agy) standalone AoT binary & AI Agent MCP installer

Usage:
  install.sh [options]

Options:
  --agent <list>     Comma-separated AI agents to configure as MCP
                     (claude, antigravity, codex, opencode, cursor, windsurf, zed, pi, all, none)
                     May be passed multiple times.
  --no-agent         Install binary only; skip AI agent MCP configuration
  --bin-dir <dir>    Installation directory (default: ~/.local/bin)
  --version <tag>    Pin release tag (e.g. v0.1.1-agy; default: latest -agy release)
  --repo <owner/re>  GitHub repository (default: dalisoft/batch-fast)
  -y, --yes          Non-interactive: configure all detected AI agents
  --uninstall        Remove installed batch-fast binary
  -h, --help         Show this help message
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --bin)
      ;;
    --agent)
      shift
      if [ "$#" -eq 0 ]; then
        echo "Error: --agent requires a value." >&2
        exit 1
      fi
      if [ -n "${AGENTS_ARG}" ]; then
        AGENTS_ARG="${AGENTS_ARG},$1"
      else
        AGENTS_ARG="$1"
      fi
      ;;
    --agent=*)
      val="${1#--agent=}"
      if [ -n "${AGENTS_ARG}" ]; then
        AGENTS_ARG="${AGENTS_ARG},${val}"
      else
        AGENTS_ARG="${val}"
      fi
      ;;
    --no-agent|--skip-agent)
      NO_AGENT=1
      ;;
    --bin-dir)
      shift
      if [ "$#" -eq 0 ]; then
        echo "Error: --bin-dir requires a value." >&2
        exit 1
      fi
      BIN_DIR="$1"
      ;;
    --bin-dir=*)
      BIN_DIR="${1#--bin-dir=}"
      ;;
    --version)
      shift
      if [ "$#" -eq 0 ]; then
        echo "Error: --version requires a value." >&2
        exit 1
      fi
      VERSION="$1"
      ;;
    --version=*)
      VERSION="${1#--version=}"
      ;;
    --repo)
      shift
      if [ "$#" -eq 0 ]; then
        echo "Error: --repo requires a value." >&2
        exit 1
      fi
      REPO="$1"
      ;;
    --repo=*)
      REPO="${1#--repo=}"
      ;;
    -y|--yes)
      AUTO_YES=1
      ;;
    --uninstall)
      UNINSTALL=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: Unknown option '$1'. Run with --help for usage." >&2
      exit 1
      ;;
  esac
  shift
done

if [ -z "${HOME:-}" ]; then
  echo "Error: HOME environment variable is not set." >&2
  exit 1
fi

BIN_PATH="${BIN_DIR}/batch-fast"

if [ "${UNINSTALL}" -eq 1 ]; then
  if [ -f "${BIN_PATH}" ] || [ -L "${BIN_PATH}" ]; then
    rm -f "${BIN_PATH}"
    echo "Removed ${BIN_PATH}"
  else
    echo "Nothing to remove at ${BIN_PATH}"
  fi
  exit 0
fi

# --- 1. Detect OS & Architecture ---
RAW_OS="$(uname -s)"
RAW_ARCH="$(uname -m)"

case "${RAW_OS}" in
  Darwin) OS_NAME="darwin" ;;
  Linux)  OS_NAME="linux" ;;
  *)
    echo "Error: Unsupported OS '${RAW_OS}'. Use install.ps1 on Windows." >&2
    exit 1
    ;;
esac

case "${RAW_ARCH}" in
  arm64|aarch64) ARCH_NAME="arm64" ;;
  x86_64|amd64)  ARCH_NAME="x64" ;;
  *)
    echo "Error: Unsupported architecture '${RAW_ARCH}' (supported: arm64, x64)." >&2
    exit 1
    ;;
esac

ASSET_NAME="batch-fast-${OS_NAME}-${ARCH_NAME}-agy"

# --- 2. HTTP fetcher ---
fetch_to_file() {
  url="$1"
  dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 3 --retry-delay 1 -o "${dest}" "${url}"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "${dest}" "${url}"
  else
    echo "Error: curl or wget is required." >&2
    exit 1
  fi
}

fetch_stdout() {
  url="$1"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL -H "Accept: application/vnd.github+json" "${url}"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO- --header="Accept: application/vnd.github+json" "${url}"
  else
    echo "Error: curl or wget is required." >&2
    exit 1
  fi
}

# --- 3. Resolve latest -agy release tag (supports pre-releases) ---
if [ -z "${VERSION}" ] && [ -z "${DOWNLOAD_BASE}" ]; then
  RELEASES_JSON="$(fetch_stdout "https://api.github.com/repos/${REPO}/releases?per_page=15")"
  VERSION="$(printf '%s' "${RELEASES_JSON}" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*-agy[^"]*\)".*/\1/p' | head -n 1)"
  if [ -z "${VERSION}" ]; then
    VERSION="$(printf '%s' "${RELEASES_JSON}" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
  fi
  if [ -z "${VERSION}" ]; then
    echo "Error: Could not resolve latest release tag from https://github.com/${REPO}/releases." >&2
    echo "Pass --version <tag> explicitly (e.g. --version v0.1.1-agy)." >&2
    exit 1
  fi
fi

if [ -n "${DOWNLOAD_BASE}" ]; then
  BASE_URL="${DOWNLOAD_BASE%/}"
  TAG_LABEL="${VERSION:-custom}"
else
  BASE_URL="https://github.com/${REPO}/releases/download/${VERSION}"
  TAG_LABEL="${VERSION}"
fi

# --- 4. Download & verify SHA-256 ---
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/batch-fast-bin.XXXXXX")"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT INT TERM

TMP_BIN="${TMP_DIR}/${ASSET_NAME}"
TMP_SHA="${TMP_DIR}/${ASSET_NAME}.sha256"

echo "Downloading ${ASSET_NAME} (${TAG_LABEL})..."
fetch_to_file "${BASE_URL}/${ASSET_NAME}" "${TMP_BIN}"
fetch_to_file "${BASE_URL}/${ASSET_NAME}.sha256" "${TMP_SHA}"

EXPECTED_SHA="$(awk '{print $1}' "${TMP_SHA}" | tr '[:upper:]' '[:lower:]')"
ACTUAL_SHA=""
if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL_SHA="$(sha256sum "${TMP_BIN}" | awk '{print $1}' | tr '[:upper:]' '[:lower:]')"
elif command -v shasum >/dev/null 2>&1; then
  ACTUAL_SHA="$(shasum -a 256 "${TMP_BIN}" | awk '{print $1}' | tr '[:upper:]' '[:lower:]')"
else
  echo "Warning: neither sha256sum nor shasum found; skipping checksum verification." >&2
fi

if [ -n "${ACTUAL_SHA}" ] && [ "${EXPECTED_SHA}" != "${ACTUAL_SHA}" ]; then
  echo "Error: SHA-256 checksum mismatch for ${ASSET_NAME}!" >&2
  echo "  Expected: ${EXPECTED_SHA}" >&2
  echo "  Actual:   ${ACTUAL_SHA}" >&2
  exit 1
fi

# --- 5. Install atomically into BIN_DIR ---
mkdir -p "${BIN_DIR}"
chmod 0755 "${TMP_BIN}"
mv -f "${TMP_BIN}" "${BIN_PATH}"
echo "Installed batch-fast to ${BIN_PATH}"

if ! "${BIN_PATH}" --help >/dev/null 2>&1; then
  echo "Warning: '${BIN_PATH} --help' returned non-zero; binary may not match host ABI." >&2
fi

case ":${PATH:-}:" in
  *":${BIN_DIR}:"*) ;;
  *)
    echo ""
    echo "Note: ${BIN_DIR} is not in your PATH. Add it to your shell profile:"
    echo "  export PATH=\"${BIN_DIR}:\$PATH\""
    ;;
esac

if [ "${NO_AGENT}" -eq 1 ]; then
  exit 0
fi

# --- 6. AI Agent MCP Selection ---
agent_config_path() {
  case "$1" in
    claude)      printf '%s' "${HOME}/.claude.json" ;;
    antigravity) printf '%s' "${HOME}/.gemini/antigravity/mcp_config.json" ;;
    codex)       printf '%s' "${HOME}/.codex/config.toml" ;;
    opencode)    printf '%s' "${HOME}/.config/opencode/opencode.json" ;;
    cursor)      printf '%s' "${HOME}/.cursor/mcp.json" ;;
    windsurf)    printf '%s' "${HOME}/.codeium/windsurf/mcp_config.json" ;;
    zed)         printf '%s' "${HOME}/.config/zed/settings.json" ;;
    pi)          printf '%s' "${HOME}/.pi/agent/mcp.json" ;;
  esac
}

agent_detected() {
  case "$1" in
    claude)
      [ -f "${HOME}/.claude.json" ] || [ -d "${HOME}/.claude" ] || command -v claude >/dev/null 2>&1
      ;;
    antigravity)
      [ -d "${HOME}/.gemini" ] || command -v agy >/dev/null 2>&1
      ;;
    codex)
      [ -d "${HOME}/.codex" ] || command -v codex >/dev/null 2>&1
      ;;
    opencode)
      [ -d "${HOME}/.config/opencode" ] || command -v opencode >/dev/null 2>&1
      ;;
    cursor)
      [ -d "${HOME}/.cursor" ] || command -v cursor >/dev/null 2>&1
      ;;
    windsurf)
      [ -d "${HOME}/.codeium/windsurf" ] || command -v windsurf >/dev/null 2>&1
      ;;
    zed)
      [ -d "${HOME}/.config/zed" ] || command -v zed >/dev/null 2>&1
      ;;
    pi)
      [ -d "${HOME}/.pi" ] || command -v pi >/dev/null 2>&1
      ;;
    *)
      return 1
      ;;
  esac
}

SEL_1=0; SEL_2=0; SEL_3=0; SEL_4=0; SEL_5=0; SEL_6=0; SEL_7=0; SEL_8=0
DET_1=0; DET_2=0; DET_3=0; DET_4=0; DET_5=0; DET_6=0; DET_7=0; DET_8=0

agent_detected claude      && DET_1=1 || true
agent_detected antigravity && DET_2=1 || true
agent_detected codex       && DET_3=1 || true
agent_detected opencode    && DET_4=1 || true
agent_detected cursor      && DET_5=1 || true
agent_detected windsurf    && DET_6=1 || true
agent_detected zed         && DET_7=1 || true
agent_detected pi          && DET_8=1 || true

normalize_agent() {
  printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]'
}

if [ -n "${AGENTS_ARG}" ]; then
  OLD_IFS="${IFS}"
  IFS=','
  for raw in ${AGENTS_ARG}; do
    IFS="${OLD_IFS}"
    a="$(normalize_agent "${raw}")"
    case "${a}" in
      "") ;;
      none)
        SEL_1=0; SEL_2=0; SEL_3=0; SEL_4=0; SEL_5=0; SEL_6=0; SEL_7=0; SEL_8=0
        ;;
      all)
        SEL_1=1; SEL_2=1; SEL_3=1; SEL_4=1; SEL_5=1; SEL_6=1; SEL_7=1; SEL_8=1
        ;;
      claude|claude-code)          SEL_1=1 ;;
      antigravity|agy|gemini)      SEL_2=1 ;;
      codex)                       SEL_3=1 ;;
      opencode)                    SEL_4=1 ;;
      cursor)                      SEL_5=1 ;;
      windsurf)                    SEL_6=1 ;;
      zed)                         SEL_7=1 ;;
      pi|pi-agent)                 SEL_8=1 ;;
      *)
        echo "Error: Unknown agent '${raw}'. Valid: claude, antigravity, codex, opencode, cursor, windsurf, zed, pi, all, none." >&2
        exit 1
        ;;
    esac
    IFS=','
  done
  IFS="${OLD_IFS}"
else
  SEL_1="${DET_1}"; SEL_2="${DET_2}"; SEL_3="${DET_3}"
  SEL_4="${DET_4}"; SEL_5="${DET_5}"; SEL_6="${DET_6}"; SEL_7="${DET_7}"; SEL_8="${DET_8}"

  if [ "${AUTO_YES}" -eq 0 ] && [ -r /dev/tty ]; then
    while true; do
      echo ""
      echo "Configure batch-fast MCP for AI Agents:"
      for idx in 1 2 3 4 5 6 7 8; do
        case "${idx}" in
          1) name="claude     "; cfg="${HOME}/.claude.json"; sel="${SEL_1}"; det="${DET_1}" ;;
          2) name="antigravity"; cfg="${HOME}/.gemini/antigravity/mcp_config.json"; sel="${SEL_2}"; det="${DET_2}" ;;
          3) name="codex      "; cfg="${HOME}/.codex/config.toml"; sel="${SEL_3}"; det="${DET_3}" ;;
          4) name="opencode   "; cfg="${HOME}/.config/opencode/opencode.json"; sel="${SEL_4}"; det="${DET_4}" ;;
          5) name="cursor     "; cfg="${HOME}/.cursor/mcp.json"; sel="${SEL_5}"; det="${DET_5}" ;;
          6) name="windsurf   "; cfg="${HOME}/.codeium/windsurf/mcp_config.json"; sel="${SEL_6}"; det="${DET_6}" ;;
          7) name="zed        "; cfg="${HOME}/.config/zed/settings.json"; sel="${SEL_7}"; det="${DET_7}" ;;
          8) name="pi         "; cfg="${HOME}/.pi/agent/mcp.json"; sel="${SEL_8}"; det="${DET_8}" ;;
        esac
        mark=" "
        [ "${sel}" -eq 1 ] && mark="x"
        tag=""
        [ "${det}" -eq 1 ] && tag=" [detected]"
        printf '  %s) [%s] %s  (%s)%s\n' "${idx}" "${mark}" "${name}" "${cfg}" "${tag}"
      done
      printf "Toggle numbers (e.g. '1 3'), 'a' (all), 'n' (none), or Enter to apply: " > /dev/tty
      IFS= read -r reply < /dev/tty || reply=""
      case "${reply}" in
        "")
          break
          ;;
        a|A|all)
          SEL_1=1; SEL_2=1; SEL_3=1; SEL_4=1; SEL_5=1; SEL_6=1; SEL_7=1; SEL_8=1
          ;;
        n|N|none)
          SEL_1=0; SEL_2=0; SEL_3=0; SEL_4=0; SEL_5=0; SEL_6=0; SEL_7=0; SEL_8=0
          ;;
        *)
          for tok in $(printf '%s' "${reply}" | tr ',' ' '); do
            case "${tok}" in
              1) SEL_1=$((1 - SEL_1)) ;;
              2) SEL_2=$((1 - SEL_2)) ;;
              3) SEL_3=$((1 - SEL_3)) ;;
              4) SEL_4=$((1 - SEL_4)) ;;
              5) SEL_5=$((1 - SEL_5)) ;;
              6) SEL_6=$((1 - SEL_6)) ;;
              7) SEL_7=$((1 - SEL_7)) ;;
              8) SEL_8=$((1 - SEL_8)) ;;
            esac
          done
          ;;
      esac
    done
  fi
fi

# --- 7. Safe JSON & TOML MCP Writers ---
merge_json_mcp() {
  cfg_path="$1"
  mode="$2" # standard | opencode | zed
  mkdir -p "$(dirname "${cfg_path}")"

  if [ -f "${cfg_path}" ]; then
    cp "${cfg_path}" "${cfg_path}.bak"
  fi

  if command -v python3 >/dev/null 2>&1; then
    python3 - "${cfg_path}" "${BIN_PATH}" "${mode}" <<'PY'
import json, os, sys
cfg_path, bin_path, mode = sys.argv[1], sys.argv[2], sys.argv[3]
data = {}
if os.path.exists(cfg_path):
    with open(cfg_path, "r", encoding="utf-8") as f:
        raw = f.read().strip()
        if raw:
            data = json.loads(raw)
if not isinstance(data, dict):
    data = {}
if mode == "opencode":
    mcp = data.get("mcp")
    if not isinstance(mcp, dict):
        mcp = {}
    servers = mcp.get("servers")
    if not isinstance(servers, dict):
        servers = {}
    mcp.pop("batch-fast", None)
    servers["batch-fast"] = {"type": "local", "command": [bin_path], "disabled": False}
    mcp["servers"] = servers
    data["mcp"] = mcp
elif mode == "zed":
    cs = data.get("context_servers")
    if not isinstance(cs, dict):
        cs = {}
    cs["batch-fast"] = {"command": {"path": bin_path, "args": []}}
    data["context_servers"] = cs
else:
    servers = data.get("mcpServers")
    if not isinstance(servers, dict):
        servers = {}
    servers["batch-fast"] = {"command": bin_path, "args": []}
    data["mcpServers"] = servers
tmp = cfg_path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
    f.write("\n")
os.replace(tmp, cfg_path)
PY
    return 0
  fi

  if [ -n "${JS_RUNTIME}" ]; then
    "${JS_RUNTIME}" -e '
      const fs = require("node:fs");
      const [cfgPath, binPath, mode] = process.argv.slice(1);
      let data = {};
      if (fs.existsSync(cfgPath)) {
        const raw = fs.readFileSync(cfgPath, "utf8").trim();
        if (raw) data = JSON.parse(raw);
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) data = {};
      if (mode === "opencode") {
        if (!data.mcp || typeof data.mcp !== "object" || Array.isArray(data.mcp)) data.mcp = {};
        delete data.mcp["batch-fast"];
        if (!data.mcp.servers || typeof data.mcp.servers !== "object" || Array.isArray(data.mcp.servers)) data.mcp.servers = {};
        data.mcp.servers["batch-fast"] = { type: "local", command: [binPath], disabled: false };
      } else if (mode === "zed") {
        if (!data.context_servers || typeof data.context_servers !== "object") data.context_servers = {};
        data.context_servers["batch-fast"] = { command: { path: binPath, args: [] } };
      } else {
        if (!data.mcpServers || typeof data.mcpServers !== "object") data.mcpServers = {};
        data.mcpServers["batch-fast"] = { command: binPath, args: [] };
      }
      const tmp = cfgPath + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
      fs.renameSync(tmp, cfgPath);
    ' "${cfg_path}" "${BIN_PATH}" "${mode}"
    return 0
  fi

  if [ ! -f "${cfg_path}" ]; then
    case "${mode}" in
      opencode)
        printf '{\n  "mcp": {\n    "servers": {\n      "batch-fast": {\n        "type": "local",\n        "command": ["%s"],\n        "disabled": false\n      }\n    }\n  }\n}\n' "${BIN_PATH}" > "${cfg_path}"
        ;;
      zed)
        printf '{\n  "context_servers": {\n    "batch-fast": {\n      "command": { "path": "%s", "args": [] }\n    }\n  }\n}\n' "${BIN_PATH}" > "${cfg_path}"
        ;;
      *)
        printf '{\n  "mcpServers": {\n    "batch-fast": {\n      "command": "%s",\n      "args": []\n    }\n  }\n}\n' "${BIN_PATH}" > "${cfg_path}"
        ;;
    esac
    return 0
  fi

  echo "Warning: Cannot safely merge existing ${cfg_path} without python3, bun, or node." >&2
  echo "Add batch-fast manually with command: ${BIN_PATH}" >&2
  return 0
}

merge_codex_toml() {
  cfg_path="$1"
  mkdir -p "$(dirname "${cfg_path}")"
  if [ -f "${cfg_path}" ]; then
    cp "${cfg_path}" "${cfg_path}.bak"
  fi
  if [ -f "${cfg_path}" ] && grep -q '^\[mcp_servers\.batch-fast\]' "${cfg_path}"; then
    awk -v bin="${BIN_PATH}" '
      /^\[mcp_servers\.batch-fast\]/ {
        print "[mcp_servers.batch-fast]"
        print "command = \"" bin "\""
        print "args = []"
        in_block = 1
        next
      }
      /^\[/ && in_block { in_block = 0 }
      !in_block { print }
    ' "${cfg_path}" > "${cfg_path}.tmp"
    mv -f "${cfg_path}.tmp" "${cfg_path}"
  else
    {
      if [ -f "${cfg_path}" ] && [ -s "${cfg_path}" ]; then
        cat "${cfg_path}"
        printf '\n'
      fi
      printf '[mcp_servers.batch-fast]\ncommand = "%s"\nargs = []\n' "${BIN_PATH}"
    } > "${cfg_path}.tmp"
    mv -f "${cfg_path}.tmp" "${cfg_path}"
  fi
}

CONFIGURED=0
if [ "${SEL_1}" -eq 1 ]; then
  p="$(agent_config_path claude)"
  merge_json_mcp "${p}" standard
  echo "Configured MCP for claude      -> ${p}"
  CONFIGURED=$((CONFIGURED + 1))
fi
if [ "${SEL_2}" -eq 1 ]; then
  p="$(agent_config_path antigravity)"
  merge_json_mcp "${p}" standard
  echo "Configured MCP for antigravity -> ${p}"
  CONFIGURED=$((CONFIGURED + 1))
fi
if [ "${SEL_3}" -eq 1 ]; then
  p="$(agent_config_path codex)"
  merge_codex_toml "${p}"
  echo "Configured MCP for codex       -> ${p}"
  CONFIGURED=$((CONFIGURED + 1))
fi
if [ "${SEL_4}" -eq 1 ]; then
  p="$(agent_config_path opencode)"
  merge_json_mcp "${p}" opencode
  echo "Configured MCP for opencode    -> ${p}"
  CONFIGURED=$((CONFIGURED + 1))
fi
if [ "${SEL_5}" -eq 1 ]; then
  p="$(agent_config_path cursor)"
  merge_json_mcp "${p}" standard
  echo "Configured MCP for cursor      -> ${p}"
  CONFIGURED=$((CONFIGURED + 1))
fi
if [ "${SEL_6}" -eq 1 ]; then
  p="$(agent_config_path windsurf)"
  merge_json_mcp "${p}" standard
  echo "Configured MCP for windsurf    -> ${p}"
  CONFIGURED=$((CONFIGURED + 1))
fi
if [ "${SEL_7}" -eq 1 ]; then
  p="$(agent_config_path zed)"
  merge_json_mcp "${p}" zed
  echo "Configured MCP for zed         -> ${p}"
  CONFIGURED=$((CONFIGURED + 1))
fi
if [ "${SEL_8}" -eq 1 ]; then
  p="$(agent_config_path pi)"
  merge_json_mcp "${p}" standard
  echo "Configured MCP for pi          -> ${p}"
  CONFIGURED=$((CONFIGURED + 1))
fi

if [ "${CONFIGURED}" -eq 0 ]; then
  echo "No AI agents selected. You can configure later with:"
  echo "  install.sh --agent claude,antigravity,codex,opencode"
fi
echo "Done!"
