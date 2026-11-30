#!/usr/bin/env bun
// Installs the lefthook git hooks (lefthook.yml) when a contributor runs `bun install` in a clone
// of this repository (the "prepare" script). It never fails the install, and it does nothing when:
//   - LEFTHOOK=0 or CI is set,
//   - the package is not the top level of its own git checkout (installed as a dependency, from a
//     tarball, or inside another project's repository, whose hooks are not ours to change),
//   - git already uses another hooks directory (core.hooksPath): that setup belongs to the user,
//   - lefthook is not installed (production installs skip dev dependencies).
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function skip(reason) {
  if (reason) console.log(`git hooks not installed: ${reason}`);
  process.exit(0);
}

function git(...args) {
  const res = spawnSync("git", args, { cwd: rootDir, encoding: "utf8" });
  return res.status === 0 ? res.stdout.trim() : "";
}

if (process.env.LEFTHOOK === "0" || process.env.CI) skip("");

const topLevel = git("rev-parse", "--show-toplevel");
if (!topLevel || realpathSync(topLevel) !== realpathSync(rootDir)) skip("");

const hooksPath = git("config", "--get", "core.hooksPath");
if (hooksPath) {
  skip(
    `core.hooksPath is set to ${hooksPath}; run \`bunx lefthook install\` yourself if you want them`,
  );
}

const lefthook = path.join(
  rootDir,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "lefthook.exe" : "lefthook",
);
if (!existsSync(lefthook)) skip("");

const res = spawnSync(lefthook, ["install"], { cwd: rootDir, stdio: "inherit" });
if (res.status !== 0) skip("lefthook install failed");
