import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';

/** What the server keeps for a person so it follows them between browsers. Every field is optional. */
const schema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional().catch(undefined),
  classPalette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).optional().catch(undefined),
  trainingDefaults: z
    .object({
      preset: z.enum(['fast', 'balanced', 'best']).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  terminalDockCollapsed: z.boolean().optional().catch(undefined),
  /** Whether the side panel is open or collapsed (it used to be kept in this browser only). */
  sidePanel: z.enum(['open', 'collapsed']).optional().catch(undefined),
  /** Where the Track and Train pages start the choice of place: the last one used, Cloud GPU, or a linked machine. */
  runFirst: z.enum(['last', 'cloud', 'machine']).optional().catch(undefined),
  /** Per kind of notification, whether the bell and the browser are wanted. A kind with nothing saved is wanted in both. */
  notifications: z.record(z.string(), z.object({ bell: z.boolean(), browser: z.boolean() })).optional().catch(undefined),
});

export type Preferences = z.infer<typeof schema>;

const preferenceKeys = { all: ['preferences'] as const, update: ['preferences', 'update'] as const };

export { preferenceKeys };

export function preferencesOptions(api: Api) {
  return queryOptions({
    queryKey: preferenceKeys.all,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }): Promise<Preferences> => {
      const { data } = await api.GET('/api/v1/me/preferences', { signal });
      const parsed = schema.safeParse(data ?? {});
      return parsed.success ? parsed.data : {};
    },
  });
}

/** The saved preferences, or `{}` until they arrive (every page works without them). */
export function usePreferences(): Preferences {
  const api = useApi();
  return useQuery(preferencesOptions(api)).data ?? {};
}

/**
 * Change some preferences. The screen follows at once; if the server refuses, the old values come back
 * and the shared error toast explains.
 */
export function useUpdatePreferences() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    // One key for every change, so the Settings page can say Saved or Not saved for a change made anywhere.
    mutationKey: preferenceKeys.update,
    // Quick changes go one after the other, so a refused one cannot put back a value that a later one has changed.
    scope: { id: 'preferences' },
    mutationFn: async (patch: Preferences) => {
      const { data } = await api.PATCH('/api/v1/me/preferences', { body: patch });
      return schema.parse(data ?? {});
    },
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: preferenceKeys.all });
      const before = queryClient.getQueryData<Preferences>(preferenceKeys.all);
      queryClient.setQueryData<Preferences>(preferenceKeys.all, { ...(before ?? {}), ...patch });
      return { before };
    },
    onError: (_error, _patch, context) => {
      queryClient.setQueryData(preferenceKeys.all, context?.before ?? {});
    },
    onSuccess: (saved) => queryClient.setQueryData(preferenceKeys.all, saved),
  });
}
