#!/usr/bin/env node
// Compatibility entry point: older updaters, hooks and docs call
// scripts/install.mjs. The installer source is scripts/install.ts and is
// bundled to dist/install.mjs by `bun run build`.
import '../dist/install.mjs';
