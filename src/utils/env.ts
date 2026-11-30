export function getEnvCaseInsensitive(
  env: Record<string, string | undefined>,
  name: string,
  platform: NodeJS.Platform = process.platform
): string | undefined {
  if (platform !== 'win32') return env[name];
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

/**
 * Reads `BATCH_FAST_<suffix>` first, falling back to legacy `AGY_FAST_<suffix>`
 * for backwards compatibility.
 */
export function getFastEnv(
  env: Record<string, string | undefined>,
  suffix: string,
  platform: NodeJS.Platform = process.platform
): string | undefined {
  const primary = getEnvCaseInsensitive(env, `BATCH_FAST_${suffix}`, platform);
  if (primary !== undefined && primary.trim() !== '') return primary;
  const fallback = getEnvCaseInsensitive(env, `AGY_FAST_${suffix}`, platform);
  if (fallback !== undefined && fallback.trim() !== '') return fallback;
  return primary ?? fallback;
}
