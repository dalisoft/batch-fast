import { promises as fs } from "node:fs";

export interface BunSubprocess {
  pid: number;
  stdout: ReadableStream<Uint8Array> | null;
  stderr: ReadableStream<Uint8Array> | null;
  exited: Promise<number>;
  exitCode: number | null;
  signalCode: string | null;
  kill(signal?: number | string): void;
}

export interface BunSpawnOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  stdin?: "ignore";
  stdout?: "pipe";
  stderr?: "pipe";
  windowsHide?: boolean;
}

export interface BunFileHandle {
  text(): Promise<string>;
  bytes?: () => Promise<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface BunNamespace {
  spawn(cmd: string[], opts: BunSpawnOptions): BunSubprocess;
  which?(bin: string): string | null;
  file(filePath: string): BunFileHandle;
}

declare const Bun: BunNamespace | undefined;

export const isBunRuntime: boolean = typeof Bun === "object" && Bun !== null;

export function bunWhich(bin: string): string | null {
  if (!isBunRuntime || typeof Bun?.which !== "function") return null;
  return Bun.which(bin);
}

export function bunSpawn(cmd: string[], opts: BunSpawnOptions): BunSubprocess {
  return Bun!.spawn(cmd, opts);
}

/**
 * Reads a file into a Node-compatible `Buffer`, using `Bun.file()` when running
 * under Bun to avoid `node:fs.promises` wrapper overhead.
 */
export async function readFileBufferFast(filePath: string): Promise<Buffer> {
  if (isBunRuntime && Bun) {
    const file = Bun.file(filePath);
    const u8 = file.bytes ? await file.bytes() : new Uint8Array(await file.arrayBuffer());
    return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength);
  }
  return fs.readFile(filePath);
}

/**
 * Reads a UTF-8 text file, using `Bun.file().text()` when running under Bun.
 */
export async function readFileUtf8Fast(filePath: string): Promise<string> {
  if (isBunRuntime && Bun) {
    return Bun.file(filePath).text();
  }
  return fs.readFile(filePath, "utf8");
}
