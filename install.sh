#!/usr/bin/env sh
set -eu

# batch-fast one-command installer for macOS / Linux
# Local usage:
#   ./install.sh
#   ./install.sh --project /path/to/repo
#   ./install.sh doctor
#   ./install.sh uninstall
# Remote usage:
#   curl -fsSL https://raw.githubusercontent.com/dalisoft/batch-fast/main/install.sh | sh

PLUGIN_NAME="batch-fast"
DEFAULT_REPO="https://github.com/dalisoft/batch-fast.git"
if [ -n "${HOME:-}" ]; then
  DEFAULT_TARGET="${HOME}/.gemini/config/plugins/${PLUGIN_NAME}"
else
  DEFAULT_TARGET=""
fi

if ! command -v bun >/dev/null 2>&1; then
  echo "Error: Bun >= 1.4.0 is required. Install Bun first: https://bun.com/" >&2
  exit 1
fi

BUN_VERSION="$(bun --version 2>/dev/null || true)"
BUN_MAJOR="${BUN_VERSION%%.*}"
BUN_REST="${BUN_VERSION#*.}"
BUN_MINOR="${BUN_REST%%.*}"
case "${BUN_MAJOR}${BUN_MINOR}" in
  ''|*[!0-9]*) BUN_MAJOR=0; BUN_MINOR=0 ;;
esac
if [ "${BUN_MAJOR}" -lt 1 ] || { [ "${BUN_MAJOR}" -eq 1 ] && [ "${BUN_MINOR}" -lt 4 ]; }; then
  echo "Error: Bun >= 1.4.0 is required (found ${BUN_VERSION:-unknown})." >&2
  exit 1
fi

# Bun reads .env and bunfig.toml (which can preload code) from the working directory. The
# installer is started with --no-env-file and the plugin's own, empty bunfig.toml instead.
# A checkout from before that file existed gets --no-env-file alone.
bun_config_arg() {
  if [ -f "$1/bunfig.toml" ]; then
    BUN_CONFIG_ARG="--config=$1/bunfig.toml"
  else
    BUN_CONFIG_ARG="--no-env-file"
  fi
}

HAS_SUBCMD=0
case "${1:-}" in
  install|update|config|mcp|mcp-config|uninstall|status|doctor|-h|--help)
    HAS_SUBCMD=1
    ;;
esac

# In `curl ... | sh`, $0 is the shell name rather than the installer path.
# Never infer a local plugin from the current workspace in that case.
# Explicit paths and `sh install.sh` remain supported on macOS / Linux.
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

# Verify plugin identity before running a local scripts/install.mjs. A different
# plugin in the current workspace must never be mistaken for batch-fast.
if [ -n "$SCRIPT_DIR" ] &&
   [ -f "${SCRIPT_DIR}/plugin.json" ] &&
   [ -f "${SCRIPT_DIR}/scripts/install.mjs" ] &&
   bun --no-env-file --cwd=/ -e 'const fs = require("node:fs"); try { if (JSON.parse(fs.readFileSync(process.argv[1], "utf8")).name !== "batch-fast") process.exit(1); } catch { process.exit(1); }' "${SCRIPT_DIR}/plugin.json"; then
  bun_config_arg "${SCRIPT_DIR}"
  if [ "${HAS_SUBCMD}" -eq 1 ]; then
    exec bun --no-env-file "${BUN_CONFIG_ARG}" "${SCRIPT_DIR}/scripts/install.mjs" "$@"
  else
    exec bun --no-env-file "${BUN_CONFIG_ARG}" "${SCRIPT_DIR}/scripts/install.mjs" install "$@"
  fi
fi

# Allow running doctor/status/uninstall directly against an existing install
if [ "${HAS_SUBCMD}" -eq 1 ] && [ "${1:-}" != "install" ] && [ -n "${DEFAULT_TARGET}" ] && [ -f "${DEFAULT_TARGET}/scripts/install.mjs" ]; then
  bun_config_arg "${DEFAULT_TARGET}"
  exec bun --no-env-file "${BUN_CONFIG_ARG}" "${DEFAULT_TARGET}/scripts/install.mjs" "$@"
fi

# Remote clone mode when executed via pipe (e.g. curl -fsSL ... | sh)
REPO_URL="${BATCH_FAST_REPO:-${DEFAULT_REPO}}"

if ! command -v git >/dev/null 2>&1; then
  echo "Error: git is required for remote installation." >&2
  exit 1
fi

TMP_CLONE="$(mktemp -d "${TMPDIR:-/tmp}/batch-fast-install.XXXXXX")"
cleanup() {
  rm -rf "${TMP_CLONE}"
}
trap cleanup EXIT INT TERM

echo "Cloning batch-fast from ${REPO_URL}..."
git clone --depth 1 "${REPO_URL}" "${TMP_CLONE}"

bun_config_arg "${TMP_CLONE}"
if [ "${HAS_SUBCMD}" -eq 1 ]; then
  bun --no-env-file "${BUN_CONFIG_ARG}" "${TMP_CLONE}/scripts/install.mjs" "$@"
else
  bun --no-env-file "${BUN_CONFIG_ARG}" "${TMP_CLONE}/scripts/install.mjs" install "$@"
fi
