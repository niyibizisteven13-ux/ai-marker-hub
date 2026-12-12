/** Bwenge's own loading mark (the same 8-bar spinner as bwenge.space chat). Pure CSS. */
export function Spark({ size = 18 }: { size?: number }) {
  return <span className="bw-spark" style={{ width: size, height: size }} aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <span key={i} style={{ ['--i' as string]: i }} />)}</span>;
}
