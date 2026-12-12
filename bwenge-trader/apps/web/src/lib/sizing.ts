export interface LotSize { lots: number; riskAmount: number; riskPerLot: number; /** True when the smallest lot already risks more than asked. */ tooBig: boolean }

/** Suggested position size for XAUUSD (1 lot = 100 oz): risk the chosen percent of the account if the stop is hit. Rounded DOWN to the lot step. */
export function suggestedLots(account: number, riskPercent: number, entry: number, stop: number, opts: { contractSize?: number; lotStep?: number; minLot?: number } = {}): LotSize {
  const cs = opts.contractSize ?? 100, step = opts.lotStep ?? 0.01, min = opts.minLot ?? 0.01;
  const riskAmount = account * (riskPercent / 100), perLot = Math.abs(entry - stop) * cs;
  if (!(perLot > 0) || !(riskAmount > 0)) return { lots: 0, riskAmount, riskPerLot: perLot, tooBig: false };
  const raw = Math.floor(riskAmount / perLot / step + 1e-9) * step;
  const lots = Math.round(Math.max(raw, 0) * 1e6) / 1e6;
  if (lots < min) return { lots: min, riskAmount, riskPerLot: perLot, tooBig: min * perLot > riskAmount };
  return { lots, riskAmount, riskPerLot: perLot, tooBig: false };
}
