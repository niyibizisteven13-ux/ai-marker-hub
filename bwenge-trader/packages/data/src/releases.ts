/** The scheduled numbers that move markets, and which way prices usually go when the number is higher than expected. Plain rules, no guessing: "usually" is all they claim. */
export type Way = 'up' | 'down' | 'mixed';
export interface Move { /** A market id, or a currency code. */ id: string; way: Way }
export type SeriesId = 'nfp' | 'cpi_mm' | 'cpi_yy' | 'core_cpi_mm' | 'core_cpi_yy' | 'jobless' | 'earnings_mm';
export interface Release { key: string; name: string; what: string; /** Where prices usually go when the number is above the forecast; below it is the other way round. */ higher: Move[]; /** The official past figures, where a free public source has them. */ series?: SeriesId; /** 1 = the ones everyone waits for. */ rank: 1 | 2 | 3 }

const HOT: Move[] = [{ id: 'USD', way: 'up' }, { id: 'XAUUSD', way: 'down' }, { id: 'US500', way: 'down' }, { id: 'BTCUSD', way: 'down' }];
const GROWTH: Move[] = [{ id: 'USD', way: 'up' }, { id: 'XAUUSD', way: 'down' }, { id: 'US500', way: 'mixed' }];
const WEAK: Move[] = [{ id: 'USD', way: 'down' }, { id: 'XAUUSD', way: 'up' }, { id: 'US500', way: 'mixed' }];
type Rule = [RegExp, Omit<Release, 'key'> & { key?: string }];
const US: Rule[] = [
  [/^ADP /i, { name: 'ADP jobs', what: 'A private count of new jobs, two days before the official one.', higher: GROWTH, rank: 2 }],
  [/non-?farm (employment|payrolls?)|^NFP\b/i, { name: 'Jobs report (NFP)', what: 'New jobs in the US last month.', higher: GROWTH, series: 'nfp', rank: 1 }],
  [/average hourly earnings/i, { name: 'Hourly earnings', what: 'How fast US pay is rising.', higher: HOT, series: 'earnings_mm', rank: 2 }],
  [/unemployment rate/i, { name: 'Unemployment rate', what: 'Share of US workers without a job.', higher: WEAK, series: 'jobless', rank: 2 }],
  [/unemployment claims|jobless claims/i, { name: 'Jobless claims', what: 'People who asked for unemployment pay last week.', higher: WEAK, rank: 3 }],
  [/core cpi.*y\/y/i, { name: 'Core CPI, year', what: 'US prices over a year, without food and energy.', higher: HOT, series: 'core_cpi_yy', rank: 1 }],
  [/core cpi/i, { name: 'Core CPI, month', what: 'US prices over a month, without food and energy.', higher: HOT, series: 'core_cpi_mm', rank: 1 }],
  [/\bcpi\b.*y\/y/i, { name: 'CPI, year', what: 'How much US prices rose in a year.', higher: HOT, series: 'cpi_yy', rank: 1 }],
  [/\bcpi\b/i, { name: 'CPI, month', what: 'How much US prices rose in a month.', higher: HOT, series: 'cpi_mm', rank: 1 }],
  [/\bpce\b/i, { name: 'PCE prices', what: 'The inflation measure the Fed watches most.', higher: HOT, rank: 1 }],
  [/\bppi\b/i, { name: 'PPI', what: 'What US producers charge. It often leads CPI.', higher: HOT, rank: 2 }],
  [/federal funds rate/i, { name: 'Fed rate decision', what: 'The interest rate of the US central bank.', higher: HOT, rank: 1 }],
  [/fomc|fed chair|jackson hole/i, { name: 'Fed speaks', what: 'Words that sound like higher rates count as a high number.', higher: HOT, rank: 1 }],
  [/\bgdp\b/i, { name: 'GDP', what: 'How fast the US economy grew.', higher: GROWTH, rank: 2 }],
  [/retail sales/i, { name: 'Retail sales', what: 'What US shoppers spent last month.', higher: GROWTH, rank: 2 }],
  [/ism .*pmi|\bpmi\b/i, { name: 'PMI', what: 'Whether US firms are growing. Above 50 means yes.', higher: GROWTH, rank: 3 }],
  [/jolts/i, { name: 'Job openings', what: 'Open jobs in the US.', higher: GROWTH, rank: 3 }],
];
const NAMES: Record<string, string> = { EUR: 'ECB', GBP: 'Bank of England', JPY: 'Bank of Japan', AUD: 'Reserve Bank of Australia', CAD: 'Bank of Canada', CHF: 'Swiss National Bank', NZD: 'Reserve Bank of New Zealand' };
const PAIR: Record<string, [string, Way]> = { EUR: ['EURUSD', 'up'], GBP: ['GBPUSD', 'up'], JPY: ['USDJPY', 'down'], AUD: ['AUDUSD', 'up'], CAD: ['USDCAD', 'down'], CHF: ['USDCHF', 'down'], NZD: ['NZDUSD', 'up'] };
/** What a calendar line is about, or null when there is no plain rule for it. */
export function releaseOf(title: string, country: string): Release | null {
  if (country === 'USD') { const hit = US.find(([re]) => re.test(title)); return hit ? { key: hit[1].series ?? hit[1].name, ...hit[1] } : null; }
  const pair = PAIR[country]; if (!pair) return null; const flip = (w: Way): Way => (w === 'up' ? 'down' : 'up'), go = (up: boolean): Move[] => [{ id: country, way: up ? 'up' : 'down' }, { id: pair[0], way: up ? pair[1] : flip(pair[1]) }];
  if (/refinancing rate|bank rate|policy rate|cash rate|overnight rate/i.test(title)) return { key: `${country}-rate`, name: `${NAMES[country]} rate`, what: 'The interest rate of the central bank.', higher: go(true), rank: 1 };
  if (/unemployment/i.test(title)) return { key: `${country}-jobless`, name: `${country} unemployment`, what: 'Share of workers without a job.', higher: go(false), rank: 3 };
  if (/\bcpi\b/i.test(title)) return { key: `${country}-cpi`, name: `${country} inflation`, what: 'How fast prices rise.', higher: go(true), rank: 2 };
  if (/\bgdp\b|employment change|retail sales|\bpmi\b/i.test(title)) return { key: `${country}-growth`, name: `${country} ${/gdp/i.test(title) ? 'GDP' : /pmi/i.test(title) ? 'PMI' : /retail/i.test(title) ? 'retail sales' : 'jobs'}`, what: 'How the economy is doing.', higher: go(true), rank: 3 };
  return null;
}
/** "0.3%", "110K", "-1.2M", "<0.50%" as a number in its own unit, thousands as thousands. */
export function figure(s: string | undefined): number | null { const m = /(-?\d+(?:\.\d+)?)\s*([KMBT%])?/i.exec((s ?? '').replace(/[,−]/g, (c) => (c === ',' ? '' : '-'))); if (!m) return null; const n = Number(m[1]), u = (m[2] ?? '').toUpperCase(); return u === 'M' ? n * 1000 : u === 'B' ? n * 1e6 : u === 'T' ? n * 1e9 : n; }
export const against = (actual: number, forecast: number | null): 'above' | 'below' | 'as' | null => (forecast === null ? null : Math.abs(actual - forecast) < 1e-9 ? 'as' : actual > forecast ? 'above' : 'below');
export const flipMoves = (m: Move[]): Move[] => m.map((x) => ({ ...x, way: x.way === 'up' ? 'down' : x.way === 'down' ? 'up' : 'mixed' }));
