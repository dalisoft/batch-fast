#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function defaultAssetName() {
  const osMap: Record<string, string> = {
    darwin: 'darwin',
    linux: 'linux',
    win32: 'windows'
  };
  const archMap: Record<string, string> = {
    arm64: 'arm64',
    x64: 'x64'
  };
  const osName = osMap[process.platform] || process.platform;
  const archName = archMap[process.arch] || process.arch;
  const ext = process.platform === 'win32' ? '.exe' : '';
  return `batch-fast-${osName}-${archName}-agy${ext}`;
}

const rawArgs = process.argv.slice(2);
let outDir = path.join(rootDir, 'bin-dist');
let assetName = defaultAssetName();
let skipSmoke = false;

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i] ?? '';
  if (arg === '--name' && i + 1 < rawArgs.length) {
    assetName = rawArgs[++i] ?? assetName;
  } else if (arg.startsWith('--name=')) {
    assetName = arg.slice('--name='.length);
  } else if (arg === '--out-dir' && i + 1 < rawArgs.length) {
    outDir = path.resolve(rawArgs[++i] ?? outDir);
  } else if (arg.startsWith('--out-dir=')) {
    outDir = path.resolve(arg.slice('--out-dir='.length));
  } else if (arg === '--skip-smoke') {
    skipSmoke = true;
  }
}

if (process.platform === 'win32' && !assetName.endsWith('.exe')) {
  assetName = `${assetName}.exe`;
}

const bunBin = process.env.BUN_BIN?.trim() || 'bun';
const bunCheck = spawnSync(bunBin, ['--version'], { encoding: 'utf8' });
if (bunCheck.error || bunCheck.status !== 0) {
  console.error(
    `Error: '${bunBin}' is required to build the AoT single-binary executable.`
  );
  process.exit(1);
}
const bunVersion = bunCheck.stdout.trim();

const outfile = path.join(outDir, assetName);
const entrypoint = path.join(rootDir, 'src', 'bin.ts');
await fs.mkdir(outDir, { recursive: true });

const compileArgs = [
  'build',
  '--compile',
  '--aot',
  '--trim',
  '--minify',
  '--no-compile-autoload-dotenv',
  '--no-compile-autoload-bunfig',
  `--outfile=${outfile}`,
  entrypoint
];

const start = Date.now();
console.log(
  `Bun ${bunVersion} | target=${process.platform}-${process.arch} | flags: ${compileArgs.slice(1, -1).join(' ')}`
);

const buildRes = spawnSync(bunBin, compileArgs, {
  cwd: rootDir,
  stdio: 'inherit'
});
if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1);
}

if (process.platform !== 'win32') {
  await fs.chmod(outfile, 0o755);
}

if (!skipSmoke) {
  const helpRes = spawnSync(outfile, ['--help'], {
    cwd: rootDir,
    encoding: 'utf8',
    timeout: 15_000
  });
  if (helpRes.status !== 0 || !helpRes.stdout.includes('Usage:')) {
    console.error(
      `Smoke test (--help) failed: status=${helpRes.status}\n${helpRes.stderr || helpRes.stdout}`
    );
    process.exit(1);
  }

  const initReq = `${JSON.stringify({
    id: 1,
    jsonrpc: '2.0',
    method: 'initialize',
    params: {
      capabilities: {},
      clientInfo: { name: 'release-smoke', version: '1.0' },
      protocolVersion: '2024-11-05'
    }
  })}\n`;

  const mcpRes = spawnSync(outfile, [], {
    cwd: rootDir,
    encoding: 'utf8',
    input: initReq,
    timeout: 15_000
  });
  if (mcpRes.status !== 0) {
    console.error(
      `Smoke test (MCP initialize) failed: status=${mcpRes.status}\n${mcpRes.stderr || mcpRes.stdout}`
    );
    process.exit(1);
  }

  const firstLine = (mcpRes.stdout || '').trim().split(/\r?\n/)[0] || '';
  let parsed:
    | {
        id?: unknown;
        result?: { serverInfo?: { name?: string; version?: string } };
      }
    | undefined;
  try {
    parsed = JSON.parse(firstLine);
  } catch (err) {
    console.error(
      `Smoke test (MCP initialize) returned invalid JSON: ${firstLine}\n${err}`
    );
    process.exit(1);
  }
  if (parsed?.id !== 1 || !parsed?.result?.serverInfo?.version) {
    console.error(
      `Smoke test (MCP initialize) unexpected payload: ${firstLine}`
    );
    process.exit(1);
  }
  console.log(
    `Smoke OK: ${parsed.result.serverInfo.name}@${parsed.result.serverInfo.version}`
  );
}

const binBuf = await fs.readFile(outfile);
const sha256 = createHash('sha256').update(binBuf).digest('hex');
const shaPath = `${outfile}.sha256`;
await fs.writeFile(shaPath, `${sha256}  ${assetName}\n`, 'utf8');

const mb = (binBuf.byteLength / (1024 * 1024)).toFixed(2);
const elapsed = ((Date.now() - start) / 1000).toFixed(2);
console.log(
  `Built ${path.relative(rootDir, outfile)} (${mb} MB, sha256=${sha256.slice(0, 12)}...) in ${elapsed}s`
);
