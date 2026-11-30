import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");

const entrypoints = [
  {
    in: path.join(rootDir, "src", "mcp-server.ts"),
    out: path.join(distDir, "mcp-server.mjs"),
    banner: "#!/usr/bin/env bun\n// batch-fast MCP Stdio Server (bundled zero-dependency ESM)\n",
    executable: true,
  },
  {
    in: path.join(rootDir, "src", "session-start.ts"),
    out: path.join(distDir, "session-start.mjs"),
    banner: "// batch-fast SessionStart Hook (bundled zero-dependency ESM)\n",
  },
  {
    in: path.join(rootDir, "src", "benchmark.ts"),
    out: path.join(distDir, "benchmark.mjs"),
    banner: "#!/usr/bin/env bun\n// batch-fast Offline Transcript Benchmark CLI\n",
    executable: true,
  },
  {
    in: path.join(rootDir, "src", "updater.ts"),
    out: path.join(distDir, "updater.mjs"),
    banner:
      "#!/usr/bin/env bun\n// batch-fast Background & CLI Auto-Updater (zero-dependency ESM)\n",
    executable: true,
  },
];

await fs.mkdir(distDir, { recursive: true });

if (!process.versions.bun) {
  console.error("Run the build with Bun (bun scripts/build.mjs): it uses Bun's bundler.");
  process.exit(1);
}

for (const entry of entrypoints) {
  // `target: "node"` keeps the bundles free of Bun-only APIs: they run on Bun and on Node.js
  // (Claude Desktop starts the server with its own Node.js).
  const result = await Bun.build({
    entrypoints: [entry.in],
    outdir: distDir,
    naming: path.basename(entry.out),
    target: "node",
    format: "esm",
    minify: false,
    sourcemap: "none",
    banner: entry.banner,
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  if (entry.executable && process.platform !== "win32") {
    await fs.chmod(entry.out, 0o755);
  }
  const stat = await fs.stat(entry.out);
  const rel = path.relative(rootDir, entry.out);
  console.log(`Built ${rel} (${(stat.size / 1024).toFixed(1)} KB)`);
}
