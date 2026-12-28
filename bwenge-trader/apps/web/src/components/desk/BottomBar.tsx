import { dock, useDock } from '../../lib/dock.js';

/** The tools under the chart, and one line to ask the AI. */
export function BottomBar({ onScreener, onBacktest, testing }: { onScreener?: () => void; onBacktest?: () => void; /** The backtest is open. */ testing?: boolean }) {
  const { tab } = useDock();
  return <div className="bb-tabs" role="group" aria-label="Tools">{onScreener && <button onClick={onScreener} title="Screener (E)">Screener</button>}{onBacktest && <button aria-expanded={testing} onClick={onBacktest}>Backtest</button>}<button aria-expanded={tab !== null} onClick={() => (tab ? dock.close() : dock.open('pine'))}>Pine editor</button></div>;
}
