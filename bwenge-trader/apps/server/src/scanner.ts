import { createHmac, timingSafeEqual } from 'node:crypto';
import { BIAS_FOR, dueForRefresh, neededTimeframes, stepRun, type Settings } from '@bwenge/core';
import { diffEvents, formatAlert, Ledger, renderSnapshotSvg, svgToPng, type AlertEvent, type AlertKind, type MailSender, type PushPayload, type PushSubscription, type SendResult } from '@bwenge/notify';
import { specOf } from '@bwenge/data';
import type { Candle, CandleSet, Signal, Timeframe } from '@bwenge/engine';
import type { HistoryFn } from './app.js';
import type { JsonStore } from './store.js';

export interface ScannerDeps {
  /** Extra news events (the world's calendar), merged with the settings' own so signals stay away from big news. Keep it stable between calls. */
  extraNews?: () => Array<{ time: number; title: string }>;
  history: HistoryFn; settings: Settings; store: JsonStore; kinds: AlertKind[]; baseUrl: string;
  push?: (sub: PushSubscription, p: PushPayload) => Promise<SendResult>; mail?: MailSender; emailTo?: string[]; /** True for a device whose person has not unlocked this signal: it only hears that there is one. */ shut?: (sub: PushSubscription, s: Signal) => boolean;
  now?: () => number; log?: (m: string) => void;
}
export interface TickResult { events: number; sent: number; failed: number; skipped: number }

/**
 * The always-on part: once a candle closes it refreshes the candles, runs the engine, and turns what changed (a new signal, the entry being
 * reached, the target or the stop being hit) into alerts on every channel. It remembers what it sent, so a restart never repeats an alert,
 * and the very first run after a fresh start only learns the recent history without alerting.
 */
export class Scanner {
  /** The candles the scanner last fetched for a timeframe (read-only copy). */
  latest(tf: Timeframe): Candle[] { return this.sets[tf] ?? []; }
  /** All candle sets the scanner holds (read-only). */
  allSets(): CandleSet { return this.sets; }
  /** The last error a scan hit (cleared by the next good scan), so the agent can say why the data is old. */
  lastError: string | undefined;
  private sets: CandleSet = {}; private fetchedAt: Partial<Record<Timeframe, number>> = {}; private timer: ReturnType<typeof setInterval> | null = null; private busy = false;
  constructor(private d: ScannerDeps) {}
  private now() { return (this.d.now ?? Date.now)(); }
  private log(m: string) { (this.d.log ?? (() => {}))(m); }

  start(everyMs = 30_000) { void this.safeTick(); this.timer = setInterval(() => void this.safeTick(), everyMs); }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  private async safeTick() { if (this.busy) return; this.busy = true; try { const r = await this.tick(); this.lastError = undefined; if (r.events) this.log(`alerts: ${r.events} events, ${r.sent} sent, ${r.failed} failed`); } catch (e) { this.lastError = e instanceof Error ? e.message : 'error'; this.log(`scan failed: ${this.lastError}`); } finally { this.busy = false; } }

  async tick(): Promise<TickResult> {
    const now = this.now(), extra = this.d.extraNews?.() ?? [], s = extra.length ? { ...this.d.settings, news: [...this.d.settings.news, ...extra] } : this.d.settings;
    for (const tf of neededTimeframes(s.entryTf, BIAS_FOR[s.entryTf])) {
      if (!dueForRefresh(tf, this.fetchedAt[tf], now) && this.sets[tf]?.length) continue;
      this.sets[tf] = await this.d.history(tf, 450); this.fetchedAt[tf] = now;
    }
    const st = this.d.store.load(); const before = st.run?.log ?? [];
    const { state, fresh } = stepRun(st.run, this.sets, s, now);
    const events = diffEvents(before, state.log, fresh).filter((e) => this.d.kinds.includes(e.kind));
    const ledger = Ledger.from(st.ledger); const res: TickResult = { events: 0, sent: 0, failed: 0, skipped: 0 };
    // Alerts that failed earlier are tried again first; each gets a few attempts, then is dropped.
    const queue = [...st.outbox, ...events].filter((e, i, all) => all.findIndex((x) => x.key === e.key) === i); const outbox: AlertEvent[] = [];
    for (const ev of queue) {
      if (!ledger.shouldSend(ev.key)) { res.skipped++; continue; }
      res.events++; ledger.attempt(ev.key);
      const r = await this.deliver(ev, st.subs); res.sent += r.sent; res.failed += r.failed;
      if (r.sent > 0 || !r.channels) ledger.done(ev.key); else if (ledger.shouldSend(ev.key)) outbox.push(ev);
    }
    this.d.store.save({ ...this.d.store.load(), run: state, outbox, ledger: ledger.toJSON() as typeof st.ledger });
    return res;
  }

  private async deliver(ev: AlertEvent, subs: PushSubscription[]) {
    const msg = formatAlert(ev), snap = this.snapshotUrl(ev.signal); let sent = 0, failed = 0, channels = 0;
    if (this.d.push && subs.length) {
      channels++; const payload: PushPayload = { title: msg.title, body: msg.text.split('\n')[0]!, tag: msg.tag, image: snap, url: this.d.baseUrl };
      for (const sub of [...subs]) { const r = await this.d.push(sub, this.d.shut?.(sub, ev.signal) ? { title: 'New on Gold', body: 'Open Fidxtrade to see it.', tag: msg.tag, url: this.d.baseUrl } : payload); if (r === 'ok') sent++; else if (r === 'gone') subs.splice(subs.indexOf(sub), 1); else failed++; }
    }
    if (this.d.mail && this.d.emailTo?.length) { channels++; const png = this.snapshotPng(ev.signal), card = formatAlert(ev, false, !!png, this.d.baseUrl, specOf(ev.signal.symbol).name); if (await this.d.mail({ to: this.d.emailTo, subject: card.subject, text: card.plain, html: card.html, png: png ?? undefined })) sent++; else failed++; }
    return { sent, failed, channels };
  }

  /** The chart picture for a signal, from the candles the server holds right now. */
  snapshotPng(sig: Signal): Uint8Array | null {
    const candles = this.sets[sig.timeframe]; if (!candles?.length) return null;
    return svgToPng(renderSnapshotSvg({ candles, signal: sig, drawings: this.d.store.load().run?.drawings }));
  }
  /** An unguessable address for the picture (an HMAC of the signal id), so the browser's notification can fetch it without a login. */
  token(id: string) { return `${Buffer.from(id).toString('base64url')}.${createHmac('sha256', this.d.store.load().secret).update(id).digest('base64url').slice(0, 24)}`; }
  snapshotUrl(sig: Signal) { return `${this.d.baseUrl.replace(/\/$/, '')}/snap/${this.token(sig.id)}.png`; }
  snapshotByToken(token: string): Uint8Array | null {
    const [b, mac] = token.split('.'); if (!b || !mac) return null; let id: string; try { id = Buffer.from(b, 'base64url').toString('utf8'); } catch { return null; }
    const want = this.token(id).split('.')[1]!; if (mac.length !== want.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
    const sig = this.d.store.load().run?.log.find((l) => l.signal.id === id)?.signal; return sig ? this.snapshotPng(sig) : null;
  }
}
