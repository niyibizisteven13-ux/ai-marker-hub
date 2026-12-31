import { useState } from 'react';
import { specOf } from '@bwenge/data';
import { Icon } from '@bwenge/ui';
import type { useBot, ModelInfo } from '../lib/useBot.js';
import { mdHm } from '../lib/tz.js';
import { useLiveSnap } from '../lib/liveMoney.js';
import { Col, Curve, Row } from './PaperPanel.js';
import { Spark } from './Spark.js';
import { LearningCard } from './LearningCard.js';
import { TrendCard } from './TrendCard.js';
import { BotChoice, BotRules, BotSetups } from './BotEntry.js';
import { brokerMoney, type useBroker } from '../lib/useBroker.js';

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v: number) => `${Math.round(v * 100)}%`;

function ModelCard({ sym, m }: { sym: string; m: ModelInfo }) {
  const i = m.info, o = m.outlook?.outlook;
  return <div className="botmodel"><b>{specOf(sym).name} model</b>
    {!i ? <small>{m.note ?? 'Not trained yet.'}</small> : <>
      <small>Trained on {i.samples.toLocaleString('en-US')} past entries · {mdHm(i.trainedAt)}</small>
      {(['buy', 'sell'] as const).map((s) => <small key={s} className={i.quality[s].verdict === 'useful' ? 'up' : 'muted'} title={i.quality[s].text}>{s === 'buy' ? 'Buys' : 'Sells'}: {i.quality[s].verdict === 'useful' ? 'better than guessing on newer data' : i.quality[s].verdict === 'weak' ? 'not better than guessing (will not trade)' : 'too little data'} · AUC {i.quality[s].auc}</small>)}
      {o && <small>Now: buy {pct(o.buy.chance)} (typical {pct(o.buy.base)}), sell {pct(o.sell.chance)} (typical {pct(o.sell.base)}) → <b>{o.lean === 'none' ? 'no trade' : o.lean.toUpperCase()}</b></small>}
    </>}
    <small className="muted">Rules it learned: stop {m.rules.stopAtr} ATR, target {m.rules.rr}R, out after {m.rules.maxBars} candles.</small>
  </div>;
}

const tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
/** The AI bot: one bot, on paper money or on the owner's own broker account, with an honest verdict on whether it makes money. */
export function BotPanel({ bot, broker, inside }: { bot: ReturnType<typeof useBot>; broker: ReturnType<typeof useBroker>; /** The owner's own page: also how the brains work and learn. */ inside?: boolean }) {
  const s = bot.status; const [amount, setAmount] = useState('10000'), moving = useLiveSnap(s?.account ?? null);
  if (!s) return <div className="stack" data-testid="bot"><div className="btdata"><Spark size={12} /> Loading the bot</div></div>;
  if (s.off) return <div className="stack" data-testid="bot"><p className="tiny">The AI bot is not running on this server.</p></div>;
  const a = moving ?? s.account, c = s.config, ctl = s.canControl && !bot.busy, gain = a.equity - a.start, stops = c.entry === 'stops', real = c.mode === 'real' ? s.real : undefined, cur = real?.score.currency ?? 'USD', mine = a.open.filter((o) => o.tag !== 'stops');
  return <div className="stack botpanel" data-testid="bot">
    <div className="bothead">
      <div><b><Icon name="bolt" size={14} /> AI bot</b><small>{s.markets.map((m) => specOf(m).name).join(' and ')}, {real ? (real.demo ? 'MetaTrader demo account' : 'real money') : 'paper money'}</small></div>
      <button className={`botswitch ${c.on ? 'on' : ''}`} disabled={!ctl} onClick={() => void bot.act('control', { on: !c.on })} aria-pressed={c.on}>{c.on ? 'ON' : 'OFF'}</button>
    </div>
    {c.stops && <BotChoice bot={bot} s={s} broker={broker} />}
    {real ? <><div className="botmoney"><div><span>Equity</span><b>{real.equity === undefined ? '–' : brokerMoney(real.equity, cur)}</b></div><div><span>Free margin</span><b>{real.free === undefined ? '–' : brokerMoney(real.free, cur)}</b></div><div><span>Bot result</span><b className={tone(real.score.net)}>{brokerMoney(real.score.net, cur)}</b></div><div><span>Today</span><b className={tone(real.score.today)}>{brokerMoney(real.score.today, cur)}</b></div></div>
      <p className="be-why">{real.can ? `${real.label}. ${real.score.trades ? `${real.score.wins} of ${real.score.trades} trades won.` : 'No finished trades yet.'}` : real.why}</p></> : <><div className="botmoney"><div><span>Equity</span><b>${money(a.equity)}</b></div><div><span>Started with</span><b>${money(a.start)}</b></div><div><span>Result</span><b className={tone(gain)}>{gain > 0 ? '+' : gain < 0 ? '−' : ''}${money(Math.abs(gain))}</b></div><div><span>Today</span><b className={tone(s.todayR)}>{s.todayR > 0 ? '+' : ''}{s.todayR}R</b></div></div>
    <p className={`botverdict ${a.score.all.trades >= 30 ? (a.score.all.totalR > 0 ? 'up' : 'down') : ''}`}>{s.verdict}</p>
    <Curve pts={a.score.all.curve} /></>}
    {stops && s.stops && <><BotSetups bot={bot} s={s} /><BotRules bot={bot} s={s} /></>}
    {c.mode !== 'real' && <div className="score">{inside && <><Col title="Model brain" s={s.byBrain.model} tone="ai" /><Col title="Engine brain" s={s.byBrain.engine} tone="engine" /></>}{s.byBrain.stops && <Col title="Buy/sell stops" s={s.byBrain.stops} tone="ai" />}{s.markets.map((m) => <Col key={m} title={specOf(m).name} s={s.byMarket[m]!} tone="manual" />)}</div>}
    {(!stops || (c.mode !== 'real' && mine.length > 0)) && <><h4>Open now ({mine.length})</h4>
    {mine.length ? mine.map((o) => <Row key={o.id} o={o} />) : <p className="tiny">No open trades. It waits for its rules to agree.</p>}</>}
    {inside && s.trend && <TrendCard t={s.trend} on={c.on && c.brains.trend !== false} can={ctl} set={(on) => void bot.act('control', { brains: { trend: on } })} />}
    {inside && s.models && <><h4>Models</h4>
    <div className="botmodels">{s.markets.map((m) => <ModelCard key={m} sym={m} m={s.models![m]!} />)}</div></>}
    {inside && s.learning && <LearningCard l={s.learning} />}
    {s.canControl && <div className="botctl">
      {inside && <button className="ghost" disabled={!ctl} onClick={() => void bot.act('train')}><Icon name="flask" size={13} /> Train models now</button>}
      {!stops && <><label>Risk per trade <select value={c.riskPercent} disabled={!ctl} onChange={(e) => void bot.act('control', { riskPercent: Number(e.target.value) })}>{[0.25, 0.5, 1, 1.5, 2].map((v) => <option key={v} value={v}>{v}%</option>)}</select></label>
      {inside && <><label><input type="checkbox" checked={c.brains.model} disabled={!ctl} onChange={(e) => void bot.act('control', { brains: { model: e.target.checked } })} /> Model brain</label>
      <label><input type="checkbox" checked={c.brains.engine} disabled={!ctl} onChange={(e) => void bot.act('control', { brains: { engine: e.target.checked } })} /> Engine brain</label></>}</>}
      {c.mode !== 'real' && <div className="botfund"><input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} aria-label="Demo money" /><button disabled={!ctl} onClick={() => { if (window.confirm(`Start a new demo account with $${Number(amount).toLocaleString('en-US')}? The bot's earlier trades are cleared.`)) void bot.act('fund', { amount: Number(amount) }); }}>Give demo money</button></div>}
      <small className="muted">Stops for the day after -{c.dailyLossR}R. {stops ? 'One setup per market.' : 'One trade per brain per market.'}</small>
    </div>}
    {bot.msg && <p className="tiny down" role="status">{bot.msg}</p>}
    <h4>What it did</h4>
    <ul className="botlog">{s.activity.map((x, i) => <li key={i}><time>{mdHm(x.at)}</time><em>{specOf(x.symbol).name}</em>{x.text}</li>)}{!s.activity.length && <li className="tiny">Nothing yet.</li>}</ul>
    {c.mode !== 'real' && a.closed.length > 0 && <><h4>Finished trades</h4>{a.closed.slice(0, 20).map((o) => <Row key={o.id} o={o} />)}</>}
  </div>;
}
