import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  listSearchableFiles,
  matchIgnoreRules,
  parseIgnoreFile,
} from "../src/utils/ignore-walk.js";

const HAS_RG = spawnSync("rg", ["--version"], { stdio: "ignore" }).status === 0;
const SUPPORTED_PLATFORM = process.platform !== "win32";
// The exclusions batch_search passes to ripgrep as `--glob=!**/<dir>/**`
const EXCLUDED_DIRS = [
  "node_modules",
  ".git",
  "dist",
  "build",
  "target",
  "coverage",
  "__pycache__",
  ".venv",
  ".next",
];

async function write(
  root: string,
  rel: string,
  content: string | Buffer = "needle\n",
): Promise<void> {
  const full = path.join(root, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content);
}

/** The files `rg --files` reports for `target` (relative to `cwd`), relative to the target. */
function rgFiles(
  cwd: string,
  target: string,
  opts: { typeGlob?: string; env?: NodeJS.ProcessEnv } = {},
): string[] {
  const rootSegments = target === "." ? [] : target.split("/");
  const args = ["--files", "--no-config", "--no-messages", "--max-filesize", "2M"];
  if (opts.typeGlob) args.push("--type-add", `agyfilter:${opts.typeGlob}`, "--type", "agyfilter");
  for (const dir of EXCLUDED_DIRS) {
    if (!rootSegments.includes(dir)) args.push(`--glob=!**/${dir}/**`);
  }
  args.push("--", target);
  const res = spawnSync("rg", args, { cwd, encoding: "utf8", env: opts.env ?? process.env });
  // 1 = no files
  assert.ok(res.status === 0 || res.status === 1, `rg --files failed: ${res.stderr}`);
  const prefix = target === "." ? "./" : `${target}/`;
  return res.stdout
    .split("\n")
    .filter(Boolean)
    .map((file) => {
      assert.ok(file.startsWith(prefix), `unexpected path ${file}`);
      return file.slice(prefix.length);
    })
    .sort();
}

