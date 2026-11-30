# Contributing to `batch-fast`

Thanks for contributing! `batch-fast` uses a protected **`main` + `dev`**
branching model so `main` stays releasable and safe for one-command installers
(`install.sh` / `install.ps1`) and direct `git clone` users.

## Branching Model

| Branch                      | Role                                            | Protection                                                                                                          |
|:----------------------------|:------------------------------------------------|:--------------------------------------------------------------------------------------------------------------------|
| `main`                      | Stable released code only (`vX.Y.Z` tags)       | Protected: PR + passing Linux/macOS/Windows CI & stress benchmark required; no direct push, force-push, or deletion |
| `dev`                       | Active integration branch for upcoming releases | Protected against deletion & force-push; default target for feature/fix PRs and Dependabot                          |
| `feat/*`, `fix/*`, `docs/*` | Short-lived topic branches branched from `dev`  | Automatically deleted after PR merge                                                                                |
| `hotfix/*`                  | Urgent production fixes branched from `main`    | PR into `main`, then back-merged into `dev`                                                                         |

## Submitting a Pull Request

1. Branch off `dev`:

   ```bash
   git checkout dev
   git pull origin dev
   git checkout -b fix/your-topic
   ```

2. Make your edits and rebuild the bundled runtime outputs if you touched
   `src/`:

   ```bash
   bun run typecheck
   bun run build
   bun run test
   ```

   If you also changed `plugin.json`, `mcp_config.json`, `hooks.json`, or
   `rules/AGENTS.md`, run:

   ```bash
   bun run validate
   ```

3. Open a PR targeting **`dev`**. CI will automatically verify Linux, macOS, and
   Windows (`verify (ubuntu-latest, Node 20/22/24)`,
   `verify (macos-latest, Node 20/22/24)`, `verify (windows-latest, Node 20)`),
   `dist/` bundle freshness, `install.sh` syntax, `install.ps1` PowerShell AST
   validation, and the 11-scenario stress suite (`stress`).

## Release Flow (Maintainers)

1. On `dev`, bump `version` in `package.json`, `plugin.json`, and
   `SERVER_VERSION` in `src/mcp-server-core.ts`, run `bun install` to refresh
   `bun.lock` if needed, add the `## [X.Y.Z] - YYYY-MM-DD` section to
   `CHANGELOG.md`, run
   `bun run typecheck && bun run lint && bun run build && bun run test && bun run validate && bun run bench:stress`,
   and commit.

2. Open a Release PR from `dev` → `main` and wait for all CI checks
   (`verify (ubuntu-latest, Node 20/22/24)`,
   `verify (macos-latest, Node 20/22/24)`, `verify (windows-latest, Node 20)`,
   and `stress`) to pass.

3. Merge using **Create a merge commit** (avoid Squash on `dev` → `main` so
   branch history stays aligned), pull the merged `main`, and push the tag
   `vX.Y.Z`:

   ```bash
   git checkout main && git pull origin main
   git tag vX.Y.Z && git push origin vX.Y.Z
   ```

   Pushing `vX.Y.Z` automatically triggers `.github/workflows/release-agy.yml`,
   which verifies the tag, checks version parity & tests, extracts notes from
   `CHANGELOG.md`, and publishes the GitHub Release (tags matching `v*` are
   protected once pushed).

4. Fast-forward/sync `dev` with `main`
   (`git checkout dev && git merge main && git push origin dev`) so the next
   release cycle stays conflict-free.

## Agent End-of-Turn Formatting & Release Rules

- After finishing **any** turn that creates or edits files, run:
  `bun run lint:fix && bun run lint && bun run typecheck` (runs Biome, rumdl,
  ls-lint, and TypeScript 7).
- If `src/` changed, also run `bun run build && bun run test` (and
  `bun run validate` if plugin manifests/hooks/rules changed).
- Project-scoped `.claude/settings.json` configures a `Stop` hook running
  `bun run lint:fix`, and `lefthook.yml` enforces `pre-commit` and `pre-push`
  checks locally.
- Use Conventional Commits (`feat:`, `fix:`, `perf:`, `BREAKING CHANGE:`) for
  automated SemVer releases via `.github/workflows/release-agy.yml`.

4. Fast-forward/sync `dev` with `main`
   (`git checkout dev && git merge main && git push origin dev`) so the next
   release cycle stays conflict-free.
