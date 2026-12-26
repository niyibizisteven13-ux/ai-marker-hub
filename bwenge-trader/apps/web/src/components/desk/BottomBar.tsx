import { dock, useDock } from '../../lib/dock.js';
import { DOCK_TABS } from '../pine/Dock.js';

/** The tools under the chart, and one line to ask the AI. */
export function BottomBar({ onScreener }: { onScreener?: () => void }) {
  const { tab } = useDock();
  return <div className="bb-tabs" role="group" aria-label="Tools">{onScreener && <button onClick={onScreener} title="Screener (E)">Screener</button>}{DOCK_TABS.map(([k, t]) => <button key={k} aria-expanded={tab === k} onClick={() => dock.flip(k)}>{t}</button>)}</div>;
}
