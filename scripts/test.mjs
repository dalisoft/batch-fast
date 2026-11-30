import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const testDir = path.join(rootDir, "test");
const tmpDir = path.join(rootDir, ".tmp");
const tmpOutDir = path.join(tmpDir, "tests");

if (!process.versions.bun) {
  console.error(
    "Run the tests with Bun (bun scripts/test.mjs): the suite is bundled with Bun's bundler. Add --node to run the bundled suite with Node.js.",
  );
  process.exit(1);
}
// `--node` runs the bundled suite with `node --test` instead of `bun test`: the bundles in dist/
// also have to work on Node.js (Claude Desktop starts the server with its own Node.js)
const onNode = process.argv.includes("--node");

const entries = (await fs.readdir(testDir)).filter((f) => f.endsWith(".test.ts")).sort();

if (entries.length === 0) {
  console.error("No test files found in test/");
  process.exit(1);
}

// Run the suite with an empty throw-away home so a contributor's own setup cannot change the
// results: global and system git config (commit/tag signing, hooks, status settings), config
// injected through GIT_CONFIG_* variables, global ignore files (which ripgrep reads as well),
// local batch-fast switches (BATCH_FAST_AUTO_UPDATE, BATCH_FAST_UPDATE_CHANNEL, ...), and
// Antigravity/plugin host context (GEMINI_HOME, PLUGIN_ROOT, AGY_PLUGIN_ROOT, ANTIGRAVITY_*)
// are not inherited.
// Names are matched case-insensitively so Windows duplicates such as `Home` + `HOME` cannot survive.
const DROPPED_ENV = new RegExp(
  `^(?:${[
    "BATCH_FAST_.*",
    "NODE_USE_ENV_PROXY",
    "HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|XDG_CONFIG_HOME",
    "GEMINI_HOME|PLUGIN_ROOT|AGY_PLUGIN_ROOT|ANTIGRAVITY_.*",
    "GIT_CONFIG_(?:GLOBAL|SYSTEM|NOSYSTEM|PARAMETERS|COUNT|KEY_.*|VALUE_.*)",
    // Exported by git inside hooks: they would point fixture repositories at the contributor's own
    "GIT_(?:DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|PREFIX)",
  ].join("|")})$`,
  "i",
);

let testHome = "";
let status = 1;
try {
  await fs.rm(tmpOutDir, { recursive: true, force: true });
  await fs.mkdir(tmpOutDir, { recursive: true });

  const outFiles = [];
  for (const file of entries) {
    const outFile = path.join(tmpOutDir, file.replace(/\.ts$/, ".mjs"));
    const result = await Bun.build({
      entrypoints: [path.join(testDir, file)],
      outdir: tmpOutDir,
      naming: path.basename(outFile),
      target: "node",
      format: "esm",
      sourcemap: "inline",
    });
    if (!result.success) {
      for (const log of result.logs) console.error(log);
      throw new Error(`could not bundle ${file}`);
    }
    outFiles.push(outFile);
  }

  // The tests are written against `node:test`. Bun runs them with its own runner (`bun test`),
  // Node.js with `node --test`; the suite passes on both.
  let testArgs;
  if (!onNode) {
    // Bun stops a test after 5 s by default; the differential search tests run longer
    testArgs = ["test", "--timeout", "120000", ...outFiles];
  } else {
    const nodeVersion = spawnSync("node", ["--version"], { encoding: "utf8" });
    if (nodeVersion.status !== 0) throw new Error("--node needs Node.js on PATH");
    const [nodeMajor, nodeMinor] = nodeVersion.stdout
      .trim()
      .replace(/^v/, "")
      .split(".")
      .map(Number);
    const supportsTestConcurrency = nodeMajor > 20 || (nodeMajor === 20 && nodeMinor >= 10);
    const envConcurrency = Number.parseInt(process.env.BATCH_FAST_TEST_CONCURRENCY ?? "", 10);
    const concurrencyArgs = supportsTestConcurrency
      ? Number.isInteger(envConcurrency) && envConcurrency > 0
        ? [`--test-concurrency=${envConcurrency}`]
        : !process.env.CI && process.platform === "win32"
          ? ["--test-concurrency=2"]
          : []
      : [];
    testArgs = ["--test", ...concurrencyArgs, ...outFiles];
  }

  testHome = await fs.mkdtemp(path.join(os.tmpdir(), "batch-fast-test-home-"));
  await fs.writeFile(path.join(testHome, ".gitconfig"), "[safe]\n\tdirectory = *\n", "utf8");
  const testEnv = { ...process.env };
  for (const key of Object.keys(testEnv)) {
    if (DROPPED_ENV.test(key)) delete testEnv[key];
  }
  testEnv.HOME = testHome;
  testEnv.USERPROFILE = testHome;
  testEnv.GIT_CONFIG_NOSYSTEM = "1";
  if (process.platform === "win32") {
    const drive = path.parse(testHome).root.replace(/[\\/]+$/, "");
    testEnv.HOMEDRIVE = drive;
    testEnv.HOMEPATH = testHome.slice(drive.length);
  }
  const res = spawnSync(onNode ? "node" : process.execPath, testArgs, {
    cwd: rootDir,
    env: testEnv,
    stdio: "inherit",
  });
  status = res.status ?? 1;
} finally {
  if (testHome) {
    await fs.rm(testHome, { recursive: true, force: true }).catch(() => {});
  }
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
}

process.exit(status);
