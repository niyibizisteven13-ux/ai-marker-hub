import type { Reach } from './addon.js';

/** Well-known brokers that offer MetaTrader 5, the most used first. `find` is how their MetaTrader or their server is named on a computer; the logo is `/brokers/<id>.png`. Listed to save typing: none of them pays for it, and any other MetaTrader 5 broker works too. */
export const BROKERS = [
  ['Exness', 'Exness'], ['XM', 'XM'], ['IC Markets', 'ICMarkets'], ['Pepperstone', 'Pepperstone'], ['HFM', 'HFM'], ['FBS', 'FBS'], ['Deriv', 'Deriv'], ['Octa', 'Octa'], ['JustMarkets', 'JustMarkets'], ['FxPro', 'FxPro'], ['FXTM', 'FXTM'], ['RoboForex', 'RoboForex'], ['Tickmill', 'Tickmill'], ['FP Markets', 'FPMarkets'], ['Vantage', 'Vantage'], ['AvaTrade', 'Ava'], ['Admirals', 'Admirals'], ['Headway', 'Headway'], ['Weltrade', 'Weltrade'],
  ['ActivTrades', 'ActivTrades'], ['Alpari', 'Alpari'], ['ATFX', 'ATFX'], ['Axi', 'Axi'], ['BlackBull', 'BlackBull'], ['Capital.com', 'Capitalcom'], ['CMC Markets', 'CMC'], ['Dukascopy', 'Dukascopy'], ['easyMarkets', 'easyMarkets'], ['Eightcap', 'Eightcap'], ['FOREX.com', 'FOREXcom'], ['Fusion Markets', 'FusionMarkets'], ['FXOpen', 'FXOpen'], ['GO Markets', 'GOMarkets'], ['InstaForex', 'InstaForex'], ['Libertex', 'Libertex'], ['LiteFinance', 'LiteFinance'], ['Moneta Markets', 'Moneta'], ['OANDA', 'OANDA'], ['PU Prime', 'PUPrime'], ['STARTRADER', 'STARTRADER'], ['Swissquote', 'Swissquote'], ['ThinkMarkets', 'ThinkMarkets'], ['TMGM', 'TMGM'], ['VT Markets', 'VTMarkets'],
].map(([name, find]) => ({ name: name!, find: find!, id: name!.toLowerCase().replace(/[^a-z0-9]/g, '') }));
/** These also have cTrader, where signing in once is enough. */
export const ONE_TAP = ['icmarkets', 'pepperstone', 'fxpro', 'fusionmarkets', 'gomarkets'];
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Brokers whose name holds what was typed; names that start with it come first. */
export const findBrokers = (q: string) => { const t = plain(q); return !t ? BROKERS : BROKERS.filter((b) => b.id.includes(t)).sort((a, b) => Number(b.id.startsWith(t)) - Number(a.id.startsWith(t))); };
/** The broker behind an account, from the names MetaTrader gives. */
export const brokerOf = (text: string) => { const t = text.replace(/[^A-Za-z0-9 ]/g, ''), words = [t, t.replace(/ /g, '')]; return BROKERS.find((b) => words.some((w) => new RegExp(`(?<![A-Za-z])${b.find}`, 'i').test(w))); };

/** Where the person is: the setup file is for Windows, a Mac takes the add-on by hand, and a phone can only hand over. */
export const machine = (ua = navigator.userAgent, touch = navigator.maxTouchPoints): 'windows' | 'mac' | 'phone' => (/Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && touch > 1) ? 'phone' : /Macintosh/.test(ua) ? 'mac' : 'windows');

/** The broker being connected and how far it is. Kept on the device, so closing the page does not lose the place. */
export interface Pick { name: string; reach: Reach; /** What was saved, once it was. */ went?: 'setup' | 'addon' | 'ctrader'; /** When the link was made that this one replaces. */ before?: number | null }
const KEY = 'bwenge.connect';
export const savedPick = (): Pick | null => { try { const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pick | null; return p && typeof p.name === 'string' && (p.name === 'Another' || p.name === 'cTrader' || BROKERS.some((b) => b.name === p.name)) ? { name: p.name, reach: p.reach === 'trade' ? 'trade' : 'watch', ...(p.went === 'setup' || p.went === 'addon' || p.went === 'ctrader' ? { went: p.went, before: typeof p.before === 'number' ? p.before : null } : {}) } : null; } catch { return null; } };
export const keepPick = (p: Pick | null) => { try { if (p?.went) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); } catch { /* private window */ } };
