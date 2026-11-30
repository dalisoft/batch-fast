import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const installBinSh = path.join(rootDir, 'install.sh');

const isPosix = process.platform !== 'win32';

function hostAssetName(): string {
  const osName = process.platform === 'darwin' ? 'darwin' : 'linux';
  const archName = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `batch-fast-${osName}-${archName}-agy`;
}

describe('install-bin.sh standalone binary & MCP installer', () => {
  it('passes POSIX sh -n syntax check', { skip: !isPosix }, () => {
    const res = spawnSync('sh', ['-n', installBinSh], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
  });

  it('downloads binary, verifies SHA-256, installs to ~/.local/bin/batch-fast, and merges MCP configs for selected --agent list', {
    skip: !isPosix
  }, async () => {
    const tmpRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), 'batch-fast-install-bin-test-')
    );
    try {
      const homeDir = path.join(tmpRoot, 'home');
      const distDir = path.join(tmpRoot, 'dist-server');
      await fs.mkdir(homeDir, { recursive: true });
      await fs.mkdir(distDir, { recursive: true });

      // Pre-seed existing configs to verify non-destructive merge
      await fs.writeFile(
        path.join(homeDir, '.claude.json'),
        `${JSON.stringify({ mcpServers: { existing: { args: [], command: 'foo' } }, theme: 'dark' }, null, 2)}\n`,
        'utf8'
      );
      await fs.mkdir(path.join(homeDir, '.codex'), { recursive: true });
      await fs.writeFile(
        path.join(homeDir, '.codex', 'config.toml'),
        'model = "o3"\n\n[mcp_servers.other]\ncommand = "other"\n',
        'utf8'
      );

      const asset = hostAssetName();
      const fakeBinBody = '#!/bin/sh\necho "Usage: batch-fast"\n';
      const sha = createHash('sha256').update(fakeBinBody).digest('hex');
      await fs.writeFile(path.join(distDir, asset), fakeBinBody, 'utf8');
      await fs.writeFile(
        path.join(distDir, `${asset}.sha256`),
        `${sha}  ${asset}\n`,
        'utf8'
      );

      const res = spawnSync(
        'sh',
        [
          installBinSh,
          '--agent',
          'claude,antigravity,codex,opencode,cursor,windsurf,zed,pi'
        ],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            BATCH_FAST_DOWNLOAD_URL: `file://${distDir}`,
            HOME: homeDir
          }
        }
      );

      assert.equal(
        res.status,
        0,
        `stderr:\n${res.stderr}\nstdout:\n${res.stdout}`
      );

      const installedBin = path.join(homeDir, '.local', 'bin', 'batch-fast');
      const stat = await fs.stat(installedBin);
      assert.ok(
        (stat.mode & 0o111) !== 0,
        'installed binary should be executable'
      );

      // Verify claude non-destructive JSON merge
      const claudeCfg = JSON.parse(
        await fs.readFile(path.join(homeDir, '.claude.json'), 'utf8')
      );
      assert.equal(claudeCfg.theme, 'dark');
      assert.equal(claudeCfg.mcpServers.existing.command, 'foo');
      assert.equal(claudeCfg.mcpServers['batch-fast'].command, installedBin);

      // Verify antigravity
      const agyCfg = JSON.parse(
        await fs.readFile(
          path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
          'utf8'
        )
      );
      assert.equal(agyCfg.mcpServers['batch-fast'].command, installedBin);

      // Verify codex TOML merge preserved existing sections
      const codexToml = await fs.readFile(
        path.join(homeDir, '.codex', 'config.toml'),
        'utf8'
      );
      assert.ok(codexToml.includes('model = "o3"'));
      assert.ok(codexToml.includes('[mcp_servers.other]'));
      assert.ok(codexToml.includes('[mcp_servers.batch-fast]'));
      assert.ok(codexToml.includes(`command = "${installedBin}"`));

      // Verify opencode
      const ocCfg = JSON.parse(
        await fs.readFile(
          path.join(homeDir, '.config', 'opencode', 'opencode.json'),
          'utf8'
        )
      );
      assert.equal(ocCfg.mcp.servers['batch-fast'].type, 'local');
      assert.deepEqual(ocCfg.mcp.servers['batch-fast'].command, [installedBin]);
      assert.equal(ocCfg.mcp.servers['batch-fast'].disabled, false);
      assert.equal(ocCfg.mcp['batch-fast'], undefined);
      assert.equal('enabled' in ocCfg.mcp.servers['batch-fast'], false);

      // Verify pi
      const piCfg = JSON.parse(
        await fs.readFile(
          path.join(homeDir, '.pi', 'agent', 'mcp.json'),
          'utf8'
        )
      );
      assert.deepEqual(piCfg.mcpServers['batch-fast'], {
        args: [],
        command: installedBin
      });

      // Verify zed
      const zedCfg = JSON.parse(
        await fs.readFile(
          path.join(homeDir, '.config', 'zed', 'settings.json'),
          'utf8'
        )
      );
      assert.equal(
        zedCfg.context_servers['batch-fast'].command.path,
        installedBin
      );

      // Verify --uninstall removes the binary
      const unRes = spawnSync('sh', [installBinSh, '--uninstall'], {
        encoding: 'utf8',
        env: { ...process.env, HOME: homeDir }
      });
      assert.equal(unRes.status, 0, unRes.stderr);
      await assert.rejects(() => fs.stat(installedBin));
    } finally {
      await fs.rm(tmpRoot, { force: true, recursive: true });
    }
  });

  it('rejects SHA-256 mismatch and respects --no-agent', {
    skip: !isPosix
  }, async () => {
    const tmpRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), 'batch-fast-install-bin-sha-')
    );
    try {
      const homeDir = path.join(tmpRoot, 'home');
      const distDir = path.join(tmpRoot, 'dist-server');
      await fs.mkdir(homeDir, { recursive: true });
      await fs.mkdir(distDir, { recursive: true });

      const asset = hostAssetName();
      const fakeBinBody = '#!/bin/sh\necho "Usage: batch-fast"\n';
      await fs.writeFile(path.join(distDir, asset), fakeBinBody, 'utf8');
      await fs.writeFile(
        path.join(distDir, `${asset}.sha256`),
        `0000000000000000000000000000000000000000000000000000000000000000  ${asset}\n`,
        'utf8'
      );

      const badRes = spawnSync('sh', [installBinSh, '--no-agent'], {
        encoding: 'utf8',
        env: {
          ...process.env,
          BATCH_FAST_DOWNLOAD_URL: `file://${distDir}`,
          HOME: homeDir
        }
      });
      assert.notEqual(badRes.status, 0);
      assert.match(badRes.stderr, /SHA-256 checksum mismatch/);

      // Fix SHA and verify --no-agent writes no agent configs
      const goodSha = createHash('sha256').update(fakeBinBody).digest('hex');
      await fs.writeFile(
        path.join(distDir, `${asset}.sha256`),
        `${goodSha}  ${asset}\n`,
        'utf8'
      );

      const okRes = spawnSync('sh', [installBinSh, '--no-agent'], {
        encoding: 'utf8',
        env: {
          ...process.env,
          BATCH_FAST_DOWNLOAD_URL: `file://${distDir}`,
          HOME: homeDir
        }
      });
      assert.equal(okRes.status, 0, okRes.stderr);
      await assert.rejects(() => fs.stat(path.join(homeDir, '.claude.json')));
    } finally {
      await fs.rm(tmpRoot, { force: true, recursive: true });
    }
  });
});
