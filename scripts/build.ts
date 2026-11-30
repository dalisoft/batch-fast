import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const entrypoints = [
  {
    banner:
      '#!/usr/bin/env node\n// agy-fast MCP Stdio Server (bundled zero-dependency ESM)\n',
    executable: true,
    in: path.join(rootDir, 'src', 'mcp-server.ts'),
    out: path.join(distDir, 'mcp-server.mjs')
  },
  {
    banner: '// agy-fast SessionStart Hook (bundled zero-dependency ESM)\n',
    in: path.join(rootDir, 'src', 'session-start.ts'),
    out: path.join(distDir, 'session-start.mjs')
  },
  {
    banner:
      '#!/usr/bin/env node\n// agy-fast Offline Transcript Benchmark CLI\n',
    executable: true,
    in: path.join(rootDir, 'src', 'benchmark.ts'),
    out: path.join(distDir, 'benchmark.mjs')
  },
  {
    banner:
      '#!/usr/bin/env node\n// agy-fast Background & CLI Auto-Updater (zero-dependency ESM)\n',
    executable: true,
    in: path.join(rootDir, 'src', 'updater.ts'),
    out: path.join(distDir, 'updater.mjs')
  },
  {
    banner: '// agy-fast Pi (pi.dev) Extension (bundled zero-dependency ESM)\n',
    in: path.join(rootDir, 'src', 'adapters', 'pi-extension.ts'),
    out: path.join(distDir, 'pi-extension.mjs')
  },
  {
    banner: '// agy-fast OpenCode V2 Plugin (bundled zero-dependency ESM)\n',
    in: path.join(rootDir, 'src', 'adapters', 'opencode-plugin.ts'),
    out: path.join(distDir, 'opencode-plugin.mjs')
  },
  {
    banner:
      '#!/usr/bin/env node\n// agy-fast installer CLI (bundled zero-dependency ESM)\n',
    executable: true,
    in: path.join(rootDir, 'scripts', 'install.ts'),
    out: path.join(distDir, 'install.mjs')
  }
];

await fs.mkdir(distDir, { recursive: true });

for (const entry of entrypoints) {
  const result = await Bun.build({
    entrypoints: [entry.in],
    format: 'esm',
    minify: false,
    sourcemap: 'none',
    target: 'node'
  });

  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }

  const artifact = result.outputs[0];
  if (!artifact) {
    console.error(`No build output produced for ${entry.in}`);
    process.exit(1);
  }

  const rawText = await artifact.text();
  const body = rawText.replace(/^#![^\n]*\r?\n/, '');
  await fs.writeFile(entry.out, `${entry.banner}${body}`, 'utf8');

  if (entry.executable && process.platform !== 'win32') {
    await fs.chmod(entry.out, 0o755);
  }
  const stat = await fs.stat(entry.out);
  const rel = path.relative(rootDir, entry.out);
  console.log(`Built ${rel} (${(stat.size / 1024).toFixed(1)} KB)`);
}
