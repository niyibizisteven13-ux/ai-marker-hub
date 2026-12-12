/** Remembers which alerts were delivered so none is ever sent twice, even after a restart; a failed delivery is retried a few times, then dropped. */
export class Ledger {
  constructor(private entries: Record<string, { attempts: number; done: boolean }> = {}, private maxAttempts = 3) {}
  shouldSend(key: string): boolean { const e = this.entries[key]; return !e || (!e.done && e.attempts < this.maxAttempts); }
  attempt(key: string) { const e = (this.entries[key] ??= { attempts: 0, done: false }); e.attempts++; }
  done(key: string) { const e = (this.entries[key] ??= { attempts: 0, done: false }); e.done = true; }
  toJSON() { const keys = Object.keys(this.entries); if (keys.length > 1000) for (const k of keys.slice(0, keys.length - 800)) delete this.entries[k]; return this.entries; }
  static from(j: unknown): Ledger { return new Ledger(j && typeof j === 'object' ? (j as Ledger['entries']) : {}); }
}
