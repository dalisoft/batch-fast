# Security Policy

## Supported Versions

Security fixes are applied to the latest release and the `main` branch:

| Version | Supported |
| :--- | :---: |
| `main` / latest `0.3.x` | :white_check_mark: |
| `< 0.3.0` | :x: |

## Security Model

`batch-fast` is designed to be auditable and minimally privileged:

- **Zero runtime dependencies** — pre-built, unminified single-file ESM bundles in `dist/`.
- **100% local execution** — the MCP server runs over local Stdio (`bun dist/mcp-server.mjs`) and never sends source code, transcripts, or prompts to any third-party endpoint.
- **Read-only Git allowlist** — `batch_search` strictly restricts `git` queries to an allowlist of read-only subcommands and blocks flag injection (`-c`, `--git-dir`, `--ext-diff`, `--no-index`, etc.).
- **Policy-compliant** — does not intercept, bypass, or modify the native permissions, checkpoints, or safety gates of any supported agent (Antigravity, Claude Code, Claude Desktop, Codex, OpenCode, Pi).
- **Optional no-shell edits** — `--disable-verify` / `BATCH_FAST_DISABLE_VERIFY=1` removes `apply_edits` `verify` from the schema and rejects calls that still pass it.
- **Trusted plugin resolution** — the `SessionStart` launcher never loads code from the session's working directory and requires a `plugin.json` named `batch-fast`.
- **Optional auto-updater (Antigravity only)** — accepts only canonical `https://github.com/<owner>/<repo>` update sources unless `BATCH_FAST_ALLOW_CUSTOM_REPO=1` is set, checks GitHub Releases over HTTPS only (strictly `github.com` / `api.github.com` / `objects.githubusercontent.com`), stages updates in an isolated temp directory, runs an MCP smoke test before atomic swap, and can be disabled with `BATCH_FAST_AUTO_UPDATE=off` (or `0`).

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for suspected security vulnerabilities.

Instead, report vulnerabilities privately via **GitHub Security Advisories**:

- <https://github.com/dalisoft/batch-fast/security/advisories/new>

Include reproduction steps, affected file paths or commit SHA, and potential impact. You can expect an initial acknowledgment within 72 hours and a coordinated disclosure once a fix is verified and released.
