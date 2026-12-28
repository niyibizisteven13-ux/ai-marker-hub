import { describe, expect, it } from 'vitest';
import { actText, explainApp, GRID_SAY, OVERVIEW, PARTS, readApp, SPAN_SAY, STUDY_SAY, TOOL_SAY, TYPE_SAY, ZONE_SAY, type AppAct } from '@bwenge/core';
import { specOf, takeMarket } from '@bwenge/data';
import { STUDIES } from './studies.js';
import { CHART_TYPES } from './look.js';
import { GRIDS } from './grid.js';
import { TOOLS } from './tools.js';
import { ZONES } from './tz.js';
import { RANGES } from '../components/pro/Bars.js';

const NOW = Date.UTC(2026, 11, 28), read = (q: string) => readApp(q, takeMarket, NOW);
/** One act in short: `study rsi on 14`. */
const s = (a: AppAct) => Object.entries(a).map(([k, v]) => (k === 'on' ? (v ? 'on' : 'off') : k === 'at' ? new Date(v as number).toISOString().slice(0, 10) : Array.isArray(v) ? v.join('/') : String(v))).join(' ');
const DONE: Array<[string, string]> = [
  ['add rsi', 'study rsi on'], ['Add the RSI indicator to my chart please', 'study rsi on'], ['add EMA 50', 'study ema on 50'], ['add 50 EMA', 'study ema on 50'], ['add ema 20, 50 and 200', 'study ema on 20; study ema on 50; study ema on 200'], ['add RSI and MACD', 'study rsi on; study macd on'], ['put bollinger bands on the chart', 'study bb on'], ['remove rsi', 'study rsi off'], ['turn off macd', 'study macd off'], ['turn macd off', 'study macd off'], ['remove all indicators', 'nostudies'], ['clear the indicators', 'nostudies'], ['show ichimoku', 'study ichimoku on'], ['can you add supertrend for me', 'study supertrend on'],
  ['heikin ashi', 'type heikin'], ['switch to heikin ashi', 'type heikin'], ['change the chart to line', 'type line'], ['show a line chart', 'type line'], ['use renko', 'type renko'], ['point and figure chart', 'type pnf'], ['back to candles', 'type candles'], ['log scale', 'scale log'], ['turn on percent scale', 'scale percent'], ['turn off log scale', 'scale normal'], ['green and red candles', 'tint on'], ['use white candles', 'tint off'],
  ['4 charts', 'grid 4'], ['show me four charts', 'grid 4'], ['split the screen', 'grid 2v'], ['back to one chart', 'grid 1'], ['two charts side by side', 'grid 2v'], ['full screen', 'full on'], ['exit full screen', 'full off'], ['hide the panels', 'close'], ['volume profile', 'profile on'],
  ['open the screener', 'open screener'], ['show me the screener', 'open screener'], ['screener', 'open screener'], ['open news', 'open news'], ['go to the news page', 'open news'], ['open settings', 'open settings'], ['take me to the paper account', 'open paper'], ['open the order book', 'open book'], ['open pine editor', 'open pine'], ['show the keyboard shortcuts', 'open shortcuts'], ['open my alerts', 'open alert'], ['open the backtest', 'open backtest'], ['open the bot', 'open bot'], ['show my plan', 'open plans'], ['upgrade', 'open plans'], ['connect my broker', ''], ['open broker', 'open broker'], ['close it', 'close'], ['close the panel', 'close'], ['close the screener', 'close'],
  ['compare with silver', 'compare XAGUSD on'], ['compare gold and silver', 'compare XAUUSD on; compare XAGUSD on'], ['compare', 'open compare'], ['stop comparing gold', 'compare XAUUSD off'], ['stop comparing', 'nocompare'], ['remove the comparison', 'nocompare'], ['star bitcoin', 'star BTCUSD on'], ['add bitcoin to my watchlist', 'star BTCUSD on'], ['remove tesla from favourites', 'star TSLA off'], ['star this market', 'star on'],
  ['start replay', 'replay on'], ['replay', 'replay on'], ['replay from january 2026', 'replay on 2026-01-01'], ['replay from 5 march 2025', 'replay on 2025-03-05'], ['stop the replay', 'replay off'], ['replay from one year ago', 'replay on 2025-12-28'], ['show the last 3 months', 'span 3M'], ['zoom to 1 year', 'span 1Y'], ['go to 5 march 2025', 'date 2025-03-05'],
  ['open bitcoin', 'market BTCUSD'], ['show me EUR/USD on 4h', 'market EURUSD H4'], ['switch to 1 hour', 'market H1'], ['go to Tesla', 'market TSLA'], ['bitcoin 4h', ''], ['next market', 'step 1'], ['open bitcoin on 4h and add rsi', 'market BTCUSD H4; study rsi on'], ['open gold, add ema 200 and switch to heikin ashi', 'market XAUUSD; study ema on 200; type heikin'],
  ['magnet on', 'magnet on'], ['turn the magnet off', 'magnet off'], ['hide my drawings', 'drawings off'], ['show my drawings again', 'drawings on'], ['undo', 'undo'], ['give me the rectangle tool', 'tool rect'], ['set the time zone to Kigali', 'zone Africa/Kigali'], ['change my clock to new york', 'zone America/New_York'],
  ['take a screenshot', 'save image'], ['save the chart as an image', 'save image'], ['download the candles as csv', 'save csv'], ['save this chart', 'save memory'], ['set my risk to 1%', 'risk 1'], ['set risk to 0.5 percent', 'risk 0.5'], ['set my account size to 5000', 'account 5000'], ['email me new signals', 'mail signals on'], ['turn on emails', 'mail both on'], ['stop the emails', 'mail both off'], ['cancel all my alerts', 'noalerts'], ['close all my trades', 'nopaper'],
  // Other languages.
  ['Ajoute le RSI', 'study rsi on'], ['Ouvre les paramètres', 'open settings'], ['Montre-moi le bitcoin en H1', 'market BTCUSD H1'], ['Ongeza RSI', 'study rsi on'], ['Fungua mipangilio', 'open settings'], ['Nionyeshe bitcoin', 'market BTCUSD'], ['Fungura igenamiterere', 'open settings'], ['Añade RSI y MACD', 'study rsi on; study macd on'], ['Weka bollinger bands', 'study bb on'],
];
/** Not commands: these are for the AI. */
const ASKED = ['what is RSI?', 'what is the RSI now?', 'is the trend up?', 'should I buy gold', 'buy gold', 'sell 0.1 lots', 'draw the key levels', 'draw a trend line', 'show me support and resistance', 'any news today?', 'show me the news', 'show the signal', 'show my trades', 'how is the bot doing?', 'show momentum', 'why did bitcoin drop', 'compare the trend of gold with last week', 'alert me at 2410', 'tell me when gold drops to 2390', 'what should I buy now', 'plan a trade', 'hello', 'thanks', 'open a buy on gold', 'place a sell order', 'remove all the lines', 'clear drawings', 'backtest this', 'test the strategy on a year', 'turn on auto trading', 'stop auto trading', 'close to the high, is it a buy?', 'set a stop at 2390', 'put a fib on the chart', 'what is a doji', 'email', 'risk', 'show me what happened in march', 'how do I add RSI?', 'can you open a trade', 'use 1% risk and buy', 'line', 'open interest', 'the market is closed'];

