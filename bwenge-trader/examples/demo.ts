// Runs the engine on the built-in example charts and prints what it finds. Try:  pnpm demo
import { analyze } from '../packages/engine/src/index.js';
import { longScenario, shortScenario } from '../packages/engine/test/scenario.js';

const fmt = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
for (const [name, sc] of [['Example 1: uptrend, pullback into demand', longScenario()], ['Example 2: the mirror image (downtrend, supply)', shortScenario()]] as const) {
  const a = analyze({ candles: sc.candles });
  console.log(`\n=== ${name} ===`);
  console.log(`Analysed at ${fmt(a.time)} · higher-timeframe trends: ${JSON.stringify(a.trends)} · bias ${a.bias}`);
  console.log(`Drawings: ${a.drawings.length} (zones ${a.drawings.filter((d) => d.type === 'zone').length}, lines ${a.drawings.filter((d) => d.type === 'line').length}, labels ${a.drawings.filter((d) => d.type === 'label').length})`);
  for (const s of a.signals) {
    console.log(`\nSIGNAL ${s.direction.toUpperCase()} ${s.symbol} ${s.timeframe}  confidence ${s.confidence}/100  RR ${s.riskReward}`);
    console.log(`  entry ${s.entryPrice}   stop ${s.stopLoss}   targets ${s.takeProfits.join(' / ')}   invalid beyond ${s.invalidationLevel}`);
    console.log(`  valid until ${fmt(s.expiresAt)}   status ${s.status}`);
    for (const r of s.reasons) console.log(`   - ${r}`);
  }
  for (const r of a.rejections) console.log(`\nNo ${r.direction}: ${r.reason}`);
}
console.log('\nThese are analysis signals only, not financial advice. Losses can happen.');
