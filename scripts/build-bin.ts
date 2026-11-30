#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'bin-dist');

const rawArgs = process.argv.slice(2);
let target = '';
let outName = 'batch-fast';

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i] ?? '';
  if (arg === '--target' && i + 1 < rawArgs.length) {
    target = rawArgs[++i] ?? target;
  } else if (arg.startsWith('--target=')) {
    target = arg.slice('--target='.length);
  } else if (arg === '--outfile' && i + 1 < rawArgs.length) {
    outName = rawArgs[++i] ?? outName;
  } else if (arg.startsWith('--outfile=')) {
    outName = arg.slice('--outfile='.length);
  }
}

const bunBin = process.env.BUN_BIN?.trim() || 'bun';
const bunCheck = spawnSync(bunBin, ['--version'], { encoding: 'utf8' });
if (bunCheck.error || bunCheck.status !== 0) {
  console.error(
    `Error: '${bunBin}' is required to build the single-binary executable.`
  );
  process.exit(1);
}

const helpRes = spawnSync(bunBin, ['build', '--help'], { encoding: 'utf8' });
const helpText = `${helpRes.stdout || ''}\n${helpRes.stderr || ''}`;

const hasAot = /\s--aot\b/.test(helpText);
const hasTrim = /\s--trim\b/.test(helpText);

const compileArgs = [
  'build',
  '--compile',
  hasAot ? '--aot' : '--bytecode',
  '--minify',
  '--no-compile-autoload-dotenv',
  '--no-compile-autoload-bunfig'
];

if (hasTrim) {
  compileArgs.push('--trim');
}
if (target) {
  compileArgs.push(`--target=${target}`);
}

const isWinTarget =
  target.includes('windows') || (!target && process.platform === 'win32');
const finalOutName =
  isWinTarget && !outName.endsWith('.exe') ? `${outName}.exe` : outName;
const outfile = path.isAbsolute(finalOutName)
  ? finalOutName
  : path.join(outDir, finalOutName);

await fs.mkdir(path.dirname(outfile), { recursive: true });
compileArgs.push(`--outfile=${outfile}`, path.join(rootDir, 'src', 'bin.ts'));

const start = Date.now();
console.log(
  `Bun ${bunCheck.stdout.trim()} | flags: ${compileArgs.slice(1, -1).join(' ')}`
);
const res = spawnSync(bunBin, compileArgs, {
  cwd: rootDir,
  stdio: 'inherit'
});
if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

const stat = await fs.stat(outfile);
const mb = (stat.size / (1024 * 1024)).toFixed(2);
const elapsed = ((Date.now() - start) / 1000).toFixed(2);
console.log(
  `Built ${path.relative(rootDir, outfile)} (${mb} MB) in ${elapsed}s`
);
