import { useState } from 'react';
import type { Signal } from '@bwenge/engine';
import { Icon, type IconName } from './icons.js';
import { tagViews } from './tags.js';

export const STATUS: Record<Signal['status'], { icon: IconName; tone: string; tip: string }> = {
  pending: { icon: 'clock', tone: 'amber', tip: 'Waiting for entry' }, triggered: { icon: 'bolt', tone: 'blue', tip: 'Entered' },
  hit_tp: { icon: 'target', tone: 'green', tip: 'Target hit' }, hit_sl: { icon: 'stop', tone: 'red', tip: 'Stop hit' }, expired: { icon: 'hourglass', tone: 'grey', tip: 'Expired' },
};
export const StatusIcon = ({ status }: { status: Signal['status'] }) => <span className={`chip ${STATUS[status].tone}`} title={STATUS[status].tip}><Icon name={STATUS[status].icon} size={14} title={STATUS[status].tip} /></span>;

/** One line of the management plan: what kind of step it is and the words for it. */
export interface PlanItem { kind: 'entry' | 'stop' | 'partial' | 'breakeven' | 'final'; text: string }
const PLAN_ICON: Record<PlanItem['kind'], IconName> = { entry: 'flag', stop: 'stop', partial: 'target', breakeven: 'check', final: 'target' };

export interface SignalCardProps { plan?: PlanItem[]; signal: Signal; lots?: { lots: number; riskAmount: number; riskPerLot: number; tooBig: boolean }; /** What a size is counted in: lot, BTC, shares. */ unit?: string; riskPercent?: number; explanation?: string; onCopy?: (text: string) => void; /** The main button under the levels. */ action?: React.ReactNode; extra?: React.ReactNode }

/** One signal as an order ticket: the side, the levels, the size and the risk. The reasons, the plan and the confidence open behind "Why". */
export function SignalCard({ signal: s, lots, unit = 'lot', riskPercent, explanation, onCopy, action, extra, plan }: SignalCardProps) {
  const f2 = (n: number) => n.toFixed(s.digits ?? 2);
  const [open, setOpen] = useState(false); const long = s.direction === 'long', risk = Math.abs(s.entryPrice - s.stopLoss), st = STATUS[s.status];
  const level = (label: string, v: number, tone = '', sub = '') => (
    <button key={label} type="button" className={`lv ${tone}`} title={`Copy ${label.toLowerCase()}`} onClick={() => onCopy?.(`${label} ${f2(v)}`)}><span>{label}</span>{sub && <em>{sub}</em>}<b>{f2(v)}</b></button>
  );
  const fact = (label: string, v: string, tip?: string) => <div className="lv" title={tip}><span>{label}</span><b>{v}</b></div>;
  return (
    <div className="signal" data-testid="signal-card">
      <div className="sig-head"><h2>{long ? 'Buy' : 'Sell'}</h2><span className={`chip ${st.tone}`}>{st.tip}</span></div>
      <div className="levels">
        {level('Entry', s.entryPrice)}
        {level('Stop', s.stopLoss, 'red')}
        {s.takeProfits.map((tp, i) => level(s.takeProfits.length > 1 ? `Target ${i + 1}` : 'Target', tp, 'green', `${(Math.abs(tp - s.entryPrice) / risk).toFixed(1)}R`))}
        {lots && fact('Size', `${Number.isInteger(lots.lots) ? lots.lots : lots.lots.toFixed(lots.lots < 0.1 ? 3 : 2)} ${unit}`, lots.tooBig ? 'The smallest size already risks more than your limit' : undefined)}
        {lots && fact('Risk', `$${(lots.lots * lots.riskPerLot).toFixed(0)}`, riskPercent ? `Your limit is ${riskPercent}% per trade` : undefined)}
      </div>
      {lots?.tooBig && <p className="tiny">Smallest size risks more than your limit.</p>}
      {action}
      <button type="button" className="whybtn" aria-label="Why and how" aria-expanded={open} onClick={() => setOpen(!open)}>Why<Icon name="chevron" size={14} style={{ transform: open ? 'rotate(180deg)' : undefined }} /></button>
      {open && <div className="why-open">
        <div className="tags">{tagViews(s.tags).map((t) => <span key={t.text + t.icon} className="tag" title={t.tip}>{t.text}</span>)}</div>
        <ul>{s.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>{explanation && <p>{explanation}</p>}
        {plan && plan.length > 1 && <ol className="plan" aria-label="How to manage the position">{plan.filter((p) => p.kind !== 'stop').map((p, i) => <li key={i}><Icon name={PLAN_ICON[p.kind]} size={14} /><span>{p.text}</span></li>)}</ol>}
        <div className="lv" title="How many signs agree, not a win chance"><span>Signs in agreement</span><b>{s.confidence}/100</b></div>
        <p className="tiny">Invalid if price closes {long ? 'below' : 'above'} {f2(s.invalidationLevel)}.</p>
      </div>}
      {extra}
    </div>
  );
}
