/** What a panel looks like while it loads: the shape of the cards that are coming, so the page does not jump when they arrive. */
export function Skeleton({ cards = 3, label = 'Loading' }: { cards?: number; label?: string }) {
  return (
    <div className="skel" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: cards }, (_, i) => <div key={i} className="skelcard"><i style={{ width: `${34 + ((i * 13) % 24)}%` }} /><i /><i style={{ width: `${62 - ((i * 9) % 22)}%` }} /></div>)}
    </div>
  );
}
