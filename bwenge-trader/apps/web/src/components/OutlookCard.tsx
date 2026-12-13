import { useEffect, useState } from 'react';
import { Icon } from '@bwenge/ui';

interface Quality { verdict: 'useful' | 'weak' | 'too_few'; auc: number; testSize: number; text: string }
interface Side { chance: number; expectedR: number; base: number }
interface Outlook { buy: Side; sell: Side; lean: 'buy' | 'sell' | 'none'; quality: { buy: Quality; sell: Quality }; asOf: number; moves: number }
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** What the learned model expects now: the chance a buy and a sell would end in profit, and whether the model has earned any trust. */
export function OutlookCard({ symbol = 'XAUUSD' }: { symbol?: string }) {
  const [o, setO] = useState<Outlook | null>(null);
  useEffect(() => { let alive = true; setO(null); const load = () => fetch(`/api/outlook${symbol === 'XAUUSD' ? '' : `?symbol=${symbol}`}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => { if (alive) setO(j.outlook); }).catch(() => {}); load(); const t = setInterval(load, 5 * 60_000); return () => { alive = false; clearInterval(t); }; }, [symbol]);
  if (!o) return null;
  const trusted = o.quality.buy.verdict === 'useful' || o.quality.sell.verdict === 'useful';
  const Bar = ({ label, s, cls }: { label: string; s: Side; cls: string }) => <div className="olrow"><span>{label}</span><div className="olbar"><i className={cls} style={{ width: `${Math.min(100, s.chance * 100)}%` }} /><b style={{ left: `${Math.min(100, s.base * 100)}%` }} title={`Typical: ${pct(s.base)}`} /></div><em>{pct(s.chance)}</em></div>;
  return (
    <div className="card outlook" data-testid="outlook"><h4><Icon name="sparkle" size={14} />Outlook<span className={`olpill ${o.lean}`}>{o.lean === 'none' ? 'No edge' : o.lean === 'buy' ? 'Leans buy' : 'Leans sell'}</span></h4>
      <Bar label="Buy" s={o.buy} cls="up" /><Bar label="Sell" s={o.sell} cls="down" />
      <p className="tiny">Chance a trade taken now ends in profit (stop 1.5 ATR, target 1.5R). The mark is the usual rate. {trusted ? 'The model beat guessing on newer data.' : 'On newer data the model was barely better than guessing, so do not lean on it.'}</p>
    </div>
  );
}
