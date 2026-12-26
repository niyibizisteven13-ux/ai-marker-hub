/**
 * What Auto mode asks the agent when a new signal appears, so the chart gets more than a verdict: the zones and levels around the signal, the zone to wait in,
 * and the entry, stop and targets drawn from the engine's own signal. The prices come from the agent's tools; the signal's entry is only named for reference.
 */
export const autoDrawQuestion = (direction: 'long' | 'short', entry: number, digits = 2): string =>
  `A new ${direction === 'long' ? 'buy' : 'sell'} signal just appeared near ${entry.toFixed(digits)}. Draw the key zones and levels around it (support, resistance, and the zone to wait in), then show this signal's entry, stop and targets with plan_position. If the risk checker rejects it, say why in one sentence. Two sentences at most.`;
