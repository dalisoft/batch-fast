import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  createAgyFastServer,
  parseMcpServerCliArgs
} from '../src/mcp-server-core.js';
import { runApplyEdits } from '../src/tools/apply-edits.js';
import { runBatchSearch } from '../src/tools/batch-search.js';
import { runQuickOutline } from '../src/tools/read-slices.js';

describe('fork-integrated features', () => {
  it('adds [header L1-LN] to code outlines and omits it for markdown/json (kokoroX)', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-fast-header-'));
    try {
      await fs.writeFile(
        path.join(tmpDir, 'app.ts'),
        [
          "import fs from 'node:fs';",
          "import path from 'node:path';",
          '',
          "const VERSION = '1.0.0';",
          '',
          'export function runApp() {',
          '  return VERSION;',
          '}'
        ].join('\n'),
        'utf8'
      );
      await fs.writeFile(
        path.join(tmpDir, 'README.md'),
        '# Title\n\nIntro\n\n## Section\nBody\n',
        'utf8'
      );

      const res = await runQuickOutline({
        cwd: tmpDir,
        paths: ['app.ts', 'README.md']
      });
      assert.equal(res.isError, false);
      assert.match(
        res.text,
        /## Outline: app\.ts \(\d+ lines\) \[header L1-L4\]/
      );
      assert.doesNotMatch(res.text, /README\.md.*\[header/);
    } finally {
      await fs.rm(tmpDir, { force: true, recursive: true });
    }
  });

  it('supports symbol, def, refs queries and excludes *.tsbuildinfo (NyeowsZ)', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-fast-sym-'));
    try {
      await fs.writeFile(
        path.join(tmpDir, 'math.ts'),
        [
          'export function computeTotal(a: number, b: number): number {',
          '  return a + b;',
          '}'
        ].join('\n'),
        'utf8'
      );
      await fs.writeFile(
        path.join(tmpDir, 'caller.ts'),
        [
          "import { computeTotal } from './math';",
          'export const result = computeTotal(1, 2);'
        ].join('\n'),
        'utf8'
      );
      await fs.writeFile(
        path.join(tmpDir, 'tsconfig.tsbuildinfo'),
        '{"program":{"computeTotal":true}}',
        'utf8'
      );

      const res = await runBatchSearch({
        cwd: tmpDir,
        queries: [
          { includeBody: true, pattern: 'computeTotal', type: 'def' },
          { pattern: 'computeTotal', type: 'refs' },
          { pattern: 'computeTotal', type: 'symbol' },
          { pattern: 'computeTotal', type: 'text' }
        ]
      });
      assert.equal(res.isError, false);
      assert.match(res.text, /math\.ts:1-3 \[function\] computeTotal/);
      assert.match(res.text, /return a \+ b;/);
      assert.match(res.text, /caller\.ts/);
      assert.doesNotMatch(res.text, /tsconfig\.tsbuildinfo/);
    } finally {
      await fs.rm(tmpDir, { force: true, recursive: true });
    }
  });

  it('supports atomic delete, moveTo with rollback, and guarded range edits (NyeowsZ)', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-fast-edits-'));
    try {
      const aPath = path.join(tmpDir, 'a.txt');
      const bPath = path.join(tmpDir, 'b.txt');
      const movedPath = path.join(tmpDir, 'sub', 'moved.txt');
      const guardedPath = path.join(tmpDir, 'guarded.ts');

      await fs.writeFile(aPath, 'alpha\n', 'utf8');
      await fs.writeFile(bPath, 'beta\n', 'utf8');
      await fs.writeFile(
        guardedPath,
        ['function demo() {', '  const x = 1;', '  return x;', '}'].join('\n'),
        'utf8'
      );

      // Guarded range mismatch aborts cleanly
      const badGuard = await runApplyEdits({
        cwd: tmpDir,
        edits: [
          {
            hunks: [
              {
                anchorEnd: 'return x;',
                anchorStart: 'WRONG_ANCHOR',
                endLine: 3,
                replacement: '  const x = 2;\n  return x;',
                startLine: 2
              }
            ],
            path: 'guarded.ts'
          }
        ]
      });
      assert.equal(badGuard.isError, true);
      assert.match(badGuard.text, /anchorStart/);

      // Guarded range match + moveTo + delete in one atomic batch
      const okBatch = await runApplyEdits({
        cwd: tmpDir,
        edits: [
          {
            hunks: [
              {
                anchorEnd: 'return x;',
                anchorStart: 'const x = 1',
                endLine: 3,
                replacement: '  const x = 42;\n  return x;',
                startLine: 2
              }
            ],
            path: 'guarded.ts'
          },
          { moveTo: 'sub/moved.txt', path: 'a.txt' },
          { delete: true, path: 'b.txt' }
        ]
      });
      assert.equal(okBatch.isError, false, okBatch.text);
      assert.match(okBatch.text, /moved -> sub\/moved\.txt/);
      assert.match(okBatch.text, /deleted/);
      assert.equal(await fs.readFile(movedPath, 'utf8'), 'alpha\n');
      assert.match(await fs.readFile(guardedPath, 'utf8'), /const x = 42/);
      await assert.rejects(fs.stat(aPath));
      await assert.rejects(fs.stat(bPath));
    } finally {
      await fs.rm(tmpDir, { force: true, recursive: true });
    }
  });

  it('enforces --workspace-boundary, --allowed-roots, and --disable-verify (haukist)', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-fast-bound-'));
    const outsideDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'agy-fast-out-')
    );
    try {
      await fs.writeFile(path.join(tmpRoot, 'in.txt'), 'hello\n', 'utf8');
      await fs.writeFile(
        path.join(outsideDir, 'secret.txt'),
        'secret\n',
        'utf8'
      );

      const parsed = parseMcpServerCliArgs([
        '--workspace-boundary=strict',
        `--allowed-roots=${tmpRoot}`,
        '--disable-verify'
      ]);
      assert.equal(parsed.ok, true);
      if (parsed.ok && !parsed.help) {
        assert.equal(parsed.workspaceBoundary, 'strict');
        assert.deepEqual(parsed.allowedRoots, [path.resolve(tmpRoot)]);
        assert.equal(parsed.disableVerify, true);
      }

      const server = createAgyFastServer({
        allowedRoots: [tmpRoot],
        disableVerify: true,
        workspaceBoundary: 'strict'
      });

      const listTools = (server as any).tools.get('apply_edits').definition();
      assert.equal(listTools.inputSchema.properties.verify, undefined);

      // Runtime verify rejection
      const verifyBlocked = await (server as any).tools
        .get('apply_edits')
        .handler({
          cwd: tmpRoot,
          edits: [
            { hunks: [{ replacement: 'hi', target: 'hello' }], path: 'in.txt' }
          ],
          verify: 'echo pwn'
        });
      assert.equal(verifyBlocked.isError, true);
      assert.match(verifyBlocked.text, /--disable-verify/);

      // Boundary escape rejection via ../
      const escapedSearch = await (server as any).tools
        .get('batch_search')
        .handler({
          cwd: tmpRoot,
          queries: [
            {
              path: path.relative(tmpRoot, outsideDir),
              pattern: 'secret',
              type: 'text'
            }
          ]
        });
      assert.equal(escapedSearch.isError, true);
      assert.match(escapedSearch.text, /Workspace boundary rejected/);

      // Strict mode with no roots rejects
      const strictNoRoots = createAgyFastServer({
        workspaceBoundary: 'strict'
      });
      const noRootsRes = await (strictNoRoots as any).tools
        .get('quick_outline')
        .handler({
          cwd: tmpRoot,
          paths: ['in.txt']
        });
      assert.equal(noRootsRes.isError, true);
      assert.match(noRootsRes.text, /no trusted roots/);
    } finally {
      await fs.rm(tmpRoot, { force: true, recursive: true });
      await fs.rm(outsideDir, { force: true, recursive: true });
    }
  });
});
