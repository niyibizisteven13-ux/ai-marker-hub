import { Icon } from '@bwenge/ui';
import { specOf, type SymbolId } from '@bwenge/data';

/** Shown where a feature has only been built for gold so far. */
export function GoldOnly({ what, symbol }: { what: string; symbol: SymbolId }) {
  return <div className="empty" data-testid="gold-only"><span className="emptyicon"><Icon name="info" size={26} /></span><h3>{what} is for gold</h3><p className="tiny" style={{ justifyContent: 'center', textAlign: 'center' }}>{specOf(symbol).name} has the chart, signals, technical read and the AI. {what} needs gold's news and history for now.</p></div>;
}
