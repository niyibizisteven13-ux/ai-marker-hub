/** A ring that fills with a 0 to 100 value, with the number inside. Colour runs from amber (low) to green (high). */
export function Gauge({ value, size = 44, label }: { value: number; size?: number; label?: string }) {
  const v = Math.max(0, Math.min(100, value)), r = (size - 6) / 2, c = 2 * Math.PI * r, color = v >= 75 ? '#22c59a' : v >= 60 ? '#9bcf6a' : '#e6b84a';
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label ?? `${v} out of 100`} className="gauge"><title>{label ?? `${v}/100`}</title>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="4" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" fill="#e6eaf0" fontSize={size * 0.32} fontWeight="700">{Math.round(v)}</text>
    </svg>
  );
}