describe('commands for the app', () => {
  it.each(DONE)('%s', (q, want) => { expect(read(q).acts.map(s).join('; ')).toBe(want.replace(/^(\w+) /, '$1 ')); });
  it.each(ASKED)('leaves alone: %s', (q) => { const r = read(q); expect([q, r.acts.filter((a) => a.do !== 'risk').map(s)]).toEqual([q, []]); });
  it('does the command and leaves the question', () => {
    expect(read('add RSI and tell me if it is stretched')).toEqual({ acts: [{ do: 'study', id: 'rsi', on: true }], rest: 'tell me if it is stretched' });
    expect(read('open bitcoin and tell me the trend').acts).toEqual([]);
  });
});
describe('the map of the app', () => {
  it('knows every indicator, chart type, layout, range, time zone and tool the app has', () => {
    expect(Object.keys(STUDY_SAY).sort()).toEqual(STUDIES.map((x) => x.id).sort()); expect(Object.keys(TYPE_SAY).sort()).toEqual(CHART_TYPES.map(([t]) => t).sort()); expect(Object.keys(GRID_SAY).sort()).toEqual(GRIDS.map(([g]) => g).sort());
    expect(Object.keys(SPAN_SAY).sort()).toEqual(RANGES.map(([k]) => k).sort()); expect(Object.keys(ZONE_SAY).sort()).toEqual(ZONES.map((z) => z.id).sort()); for (const id of Object.keys(TOOL_SAY)) expect([id, TOOLS.some((t) => t.id === id)]).toEqual([id, true]);
    const names = [...Object.values(STUDY_SAY).flat()]; expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]); const says = PARTS.flatMap((p) => p.say); expect(says.filter((n, i) => says.indexOf(n) !== i)).toEqual([]);
  });
  it('says where things are, and opens them when asked', () => {
    expect(explainApp('Where is the screener?')).toMatch(/\*\*Screener\*\*.*\n- Computer: under the chart.*\n- Phone/); expect(explainApp('how do I add an indicator?')).toContain('Indicators'); expect(explainApp('How can I add RSI')).toContain('add RSI'); expect(explainApp('how do I connect my broker')).toContain('Broker');
    expect(explainApp('What can you do?')).toBe(OVERVIEW); expect(explainApp('how do I change the timeframe')).toContain('Timeframes'); expect(explainApp('where do I find my AI key')).toContain('AI keys'); expect(explainApp('do you have replay?')).toContain('Replay');
    for (const q of ['What is a stop loss?', 'how do I read RSI', 'is there a signal', 'where is support', 'how much should I risk', 'how do I use a stop loss', 'what is the news today', 'where should I enter', 'how do I trade gold', 'is there a double top']) expect([q, explainApp(q)]).toEqual([q, null]);
  });
  it('has few words for everything it does', () => { for (const [q] of DONE) for (const a of read(q).acts) { const t = actText(a, (x) => specOf(x).name); expect(t.length).toBeGreaterThan(5); expect(t).not.toMatch(/undefined|null/); } });
});
