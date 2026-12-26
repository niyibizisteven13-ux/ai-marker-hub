import type { Candle } from '../types.js';
const DAY = 86_400_000;
/** Pine names timeframes in minutes ("15", "240") or with a letter ("D", "W", "M"). */
export function tfMs(tf: string, chart: number): number { if (!tf) return chart; const m = /^(\d*)([SDWM]?)$/i.exec(tf); if (!m) return NaN; const n = m[1] ? Number(m[1]) : 1; switch ((m[2] ?? '').toUpperCase()) { case 'S': return n * 1000; case 'D': return n * DAY; case 'W': return n * 7 * DAY; case 'M': return n * 30 * DAY; default: return m[1] ? n * 60_000 : NaN; } }
export function tfName(ms: number): string { if (ms >= 28 * DAY) return `${Math.round(ms / (30 * DAY))}M`.replace(/^1M$/, 'M'); if (ms >= 7 * DAY) return ms === 7 * DAY ? 'W' : `${Math.round(ms / (7 * DAY))}W`; if (ms >= DAY) return ms === DAY ? 'D' : `${Math.round(ms / DAY)}D`; return ms < 60_000 ? `${ms / 1000}S` : String(ms / 60_000); }
/** Where the candle of this length that holds the moment starts (UTC; weeks start on Monday). */
export function startOf(t: number, ms: number): number { if (ms >= 28 * DAY) { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); } if (ms >= 7 * DAY && ms % (7 * DAY) === 0) return Math.floor((t - 4 * DAY) / ms) * ms + 4 * DAY; return Math.floor(t / ms) * ms; }
export function endOf(t: number, ms: number): number { if (ms >= 28 * DAY) { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); } return t + ms; }
export function group(c: Candle[], ms: number): Candle[] { const out: Candle[] = []; let k: Candle | null = null; for (const x of c) { const s = startOf(x.time, ms); if (!k || k.time !== s) { k = { time: s, open: x.open, high: x.high, low: x.low, close: x.close, ...(x.volume !== undefined ? { volume: x.volume } : {}) }; out.push(k); } else { k.high = Math.max(k.high, x.high); k.low = Math.min(k.low, x.low); k.close = x.close; if (x.volume !== undefined) k.volume = (k.volume ?? 0) + x.volume; } } return out; }
export function heikin(c: Candle[]): Candle[] { let o = 0, k = 0; return c.map((x, i) => { const close = (x.open + x.high + x.low + x.close) / 4, open = i ? (o + k) / 2 : (x.open + x.close) / 2; o = open; k = close; return { ...x, open, close, high: Math.max(x.high, open, close), low: Math.min(x.low, open, close) }; }); }

const offs = new Map<string, number>(), fmts = new Map<string, Intl.DateTimeFormat | null>();
/** How far this time zone is from UTC at this moment, in milliseconds. */
export function offset(t: number, tz: string | undefined): number {
  if (!tz || tz === 'Etc/UTC' || tz === 'UTC' || tz === 'GMT') return 0; const m = /^(?:UTC|GMT)([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(tz); if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) * 60_000;
  let f = fmts.get(tz); if (f === undefined) { try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }); } catch { f = null; } fmts.set(tz, f); } if (!f) return 0;
  const hour = Math.floor(t / 3_600_000), k = `${tz}|${hour}`, had = offs.get(k); if (had !== undefined) return had; const p = Object.fromEntries(f.formatToParts(hour * 3_600_000).map((x) => [x.type, Number(x.value)])), v = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - hour * 3_600_000; if (offs.size > 60_000) offs.clear(); offs.set(k, v); return v;
}
export const local = (t: number, tz?: string) => new Date(t + offset(t, tz));
export function stamp(tz: string | undefined, y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number { const g = Date.UTC(y, mo - 1, d, h, mi, s); return g - offset(g - offset(g, tz), tz); }
export function week(t: Date): number { const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())), w = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - w); return Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY + 1) / 7); }
/** Is the moment inside "0930-1600:23456"? Days count from Sunday = 1. */
export function inSession(t: number, spec: string, tz?: string): boolean {
  if (!spec || spec === '24x7') return true; const [hours, days] = spec.split(':'), d = local(t, tz), m = d.getUTCHours() * 60 + d.getUTCMinutes(); let day = d.getUTCDay() + 1;
  return (hours ?? '').split(',').some((h) => { const q = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(h.trim()); if (!q) return false; const a = Number(q[1]) * 60 + Number(q[2]), b = (Number(q[3]) * 60 + Number(q[4])) || 1440; const over = b <= a, ok = over ? m >= a || m < b : m >= a && m < b; if (ok && over && m < b) day = day === 1 ? 7 : day - 1; return ok && (!days || days.includes(String(day))); });
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function formatTime(t: number, f = "yyyy-MM-dd'T'HH:mm:ssZ", tz?: string): string {
  if (!Number.isFinite(t)) return 'NaN'; const d = local(t, tz), p = (n: number, w = 2) => String(n).padStart(w, '0'), h = d.getUTCHours(), o = offset(t, tz) / 60_000;
  return f.replace(/'([^']*)'|yyyy|yy|MMMM|MMM|MM|M|dd|d|HH|H|hh|h|mm|m|ss|s|a|EEEE|EEE|E|Z/g, (k, q?: string) => (q !== undefined ? q : k === 'yyyy' ? String(d.getUTCFullYear()) : k === 'yy' ? p(d.getUTCFullYear() % 100) : k === 'MMMM' || k === 'MMM' ? MON[d.getUTCMonth()]! : k === 'MM' ? p(d.getUTCMonth() + 1) : k === 'M' ? String(d.getUTCMonth() + 1) : k === 'dd' ? p(d.getUTCDate()) : k === 'd' ? String(d.getUTCDate()) : k === 'HH' ? p(h) : k === 'H' ? String(h) : k === 'hh' ? p(h % 12 || 12) : k === 'h' ? String(h % 12 || 12) : k === 'mm' ? p(d.getUTCMinutes()) : k === 'm' ? String(d.getUTCMinutes()) : k === 'ss' ? p(d.getUTCSeconds()) : k === 's' ? String(d.getUTCSeconds()) : k === 'a' ? (h < 12 ? 'AM' : 'PM') : k === 'EEEE' ? DOW[d.getUTCDay()]! : k === 'Z' ? `${o < 0 ? '-' : '+'}${p(Math.floor(Math.abs(o) / 60))}${p(Math.abs(o) % 60)}` : DOW[d.getUTCDay()]!.slice(0, 3)));
}
