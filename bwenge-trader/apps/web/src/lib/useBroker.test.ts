import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fillAddon, fillSetup } from './addon.js';
import { brokerMoney, reviewText, type BrokerAccount } from './useBroker.js';

const source = readFileSync(new URL('../../public/Fidxtrade.mq5', import.meta.url), 'utf8'), key = `fdx_${'ab'.repeat(24)}`;
describe('the MetaTrader add-on file', () => {
  it('gets the address and the key, and nothing else changes', () => {
    const out = fillAddon(source, 'https://fidxtrade.com', key); expect(out).toContain('input string Address       = "https://fidxtrade.com";'); expect(out).toContain(`= "${key}";`);
    const a = source.split('\n'), b = out.split('\n'); expect(b.length).toBe(a.length); expect(b.filter((l, i) => l !== a[i])).toHaveLength(3); expect(out).toContain(`#define SETUP "${key}"`);
  });
  it('trades only when that was chosen, and never switches the bot on', () => { const w = fillAddon(source, 'https://x.y', key), t = fillAddon(source, 'https://x.y', key, 'trade'); expect(w).toMatch(/AllowTrading\s*= false;/); expect(t).toMatch(/AllowTrading\s*= true;/); for (const s of [w, t]) expect(s).toMatch(/AllowBot\s*= false;/); });
  it('the Windows setup holds the whole add-on, unchanged', () => {
    const raw = readFileSync(new URL('../../public/Fidxtrade-Setup.cmd', import.meta.url), 'utf8'), addon = fillAddon(source, 'https://x.y', key, 'trade'), out = fillSetup(raw, addon, 'https://x.y', 'trade'), part = out.split(/^#(?:PS|MQ)#\r?$/m);
    expect(part).toHaveLength(3); expect(part[2]!.trim()).toBe(addon.trim().replace(/\r?\n/g, '\r\n')); expect(part[1]).toContain("$site = 'https://x.y'; $trade = 'yes' -eq 'yes'"); expect(out).not.toMatch(/__[A-Z]+__|[^\r]\n/); expect(out).toMatch(/^[\x00-\x7f]*$/);
    expect(() => fillSetup(raw, addon, "https://x.y'; calc", 'watch')).toThrow(); expect(() => fillSetup(raw, `${addon}\n#PS#\n`, 'https://x.y', 'watch')).toThrow();
  });
  it('refuses anything that could write code into it', () => { for (const [u, k] of [['https://x.y"; //', key], ['https://x.y', `${key}"`], ['https://x.y', '']]) expect(() => fillAddon(source, u!, k!)).toThrow(); });
  it('labels fit in MetaTrader (63 characters)', () => { for (const m of source.matchAll(/(?:status|hint) = "([^"]*)"/g)) expect(m[1]!.length).toBeLessThanOrEqual(63); });
});
it('money and the question for the AI', () => {
  expect(brokerMoney(-12.5, 'USD')).toBe('−$12.50'); expect(brokerMoney(3000, 'USC')).toBe('3,000.00 USC');
  const a = { currency: 'USD', balance: 100, open: [{ side: 'long', lots: 0.02, symbol: 'XAUUSD', name: 'XAUUSDm', entry: 4021.5, sl: null, profit: 5 }], stats: { trades: 3, wins: 1, net: -4, avgWin: 2, avgLoss: 3, worstDrop: 6, bySymbol: [{ name: 'XAUUSD', trades: 3, net: -4 }] } } as unknown as BrokerAccount;
  expect(reviewText(a)).toContain('buy 0.02 XAUUSD at 4021.5, no stop, $5.00'); expect(reviewText(a).length).toBeLessThan(2000);
});
