import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Box } from '@/features/annotate/editorModel.ts';
import type { Api } from '@/shared/api/client.ts';
import { parseIssues } from '@/features/fix/issues.ts';
import { xywhToBox } from './overrides.ts';

export const reviewKeys = {
  frames: (jobId: string) => ['review-frame', jobId] as const,
  frame: (jobId: string, frame: number) => ['review-frame', jobId, frame] as const,
  /** The Fix editor's frame query: a different result shape from `frame`, so it gets its own key under the same prefix. */
  fixFrame: (jobId: string, frame: number) => ['review-frame', jobId, 'fix', frame] as const,
  excluded: (jobId: string) => ['review-excluded', jobId] as const,
};

const frameSchema = z.object({
  frame: z.number(),
  imageUrl: z.string().nullish().catch(null),
  boxes: z.array(z.object({ objectId: z.number(), bbox: z.array(z.number()).length(4) })).catch([]),
  overrides: z.record(z.string(), z.array(z.number()).length(4).nullable()).catch({}),
});

interface ReviewFrame {
  frame: number;
  imageUrl: string | null;
  /** The boxes tracking found, by object id. */
  tracked: Map<number, Box>;
  /** The reviewer's saved edits, by object id. */
  saved: Map<number, Box>;
}

/**
 * One frame, in one request: its picture link, the tracked boxes and the saved edits. Keyed by
 * frame, so the picture and the boxes on screen always belong together; a request for a frame you
 * scrolled past is cancelled.
 */
export function reviewFrameOptions(api: Api, jobId: string, frame: number) {
  return queryOptions({
    queryKey: reviewKeys.frame(jobId, frame),
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    queryFn: async ({ signal }): Promise<ReviewFrame> => {
      const { data } = await api.GET('/api/v1/jobs/{job_id}/review/frames/{frame_index}', {
        params: { path: { job_id: jobId, frame_index: frame } },
        signal,
      });
      const parsed = frameSchema.parse(data);
      return {
        frame: parsed.frame,
        imageUrl: parsed.imageUrl ?? null,
        tracked: new Map(parsed.boxes.map((b) => [b.objectId, xywhToBox(b.bbox)])),
        saved: new Map(
          Object.entries(parsed.overrides).flatMap(([id, bbox]) => (bbox ? [[Number(id), xywhToBox(bbox)] as const] : [])),
        ),
      };
    },
  });
}

const PAGE = 200;
const MAX_FRAMES = 20_000;

/** The frames the reviewer has left out of training: every page of the "ignored" list. */
export function excludedFramesOptions(api: Api, jobId: string) {
  return queryOptions({
    queryKey: reviewKeys.excluded(jobId),
    queryFn: async ({ signal }): Promise<Set<number>> => {
      const frames = new Set<number>();
      let cursor: string | null = null;
      do {
        const { data }: { data?: { items?: unknown[]; nextCursor?: string | null } } = await api.GET('/api/v1/jobs/{job_id}/quality-issues', {
          params: { path: { job_id: jobId }, query: { status: 'ignored', limit: PAGE, ...(cursor ? { cursor } : {}) } },
          signal,
        });
        for (const issue of parseIssues(data?.items)) frames.add(Number.parseInt(issue.frameId, 10) || 0);
        cursor = data?.nextCursor ?? null;
      } while (cursor && frames.size < MAX_FRAMES);
      return frames;
    },
  });
}
