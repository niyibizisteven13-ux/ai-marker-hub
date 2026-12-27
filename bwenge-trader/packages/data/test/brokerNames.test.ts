import { describe, expect, it } from 'vitest';
import { fromBroker } from '../src/brokerNames.js';

describe('broker names', () => {
  it('knows our markets under the names brokers give them', () => {
    const want: Record<string, string> = { XAUUSD: 'XAUUSD', XAUUSDm: 'XAUUSD', 'XAUUSD.r': 'XAUUSD', XAUUSDM: 'XAUUSD', GOLD: 'XAUUSD', 'GOLD#': 'XAUUSD', GOLDmicro: 'XAUUSD', EURUSDc: 'EURUSD', 'EUR/USD': 'EURUSD', EURUSD_i: 'EURUSD', 'USDJPY-ECN': 'USDJPY', USTEC: 'US100', US500m: 'US500', BTCUSDT: 'BTCUSD', BTCUSDm: 'BTCUSD', '#AAPL': 'AAPL', 'AAPL.US': 'AAPL', AAPLm: 'AAPL', XTIUSD: 'USOIL' };
    for (const [k, v] of Object.entries(want)) expect(fromBroker(k), k).toBe(v);
  });
  it('never guesses', () => { for (const k of ['XAUEUR', 'XAUUSDEUR', 'BTCEUR', 'EURUSDJPY', 'METAX', 'AAPLX', 'GOLDEN', '', '...', 'constructor', '__proto__', 'US30']) expect(fromBroker(k), k).toBeNull(); });
});
