import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { RunState } from '@bwenge/core';
import type { AlertEvent, PushSubscription } from '@bwenge/notify';
import type { Brief } from './brief.js';
import type { Edge } from './edge.js';
import type { Review } from './review.js';
import type { AutopilotState } from './autopilot.js';

export interface ServerState { run?: RunState; /** Alerts that failed to send and will be retried. */ outbox: AlertEvent[]; ledger: Record<string, { attempts: number; done: boolean }>; /** Push devices; `user` is who subscribed it, so a person's own trade alerts reach only their devices. */ subs: Array<PushSubscription & { user?: string }>; secret: string; /** The weekly brief and the edge table, so they survive a restart. */ brief?: Brief; edge?: Edge; reviews?: Review[]; autopilot?: AutopilotState }

/** Everything the server must remember across restarts, in one small JSON file, written atomically (write a temp file, then rename). */
export class JsonStore {
  private cache: ServerState | null = null;
  constructor(private file: string) {}
  load(): ServerState {
    if (this.cache) return this.cache;
    let s: Partial<ServerState> = {}; try { if (existsSync(this.file)) s = JSON.parse(readFileSync(this.file, 'utf8')); } catch { /* start fresh if the file is damaged */ }
    this.cache = { run: s.run, brief: s.brief, edge: s.edge, reviews: Array.isArray(s.reviews) ? s.reviews : undefined, autopilot: s.autopilot, outbox: Array.isArray(s.outbox) ? s.outbox : [], ledger: s.ledger ?? {}, subs: Array.isArray(s.subs) ? s.subs : [], secret: typeof s.secret === 'string' && s.secret.length >= 32 ? s.secret : randomBytes(32).toString('hex') };
    return this.cache;
  }
  /** Changes some keys on the freshest state, so two jobs saving at nearly the same time never undo each other. */
  patch(p: Partial<ServerState>) { this.save({ ...this.load(), ...p }); }
  save(s: ServerState = this.load()) {
    this.cache = s; mkdirSync(dirname(this.file), { recursive: true }); const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 }); renameSync(tmp, this.file);
  }
}
