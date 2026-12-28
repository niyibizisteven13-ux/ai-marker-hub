import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Writes a small private file in one step, so a crash never leaves half of it. */
export const writeWhole = (file: string, body: string | Uint8Array) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.tmp`, body, { mode: 0o600 }); renameSync(`${file}.tmp`, file); };
/** Reads a JSON file. One that cannot be read is kept beside as .broken, never thrown away. */
export function readWhole<T>(file: string, log: (m: string) => void): T | null {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch { log(`${file} could not be read; it was kept as .broken`); try { renameSync(file, `${file}.broken`); } catch { /* read only */ } return null; }
}
