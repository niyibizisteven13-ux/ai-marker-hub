/**
 * Time zones. Every time the server and the data vendor send is UTC; this file is the only place that turns it into the person's own clock.
 * The choice is kept on the device. Changing it reloads the page so the chart axis and every list agree.
 */
export const ZONES: Array<{ id: string; label: string }> = [
  { id: 'device', label: 'My device' }, { id: 'UTC', label: 'UTC' }, { id: 'Africa/Kigali', label: 'Kigali' }, { id: 'Africa/Nairobi', label: 'Nairobi' }, { id: 'Africa/Johannesburg', label: 'Johannesburg' }, { id: 'Africa/Lagos', label: 'Lagos' },
  { id: 'Europe/London', label: 'London' }, { id: 'Europe/Paris', label: 'Paris' }, { id: 'Asia/Dubai', label: 'Dubai' }, { id: 'Asia/Kolkata', label: 'Mumbai' }, { id: 'Asia/Singapore', label: 'Singapore' }, { id: 'Asia/Tokyo', label: 'Tokyo' }, { id: 'America/New_York', label: 'New York' },
];
const KEY = 'bwenge.tz';
export const getZone = (): string => { try { const v = localStorage.getItem(KEY); return v && ZONES.some((z) => z.id === v) ? v : 'device'; } catch { return 'device'; } };
export const setZone = (id: string) => { try { localStorage.setItem(KEY, id); } catch { /* ignore */ } location.reload(); };
const zoneId = (): string | undefined => { const z = getZone(); return z === 'device' ? undefined : z; };
const parts = (ms: number, o: Intl.DateTimeFormatOptions) => { const p: Record<string, string> = {}; for (const x of new Intl.DateTimeFormat('en-GB', { ...o, timeZone: zoneId(), hourCycle: 'h23' }).formatToParts(new Date(ms))) p[x.type] = x.value; return p; };
/** `12-09 14:30` */ export const mdHm = (ms: number) => { const p = parts(ms, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); return `${p.month}-${p.day} ${p.hour}:${p.minute}`; };
/** `12-09` */ export const md = (ms: number) => { const p = parts(ms, { month: '2-digit', day: '2-digit' }); return `${p.month}-${p.day}`; };
/** `2026.12.09 14:30:05` */ export const full = (ms: number) => { const p = parts(ms, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); return `${p.year}.${p.month}.${p.day} ${p.hour}:${p.minute}:${p.second}`; };
/** `Wed 9 Dec 14:30` */ export const dayHm = (ms: number) => { const p = parts(ms, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); return `${p.weekday} ${p.day} ${p.month} ${p.hour}:${p.minute}`; };
/** `14:30` for a chart axis, or the date at midnight. */ export const axis = (ms: number, dateOnly = false) => { const p = parts(ms, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); return dateOnly || (p.hour === '00' && p.minute === '00') ? `${p.day} ${p.month}` : `${p.hour}:${p.minute}`; };
/** `UTC+2` for the current zone, right now. */ export const offsetLabel = () => { const tz = new Intl.DateTimeFormat('en-GB', { timeZone: zoneId(), timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value ?? ''; return tz.replace('GMT', 'UTC').replace(/^UTC\+0$/, 'UTC') || 'UTC'; };
