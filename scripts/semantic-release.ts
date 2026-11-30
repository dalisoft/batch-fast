#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const channelArg =
  args.find((a) => a.startsWith('--channel='))?.slice('--channel='.length) ||
  'beta';

function git(gitArgs: string[]): string {
  const res = spawnSync('git', gitArgs, {
    cwd: rootDir,
    encoding: 'utf8'
  });
  if (res.status !== 0) {
    throw new Error(`git ${gitArgs.join(' ')} failed: ${res.stderr}`);
  }
  return res.stdout.trim();
}

type Channel = string;
type Bump = 'major' | 'minor' | 'patch' | null;

function getLatestTag(channel: Channel): string | null {
  const matchPattern =
    channel === 'beta' ? 'v[0-9]*.[0-9]*.[0-9]*-agy' : 'v[0-9]*.[0-9]*.[0-9]*';
  const res = spawnSync(
    'git',
    ['describe', '--tags', '--abbrev=0', '--match', matchPattern],
    { cwd: rootDir, encoding: 'utf8' }
  );
  if (res.status !== 0) return null;
  const tag = res.stdout.trim() || null;
  if (channel === 'stable' && tag?.includes('-')) return null;
  return tag;
}

function parseSemver(ver: string) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(ver);
  if (!m) return null;
  return {
    major: Number.parseInt(m[1] ?? '0', 10),
    minor: Number.parseInt(m[2] ?? '0', 10),
    patch: Number.parseInt(m[3] ?? '0', 10),
    pre: m[4] || null
  };
}

function classifyCommits(commits: string[]) {
  let bump: Bump = null;
  const featLines: string[] = [];
  const fixLines: string[] = [];
  const otherLines: string[] = [];

  for (const commit of commits) {
    const [hash, subject, body = ''] = commit.split('\x1f');
    if (!subject) continue;
    if (/^chore\(release\):/i.test(subject)) continue;

    const isBreaking =
      /^[a-z]+(?:\([^)]+\))?!:/i.test(subject) ||
      /BREAKING CHANGE:/i.test(body);
    if (isBreaking) {
      bump = 'major';
      featLines.push(`- **Breaking:** ${subject} (\`${hash}\`)`);
      continue;
    }

    if (/^feat(?:\([^)]+\))?:/i.test(subject)) {
      if (bump !== 'major') bump = 'minor';
      featLines.push(`- ${subject} (\`${hash}\`)`);
    } else if (/^(?:fix|perf|refactor)(?:\([^)]+\))?:/i.test(subject)) {
      if (!bump) bump = 'patch';
      fixLines.push(`- ${subject} (\`${hash}\`)`);
    } else if (/^(?:docs|ci|build)(?:\([^)]+\))?:/i.test(subject)) {
      otherLines.push(`- ${subject} (\`${hash}\`)`);
    }
  }

  return { bump, featLines, fixLines, otherLines };
}

function computeNextVersion(
  latestTag: string | null,
  currentVer: string,
  bump: Bump,
  channel: Channel
): string {
  if (!latestTag && channel === 'beta') {
    return '0.0.1-agy';
  }
  const parsed = parseSemver(latestTag ?? currentVer) ?? {
    major: 0,
    minor: 0,
    patch: 0,
    pre: null
  };
  let { major, minor, patch } = parsed;
  if (bump === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bump === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  const base = `${major}.${minor}.${patch}`;
  return channel === 'beta' ? `${base}-agy` : base;
}

const headSubject = git(['log', '-1', '--pretty=%s']);
if (
  /^chore\(release\):/i.test(headSubject) ||
  /\[skip ci\]/i.test(headSubject)
) {
  console.log(JSON.stringify({ reason: 'release-commit', released: false }));
  process.exit(0);
}

function resolveRange(latestTag: string | null): string {
  if (latestTag) return `${latestTag}..HEAD`;
  for (const ref of ['origin/main', 'main', 'v0.3.3']) {
    const check = spawnSync('git', ['rev-parse', '--verify', '--quiet', ref], {
      cwd: rootDir,
      encoding: 'utf8'
    });
    if (check.status === 0) return `${ref}..HEAD`;
  }
  return 'HEAD';
}

const latestTag = getLatestTag(channelArg);
const range = resolveRange(latestTag);
const rawLog = git(['log', range, '--pretty=format:%h%x1f%s%x1f%b%x1e']);
const commits = rawLog
  .split('\x1e')
  .map((c) => c.trim())
  .filter(Boolean);

const { bump, featLines, fixLines, otherLines } = classifyCommits(commits);
if (!bump) {
  console.log(
    JSON.stringify({
      latestTag,
      reason: 'no-releasable-commits',
      released: false
    })
  );
  process.exit(0);
}

const pkgPath = path.join(rootDir, 'package.json');
const pluginPath = path.join(rootDir, 'plugin.json');
const mcpCorePath = path.join(rootDir, 'src', 'mcp-server-core.ts');
const changelogPath = path.join(rootDir, 'CHANGELOG.md');

const pkgJson = JSON.parse(await fs.readFile(pkgPath, 'utf8'));
const nextVersion = computeNextVersion(
  latestTag,
  pkgJson.version,
  bump,
  channelArg
);
const nextTag = `v${nextVersion}`;
const today = new Date().toISOString().slice(0, 10);

const sections = [];
if (featLines.length > 0) sections.push(`### Added\n\n${featLines.join('\n')}`);
if (fixLines.length > 0)
  sections.push(`### Fixed & Improved\n\n${fixLines.join('\n')}`);
if (otherLines.length > 0)
  sections.push(`### Other\n\n${otherLines.join('\n')}`);
const notesBody = sections.join('\n\n') || '- Maintenance release';
const newSection = `## [${nextVersion}] - ${today}\n\n${notesBody}\n\n---`;

if (dryRun) {
  console.log(
    JSON.stringify({
      bump,
      channel: channelArg,
      commits: commits.length,
      latestTag,
      nextTag,
      nextVersion,
      notesBody,
      released: true
    })
  );
  process.exit(0);
}

pkgJson.version = nextVersion;
await fs.writeFile(pkgPath, `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf8');

const pluginJson = JSON.parse(await fs.readFile(pluginPath, 'utf8'));
pluginJson.version = nextVersion;
await fs.writeFile(
  pluginPath,
  `${JSON.stringify(pluginJson, null, 2)}\n`,
  'utf8'
);

const mcpCoreSrc = await fs.readFile(mcpCorePath, 'utf8');
const updatedMcpCore = mcpCoreSrc.replace(
  /const SERVER_VERSION = '[^']+';/,
  `const SERVER_VERSION = '${nextVersion}';`
);
await fs.writeFile(mcpCorePath, updatedMcpCore, 'utf8');

const changelog = await fs.readFile(changelogPath, 'utf8');
const marker = '\n---\n\n';
const idx = changelog.indexOf(marker);
const updatedChangelog =
  idx !== -1
    ? `${changelog.slice(0, idx + marker.length)}${newSection}\n\n${changelog.slice(idx + marker.length)}`
    : `${newSection}\n\n${changelog}`;
await fs.writeFile(changelogPath, updatedChangelog, 'utf8');

const buildRes = spawnSync('bun', ['run', 'build'], {
  cwd: rootDir,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit']
});
if (buildRes.stdout) {
  process.stderr.write(buildRes.stdout);
}
if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1);
}

await fs.writeFile('/tmp/release-notes.md', `${notesBody}\n`, 'utf8');

console.log(
  JSON.stringify({
    bump,
    channel: channelArg,
    latestTag,
    nextTag,
    nextVersion,
    released: true
  })
);