async function ownFiles(
  cwd: string,
  target: string,
  opts: { typeGlob?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<string[] | { bail: string }> {
  const rootSegments = target === "." ? [] : target.split("/");
  const ext = opts.typeGlob ? opts.typeGlob.slice(1) : null;
  const res = await listSearchableFiles({
    root: path.resolve(cwd, target),
    cwd,
    excludedDirNames: EXCLUDED_DIRS.filter((dir) => !rootSegments.includes(dir)),
    typeMatcher: ext ? (name) => name.endsWith(ext) : undefined,
    env: opts.env,
    maxFiles: 10_000,
    maxDirs: 10_000,
    deadline: Date.now() + 30_000,
  });
  return res.ok ? [...res.files].sort() : { bail: res.reason };
}

describe("ignore file parsing", () => {
  const matches = (lines: string, rel: string, isDir = false): string => {
    const rules = parseIgnoreFile(lines);
    assert.ok(rules, `unsupported: ${JSON.stringify(lines)}`);
    return matchIgnoreRules(rules, rel, isDir);
  };

  it("applies gitignore globs to paths relative to the ignore file", () => {
    assert.equal(matches("*.log", "a.log"), "ignore");
    assert.equal(matches("*.log", "deep/dir/a.log"), "ignore");
    assert.equal(matches("*.log", "a.logs"), "none");
    assert.equal(matches("/a.log", "a.log"), "ignore");
    assert.equal(matches("/a.log", "x/a.log"), "none");
    assert.equal(matches("src/gen", "src/gen", true), "ignore");
    assert.equal(matches("src/gen", "x/src/gen", true), "none");
    assert.equal(matches("build/", "build", true), "ignore");
    assert.equal(matches("build/", "build", false), "none");
    assert.equal(matches("build/", "x/build", true), "ignore");
    assert.equal(matches("**/tmp", "a/b/tmp"), "ignore");
    assert.equal(matches("**/tmp", "tmp"), "ignore");
    assert.equal(matches("out/**", "out/a/b"), "ignore");
    assert.equal(matches("out/**", "out", true), "none");
    assert.equal(matches("a/**/z", "a/z"), "ignore");
    assert.equal(matches("a/**/z", "a/b/c/z"), "ignore");
    assert.equal(matches("a/**/z", "a/bz"), "none");
    assert.equal(matches("*.py[cod]", "m.pyc"), "ignore");
    assert.equal(matches("*.py[cod]", "m.py"), "none");
    assert.equal(matches("[!a-c].ts", "d.ts"), "ignore");
    assert.equal(matches("[!a-c].ts", "b.ts"), "none");
    assert.equal(matches("?.js", "a.js"), "ignore");
    assert.equal(matches("?.js", "ab.js"), "none");
    assert.equal(matches("a*b", "a/b"), "none");
    assert.equal(matches("\\#x", "#x"), "ignore");
    assert.equal(matches("a.b", "aXb"), "none");
  });

  it("lets the last matching line win and keeps comments and blank lines out", () => {
    assert.equal(matches("*.log\n!keep.log\n", "keep.log"), "whitelist");
    assert.equal(matches("!keep.log\n*.log\n", "keep.log"), "ignore");
    assert.equal(matches("# *.log\n\n   \n", "a.log"), "none");
    assert.equal(matches("*.log   \r\nx\r\n", "a.log"), "ignore");
  });

  it("refuses patterns it cannot reproduce exactly", () => {
    for (const line of [
      "*.{js,ts}",
      "a**b",
      "**",
      "[[:alpha:]].ts",
      "[a",
      "a\\",
      "a\\ ",
      "a\tb",
      "a//b",
      "a\\/b",
      "!",
      "/",
      "a/**/**/b",
    ]) {
      assert.equal(parseIgnoreFile(line), null, JSON.stringify(line));
    }
    assert.equal(parseIgnoreFile("\uFEFF*.log"), null);
  });
});

describe("searchable files match ripgrep", {
  skip: HAS_RG && SUPPORTED_PLATFORM ? false : "needs ripgrep on a POSIX system",
}, () => {
  let tmp = "";

  before(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "batch-fast-ignore-walk-")));
  });

  after(async () => {
    if (tmp) await fs.rm(tmp, { recursive: true, force: true });
  });

  const compare = async (
    cwd: string,
    target: string,
    opts: { typeGlob?: string; env?: NodeJS.ProcessEnv } = {},
  ): Promise<void> => {
    const own = await ownFiles(cwd, target, opts);
    assert.ok(Array.isArray(own), `unexpected refusal for ${target}: ${JSON.stringify(own)}`);
    assert.deepEqual(
      own,
      rgFiles(cwd, target, opts),
      `target ${target} ${JSON.stringify(opts.typeGlob ?? "")}`,
    );
  };

  it("hidden files, whitelists and type filters", async () => {
    const cwd = path.join(tmp, "hidden");
    await fs.mkdir(path.join(cwd, ".git"), { recursive: true });
    await write(cwd, ".gitignore", "!.keep.txt\n");
    for (const f of [".keep.txt", ".other.txt", ".hid.js", "a.js", ".hdir/in.js", "b.txt"])
      await write(cwd, f);
    await compare(cwd, ".");
    await compare(cwd, ".", { typeGlob: "*.js" });
    assert.deepEqual(await ownFiles(cwd, "."), [".keep.txt", "a.js", "b.txt"]);
    assert.deepEqual(await ownFiles(cwd, ".", { typeGlob: "*.js" }), [".hid.js", "a.js"]);
  });

  it("symlinks, default exclusions and an explicitly targeted excluded directory", async () => {
    const cwd = path.join(tmp, "links");
    for (const f of [
      "real/a.txt",
      "node_modules/pkg/i.js",
      "dist/out.js",
      "src/dist/deep.js",
      "src/a.ts",
    ])
      await write(cwd, f);
    await fs.symlink("real", path.join(cwd, "linkdir"));
    await fs.symlink("real/a.txt", path.join(cwd, "linkfile.txt"));
    await compare(cwd, ".");
    await compare(cwd, "src");
    await compare(cwd, "dist");
    await compare(cwd, "node_modules");
    assert.deepEqual(await ownFiles(cwd, "."), ["real/a.txt", "src/a.ts"]);
    assert.deepEqual(await ownFiles(cwd, "dist"), ["out.js"]);
  });

  it("git ignore files only inside a repository, other ignore files everywhere", async () => {
    const cwd = path.join(tmp, "nogit");
    await write(cwd, ".gitignore", "a.txt\n");
    await write(cwd, ".ignore", "b.txt\n");
    for (const f of ["a.txt", "b.txt", "c.txt", "sub/a.txt", "sub/b.txt"]) await write(cwd, f);
    await compare(cwd, ".");
    await compare(cwd, "sub");
    assert.deepEqual(await ownFiles(cwd, "."), ["a.txt", "c.txt", "sub/a.txt"]);
  });

  it("nested repositories, parent rules and precedence between ignore files", async () => {
    const cwd = path.join(tmp, "nested");
    await fs.mkdir(path.join(cwd, ".git", "info"), { recursive: true });
    await write(cwd, ".git/info/exclude", "excluded.txt\n# comment\n");
    await write(cwd, ".gitignore", "*.log\nsub/x.txt\na.txt\nb.txt\nc.txt\n/only-root.txt\n");
    await write(cwd, ".ignore", "!a.txt\nd.txt\n");
    await write(cwd, ".rgignore", "!d.txt\n!b.txt\n");
    await write(cwd, "sub/.gitignore", "!keep.log\nlocal.txt\n");
    for (const f of [
      "a.log",
      "a.txt",
      "b.txt",
      "c.txt",
      "d.txt",
      "e.txt",
      "excluded.txt",
      "only-root.txt",
      "sub/x.txt",
      "sub/y.txt",
      "sub/keep.log",
      "sub/drop.log",
      "sub/local.txt",
      "sub/only-root.txt",
      "sub/excluded.txt",
      "inner/b.log",
      "inner/c.txt",
      "inner/sub/x.txt",
    ]) {
      await write(cwd, f);
    }
    await fs.mkdir(path.join(cwd, "inner", ".git"), { recursive: true });
    await compare(cwd, ".");
    await compare(cwd, "sub");
    await compare(cwd, "inner");
    await compare(cwd, "inner/sub");
    const all = await ownFiles(cwd, ".");
    assert.ok(Array.isArray(all));
    // Inside the nested repository the outer .gitignore no longer applies
    assert.ok(all.includes("inner/b.log") && all.includes("inner/sub/x.txt"));
    assert.ok(
      all.includes("sub/keep.log") &&
        !all.includes("sub/drop.log") &&
        !all.includes("sub/excluded.txt"),
    );
  });

  it("the exclude file of a linked work tree", async () => {
    const base = path.join(tmp, "worktree");
    await write(base, "main/.git/info/exclude", "from-exclude.txt\n");
    await write(base, "main/.git/worktrees/wt/commondir", "../..\n");
    await write(base, "wt/.git", `gitdir: ${path.join(base, "main/.git/worktrees/wt")}\n`);
    await write(base, "wt/.gitignore", "from-gitignore.txt\n");
    for (const f of [
      "wt/from-exclude.txt",
      "wt/from-gitignore.txt",
      "wt/kept.txt",
      "wt/src/from-exclude.txt",
    ])
      await write(base, f);
    const cwd = path.join(base, "wt");
    await compare(cwd, ".");
    assert.deepEqual(await ownFiles(cwd, "."), ["kept.txt"]);
  });

  it("the global excludes file named by the git config", async () => {
    const base = path.join(tmp, "global");
    const home = path.join(base, "home");
    await write(home, ".gitconfig", "[user]\n\tname = x\n[core]\n\texcludesFile = ~/gi\n");
    await write(home, "gi", "*.tmp\n/src/skip.txt\n");
    const cwd = path.join(base, "repo");
    await fs.mkdir(path.join(cwd, ".git"), { recursive: true });
    for (const f of ["a.tmp", "src/skip.txt", "src/keep.txt", "skip.txt", "src/b.tmp"])
      await write(cwd, f);
    const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: "" };
    await compare(cwd, ".", { env });
    await compare(cwd, "src", { env });
    assert.deepEqual(await ownFiles(cwd, ".", { env }), ["skip.txt", "src/keep.txt"]);

    // The default location, when the config names none
    const home2 = path.join(base, "home2");
    await write(home2, ".config/git/ignore", "skip.txt\n");
    const env2 = { ...process.env, HOME: home2, XDG_CONFIG_HOME: "" };
    await compare(cwd, ".", { env: env2 });
    // Outside a repository the global file does not apply
    const plain = path.join(base, "plain");
    await write(plain, "a.tmp");
    await compare(plain, ".", { env });
  });

  it("steps aside for what it cannot reproduce", async () => {
    const cwd = path.join(tmp, "refuse");
    await fs.mkdir(path.join(cwd, ".git"), { recursive: true });
    await write(cwd, ".gitignore", "*.{js,ts}\n");
    await write(cwd, "a.js");
    const res = await ownFiles(cwd, ".");
    assert.ok(!Array.isArray(res));
    assert.match(res.bail, /outside the supported subset/);

    const big = path.join(tmp, "big");
    for (let i = 0; i < 30; i++) await write(big, `f${i}.txt`);
    const limited = await listSearchableFiles({
      root: big,
      cwd: big,
      maxFiles: 10,
      maxDirs: 10,
      deadline: Date.now() + 30_000,
    });
    assert.deepEqual(limited, {
      ok: false,
      reason: "the tree is too large for the in-process search",
      tooLarge: true,
    });

    const outside = await listSearchableFiles({
      root: big,
      cwd,
      maxFiles: 10,
      maxDirs: 10,
      deadline: Date.now() + 30_000,
    });
    assert.equal(outside.ok, false);
  });

  it("random trees and ignore files", async () => {
    // Deterministic generator: every run checks the same trees
    let seed = 0x2f6e2b1;
    const rand = (): number => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
    const DIRS = [
      "src",
      "lib",
      "a",
      "b",
      "docs",
      "build",
      "dist",
      "node_modules",
      ".hidden",
      ".cfg",
      "out",
      "tmp",
      "x y",
      "gen",
    ];
    const FILES = [
      "a.ts",
      "b.js",
      "c.py",
      "d.log",
      "e.txt",
      ".env",
      ".hid.js",
      "Makefile",
      "f.pyc",
      "g.tmp",
      "README.md",
      "x.min.js",
      "tmp",
      "out",
    ];
    const NAMES = [...DIRS, ...FILES];
    const pattern = (): string => {
      const base = pick([
        () => pick(NAMES),
        () => `*.${pick(["ts", "js", "py", "log", "txt", "tmp", "md"])}`,
        () => `/${pick(NAMES)}`,
        () => `${pick(DIRS)}/`,
        () => `${pick(DIRS)}/${pick(NAMES)}`,
        () => `**/${pick(NAMES)}`,
        () => `${pick(DIRS)}/**`,
        () => `${pick(DIRS)}/**/${pick(FILES)}`,
        () => `*.py[cod]`,
        () => `[a-c].*`,
        () => `[!a-c].ts`,
        () => `?.js`,
        () => `${pick(DIRS)}/*.${pick(["ts", "js", "txt"])}`,
        () => `/${pick(DIRS)}/${pick(DIRS)}/`,
        () => `.*`,
        () => `*`,
        () => `x\\ y`,
      ])();
      return (rand() < 0.3 ? "!" : "") + base + (rand() < 0.1 ? "   " : "");
    };
    const ignoreFile = (): string =>
      Array.from({ length: 1 + Math.floor(rand() * 5) }, () =>
        rand() < 0.15 ? pick(["# note", "", "\\#x"]) : pattern(),
      ).join(rand() < 0.2 ? "\r\n" : "\n") + "\n";

    let compared = 0;
    for (let n = 0; n < 60; n++) {
      const cwd = path.join(tmp, `rand-${n}`);
      await fs.mkdir(cwd, { recursive: true });
      const dirs = [""];
      for (let i = 0; i < 6 + Math.floor(rand() * 8); i++) {
        const parent = pick(dirs);
        if (parent.split("/").length > 3) continue;
        const dir = parent ? `${parent}/${pick(DIRS)}` : pick(DIRS);
        if (!dirs.includes(dir)) dirs.push(dir);
      }
      for (const dir of dirs) {
        await fs.mkdir(path.join(cwd, dir), { recursive: true });
        for (let i = 0; i < 1 + Math.floor(rand() * 5); i++) {
          const name = pick(FILES);
          // A file must not replace a directory of the same name
          if (dirs.includes(dir ? `${dir}/${name}` : name)) continue;
          await write(cwd, dir ? `${dir}/${name}` : name);
        }
        if (rand() < 0.3) await write(cwd, path.posix.join(dir, ".gitignore"), ignoreFile());
        if (rand() < 0.12) await write(cwd, path.posix.join(dir, ".ignore"), ignoreFile());
        if (rand() < 0.08) await write(cwd, path.posix.join(dir, ".rgignore"), ignoreFile());
        if (dir === "" ? rand() < 0.8 : rand() < 0.1) {
          await fs.mkdir(path.join(cwd, dir, ".git", "info"), { recursive: true });
          if (rand() < 0.4)
            await write(cwd, path.posix.join(dir, ".git/info/exclude"), ignoreFile());
        }
      }
      const targets = [
        ".",
        ...dirs.filter((d) => d && !d.split("/").some((seg) => seg.startsWith("."))).slice(0, 3),
      ];
      for (const target of targets) {
        for (const typeGlob of [undefined, "*.js"]) {
          await compare(cwd, target, { typeGlob });
          compared += 1;
        }
      }
    }
    assert.ok(compared >= 200, `only ${compared} comparisons ran`);
  });
});
