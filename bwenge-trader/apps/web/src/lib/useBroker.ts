import { useCallback, useEffect, useRef, useState } from 'react';

export interface BrokerTrade { id: string; name: string; symbol: string | null; side: 'long' | 'short'; lots: number; entry: number; price: number; sl: number | null; tp: number | null; profit: number; time: number }
export interface BrokerResult { id: string; name: string; symbol: string | null; side: 'long' | 'short'; lots: number; net: number; time: number }
export interface BrokerStats { trades: number; wins: number; net: number; profitFactor: number | null; worstDrop: number; avgWin: number; avgLoss: number; reliable: boolean; curve: number[]; bySymbol: Array<{ name: string; trades: number; net: number }> }
export interface BrokerAccount { id: string; broker: string; server: string; login: string; demo: boolean; currency: string; leverage: number; balance: number; equity: number; margin: number; free: number; at: number; live: boolean; open: BrokerTrade[]; /** Trading is on in the add-on, and MetaTrader allows it. */ trade?: boolean; why?: string; /** The bot may place waiting orders here, says the add-on. */ bot?: boolean; botWhy?: string; knowsBot?: boolean; limits?: { risk: number; day: number; open: number } | null; today: number; stats: BrokerStats; recent: BrokerResult[] }
export interface BrokerView { linked: boolean; off?: boolean; since: number | null; accounts: BrokerAccount[]; /** This person may use a real account here. */ real?: boolean; /** They accepted the risk of real money. */ agreed?: boolean }

/** The add-on with this person's own key and this site's address already in it, so nothing has to be typed in MetaTrader. */
export function fillAddon(source: string, address: string, key: string): string {
  const set = (s: string, name: string, value: string) => { const next = s.replace(new RegExp(`(input string ${name}\\s*= )"[^"]*"`), `$1"${value}"`); if (next === s && !s.includes(`"${value}"`)) throw new Error('The add-on file is not as expected.'); return next; };
  if (!/^https?:\/\/[\w.:-]+$/.test(address) || !/^fdx_[0-9a-f]+$/.test(key)) throw new Error('Bad key.'); return set(set(source, 'Address', address), 'Key', key);
}
const money = (n: number, cur: string) => `${n < 0 ? '−' : ''}${cur === 'USD' ? '$' : ''}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur === 'USD' ? '' : ` ${cur}`}`;
export const brokerMoney = money;
/** Everything the AI needs to review the account, in the person's own question. */
export function reviewText(a: BrokerAccount): string {
  const s = a.stats, m = (n: number) => money(n, a.currency);
  return `Review my real trading and tell me the one or two things to change. ${s.trades} finished trades in a year: ${s.wins} won, net ${m(s.net)}, average win ${m(s.avgWin)}, average loss ${m(s.avgLoss)}, worst drop ${m(s.worstDrop)}, balance ${m(a.balance)}. By market: ${s.bySymbol.slice(0, 6).map((b) => `${b.name} ${b.trades} trades ${m(b.net)}`).join('; ') || 'none'}. Open now: ${a.open.slice(0, 8).map((p) => `${p.side === 'long' ? 'buy' : 'sell'} ${p.lots} ${p.symbol ?? p.name} at ${p.entry}, ${p.sl ? `stop ${p.sl}` : 'no stop'}, ${m(p.profit)}`).join('; ') || 'nothing'}.`;
}

/** The person's own MetaTrader account, as the add-on last saw it. Asked often while it is linked and the page is in front, rarely otherwise. */
export function useBroker(on: boolean, watching: boolean) {
  const [view, setView] = useState<BrokerView | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null), alive = useRef(true), linked = !!view?.linked;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => fetch('/api/broker').then((r) => (r.ok ? r.json() : null)).then((j: BrokerView | null) => { if (alive.current && j && Array.isArray(j.accounts)) setView(j); }).catch(() => {}), []);
  useEffect(() => { if (!on) return; void load(); if (!linked && !watching) return; const t = setInterval(() => { if (!document.hidden) void load(); }, watching ? 3000 : 6000); return () => clearInterval(t); }, [on, linked, watching, load]);
  const post = useCallback(async (path: string) => { const r = await fetch(`/api/broker/${path}`, { method: 'POST', headers: { 'X-Requested-With': 'bwenge', 'Content-Type': 'application/json' }, body: '{}' }), j = await r.json().catch(() => ({})) as { key?: string; error?: string }; if (!r.ok) throw new Error(j.error ?? 'Could not do that.'); return j; }, []);
  const run = useCallback(async (f: () => Promise<void>) => { setBusy(true); setProblem(null); try { await f(); } catch (e) { if (alive.current) setProblem(e instanceof TypeError ? 'Could not reach the server.' : (e as Error).message); } finally { if (alive.current) setBusy(false); void load(); } }, [load]);
  /** Makes a new key (an older one stops working) and saves the add-on with it. */
  const download = useCallback(() => run(async () => {
    const file = await fetch('/Fidxtrade.mq5', { cache: 'no-store' }); if (!file.ok) throw new Error('The add-on file is missing.'); const source = await file.text(), { key } = await post('connect');
    const url = URL.createObjectURL(new Blob([fillAddon(source, location.origin, key ?? '')], { type: 'application/octet-stream' })), a = document.createElement('a'); a.href = url; a.download = 'Fidxtrade.mq5'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }), [run, post]);
  const disconnect = useCallback(() => run(async () => { await post('disconnect'); }), [run, post]);
  return { view, busy, problem, download, disconnect, reload: load };
}
