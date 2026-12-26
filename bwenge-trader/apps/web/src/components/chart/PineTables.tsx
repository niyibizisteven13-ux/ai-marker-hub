import type { PineTable } from '@bwenge/engine';

const FS = [12, 10, 11, 12, 15, 19];
/** The tables a script puts in the corners of the chart. */
export function PineTables({ list }: { list: Array<{ key: string; t: PineTable }> }) {
  return <>{list.map(({ key, t }) => <table key={key} className={`ptab ${t.position.split('_').map((x) => `pt-${x}`).join(' ')}`} style={{ background: t.bg || undefined, borderColor: t.frame || 'transparent' }}><tbody>{t.cells.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={c ? { color: c.color || '#fff', background: c.bg || undefined, fontSize: FS[c.size] ?? 12, textAlign: (['left', 'right', 'center'].includes(c.align) ? c.align : 'center') as 'left' } : undefined}>{c?.text}</td>)}</tr>)}</tbody></table>)}</>;
}
