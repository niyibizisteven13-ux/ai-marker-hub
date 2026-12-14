import type { ReactNode } from 'react';
import { Icon, type IconName } from '@bwenge/ui';

/** Something is missing or went wrong: say what, say what to do about it, and give the one button that does it. */
export function EmptyState({ icon = 'clock', title, hint, action, onAction }: { icon?: IconName; title: string; hint?: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="empty" role="status">
      <span className="emptyicon"><Icon name={icon} size={24} /></span><h3>{title}</h3>{hint && <p className="tiny" style={{ justifyContent: 'center', textAlign: 'center' }}>{hint}</p>}
      {action && onAction && <button type="button" className="emptybtn" onClick={onAction}>{action}</button>}
    </div>
  );
}
