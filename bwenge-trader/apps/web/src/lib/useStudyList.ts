import { useCallback, useEffect, useMemo, useState } from 'react';
import { makeStudy, parseStudies, type Study, type StudyId } from './studies.js';

const KEY = 'bwenge.studies.v1';
/** The indicators on the chart (the same on every market, kept in this browser). At most 12. */
export function useStudyList() {
  const [list, setList] = useState<Study[]>(() => { try { return parseStudies(JSON.parse(localStorage.getItem(KEY) ?? '[]')); } catch { return []; } });
  const [editing, setEditing] = useState<string | null>(null), [picker, setPicker] = useState(false);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* ignore */ } }, [list]);
  const add = useCallback((id: StudyId) => setList((l) => (l.length >= 12 ? l : [...l, makeStudy(id)])), []);
  const update = useCallback((s: Study) => setList((l) => l.map((x) => (x.uid === s.uid ? s : x))), []);
  const remove = useCallback((uid: string) => { setList((l) => l.filter((x) => x.uid !== uid)); setEditing((e) => (e === uid ? null : e)); }, []);
  const toggle = useCallback((uid: string) => setList((l) => l.map((x) => (x.uid === uid ? { ...x, hidden: !x.hidden } : x))), []);
  return useMemo(() => ({ list, add, update, remove, toggle, editing, edit: setEditing, picker, setPicker, full: list.length >= 12 }), [list, add, update, remove, toggle, editing, picker]);
}
export type StudyCtl = ReturnType<typeof useStudyList>;
