import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const INSTALL_SCRIPT = path.resolve(process.cwd(), 'scripts', 'install.mjs');
const INSTALL_SH = path.resolve(process.cwd(), 'install.sh');
const INSTALL_PS1 = path.resolve(process.cwd(), 'install.ps1');

describe('installer', () => {
  let fakeHome: string;
  let fakeProject: string;

  before(async () => {
    fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-fast-home-'));
    fakeProject = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-fast-proj-'));
  });

  after(async () => {
    await fs.rm(fakeHome, { force: true, recursive: true });
    await fs.rm(fakeProject, { force: true, recursive: true });
  });

  function makeIsolatedEnv(
    homeDir: string,
    extra: Record<string, string | undefined> = {}
  ): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: homeDir,
      USERPROFILE: homeDir
    };
    delete env.GEMINI_HOME;
    delete env.ANTIGRAVITY_APP_DATA_DIR;
    delete env.AGY_FAST_TOOLS;
    for (const [k, v] of Object.entries(extra)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    return env;
  }

  it('installs, runs doctor, upgrades idempotently, and uninstalls cleanly in isolated HOME', async () => {
    const env = makeIsolatedEnv(fakeHome);
    const expectedDir = path.join(
      fakeHome,
      '.gemini',
      'config',
      'plugins',
      'agy-fast'
    );

    const out1 = execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'install', '--no-enable'],
      { encoding: 'utf8', env }
    );
    assert.match(out1, /Installed agy-fast/);
    assert.match(out1, /MCP server\s+: OK \(5 tools:/);
    assert.match(out1, /SessionStart: OK/);

    // Verify all runtime files (including installer for self-doctor) are present and no node_modules copied
    for (const rel of [
      'plugin.json',
      'mcp_config.json',
      'hooks.json',
      'rules/AGENTS.md',
      'assets/logo.svg',
      'dist/mcp-server.mjs',
      'dist/session-start.mjs',
      'dist/benchmark.mjs',
      'dist/updater.mjs',
      'scripts/install.mjs'
    ]) {
      const stat = await fs.stat(path.join(expectedDir, rel));
      assert.ok(stat.isFile(), `Expected file ${rel}`);
    }
    await assert.rejects(fs.stat(path.join(expectedDir, 'node_modules')));

    // Verify installed mcp_config.json enables eager tool loading for all 5 tools
    const installedMcpCfg = JSON.parse(
      await fs.readFile(path.join(expectedDir, 'mcp_config.json'), 'utf8')
    ) as {
      mcpServers?: { fast?: { tools?: Record<string, { eager?: boolean }> } };
    };
    for (const toolName of [
      'batch_search',
      'apply_edits',
      'read_slices',
      'quick_outline',
      'run_checks'
    ]) {
      assert.equal(
        installedMcpCfg.mcpServers?.fast?.tools?.[toolName]?.eager,
        true,
        `Expected ${toolName} to have eager: true in mcp_config.json`
      );
    }

    // Doctor passes when run both from source and from installed directory
    const docOut = execFileSync(process.execPath, [INSTALL_SCRIPT, 'doctor'], {
      encoding: 'utf8',
      env
    });
    assert.match(docOut, /MCP server\s+: OK/);
    assert.match(docOut, /Host compat\s+: editsFormat=auto/);
    assert.match(docOut, /Version\s+: v\d+\.\d+\.\d+/);
    assert.match(docOut, /Auto-update\s+: auto/);
    const cfgOut = execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'config', '--edits-format', 'string'],
      { encoding: 'utf8', env }
    );
    assert.match(cfgOut, /editsFormat\s+: string/);
    const cfgDocOut = execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'doctor'],
      {
        encoding: 'utf8',
        env
      }
    );
    assert.match(
      cfgDocOut,
      /Host compat\s+: editsFormat=string \(active edits schema: string/
    );
    execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'config', '--edits-format', 'auto'],
      {
        encoding: 'utf8',
        env
      }
    );
    const installedDocOut = execFileSync(
      process.execPath,
      [path.join(expectedDir, 'scripts', 'install.mjs'), 'doctor'],
      { encoding: 'utf8', env }
    );
    assert.match(installedDocOut, /MCP server\s+: OK/);

    // Re-install over existing directory with --edits-format persists config cleanly
    execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'install', '--no-enable', '--edits-format', 'string'],
      { encoding: 'utf8', env }
    );
    const afterInstallDoc = execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'doctor'],
      {
        encoding: 'utf8',
        env: {
          ...env,
          AGY_FAST_EDITS_FORMAT: 'garbage',
          AGY_FAST_HOST: 'garbage'
        }
      }
    );
    assert.match(
      afterInstallDoc,
      /Host compat\s+: editsFormat=string \(active edits schema: string/
    );
    assert.doesNotMatch(afterInstallDoc, /garbage/);
    execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'config', '--edits-format', 'auto'],
      {
        encoding: 'utf8',
        env
      }
    );

    // Uninstall removes directory
    const rmOut = execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'uninstall', '--no-enable'],
      { encoding: 'utf8', env }
    );
    assert.match(rmOut, /Removed agy-fast/);
    await assert.rejects(fs.stat(expectedDir));
  });

  it('supports --project and --link modes and valid shell syntax in install.sh', async () => {
    const env = makeIsolatedEnv(fakeHome);
    const projectTarget = path.join(
      fakeProject,
      '.agents',
      'plugins',
      'agy-fast'
    );

    execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'install', '--project', fakeProject, '--no-enable'],
      { encoding: 'utf8', env }
    );
    assert.ok(
      (await fs.stat(path.join(projectTarget, 'plugin.json'))).isFile()
    );

    const linkTarget = path.join(fakeHome, 'linked-agy-fast');
    execFileSync(
      process.execPath,
      [
        INSTALL_SCRIPT,
        'install',
        '--target',
        linkTarget,
        '--link',
        '--no-enable'
      ],
      { encoding: 'utf8', env }
    );
    assert.ok((await fs.lstat(linkTarget)).isSymbolicLink());

    // Shell syntax check and local invocation via install.sh (skip only on Windows when `sh` is absent)
    const runShTests =
      process.platform !== 'win32' ||
      (() => {
        try {
          execFileSync('sh', ['-c', 'exit 0'], { stdio: 'ignore' });
          return true;
        } catch {
          return false;
        }
      })();
    if (runShTests) {
      execFileSync('sh', ['-n', INSTALL_SH], { encoding: 'utf8' });
      const shTarget = path.join(fakeHome, 'sh-installed-agy-fast');
      const shOut = execFileSync(
        'sh',
        [INSTALL_SH, '--target', shTarget, '--no-enable'],
        {
          encoding: 'utf8',
          env
        }
      );
      assert.match(shOut, /Installation complete/);

      // Subcommands forwarded cleanly via install.sh (doctor & uninstall must NOT install!)
      const shDoc = execFileSync(
        'sh',
        [INSTALL_SH, 'doctor', '--target', shTarget],
        {
          encoding: 'utf8',
          env
        }
      );
      assert.match(shDoc, /MCP server\s+: OK/);

      const shUn = execFileSync(
        'sh',
        [INSTALL_SH, 'uninstall', '--target', shTarget],
        {
          encoding: 'utf8',
          env
        }
      );
      assert.match(shUn, /Removed agy-fast/);
      await assert.rejects(fs.stat(shTarget));

      // Uninstall via install.sh on clean HOME must NOT accidentally install
      const cleanHome = await fs.mkdtemp(
        path.join(os.tmpdir(), 'agy-fast-clean-')
      );
      try {
        const unOut = execFileSync(
          'sh',
          [INSTALL_SH, 'uninstall', '--no-enable'],
          {
            encoding: 'utf8',
            env: makeIsolatedEnv(cleanHome)
          }
        );
        assert.match(unOut, /Nothing to remove/);
        await assert.rejects(
          fs.stat(
            path.join(cleanHome, '.gemini', 'config', 'plugins', 'agy-fast')
          )
        );
      } finally {
        await fs.rm(cleanHome, { force: true, recursive: true });
      }
    }

    // Missing --target value must fail with a clear error
    assert.throws(() => {
      execFileSync(process.execPath, [INSTALL_SCRIPT, 'install', '--target'], {
        env,
        stdio: 'pipe'
      });
    });

    // Verify uninstall refuses to delete the active source repo itself
    assert.throws(() => {
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'uninstall', '--target', process.cwd(), '--no-enable'],
        { env, stdio: 'pipe' }
      );
    });
  });

  it('keeps install.ps1 safe for Windows PowerShell 5.1 irm | iex and single-arg splatting', async () => {
    const ps1 = await fs.readFile(INSTALL_PS1, 'utf8');
    // Pure ASCII avoids Windows PowerShell 5.1 non-BOM UTF-8/CP936 misparsing
    assert.ok(/^[\x00-\x7f]*$/.test(ps1), 'install.ps1 must stay pure ASCII');
    // Never splat a potentially unwrapped 1-element $forwardArgs directly after $installer
    assert.doesNotMatch(ps1, /& node\s+\$\w+\s+@forwardArgs/);
    assert.doesNotMatch(ps1, /& node\s+\(Join-Path[^)]+\)\s+@forwardArgs/);
    // Must guard exit so `irm ... | iex` does not close the user's interactive terminal
    assert.match(
      ps1,
      /if \(\$__agyFastWasFile\)\s*\{[\s\S]*exit \$__agyFastFinalExit/
    );
    assert.match(ps1, /System\.Collections\.Generic\.List\[string\]/);
    // Forward mcp/mcp-config, never fall back to CWD under irm | iex, and verify plugin identity
    assert.match(ps1, /"mcp"/);
    assert.match(ps1, /"mcp-config"/);
    assert.doesNotMatch(ps1, /Get-Location/);
    assert.match(ps1, /ConvertFrom-Json/);
    assert.match(ps1, /\$manifestObj\.name\s+-eq\s+"agy-fast"/);
  });

  it('protects source repo across symlink/case variants, rejects ancestors and non-plugin dirs, and handles empty/symlink targets safely', async () => {
    const env = makeIsolatedEnv(fakeHome);
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    const run = (args: string[]) =>
      execFileSync(process.execPath, args, {
        encoding: 'utf8',
        env,
        stdio: 'pipe'
      });
    const expectFail = (args: string[], pattern: RegExp) => {
      assert.throws(
        () => run(args),
        (err: unknown) => {
          assert.match(
            String((err as { stderr?: string })?.stderr ?? ''),
            pattern
          );
          return true;
        }
      );
    };

    const sandbox = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-safety-')
    );
    const parentAlias = path.join(sandbox, 'repo-parent-link');
    try {
      // 1. Symlinked-parent & case-variant same-directory protection
      await fs.symlink(path.dirname(process.cwd()), parentAlias, linkType);
      const aliasedRepo = path.join(parentAlias, path.basename(process.cwd()));
      assert.match(
        run([
          INSTALL_SCRIPT,
          'install',
          '--target',
          aliasedRepo,
          '--no-enable'
        ]),
        /Repository is already at target plugin directory/
      );
      expectFail(
        [INSTALL_SCRIPT, 'uninstall', '--target', aliasedRepo, '--no-enable'],
        /Refusing to delete the active source repository/
      );
      assert.ok((await fs.stat(path.join(process.cwd(), 'src'))).isDirectory());

      if (process.platform === 'win32' || process.platform === 'darwin') {
        const cwd = process.cwd();
        const caseVariant =
          cwd.toLowerCase() === cwd ? cwd.toUpperCase() : cwd.toLowerCase();
        assert.notEqual(caseVariant, cwd);
        assert.match(
          run([
            INSTALL_SCRIPT,
            'install',
            '--target',
            caseVariant,
            '--no-enable'
          ]),
          /Repository is already at target plugin directory/
        );
        expectFail(
          [INSTALL_SCRIPT, 'uninstall', '--target', caseVariant, '--no-enable'],
          /Refusing to delete the active source repository/
        );
        assert.ok((await fs.stat(path.join(cwd, 'src'))).isDirectory());
      }

      // 2. Reject ancestor directory of REPO_ROOT even with a matching plugin.json
      const ancestorDir = path.join(sandbox, 'ancestor-root');
      const nestedRepo = path.join(ancestorDir, 'nested-repo');
      run([INSTALL_SCRIPT, 'install', '--target', nestedRepo, '--no-enable']);
      await fs.mkdir(path.join(nestedRepo, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(ancestorDir, 'plugin.json'),
        JSON.stringify({ name: 'agy-fast' }),
        'utf8'
      );
      const nestedInstaller = path.join(nestedRepo, 'scripts', 'install.mjs');
      expectFail(
        [nestedInstaller, 'install', '--target', ancestorDir, '--no-enable'],
        /ancestor directory/
      );
      expectFail(
        [
          nestedInstaller,
          'install',
          '--target',
          ancestorDir,
          '--link',
          '--no-enable'
        ],
        /ancestor directory/
      );
      expectFail(
        [nestedInstaller, 'uninstall', '--target', ancestorDir, '--no-enable'],
        /ancestor directory/
      );
      assert.ok((await fs.stat(path.join(nestedRepo, 'src'))).isDirectory());

      // 3. Reject non-empty non-agy-fast target dirs, other plugins, and regular files
      const nonPluginDir = path.join(sandbox, 'user-projects');
      await fs.mkdir(nonPluginDir, { recursive: true });
      const keepUserFile = path.join(nonPluginDir, 'important.txt');
      await fs.writeFile(keepUserFile, 'do-not-delete', 'utf8');
      expectFail(
        [INSTALL_SCRIPT, 'install', '--target', nonPluginDir, '--no-enable'],
        /Refusing to delete non-empty directory/
      );
      expectFail(
        [
          INSTALL_SCRIPT,
          'install',
          '--target',
          nonPluginDir,
          '--link',
          '--no-enable'
        ],
        /Refusing to delete non-empty directory/
      );
      expectFail(
        [INSTALL_SCRIPT, 'uninstall', '--target', nonPluginDir, '--no-enable'],
        /Refusing to delete non-empty directory/
      );
      assert.equal(await fs.readFile(keepUserFile, 'utf8'), 'do-not-delete');

      const otherPluginDir = path.join(sandbox, 'other-plugin');
      await fs.mkdir(otherPluginDir, { recursive: true });
      await fs.writeFile(
        path.join(otherPluginDir, 'plugin.json'),
        JSON.stringify({ name: 'other-plugin' }),
        'utf8'
      );
      expectFail(
        [INSTALL_SCRIPT, 'install', '--target', otherPluginDir, '--no-enable'],
        /Refusing to delete non-empty directory/
      );
      expectFail(
        [
          INSTALL_SCRIPT,
          'uninstall',
          '--target',
          otherPluginDir,
          '--no-enable'
        ],
        /Refusing to delete non-empty directory/
      );

      const regularFileTarget = path.join(sandbox, 'regular-file.txt');
      await fs.writeFile(regularFileTarget, 'keep-file', 'utf8');
      expectFail(
        [
          INSTALL_SCRIPT,
          'install',
          '--target',
          regularFileTarget,
          '--no-enable'
        ],
        /Refusing to delete/
      );
      expectFail(
        [
          INSTALL_SCRIPT,
          'uninstall',
          '--target',
          regularFileTarget,
          '--no-enable'
        ],
        /Refusing to delete/
      );
      assert.equal(await fs.readFile(regularFileTarget, 'utf8'), 'keep-file');

      // 4. Empty dir, overwrite upgrade, self-uninstall (no src/), and symlink/broken-link safety
      const emptyForInstall = path.join(sandbox, 'empty-install');
      await fs.mkdir(emptyForInstall, { recursive: true });
      run([
        INSTALL_SCRIPT,
        'install',
        '--target',
        emptyForInstall,
        '--no-enable'
      ]);
      const staleMarker = path.join(emptyForInstall, 'stale.tmp');
      await fs.writeFile(staleMarker, 'old', 'utf8');
      run([
        INSTALL_SCRIPT,
        'install',
        '--target',
        emptyForInstall,
        '--no-enable'
      ]);
      await assert.rejects(fs.stat(staleMarker));
      run([
        path.join(emptyForInstall, 'scripts', 'install.mjs'),
        'uninstall',
        '--target',
        emptyForInstall,
        '--no-enable'
      ]);
      await assert.rejects(fs.lstat(emptyForInstall));

      const emptyForUninstall = path.join(sandbox, 'empty-uninstall');
      await fs.mkdir(emptyForUninstall, { recursive: true });
      run([
        INSTALL_SCRIPT,
        'uninstall',
        '--target',
        emptyForUninstall,
        '--no-enable'
      ]);
      await assert.rejects(fs.lstat(emptyForUninstall));

      const repoLinkTarget = path.join(sandbox, 'dev-link');
      run([
        INSTALL_SCRIPT,
        'install',
        '--target',
        repoLinkTarget,
        '--link',
        '--no-enable'
      ]);
      const symlinkInstaller = path.join(
        repoLinkTarget,
        'scripts',
        'install.mjs'
      );
      run([
        '--preserve-symlinks-main',
        symlinkInstaller,
        'install',
        '--target',
        repoLinkTarget,
        '--link',
        '--no-enable'
      ]);
      assert.equal(
        await fs.realpath(repoLinkTarget),
        await fs.realpath(process.cwd())
      );
      run([
        '--preserve-symlinks-main',
        symlinkInstaller,
        'install',
        '--target',
        repoLinkTarget,
        '--no-enable'
      ]);
      assert.ok(!(await fs.lstat(repoLinkTarget)).isSymbolicLink());
      assert.ok(
        (await fs.stat(path.join(repoLinkTarget, 'plugin.json'))).isFile()
      );
      run([
        INSTALL_SCRIPT,
        'install',
        '--target',
        repoLinkTarget,
        '--link',
        '--no-enable'
      ]);
      run([
        INSTALL_SCRIPT,
        'uninstall',
        '--target',
        repoLinkTarget,
        '--no-enable'
      ]);
      await assert.rejects(fs.lstat(repoLinkTarget));
      assert.ok((await fs.stat(path.join(process.cwd(), 'src'))).isDirectory());

      const extLink = path.join(sandbox, 'ext-link-rm');
      await fs.symlink(nonPluginDir, extLink, linkType);
      run([INSTALL_SCRIPT, 'uninstall', '--target', extLink, '--no-enable']);
      await assert.rejects(fs.lstat(extLink));
      assert.equal(await fs.readFile(keepUserFile, 'utf8'), 'do-not-delete');

      const deadTarget = path.join(sandbox, 'dead-target');
      const brokenLink = path.join(sandbox, 'broken-link');
      await fs.mkdir(deadTarget, { recursive: true });
      await fs.symlink(deadTarget, brokenLink, linkType);
      await fs.rmdir(deadTarget);
      run([INSTALL_SCRIPT, 'uninstall', '--target', brokenLink, '--no-enable']);
      await assert.rejects(fs.lstat(brokenLink));
    } finally {
      await fs.unlink(parentAlias).catch(() => {});
      await fs.rm(sandbox, { force: true, recursive: true });
    }
  });

  it('auto-syncs global install, doctor, and uninstall across T3 Code ACP and isolated GEMINI_HOME profiles', async () => {
    const acpHome = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-acp-home-')
    );
    const customGeminiHome = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-gemini-home-')
    );
    try {
      const t3ProfileRoot = path.join(
        acpHome,
        '.t3',
        'userdata',
        'providers',
        'antigravity',
        'ac0a3dfd12345678'
      );
      const t3ConfigPath = path.join(t3ProfileRoot, 'config', 'config.json');
      await fs.mkdir(path.dirname(t3ConfigPath), { recursive: true });
      await fs.mkdir(path.join(t3ProfileRoot, 'antigravity-acp'), {
        recursive: true
      });
      await fs.writeFile(
        t3ConfigPath,
        JSON.stringify({ plugins: { swarm: { enabled: true } } }, null, 2) +
          '\n',
        'utf8'
      );
      await fs.mkdir(path.join(customGeminiHome, 'config'), {
        recursive: true
      });

      const env = makeIsolatedEnv(acpHome, { GEMINI_HOME: customGeminiHome });
      const primaryDir = path.join(
        acpHome,
        '.gemini',
        'config',
        'plugins',
        'agy-fast'
      );
      const t3PluginDir = path.join(
        t3ProfileRoot,
        'config',
        'plugins',
        'agy-fast'
      );
      const envPluginDir = path.join(
        customGeminiHome,
        'config',
        'plugins',
        'agy-fast'
      );

      // 1. Global install automatically syncs both T3 Code ACP profile and isolated GEMINI_HOME
      const out = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable'],
        {
          encoding: 'utf8',
          env
        }
      );
      assert.match(out, /Synced T3 Code ACP \(ac0a3dfd\)/);
      assert.match(out, /Synced GEMINI_HOME/);
      assert.match(out, /T3 Code ACP \(ac0a3dfd\): OK/);
      assert.match(out, /GEMINI_HOME: OK/);
      assert.ok(
        (
          await fs.stat(path.join(t3PluginDir, 'dist', 'mcp-server.mjs'))
        ).isFile()
      );
      assert.ok(
        (await fs.stat(path.join(envPluginDir, 'plugin.json'))).isFile()
      );
      // Existing T3 config.json must stay untouched
      const t3CfgAfter = JSON.parse(await fs.readFile(t3ConfigPath, 'utf8'));
      assert.deepEqual(t3CfgAfter, { plugins: { swarm: { enabled: true } } });

      // 2. --no-acp opts out of syncing isolated profiles; doctor reports MISSING when removed
      await fs.rm(t3PluginDir, { force: true, recursive: true });
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable', '--no-acp'],
        {
          encoding: 'utf8',
          env
        }
      );
      await assert.rejects(fs.lstat(t3PluginDir));
      const docMissing = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'doctor'],
        {
          encoding: 'utf8',
          env
        }
      );
      assert.match(docMissing, /T3 Code ACP \(ac0a3dfd\): MISSING/);

      // 3. --project / --target installs never touch T3 Code ACP profiles
      const customTarget = path.join(acpHome, 'custom-only-target');
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--target', customTarget, '--no-enable'],
        { encoding: 'utf8', env }
      );
      await assert.rejects(fs.lstat(t3PluginDir));

      // 4. --link dev mode links isolated profiles directly to repo root (no chained symlinks)
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--link', '--no-enable'],
        {
          encoding: 'utf8',
          env
        }
      );
      assert.equal(
        await fs.realpath(t3PluginDir),
        await fs.realpath(process.cwd())
      );
      assert.equal(
        await fs.realpath(primaryDir),
        await fs.realpath(process.cwd())
      );

      // 5. Global uninstall removes primary AND all isolated ACP/GEMINI_HOME links without touching config.json
      const unOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'uninstall', '--no-enable'],
        {
          encoding: 'utf8',
          env
        }
      );
      assert.match(unOut, /Removed agy-fast from .*T3 Code ACP/);
      assert.match(unOut, /Removed agy-fast from .*GEMINI_HOME/);
      await assert.rejects(fs.lstat(primaryDir));
      await assert.rejects(fs.lstat(t3PluginDir));
      await assert.rejects(fs.lstat(envPluginDir));
      assert.ok((await fs.stat(t3ConfigPath)).isFile());

      // 6. Safety guard refuses to delete non-agy-fast user files in an isolated profile's target dir
      await fs.mkdir(t3PluginDir, { recursive: true });
      const userFile = path.join(t3PluginDir, 'keep-me.txt');
      await fs.writeFile(userFile, 'safe', 'utf8');
      assert.throws(() => {
        execFileSync(
          process.execPath,
          [INSTALL_SCRIPT, 'install', '--no-enable'],
          {
            env,
            stdio: 'pipe'
          }
        );
      });
      assert.equal(await fs.readFile(userFile, 'utf8'), 'safe');
    } finally {
      await fs.rm(acpHome, { force: true, recursive: true });
      await fs.rm(customGeminiHome, { force: true, recursive: true });
    }
  });

  it('does not destroy primary install or fail uninstall when $HOME is a symlink/junction aliased by GEMINI_HOME', async () => {
    const sandbox = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-home-alias-')
    );
    const realHome = path.join(sandbox, 'real-home');
    const linkHome = path.join(sandbox, 'link-home');
    const realGemini = path.join(realHome, '.gemini');
    const separateGemini = path.join(sandbox, 'separate-gemini');
    try {
      await fs.mkdir(path.join(realGemini, 'config'), { recursive: true });
      await fs.mkdir(path.join(separateGemini, 'config'), { recursive: true });
      await fs.symlink(
        realHome,
        linkHome,
        process.platform === 'win32' ? 'junction' : 'dir'
      );

      const aliasEnv = makeIsolatedEnv(linkHome, { GEMINI_HOME: realGemini });
      const primaryViaLink = path.join(
        linkHome,
        '.gemini',
        'config',
        'plugins',
        'agy-fast'
      );
      const primaryViaReal = path.join(
        realGemini,
        'config',
        'plugins',
        'agy-fast'
      );

      // 1. Copied global install: GEMINI_HOME aliases ~/.gemini -> must NOT delete primary or create self-loop
      const copyOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable'],
        {
          encoding: 'utf8',
          env: aliasEnv
        }
      );
      assert.doesNotMatch(copyOut, /Synced GEMINI_HOME/);
      const realStat = await fs.lstat(primaryViaReal);
      assert.equal(realStat.isSymbolicLink(), false);
      assert.equal(realStat.isDirectory(), true);
      assert.ok(
        (
          await fs.stat(path.join(primaryViaReal, 'dist', 'mcp-server.mjs'))
        ).isFile()
      );

      // 2. --link global install + uninstall: must NOT double-unlink with ENOENT
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--link', '--no-enable'],
        {
          encoding: 'utf8',
          env: aliasEnv
        }
      );
      assert.equal((await fs.lstat(primaryViaReal)).isSymbolicLink(), true);
      assert.equal(
        await fs.realpath(primaryViaLink),
        await fs.realpath(process.cwd())
      );
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'uninstall', '--no-enable'],
        {
          encoding: 'utf8',
          env: aliasEnv
        }
      );
      await assert.rejects(fs.lstat(primaryViaReal));

      // 3. Separate GEMINI_HOME alongside symlinked $HOME still syncs and uninstalls normally
      const sepEnv = makeIsolatedEnv(linkHome, { GEMINI_HOME: separateGemini });
      const sepPluginDir = path.join(
        separateGemini,
        'config',
        'plugins',
        'agy-fast'
      );
      const sepOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable'],
        {
          encoding: 'utf8',
          env: sepEnv
        }
      );
      assert.match(sepOut, /Synced GEMINI_HOME/);
      assert.equal(
        await fs.realpath(sepPluginDir),
        await fs.realpath(primaryViaReal)
      );
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'uninstall', '--no-enable'],
        {
          encoding: 'utf8',
          env: sepEnv
        }
      );
      await assert.rejects(fs.lstat(primaryViaReal));
      await assert.rejects(fs.lstat(sepPluginDir));
    } finally {
      await fs.unlink(linkHome).catch(() => {});
      await fs.rm(sandbox, { force: true, recursive: true });
    }
  });

  it('preserves user-authored rules/*.local.md across re-installs while skipping symlinks and oversized files', async () => {
    const localRulesHome = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-local-rules-')
    );
    const externalSecret = path.join(localRulesHome, 'outside-secret.txt');
    try {
      const env = makeIsolatedEnv(localRulesHome);
      const pluginDir = path.join(
        localRulesHome,
        '.gemini',
        'config',
        'plugins',
        'agy-fast'
      );
      await fs.writeFile(externalSecret, 'do-not-copy', 'utf8');

      // Initial install
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable'],
        {
          encoding: 'utf8',
          env
        }
      );

      // Create user-authored local rules (ASCII + Unicode), plus unsafe symlink & >256KB file
      const localRulePath = path.join(pluginDir, 'rules', 'AGENTS.local.md');
      const unicodeRulePath = path.join(
        pluginDir,
        'rules',
        '团队规范.local.md'
      );
      const symlinkRulePath = path.join(pluginDir, 'rules', 'evil.local.md');
      const hugeRulePath = path.join(pluginDir, 'rules', 'huge.local.md');
      await fs.writeFile(
        localRulePath,
        '---\ntrigger: always_on\n---\n# My Local Rules\nAlways run pytest.\n',
        'utf8'
      );
      await fs.writeFile(
        unicodeRulePath,
        '---\ntrigger: always_on\n---\n# 团队规则\n',
        'utf8'
      );
      await fs.writeFile(hugeRulePath, 'x'.repeat(300 * 1024), 'utf8');
      await fs.symlink(externalSecret, symlinkRulePath).catch(() => {});

      // Re-install over existing directory
      const reinstallOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable'],
        { encoding: 'utf8', env }
      );
      assert.match(reinstallOut, /Preserved local rule file\(s\):/);
      assert.match(
        reinstallOut,
        /Skipped unsafe\/oversized local rule file\(s\):/
      );
      assert.equal(
        await fs.readFile(localRulePath, 'utf8'),
        '---\ntrigger: always_on\n---\n# My Local Rules\nAlways run pytest.\n'
      );
      assert.equal(
        await fs.readFile(unicodeRulePath, 'utf8'),
        '---\ntrigger: always_on\n---\n# 团队规则\n'
      );
      await assert.rejects(fs.lstat(symlinkRulePath));
      await assert.rejects(fs.lstat(hugeRulePath));

      // Migrating an existing copied isolated GEMINI_HOME profile to symlink preserves its unique rules/*.local.md into primary
      const isoGemini = path.join(localRulesHome, 'custom-gemini');
      const isoPluginDir = path.join(
        isoGemini,
        'config',
        'plugins',
        'agy-fast'
      );
      await fs.mkdir(path.join(isoPluginDir, 'rules'), { recursive: true });
      await fs.writeFile(
        path.join(isoPluginDir, 'plugin.json'),
        '{"name":"agy-fast","version":"0.2.8"}\n',
        'utf8'
      );
      await fs.writeFile(
        path.join(isoPluginDir, 'rules', 'iso-extra.local.md'),
        '---\ntrigger: always_on\n---\n# Isolated rule\n',
        'utf8'
      );
      const isoSyncOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable'],
        {
          encoding: 'utf8',
          env: makeIsolatedEnv(localRulesHome, { GEMINI_HOME: isoGemini })
        }
      );
      assert.match(
        isoSyncOut,
        /Migrated isolated local rule file\(s\) to primary plugin dir: rules\/iso-extra\.local\.md/
      );
      assert.equal(
        await fs.readFile(
          path.join(pluginDir, 'rules', 'iso-extra.local.md'),
          'utf8'
        ),
        '---\ntrigger: always_on\n---\n# Isolated rule\n'
      );

      // When rules/*.local.md lacks YAML frontmatter, doctor surfaces agy validate output + actionable frontmatter hint
      let hasAgy = false;
      try {
        execFileSync('agy', ['--version'], { stdio: 'ignore' });
        hasAgy = true;
      } catch {
        hasAgy = false;
      }
      if (hasAgy) {
        await fs.writeFile(localRulePath, '# Missing frontmatter\n', 'utf8');
        let doctorErrOut = '';
        try {
          execFileSync(process.execPath, [INSTALL_SCRIPT, 'doctor'], {
            encoding: 'utf8',
            env,
            stdio: 'pipe'
          });
          assert.fail(
            'Expected doctor to fail when local rule lacks frontmatter'
          );
        } catch (err) {
          const e = err as { stdout?: string; stderr?: string };
          doctorErrOut = `${e.stdout ?? ''}\n${e.stderr ?? ''}`;
        }
        assert.match(doctorErrOut, /agy validate: FAILED/);
        assert.match(doctorErrOut, /trigger: always_on/);
      }
    } finally {
      await fs.rm(localRulesHome, { force: true, recursive: true });
    }
  });

  it('persists --tool-loading lazy|eager across config, doctor, and re-installs without dirtying git links', async () => {
    const modeHome = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-tool-loading-')
    );
    try {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        AGY_FAST_AUTO_UPDATE: 'off',
        AGY_FAST_CACHE_DIR: path.join(modeHome, '.gemini', 'cache', 'agy-fast'),
        HOME: modeHome,
        USERPROFILE: modeHome
      };
      delete env.AGY_FAST_TOOL_LOADING;
      const pluginDir = path.join(
        modeHome,
        '.gemini',
        'config',
        'plugins',
        'agy-fast'
      );
      const mcpConfigPath = path.join(pluginDir, 'mcp_config.json');

      // 1. Install with --tool-loading lazy strips eager declarations while passing doctor & agy validate
      const installOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'install',
          '--no-enable',
          '--no-acp',
          '--tool-loading',
          'lazy'
        ],
        { encoding: 'utf8', env }
      );
      assert.match(
        installOut,
        /Tool loading: lazy \(0\/5 tools eager in mcp_config\.json\)/
      );
      const lazyCfg = JSON.parse(await fs.readFile(mcpConfigPath, 'utf8'));
      assert.equal(lazyCfg.mcpServers.fast.tools, undefined);

      // 2. Plain re-install preserves persisted toolLoading: "lazy" from config.json
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable', '--no-acp'],
        { encoding: 'utf8', env }
      );
      const afterReinstall = JSON.parse(
        await fs.readFile(mcpConfigPath, 'utf8')
      );
      assert.equal(afterReinstall.mcpServers.fast.tools, undefined);

      // 3. `config --tool-loading eager` flips installed mcp_config.json back to 5/5 eager in-place
      const eagerOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'config', '--no-acp', '--tool-loading', 'eager'],
        { encoding: 'utf8', env }
      );
      assert.match(eagerOut, /toolLoading\s*: eager/);
      assert.match(eagerOut, /Applied 'eager' mode/);
      const eagerCfg = JSON.parse(await fs.readFile(mcpConfigPath, 'utf8'));
      assert.equal(eagerCfg.mcpServers.fast.tools.batch_search.eager, true);
      assert.equal(eagerCfg.mcpServers.fast.tools.quick_outline.eager, true);
      assert.equal(Object.keys(eagerCfg.mcpServers.fast.tools).length, 5);

      // 4. `config --tool-loading lazy` switches back cleanly in-place
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'config', '--no-acp', '--tool-loading', 'lazy'],
        { encoding: 'utf8', env }
      );
      const backToLazy = JSON.parse(await fs.readFile(mcpConfigPath, 'utf8'));
      assert.equal(backToLazy.mcpServers.fast.tools, undefined);
    } finally {
      await fs.rm(modeHome, { force: true, recursive: true });
    }
  });

  it('falls back to atomic in-place sync on EBUSY/EPERM copied dir and fails clearly for --link', async () => {
    const busyHome = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-ebusy-')
    );
    const env = makeIsolatedEnv(busyHome);
    const targetDir = path.join(
      busyHome,
      '.gemini',
      'config',
      'plugins',
      'agy-fast'
    );
    let locker: ReturnType<typeof spawn> | null = null;
    try {
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable', '--no-acp'],
        { encoding: 'utf8', env }
      );
      const customRuleContent = '---\ntrigger: always_on\n---\nkeep-me\n';
      await fs.writeFile(
        path.join(targetDir, 'rules', 'custom.local.md'),
        customRuleContent,
        'utf8'
      );
      const targetManifestPath = path.join(targetDir, 'plugin.json');
      const beforeManifest = JSON.parse(
        await fs.readFile(targetManifestPath, 'utf8')
      );
      await fs.writeFile(
        targetManifestPath,
        JSON.stringify({ ...beforeManifest, version: '0.0.1-old' }, null, 2),
        'utf8'
      );

      // Hold a cwd lock inside targetDir (on Windows this causes EBUSY on rename/rmdir)
      locker = spawn(
        process.execPath,
        ['-e', 'console.log("READY"); setInterval(() => {}, 1000);'],
        {
          cwd: path.join(targetDir, 'dist'),
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true
        }
      );
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('locker did not emit READY')),
          5000
        );
        locker!.stdout!.on('data', (chunk: Buffer) => {
          if (chunk.toString('utf8').includes('READY')) {
            clearTimeout(timer);
            resolve();
          }
        });
        locker!.once('error', (e) => {
          clearTimeout(timer);
          reject(e);
        });
      });

      const reinstallOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable', '--no-acp'],
        { encoding: 'utf8', env }
      );
      assert.match(reinstallOut, /Installed agy-fast/);
      if (process.platform === 'win32') {
        assert.match(reinstallOut, /updated files atomically in-place/i);
      }
      const afterManifest = JSON.parse(
        await fs.readFile(targetManifestPath, 'utf8')
      );
      assert.equal(afterManifest.version, beforeManifest.version);
      assert.equal(
        await fs.readFile(
          path.join(targetDir, 'rules', 'custom.local.md'),
          'utf8'
        ),
        customRuleContent
      );
      for (const dir of [
        targetDir,
        path.join(targetDir, 'dist'),
        path.join(targetDir, 'rules')
      ]) {
        const entries = await fs.readdir(dir);
        assert.equal(
          entries.some((n) => n.includes('.agy-tmp.')),
          false
        );
      }
      const parentEntries = await fs.readdir(path.dirname(targetDir));
      assert.equal(
        parentEntries.some((n) => n.includes('.agy-trash-')),
        false
      );

      if (process.platform === 'win32') {
        assert.throws(
          () =>
            execFileSync(
              process.execPath,
              [INSTALL_SCRIPT, 'install', '--link', '--no-enable', '--no-acp'],
              { encoding: 'utf8', env }
            ),
          /Close the running host\/MCP process/i
        );
        // Atomic rename failed before deleting plugin.json / custom.local.md, so both remain intact
        assert.equal(
          await fs.readFile(
            path.join(targetDir, 'rules', 'custom.local.md'),
            'utf8'
          ),
          customRuleContent
        );
        assert.equal(
          JSON.parse(await fs.readFile(targetManifestPath, 'utf8')).name,
          'agy-fast'
        );
      }
    } finally {
      if (locker && locker.exitCode === null && locker.signalCode === null) {
        const closed = new Promise<void>((resolve) => {
          locker!.once('close', () => resolve());
        });
        locker.kill('SIGKILL');
        await closed;
      }
      await fs.rm(busyHome, { force: true, recursive: true }).catch(() => {});
    }
  });

  it("starts standalone MCP server and forwards flags cleanly via 'mcp' subcommand", async () => {
    const mcpResult = await new Promise<{
      code: number | null;
      stdout: string;
      stderr: string;
    }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [INSTALL_SCRIPT, 'mcp', '--schema-compat=minimal'],
        {
          env: makeIsolatedEnv(fakeHome),
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true
        }
      );
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('install.mjs mcp timed out'));
      }, 10_000);
      timer.unref();
      child.stdout.on('data', (d) => (stdout += d.toString('utf8')));
      child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stderr, stdout });
      });
      child.stdin.write(
        `${JSON.stringify({
          id: 1,
          jsonrpc: '2.0',
          method: 'initialize',
          params: { capabilities: {}, protocolVersion: '2025-03-26' }
        })}\n${JSON.stringify({ id: 2, jsonrpc: '2.0', method: 'tools/list' })}\n`
      );
      child.stdin.end();
    });

    assert.equal(mcpResult.code, 0, mcpResult.stderr);
    assert.equal(mcpResult.stderr, '');
    const responses = mcpResult.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(responses.length, 2);
    const tools = responses[1].result.tools as Array<{
      name: string;
      inputSchema: Record<string, unknown>;
    }>;
    assert.equal(tools.length, 5);
    assert.equal(
      JSON.stringify(tools).includes('"minimum"'),
      false,
      'forwarded --schema-compat=minimal must strip minimum constraints'
    );

    const cliOut = execFileSync(
      process.execPath,
      [INSTALL_SCRIPT, 'mcp', '--cli', 'outline', 'package.json'],
      { encoding: 'utf8', env: makeIsolatedEnv(fakeHome) }
    );
    assert.match(cliOut, /package\.json/);
  });

  it('installs and passes doctor even when ambient AGY_FAST_TOOLS is set', async () => {
    const ambientHome = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-ambient-tools-')
    );
    try {
      const env = makeIsolatedEnv(ambientHome, {
        AGY_FAST_TOOLS: 'batch_search,quick_outline,run_checks'
      });
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable', '--no-acp'],
        { encoding: 'utf8', env }
      );
      const doctorOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'doctor'],
        { encoding: 'utf8', env }
      );
      assert.match(doctorOut, /MCP server\s+: OK \(5 tools:/);
    } finally {
      await fs.rm(ambientHome, { force: true, recursive: true });
    }
  });

  it('generates standard MCP JSON config snippets, valid Antigravity mcp_config, and tailored generic rules', async () => {
    const cfgHome = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-mcpcfg-')
    );
    try {
      const env = makeIsolatedEnv(cfgHome);
      const customTarget = path.join(cfgHome, 'custom "$plugin"');
      const expectedPosix = path
        .join(customTarget, 'dist', 'mcp-server.mjs')
        .split(path.sep)
        .join('/');

      // 1. Default mcp-only JSON output + --schema-compat=minimal support
      const jsonOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'mcp-config', '--quiet', '--target', customTarget],
        { encoding: 'utf8', env }
      );
      assert.deepEqual(JSON.parse(jsonOut).mcpServers['agy-fast'], {
        args: [expectedPosix],
        command: 'node'
      });

      const minOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--quiet',
          '--host=generic',
          '--schema-compat=minimal',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      assert.deepEqual(JSON.parse(minOut).mcpServers['agy-fast'], {
        args: [expectedPosix, '--schema-compat=minimal'],
        command: 'node'
      });

      // 2. Antigravity mcp_config.json uses tools.<name>.eager (no invalid toolLoading key) and respects --tool-loading lazy
      const agyOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--quiet',
          '--host',
          'antigravity',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      const agyCfg = JSON.parse(agyOut);
      assert.equal(agyCfg.mcpServers.fast.toolLoading, undefined);
      assert.equal(agyCfg.mcpServers.fast.tools.batch_search.eager, true);
      assert.equal(agyCfg.mcpServers.fast.tools.run_checks.eager, true);

      const agyLazyOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--quiet',
          '--host',
          'antigravity',
          '--tool-loading',
          'lazy',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      assert.equal(JSON.parse(agyLazyOut).mcpServers.fast.tools, undefined);

      // 3. Host-agnostic rules template handles read_slices, shared cwd, dev schema bounds, filtered CLI subcommands, and shell quoting
      const sliceRulesOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--rules',
          '--tools',
          'read_slices',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      assert.match(sliceRulesOut, /`read_slices`/);
      assert.match(sliceRulesOut, /Pass explicit `cwd`/);
      assert.match(sliceRulesOut, /lineRanges/);
      assert.match(sliceRulesOut, /<=150/);
      assert.match(sliceRulesOut, /--cli <slice>/);
      assert.ok(sliceRulesOut.includes('\\"\\$plugin\\"'));

      const subsetRulesOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--rules',
          '--tools',
          'batch_search,quick_outline,run_checks',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      assert.match(subsetRulesOut, /`batch_search`/);
      assert.match(subsetRulesOut, /contextLines.*0\.\.10/);
      assert.match(subsetRulesOut, /150/);
      assert.match(subsetRulesOut, /--cli <search\|outline\|check>/);
      assert.doesNotMatch(subsetRulesOut, /`apply_edits`/);
      assert.doesNotMatch(subsetRulesOut, /`read_slices`/);
      assert.doesNotMatch(
        subsetRulesOut,
        /mcp_agy-fast_fast_|call_mcp_tool|toolSummary|SessionStart/
      );

      // 4. --tools wires server-side --tools args (and filters Antigravity eager map)
      const filteredJsonOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--quiet',
          '--host',
          'json',
          '--tools',
          'batch_search,quick_outline',
          '--schema-compat=minimal',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      assert.deepEqual(JSON.parse(filteredJsonOut).mcpServers['agy-fast'], {
        args: [
          expectedPosix,
          '--tools',
          'batch_search,quick_outline',
          '--schema-compat=minimal'
        ],
        command: 'node'
      });

      const filteredAgyOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--quiet',
          '--host',
          'antigravity',
          '--tools',
          'batch_search,quick_outline',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      const filteredAgyCfg = JSON.parse(filteredAgyOut);
      assert.deepEqual(filteredAgyCfg.mcpServers.fast.args, [
        expectedPosix,
        '--tools',
        'batch_search,quick_outline'
      ]);
      assert.deepEqual(Object.keys(filteredAgyCfg.mcpServers.fast.tools), [
        'batch_search',
        'quick_outline'
      ]);

      // 5. Invalid --host, trailing comma in --tools, or cross-command flags fail fast
      assert.throws(
        () =>
          execFileSync(
            process.execPath,
            [INSTALL_SCRIPT, 'mcp-config', '--host', 'unknown-host'],
            {
              encoding: 'utf8',
              env
            }
          ),
        /Invalid value after --host/
      );
      assert.throws(
        () =>
          execFileSync(
            process.execPath,
            [INSTALL_SCRIPT, 'mcp-config', '--tools', 'batch_search,'],
            {
              encoding: 'utf8',
              env
            }
          ),
        /empty tool entry/i
      );
      assert.throws(
        () =>
          execFileSync(
            process.execPath,
            [INSTALL_SCRIPT, 'install', '--tools', 'batch_search'],
            {
              encoding: 'utf8',
              env
            }
          ),
        /only supported with the 'mcp-config' command/
      );

      // 6. Ported hosts: mcp-config + --rules + install/uninstall round-trips
      const piCfgOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--quiet',
          '--host',
          'pi',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      assert.deepEqual(JSON.parse(piCfgOut).mcpServers['agy-fast'], {
        command: ['node', expectedPosix],
        enabled: true,
        type: 'local'
      });

      const opencodeCfgOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--quiet',
          '--host',
          'opencode',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      const opencodeCfg = JSON.parse(opencodeCfgOut);
      assert.deepEqual(opencodeCfg.mcp.servers['agy-fast'], {
        command: ['node', expectedPosix],
        disabled: false,
        type: 'local'
      });
      assert.equal(opencodeCfg.mcp['agy-fast'], undefined);
      assert.ok(
        Array.isArray(opencodeCfg.plugins) &&
          opencodeCfg.plugins[0].endsWith('/dist/opencode-plugin.mjs')
      );

      const codexCfgOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--quiet',
          '--host',
          'codex',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      assert.match(codexCfgOut, /^\[mcp_servers\.agy-fast\]/m);
      assert.match(codexCfgOut, /command = "node"/);

      const claudeRulesOut = execFileSync(
        process.execPath,
        [
          INSTALL_SCRIPT,
          'mcp-config',
          '--rules',
          '--host',
          'claude-code',
          '--target',
          customTarget
        ],
        { encoding: 'utf8', env }
      );
      assert.match(claudeRulesOut, /Claude Code/);

      const hostHome = await fs.mkdtemp(
        path.join(os.tmpdir(), 'agy-fast-hosts-')
      );
      const hostProject = await fs.mkdtemp(
        path.join(os.tmpdir(), 'agy-fast-hosts-proj-')
      );
      try {
        const hostEnv = makeIsolatedEnv(hostHome);
        hostEnv.XDG_CONFIG_HOME = path.join(hostHome, '.config');
        if (process.platform === 'win32') {
          hostEnv.APPDATA = path.join(hostHome, 'AppData', 'Roaming');
        }

        // Seed existing user config entries to verify non-destructive merge
        await fs.mkdir(path.join(hostHome, '.config', 'opencode'), {
          recursive: true
        });
        await fs.writeFile(
          path.join(hostHome, '.config', 'opencode', 'opencode.json'),
          JSON.stringify({
            mcp: {
              'agy-fast': { command: ['legacy'], enabled: true, type: 'local' },
              servers: { existing: { command: ['echo', 'hi'], type: 'local' } }
            },
            plugins: ['other-plugin']
          }),
          'utf8'
        );
        await fs.mkdir(path.join(hostHome, '.codex'), { recursive: true });
        await fs.writeFile(
          path.join(hostHome, '.codex', 'config.toml'),
          '[mcp_servers.other]\ncommand = "echo"\n',
          'utf8'
        );

        for (const host of ['pi', 'opencode', 'claude-code', 'codex']) {
          execFileSync(
            process.execPath,
            [
              INSTALL_SCRIPT,
              'install',
              '--quiet',
              '--host',
              host,
              '--no-enable',
              '--no-acp'
            ],
            { encoding: 'utf8', env: hostEnv }
          );
        }

        // Verify Pi extension shim
        const piShim = await fs.readFile(
          path.join(hostHome, '.pi', 'agent', 'extensions', 'agy-fast.mjs'),
          'utf8'
        );
        assert.match(piShim, /pi-extension\.mjs/);

        // Verify OpenCode preserved existing entries
        const ocJson = JSON.parse(
          await fs.readFile(
            path.join(hostHome, '.config', 'opencode', 'opencode.json'),
            'utf8'
          )
        );
        assert.ok(ocJson.mcp.servers.existing);
        assert.equal(ocJson.mcp.servers['agy-fast'].disabled, false);
        assert.equal(ocJson.mcp['agy-fast'], undefined);
        assert.ok(ocJson.plugins.includes('other-plugin'));

        // Verify Claude Code MCP + SessionStart hook
        const claudeMcp = JSON.parse(
          await fs.readFile(path.join(hostHome, '.claude.json'), 'utf8')
        );
        assert.ok(claudeMcp.mcpServers['agy-fast']);
        const claudeSettings = JSON.parse(
          await fs.readFile(
            path.join(hostHome, '.claude', 'settings.json'),
            'utf8'
          )
        );
        assert.equal(claudeSettings.hooks.SessionStart.length, 1);

        // Verify Codex TOML preserved [mcp_servers.other] + hooks.json
        const codexToml = await fs.readFile(
          path.join(hostHome, '.codex', 'config.toml'),
          'utf8'
        );
        assert.match(codexToml, /\[mcp_servers\.other\]/);
        assert.match(codexToml, /\[mcp_servers\.agy-fast\]/);
        const codexHooks = JSON.parse(
          await fs.readFile(path.join(hostHome, '.codex', 'hooks.json'), 'utf8')
        );
        assert.equal(codexHooks.hooks.SessionStart.length, 1);

        // Project-local install for claude-code
        execFileSync(
          process.execPath,
          [
            INSTALL_SCRIPT,
            'install',
            '--quiet',
            '--host',
            'claude-code',
            '--project',
            hostProject,
            '--no-enable'
          ],
          { encoding: 'utf8', env: hostEnv }
        );
        assert.ok(
          JSON.parse(
            await fs.readFile(path.join(hostProject, '.mcp.json'), 'utf8')
          ).mcpServers['agy-fast']
        );

        // Uninstall hosts cleanly without clobbering existing entries
        for (const host of ['pi', 'opencode', 'claude-code', 'codex']) {
          execFileSync(
            process.execPath,
            [
              INSTALL_SCRIPT,
              'uninstall',
              '--quiet',
              '--host',
              host,
              '--no-enable',
              '--no-acp'
            ],
            { encoding: 'utf8', env: hostEnv }
          );
        }
        const ocAfter = JSON.parse(
          await fs.readFile(
            path.join(hostHome, '.config', 'opencode', 'opencode.json'),
            'utf8'
          )
        );
        assert.ok(ocAfter.mcp.servers.existing);
        assert.equal(ocAfter.mcp.servers['agy-fast'], undefined);
        assert.equal(ocAfter.mcp['agy-fast'], undefined);
        const codexAfter = await fs.readFile(
          path.join(hostHome, '.codex', 'config.toml'),
          'utf8'
        );
        assert.match(codexAfter, /\[mcp_servers\.other\]/);
        assert.doesNotMatch(codexAfter, /\[mcp_servers\.agy-fast\]/);
      } finally {
        await fs.rm(hostHome, { force: true, recursive: true });
        await fs.rm(hostProject, { force: true, recursive: true });
      }
    } finally {
      await fs.rm(cfgHome, { force: true, recursive: true });
    }
  });

  it('reports read-only local Antigravity storage metrics in doctor without modifying user history', async () => {
    const stgHome = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-doc-storage-')
    );
    try {
      const env = makeIsolatedEnv(stgHome);
      execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable', '--no-acp'],
        { encoding: 'utf8', env }
      );

      // Seed fake conversations DB and a stale (>60d) brain session transcript
      const convDir = path.join(
        stgHome,
        '.gemini',
        'antigravity',
        'conversations'
      );
      const staleLogDir = path.join(
        stgHome,
        '.gemini',
        'antigravity',
        'brain',
        'old-session-1',
        '.system_generated',
        'logs'
      );
      await fs.mkdir(convDir, { recursive: true });
      await fs.mkdir(staleLogDir, { recursive: true });
      const dbFile = path.join(convDir, 'old-session-1.db');
      const trFile = path.join(staleLogDir, 'transcript.jsonl');
      await fs.writeFile(dbFile, 'x'.repeat(4096), 'utf8');
      await fs.writeFile(trFile, '{"type":"USER_INPUT"}\n', 'utf8');
      const oldDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      await fs.utimes(trFile, oldDate, oldDate);
      await fs.utimes(
        path.join(stgHome, '.gemini', 'antigravity', 'brain', 'old-session-1'),
        oldDate,
        oldDate
      );

      const docOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'doctor'],
        { encoding: 'utf8', env }
      );
      assert.match(
        docOut,
        /Storage\s+:.*conversations:.*1 DBs.*1 brain dirs; 1 session\(s\) older than 60d/
      );

      // Also detects antigravity-acp storage and skips storage scan during install hot path
      const acpConvDir = path.join(
        stgHome,
        '.gemini',
        'antigravity-acp',
        'conversations'
      );
      await fs.mkdir(acpConvDir, { recursive: true });
      await fs.writeFile(
        path.join(acpConvDir, 'acp-session.PB'),
        'y'.repeat(2048),
        'utf8'
      );
      const docOut2 = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'doctor'],
        { encoding: 'utf8', env }
      );
      assert.match(docOut2, /Storage\s+:.*conversations:.*2 DBs/);
      const reinstallOut = execFileSync(
        process.execPath,
        [INSTALL_SCRIPT, 'install', '--no-enable', '--no-acp'],
        { encoding: 'utf8', env }
      );
      assert.doesNotMatch(reinstallOut, /^\s*-\s*Storage\s*:/m);

      // Strictly read-only: history files remain untouched
      assert.equal((await fs.stat(dbFile)).size, 4096);
      assert.equal(
        await fs.readFile(trFile, 'utf8'),
        '{"type":"USER_INPUT"}\n'
      );
    } finally {
      await fs.rm(stgHome, { force: true, recursive: true });
    }
  });
});
