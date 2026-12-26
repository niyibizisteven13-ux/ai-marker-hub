import { Dialog } from './Dialog.js';
import { ToolIcon, type ToolIconName } from '../chart/ToolIcon.js';
import { GROUPS, TOOLS, type ToolId } from '../../lib/tools.js';

/** On a phone: every action and every drawing tool, one tap away. */
export function ToolSheet({ actions, onTool, onClose }: { actions: Array<[ToolIconName, string, () => void]>; onTool: (t: ToolId) => void; onClose: () => void }) {
  return <Dialog title="Tools" onClose={onClose}><div className="stlist tsheet">
    <div className="tgrid">{actions.map(([i, n, f]) => <button key={n} onClick={() => { onClose(); f(); }}><ToolIcon name={i} size={20} /><span>{n}</span></button>)}</div>
    {GROUPS.filter((g) => g.id !== 'cursor').map((g) => <section key={g.id}><h4>{g.name}</h4><div className="tgrid">{TOOLS.filter((t) => t.group === g.id).map((t) => <button key={t.id} onClick={() => { onTool(t.id); onClose(); }}><ToolIcon name={t.id} size={20} /><span>{t.name}</span></button>)}</div></section>)}
  </div></Dialog>;
}
