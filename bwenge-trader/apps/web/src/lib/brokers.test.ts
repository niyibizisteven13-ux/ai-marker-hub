import { existsSync } from 'node:fs'; import { describe, expect, it } from 'vitest'; import { brokerOf, BROKERS, findBrokers, machine } from './brokers.js';
describe('the broker list', () => {
  it('names each broker once, in a form the setup file accepts', () => { expect(new Set(BROKERS.map((b) => b.id)).size).toBe(BROKERS.length); for (const b of BROKERS) expect(b.find).toMatch(/^[A-Za-z0-9]{2,30}$/); });
  it('finds a name however it is typed', () => { expect(findBrokers('ic mark')[0]!.name).toBe('IC Markets'); expect(findBrokers('FOREX.COM')[0]!.name).toBe('FOREX.com'); expect(findBrokers('')).toHaveLength(BROKERS.length); expect(findBrokers('nobody')).toEqual([]); });
});
describe('their logos', () => { it('every broker has one', () => { for (const b of BROKERS) expect(existsSync(new URL(`../../public/brokers/${b.id}.png`, import.meta.url)), b.name).toBe(true); }); });
describe('who and where', () => {
  it('knows the broker from what MetaTrader says, and does not guess inside other names', () => { expect(brokerOf('Exness Technologies Ltd Exness-MT5Real8')?.name).toBe('Exness'); expect(brokerOf('Raw Trading Ltd ICMarketsSC-MT5-2')?.name).toBe('IC Markets'); expect(brokerOf('XM Global Limited XMGlobal-MT5 5')?.name).toBe('XM'); expect(brokerOf('ForexMart ForexMart-Demo')).toBeUndefined(); expect(brokerOf('Example Markets Ltd ExampleMarkets-Live 3')).toBeUndefined(); });
  it('tells a phone from a computer', () => { expect(machine('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0)).toBe('windows'); expect(machine('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('mac'); expect(machine('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('phone'); expect(machine('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5)).toBe('phone'); });
});
