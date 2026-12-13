import { Icon } from '@bwenge/ui';
import type { FiredAlert } from '../lib/useFired.js';

/** A banner for each alert that has just fired, so you are told on the page even when email is not set up. */
export function AlertToasts({ fired, onDismiss }: { fired: FiredAlert[]; onDismiss: (id?: string) => void }) {
  if (!fired.length) return null;
  return (
    <div className="abanners" role="status" aria-live="assertive" data-testid="alert-toasts">
      {fired.map((f) => (
        <div key={f.id} className="abanner"><Icon name="bell" size={16} /><div><b>Alert · {f.symbol}</b><span>{f.text}{f.firedPrice ? ` · price ${f.firedPrice}` : ''}</span></div><button type="button" aria-label="Dismiss alert" onClick={() => onDismiss(f.id)}>×</button></div>
      ))}
    </div>
  );
}
