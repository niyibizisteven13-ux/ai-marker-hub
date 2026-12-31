/** The dashboard's figures, worked out from the person's real exam list. Kept apart from the page so they can be tested. */
export type ExamRow = { examId: string; title: string; updatedAt: string; candidates: number; marked: number; released: number; needsReview: number; externalAi: boolean };

export function totalsOf(list: ExamRow[]) {
  const candidates = list.reduce((a, e) => a + e.candidates, 0), marked = list.reduce((a, e) => a + e.marked, 0);
  return { candidates, marked, released: list.reduce((a, e) => a + e.released, 0), review: list.reduce((a, e) => a + e.needsReview, 0), waiting: Math.max(0, candidates - marked) };
}

/** Exams with something for the person to do: scripts to mark, marks to check, or marked papers ready to release. */
export function attentionOf(list: ExamRow[]) {
  return list.map((e) => ({ e, waiting: Math.max(0, e.candidates - e.marked), ready: Math.max(0, e.marked - e.released - e.needsReview) }))
    .filter((x) => x.waiting || x.e.needsReview || x.ready);
}

/** Average, median and highest of candidates' percentages. The exam statistics hold raw marks, so these come from percents. */
export function summarizePercents(percents: number[]) {
  const x = percents.filter((p) => Number.isFinite(p)).sort((a, b) => a - b);
  if (!x.length) return null;
  const m = Math.floor(x.length / 2);
  return { mean: x.reduce((a, b) => a + b, 0) / x.length, median: x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2, max: x[x.length - 1] };
}

/** The question with the lowest average, if any marked question has one. */
export function hardestQuestion<Q extends { marked: number; meanPercent: number | null }>(qs: Q[]): Q | undefined {
  return qs.filter((q) => q.meanPercent != null && q.marked > 0).sort((a, b) => (a.meanPercent as number) - (b.meanPercent as number))[0];
}
