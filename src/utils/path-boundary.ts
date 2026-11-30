import fs from 'node:fs';
import path from 'node:path';
import { expandHome } from './fs-utils.js';

export type WorkspaceBoundaryMode = 'auto' | 'strict' | 'off';

export interface BoundaryRuntimeOptions {
  /** Optional workspace boundary roots; when set, cwd and every target path must stay inside. */
  allowedRoots?: readonly string[];
}

export interface BoundaryTarget {
  path: string;
  label: string;
}

export function parseWorkspaceBoundaryMode(
  raw: unknown
): WorkspaceBoundaryMode | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'auto' || norm === 'strict' || norm === 'off') {
    return norm;
  }
  return null;
}

/**
 * Strictly parses a boolean environment variable. Returns `null` for unrecognized
 * values so typos (e.g. `ture`) never silently fall back to an insecure default.
 */
export function parseBooleanFlagEnvStrict(raw: unknown): boolean | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  if (norm === '1' || norm === 'true' || norm === 'yes' || norm === 'on') {
    return true;
  }
  if (norm === '0' || norm === 'false' || norm === 'no' || norm === 'off') {
    return false;
  }
  return null;
}

export function isUncOrDevicePath(inputPath: string): boolean {
  const trimmed = inputPath.trim();
  return (
    trimmed.startsWith('\\\\') ||
    trimmed.startsWith('//') ||
    /^\\\\[?.]\\/.test(trimmed)
  );
}

function isAbsoluteAllowedRootEntry(
  rawEntry: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  if (platform === 'win32') {
    return /^(?:[A-Za-z]:[\\/]|\\\\[^\\?][^\\]*\\[^\\]+)/.test(rawEntry);
  }
  return path.posix.isAbsolute(rawEntry);
}

export function parseAllowedRootsList(
  raw: string | undefined,
  delimiter = path.delimiter,
  platform: NodeJS.Platform = process.platform
): string[] {
  if (!raw || !raw.trim()) return [];
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const seen = new Set<string>();
  const roots: string[] = [];
  for (const part of raw.split(delimiter)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const expanded = expandHome(trimmed);
    if (!isAbsoluteAllowedRootEntry(expanded, platform)) {
      throw new Error(
        `Allowed root must be an absolute path (got ${JSON.stringify(trimmed)}).`
      );
    }
    const resolved = pathImpl.resolve(expanded);
    const key = normalizeCompareKey(resolved, platform);
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(resolved);
  }
  return roots;
}

export function normalizeCompareKey(
  p: string,
  platform: NodeJS.Platform = process.platform
): string {
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const resolved = pathImpl.resolve(p);
  const root = pathImpl.parse(resolved).root;
  const trimmed =
    resolved.length > root.length
      ? resolved.replace(platform === 'win32' ? /[\\/]+$/ : /\/+$/, '')
      : resolved;
  return platform === 'win32' || platform === 'darwin'
    ? trimmed.toLowerCase()
    : trimmed;
}

function realpathOrNearestAncestor(targetPath: string): string {
  const resolved = path.resolve(expandHome(targetPath));
  const realpathFn =
    typeof fs.realpathSync.native === 'function'
      ? fs.realpathSync.native
      : fs.realpathSync;
  const suffixParts: string[] = [];
  let cursor = resolved;
  while (true) {
    try {
      const real = realpathFn(cursor);
      return suffixParts.length > 0
        ? path.join(real, ...suffixParts.reverse())
        : real;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        return resolved;
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        return resolved;
      }
      suffixParts.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

function isSameOrSubpath(
  candidateReal: string,
  rootReal: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const candKey = normalizeCompareKey(candidateReal, platform);
  const rootKey = normalizeCompareKey(rootReal, platform);
  const rel = pathImpl.relative(rootKey, candKey);
  return (
    rel === '' ||
    (rel !== '..' &&
      !rel.startsWith(`..${pathImpl.sep}`) &&
      !pathImpl.isAbsolute(rel))
  );
}

/**
 * Verifies that `targetPath` (resolved relative to `baseCwd` when relative, and
 * following symlinks on the nearest existing ancestor) stays within at least one
 * of `allowedRoots`. Throws a descriptive Error if outside or UNC/device path.
 */
export function assertPathWithinRoots(
  targetPath: string,
  allowedRoots: readonly string[],
  label = 'path',
  baseCwd?: string
): string {
  if (allowedRoots.length === 0) {
    throw new Error(
      `Workspace boundary check failed for ${label}: no allowed roots configured.`
    );
  }
  const trimmed = targetPath.trim();
  if (!trimmed) {
    throw new Error(`Workspace boundary check failed: empty ${label}.`);
  }
  if (isUncOrDevicePath(trimmed)) {
    throw new Error(
      `Workspace boundary rejected UNC/device ${label}: ${JSON.stringify(targetPath)}.`
    );
  }
  const expanded = expandHome(trimmed);
  const resolved = path.isAbsolute(expanded)
    ? path.resolve(expanded)
    : path.resolve(baseCwd ?? process.cwd(), expanded);
  const realCandidate = realpathOrNearestAncestor(resolved);
  for (const root of allowedRoots) {
    const realRoot = realpathOrNearestAncestor(root);
    if (isSameOrSubpath(realCandidate, realRoot)) {
      return realCandidate;
    }
  }
  throw new Error(
    `Workspace boundary rejected ${label} ${JSON.stringify(targetPath)} (outside allowed roots: ${allowedRoots.join(', ')}).`
  );
}
