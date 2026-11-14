import { infiniteQueryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';

export type IssueStatus = 'pending' | 'accepted' | 'reannotated' | 'ignored' | 'not_visible';
export type IssueAction = 'accept' | 'ignore' | 'mark-not-visible' | 'restore' | 'reset';

export const qualityKeys = {
  all: (jobId: string) => ['quality', jobId] as const,
  issues: (jobId: string, status: IssueStatus | 'all') => ['quality', jobId, 'issues', status] as const,
};

const issueSchema = z.object({
  frameId: z.string(),
  fileName: z.string().catch(''),
  errors: z.array(z.string()).catch([]),
  warnings: z.array(z.string()).catch([]),
  status: z.string().catch('pending'),
});

export type Issue = z.infer<typeof issueSchema>;

const summarySchema = z.object({ totalFrames: z.number(), goodFrames: z.number(), flaggedFrames: z.number() });
export type Summary = z.infer<typeof summarySchema>;

export function parseIssues(raw: unknown): Issue[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const parsed = issueSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

export function parseSummary(raw: unknown): Summary | null {
  const parsed = summarySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export const ISSUE_PAGE_SIZE = 100;

export function issuesOptions(api: Api, jobId: string, status: IssueStatus | 'all') {
  return infiniteQueryOptions({
    queryKey: qualityKeys.issues(jobId, status),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      const { data } = await api.GET('/api/v1/jobs/{job_id}/quality-issues', {
        params: {
          path: { job_id: jobId },
          query: { limit: ISSUE_PAGE_SIZE, ...(status !== 'all' ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}) },
        },
        signal,
      });
      return {
        items: parseIssues(data?.items),
        summary: parseSummary(data?.summary),
        total: data?.total ?? 0,
        nextCursor: data?.nextCursor ?? null,
      };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** The frame number in a frame id such as "000012". */
export function frameNumber(frameId: string): number {
  return Number.parseInt(frameId, 10) || 0;
}

export const ACTION_LABELS: Record<IssueAction, string> = {
  accept: 'Accept',
  ignore: 'Ignore',
  'mark-not-visible': 'Not visible',
  restore: 'Restore',
  reset: 'Reset',
};

/**
 * The frames a click selects: a plain click picks one, Ctrl toggles it, Shift extends from the last
 * click to this one. `order` is the frames as listed.
 */
export function nextSelection(
  current: readonly string[],
  clicked: string,
  order: readonly string[],
  anchor: string | null,
  mode: 'single' | 'toggle' | 'range',
): string[] {
  if (mode === 'single') return [clicked];
  if (mode === 'toggle') return current.includes(clicked) ? current.filter((id) => id !== clicked) : [...current, clicked];
  const from = order.indexOf(anchor ?? clicked);
  const to = order.indexOf(clicked);
  if (from < 0 || to < 0) return [clicked];
  const [a, b] = from <= to ? [from, to] : [to, from];
  return order.slice(a, b + 1);
}

/** The objects the check named in these frames ("obj1: large center jump" names object 1), in order of first mention. */
export function objectsNamedIn(issues: readonly Issue[]): number[] {
  const found: number[] = [];
  for (const issue of issues) {
    for (const message of [...issue.errors, ...issue.warnings]) {
      for (const match of message.matchAll(/\bobj(\d+)\b/gi)) {
        const id = Number(match[1]);
        if (!found.includes(id)) found.push(id);
      }
    }
  }
  return found;
}
