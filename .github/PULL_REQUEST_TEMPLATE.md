## Summary

<!-- Briefly explain what this PR changes and why. Link related issues (e.g. Fixes #123). -->

## Checklist

- [ ] Target branch is `dev` (only release PRs from `dev` or urgent `hotfix/*` PRs target `main`)
- [ ] Ran `bun run typecheck`
- [ ] Ran `bun run build` and committed updated `dist/*.mjs` bundles (if `src/` changed)
- [ ] Ran `bun run test` (and `bun run validate` if `plugin.json` / `hooks.json` / `mcp_config.json` / `rules/` changed; `claude plugin validate .` if `.claude-plugin/` changed)
- [ ] Added or updated unit tests for new behavior or bug fixes
