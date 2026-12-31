import { z } from 'zod';
import type { McpTool } from './protocol.js';

/** What the tools need from the assignment service (injected, so tests need no database). */
export interface AssignmentReader {
  list(ownerId: string): Promise<Array<{ id: string; title: string; dueAt?: string | null; open: boolean; submitted: number; late: number; autoMark: boolean; lastSubmissionAt: string | null }>>;
  get(ownerId: string, id: string): Promise<{ id: string; title: string; open?: boolean; dueAt?: string | null; submissions?: Array<{ late?: boolean; marking?: { state?: string; percent?: number | null; released?: boolean } }> }>;
}

export const SCOPE_ASSIGNMENTS_READ = 'assignments:read';
export const ALL_SCOPES = [SCOPE_ASSIGNMENTS_READ] as const;

const notFound = () => Object.assign(new Error('not found'), { mcpMessage: 'No such assignment.' });

/**
 * Version 1: read-only, the signed-in teacher's own assignments, and counts only. Student names, answers and
 * marks per student are deliberately not returned: they would leave Makdive for a third-party AI conversation.
 */
export function assignmentTools(reader: AssignmentReader): McpTool[] {
  const list: McpTool<z.ZodObject<{ openOnly: z.ZodOptional<z.ZodBoolean> }>> = {
    name: 'makdive_list_assignments', title: 'List my Makdive assignments',
    description: 'Lists the signed-in teacher\'s assignments with title, due date, whether it is open, and how many hand-ins (and late hand-ins) it has. No student names.',
    scope: SCOPE_ASSIGNMENTS_READ, readOnly: true,
    input: z.object({ openOnly: z.boolean().optional().describe('Only assignments that still accept hand-ins') }),
    async run(args, who) {
      const all = await reader.list(who.userId);
      const rows = (args.openOnly ? all.filter((a) => a.open) : all).slice(0, 50)
        .map(({ id, title, dueAt, open, submitted, late, autoMark, lastSubmissionAt }) => ({ id, title, dueAt: dueAt ?? null, open, submitted, late, autoMark, lastSubmissionAt }));
      return { count: rows.length, assignments: rows };
    },
  };
  const summary: McpTool<z.ZodObject<{ id: z.ZodString }>> = {
    name: 'makdive_assignment_summary', title: 'Summarise one assignment',
    description: 'Counts and marking progress for one of the teacher\'s assignments: hand-ins, late hand-ins, how many are marked or released, and the average and range of marks in percent. No student names or answers.',
    scope: SCOPE_ASSIGNMENTS_READ, readOnly: true,
    input: z.object({ id: z.string().min(1).max(100).describe('Assignment id from makdive_list_assignments') }),
    async run(args, who) {
      let a;
      try { a = await reader.get(who.userId, args.id); } catch { throw notFound(); }
      const subs = a.submissions ?? [];
      const marked = subs.filter((s) => s.marking?.state === 'marked');
      const pct = marked.map((s) => s.marking?.percent).filter((p): p is number => typeof p === 'number');
      return {
        id: a.id, title: a.title, open: a.open ?? null, dueAt: a.dueAt ?? null,
        submissions: subs.length, late: subs.filter((s) => s.late).length,
        marked: marked.length, released: marked.filter((s) => s.marking?.released).length,
        percent: pct.length ? { average: Math.round((pct.reduce((x, y) => x + y, 0) / pct.length) * 10) / 10, min: Math.min(...pct), max: Math.max(...pct) } : null,
      };
    },
  };
  return [list, summary] as McpTool[];
}
