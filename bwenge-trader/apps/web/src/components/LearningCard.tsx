import { Icon } from '@bwenge/ui';
import type { LearningStatus } from '../lib/useBot.js';

const CAUSE: Record<string, string> = {
  reversed_after_working: 'Nearly hit the target, then reversed', stopped_fast: 'Stopped within two candles', against_trend: 'Against the higher-timeframe trend', mixed_trend: 'Timeframes disagreed',
  no_follow_through: 'Drifted, never followed through', tight_stop: 'Stop tighter than 1 ATR', volatile_market: 'Volatile market',
};
const R = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`;

/** What the bot has learned from its wins and losses: the diary, the rulebook, why trades lose, and the tournament of ideas it is testing on paper. */
export function LearningCard({ l }: { l: LearningStatus }) {
  const causes = Object.entries(l.causes).sort((a, b) => b[1] - a[1]).slice(0, 5), most = Math.max(1, ...causes.map((c) => c[1]));
  const control = l.variants.find((v) => v.control), twin = l.variants.find((v) => v.id === 'twin');
  const skill = control && twin && control.stat.n >= 30 && twin.stat.n >= 30 ? twin.stat.avgR - control.stat.avgR : null;
  return (
    <section className="learn" data-testid="learning" aria-label="What the bot has learned">
      <h4><Icon name="sparkle" size={13} /> What it has learned</h4>
      <p className="tiny">{l.lessons.toLocaleString('en-US')} lessons so far, {l.taught.toLocaleString('en-US')} of them teach the model. Real demo trades use the <b>champion</b>: {l.champion.stopAtr} ATR stop, {l.champion.rr}R target, out after {l.champion.maxBars} candles{l.championStat.n ? ` (${l.championStat.n} trades, ${R(l.championStat.avgR)} each)` : ''}. {l.on ? '' : 'Learning is switched off on this server: the champion and the rules stay fixed.'}</p>
      {l.diary.length > 0 && <div className="diary">{l.diary.slice(0, 3).map((d) => <div key={d.day} className="diaryday"><b>{d.day}</b><span>{d.headline}</span><ul>{d.lines.map((x, i) => <li key={i}>{x}</li>)}</ul></div>)}</div>}
      {!l.diary.length && <p className="tiny">The first diary entry is written when the day ends (UTC).</p>}
      <h5>Rulebook</h5>
      {l.rules.length ? <ul className="rules">{l.rules.map((r) => <li key={r.key} className={r.kind}><i>{r.kind === 'avoid' ? 'Skip' : 'Favour'}</i>{r.text.replace(/^(Skip|Favour) /, '')}</li>)}</ul> : <p className="tiny">No rule yet. A rule needs at least 25 trades that point the same way in the older and the newer half.</p>}
      {causes.length > 0 && <><h5>Why trades lose</h5><div className="causes">{causes.map(([c, n]) => <div key={c}><span>{CAUSE[c] ?? c}</span><i style={{ width: `${(n / most) * 100}%` }} /><em>{n}</em></div>)}</div></>}
      <h5>Ideas on trial (paper only)</h5>
      <table className="board"><thead><tr><th>Idea</th><th>Trades</th><th>Each</th><th>Won</th></tr></thead><tbody>
        {l.variants.map((v) => <tr key={v.id} className={v.control ? 'control' : v.id === 'twin' ? 'twin' : ''}><td title={`${v.stopAtr} ATR stop, ${v.rr}R target, up to ${v.maxBars} candles`}>{v.label}</td><td>{v.stat.n}</td><td className={v.stat.avgR >= 0 ? 'up' : 'down'}>{v.stat.n ? R(v.stat.avgR) : '–'}</td><td>{v.stat.n ? `${Math.round(v.stat.winRate * 100)}%` : '–'}</td></tr>)}
      </tbody></table>
      <p className="tiny">{skill === null ? 'The random-side control shows whether the model has real skill; it needs 30 trades first.' : skill > 0.1 ? `The model beats the random-side control by ${R(skill)} a trade: it has some skill.` : skill > -0.05 ? 'The model is no better than the random-side control yet: treat it as having no proven skill.' : `The model does worse than the random-side control (${R(skill)} a trade).`}</p>
      {l.events.length > 0 && <><h5>Changes</h5><ul className="rules">{l.events.slice(0, 4).map((e, i) => <li key={i}>{e.text}</li>)}</ul></>}
    </section>
  );
}
