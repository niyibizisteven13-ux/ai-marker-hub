import { existsSync } from 'node:fs'; import { describe, expect, it } from 'vitest'; import { BROKERS, findBrokers } from './brokers.js';
describe('the broker list', () => {
  it('names each broker once, in a form the setup file accepts', () => { expect(new Set(BROKERS.map((b) => b.id)).size).toBe(BROKERS.length); for (const b of BROKERS) expect(b.find).toMatch(/^[A-Za-z0-9]{2,30}$/); });
  it('finds a name however it is typed', () => { expect(findBrokers('ic mark')[0]!.name).toBe('IC Markets'); expect(findBrokers('FOREX.COM')[0]!.name).toBe('FOREX.com'); expect(findBrokers('')).toHaveLength(BROKERS.length); expect(findBrokers('nobody')).toEqual([]); });
});
describe('their logos', () => { it('every broker has one', () => { for (const b of BROKERS) expect(existsSync(new URL(`../../public/brokers/${b.id}.png`, import.meta.url)), b.name).toBe(true); }); });
