import { Icon } from '@bwenge/ui';
import type { Signal } from '@bwenge/engine';
import { Spark } from './Spark.js';
import type { Agent } from '../lib/useAi.js';

const WORD = { buy: 'Buy', sell: 'Sell', wait: 'Wait' } as const;

export interface AgentToolsProps { error: string | null; errorLink?: string | null; auto: boolean; onAuto: () => void; onRun: () => void; canRun: boolean; /** Hidden while the agent is working or its call is on the chart (that card has its own buttons). */ hidden?: boolean }
/** Analyse now, and Auto. */
export function AgentTools({ error, errorLink, auto, onAuto, onRun, canRun, hidden }: AgentToolsProps) {
  if (hidden) return null;
  return (
    <div className="agent mini aibar" role="toolbar" aria-label="AI tools">
      <button className="agentbtn primary" onClick={onRun} disabled={!canRun} title="Instant AI call on the current chart"><Icon name="sparkle" size={14} /><span>Analyse</span></button>
      <span className="sep" aria-hidden="true" />
      <button className={`agentauto ${auto ? 'on' : ''}`} onClick={onAuto} aria-pressed={auto} title="When a new signal appears: give a verdict, draw the zones and levels, and show the entry, stop and targets (uses credits)"><Icon name="bolt" size={13} /><span>Auto</span></button>
      {error && <><span className="sep" aria-hidden="true" /><span className="agenterr" role="alert" title={error}><i aria-hidden="true" />{error}</span>{errorLink && <a className="agentrenew" href={errorLink} target="_blank" rel="noopener noreferrer">Renew</a>}</>}
    </div>
  );
}

/** The AI agent's call, on the chart. It can only take or skip the ONE signal the engine made, so the levels shown come from that signal, never from the AI's words. */
export function AgentCard({ agent, busy, error, errorLink, signal, auto, onAuto, onRun, onClose, canRun, docked }: { agent: Agent | null; busy: boolean; error: string | null; errorLink?: string | null; signal: Signal | null; auto: boolean; onAuto: () => void; onRun: () => void; onClose: () => void; canRun: boolean; /** The buttons are shown elsewhere (the line under the chart). */ docked?: boolean }) {
  const px = (n: number) => n.toFixed(signal?.digits ?? 2);
  const lv = agent && agent.verdict !== 'wait' && signal && signal.id === agent.signalId ? signal : null;
  if (!agent && !busy) return docked ? null : <AgentTools error={error} errorLink={errorLink} auto={auto} onAuto={onAuto} onRun={onRun} canRun={canRun} />;
  return (
    <div className={`agent card ${agent?.marketClosed ? 'closed' : agent?.verdict ?? ''}`} role="status" aria-live="polite">
      {busy && !agent ? <div className="agentbusy"><Spark size={16} /> Analysing</div> : agent && <>
        <div className="agenthead"><span className="verdict-chip">{agent.marketClosed ? 'Closed' : WORD[agent.verdict]}</span><b>{agent.headline}</b><button className="ib" onClick={onClose} aria-label="Close" title="Close"><Icon name="chevron" size={13} /></button></div>
        <p>{agent.answer}</p>
        {lv && <div className="agentlv"><span><em>Entry</em>{px(lv.entryPrice)}</span><span className="sl"><em>Stop</em>{px(lv.stopLoss)}</span><span className="tp"><em>Target</em>{px(lv.takeProfits[0]!)}</span><span><em>RR</em>1:{lv.riskReward.toFixed(1)}</span></div>}
        <div className="agentfoot"><button className="agentbtn sm" onClick={onRun} disabled={busy || !canRun}>{busy ? <Spark size={12} /> : <Icon name="sparkle" size={12} />} {busy ? 'Analysing' : 'Again'}</button><button className={`agentauto ${auto ? 'on' : ''}`} onClick={onAuto} aria-pressed={auto} title="When a new signal appears: give a verdict, draw the zones and levels, and show the entry, stop and targets (uses credits)"><Icon name="bolt" size={12} />Auto</button>{agent.credits !== undefined && <span className="spent"><Icon name="bolt" size={10} />−{agent.credits}</span>}</div>
      </>}
    </div>
  );
}
