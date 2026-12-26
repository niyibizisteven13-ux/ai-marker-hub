/** The last answer of a shared list, ready before the first frame. */
export const readSaved = <T,>(name: string): T | null => { try { return JSON.parse(localStorage.getItem(`bwenge.saved.${name}`) ?? 'null') as T | null; } catch { return null; } };
export const writeSaved = (name: string, x: unknown) => { try { localStorage.setItem(`bwenge.saved.${name}`, JSON.stringify(x)); } catch { /* storage full or off */ } };
