#!/usr/bin/env bun
// Builds batch-fast as one standalone executable with Bun (no Node.js or Bun needed to run it).
//
//   bun scripts/build-bin.mjs [--outfile <path>] [--no-aot] [--target <bun-target>] [--bun <path>]
//
// With a Bun that has the ahead-of-time compiler (`bun build --compile --aot`, canary at the time
// of writing) the program is compiled to machine code and unused runtime APIs are trimmed
// (`--trim`). Otherwise, or with --no-aot, it falls back to a JIT executable with a bytecode
// cache. AoT builds only target the platform they run on; --target implies --no-aot.
//
// The executable never reads `.env` or `bunfig.toml` from the directory it is started in: it runs
// inside arbitrary repositories and must not pick up their environment.
import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { outfile: undefined, aot: true, target: undefined, bun: "bun" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const takeValue = (name) => {
      const eq = `${name}=`;
      if (arg.startsWith(eq)) return arg.slice(eq.length);
      const next = argv[++i];
      if (next === undefined) fail(`Missing value after ${name}.`);
      return next;
    };
    if (arg === "--no-aot") opts.aot = false;
    else if (arg === "--outfile" || arg.startsWith("--outfile="))
      opts.outfile = takeValue("--outfile");
    else if (arg === "--target" || arg.startsWith("--target=")) opts.target = takeValue("--target");
    else if (arg === "--bun" || arg.startsWith("--bun=")) opts.bun = takeValue("--bun");
    else if (arg === "-h" || arg === "--help") {
      console.log(
        "Usage: bun scripts/build-bin.mjs [--outfile <path>] [--no-aot] [--target <bun-target>] [--bun <path>]",
      );
      process.exit(0);
    } else fail(`Unknown argument ${JSON.stringify(arg)}.`);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

const versionRun = spawnSync(opts.bun, ["--revision"], { encoding: "utf8" });
if (versionRun.error || versionRun.status !== 0) {
  fail(`Bun was not found (${opts.bun}). Install it from https://bun.com or pass --bun <path>.`);
}
const bunVersion = versionRun.stdout.trim();

const helpRun = spawnSync(opts.bun, ["build", "--help"], { encoding: "utf8" });
const help = `${helpRun.stdout ?? ""}${helpRun.stderr ?? ""}`;
const supports = (flag) => new RegExp(`(^|\\s)${flag}(\\s|=|,|$)`, "m").test(help);

const aotAvailable = supports("--aot");
const useAot = opts.aot && !opts.target && aotAvailable;

const platformTag = opts.target
  ? opts.target.replace(/^bun-/, "")
  : `${process.platform}-${process.arch}`;
const isWindowsTarget = opts.target
  ? opts.target.includes("windows")
  : process.platform === "win32";
const outfile = path.resolve(
  opts.outfile ??
    path.join(rootDir, "dist-bin", `batch-fast-${platformTag}${isWindowsTarget ? ".exe" : ""}`),
);
await fs.mkdir(path.dirname(outfile), { recursive: true });

const args = ["build", "--compile", path.join(rootDir, "src", "bin.ts"), "--outfile", outfile];
for (const flag of ["--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig"]) {
  if (!supports(flag)) fail(`This Bun (${bunVersion}) lacks ${flag}; use a newer version.`);
  args.push(flag);
}
if (opts.target) args.push(`--target=${opts.target}`);

let mode;
if (useAot) {
  args.push("--aot");
  mode = "ahead-of-time (machine code, no JIT)";
  if (supports("--trim")) {
    args.push("--trim");
    mode += ", trimmed";
  }
  // The code base never generates code from strings (test/bin.test.ts checks the sources);
  // make that a guarantee of the binary as well
  if (supports("--disallow-code-generation-from-strings")) {
    args.push("--disallow-code-generation-from-strings");
    mode += ", code generation from strings disabled";
  }
} else {
  args.push("--minify", "--bytecode");
  mode = "JIT with bytecode cache";
  if (opts.aot && !opts.target && !aotAvailable) {
    console.log(`Note: Bun ${bunVersion} has no --aot; building a JIT executable instead.`);
  }
  if (opts.target && opts.aot && aotAvailable) {
    console.log("Note: ahead-of-time builds cannot cross-compile; building a JIT executable.");
  }
}

// Bun assembles the executable in a `.<hash>.bun-build` file in the working directory and can
// leave it behind (about the size of the executable); remove the ones this run created
const listBuildTemps = async () =>
  new Set((await fs.readdir(rootDir)).filter((name) => /^\..+\.bun-build$/.test(name)));
const tempsBefore = await listBuildTemps();

const started = Date.now();
const build = spawnSync(opts.bun, args, { cwd: rootDir, stdio: ["ignore", "inherit", "inherit"] });
for (const name of await listBuildTemps()) {
  if (!tempsBefore.has(name)) await fs.rm(path.join(rootDir, name), { force: true });
}
if (build.error || build.status !== 0) {
  fail(`bun ${args.join(" ")} failed${build.status !== null ? ` (exit ${build.status})` : ""}.`);
}

const stat = await fs.stat(outfile);
console.log(
  `Built ${outfile.startsWith(rootDir + path.sep) ? path.relative(rootDir, outfile) : outfile} (${(stat.size / 1024 / 1024).toFixed(1)} MB, ${mode}, Bun ${bunVersion}, ${((Date.now() - started) / 1000).toFixed(1)}s)`,
);
