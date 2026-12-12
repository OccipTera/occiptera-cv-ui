import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Api } from '@/shared/api/client.ts';

/** One setting of the training contract: its id, label, sentence, type and bounds. */
const parameterSchema = z.object({
  id: z.string(),
  label: z.string(),
  help: z.string(),
  type: z.enum(['int', 'float', 'choice', 'autoFloat']),
  default: z.union([z.number(), z.string(), z.null()]).optional().catch(null),
  advanced: z.boolean().optional().catch(false),
  families: z.array(z.string()).catch([]),
  min: z.number().optional().catch(undefined),
  max: z.number().optional().catch(undefined),
  step: z.number().optional().catch(undefined),
  choices: z.array(z.object({ id: z.string(), label: z.string() })).catch([]),
  legacyKey: z.string().optional(),
});

/** One preset: its label, sentence, relative time and the values it fills the form with. */
const presetSchema = z.object({
  id: z.string(),
  label: z.string(),
  help: z.string(),
  relativeTime: z.number().optional().catch(undefined),
  default: z.boolean().optional().catch(false),
  values: z.record(z.string(), z.union([z.number(), z.string()])).catch({}),
  overrides: z.record(z.string(), z.unknown()).catch({}),
});

const contractSchema = z.object({
  version: z.number().optional().catch(0),
  families: z.array(z.object({ id: z.string(), label: z.string(), help: z.string().optional().catch('') })).catch([]),
  parameters: z.array(parameterSchema).catch([]),
  presets: z.array(presetSchema).catch([]),
});

export type TrainingContract = z.infer<typeof contractSchema>;
export type ContractParameter = z.infer<typeof parameterSchema>;
export type ContractPreset = z.infer<typeof presetSchema>;

export const contractKeys = { contract: ['catalog', 'training-contract'] as const };

/** The training contract for the whole session: it changes only when the API publishes a new one. */
export function trainingContractOptions(api: Api) {
  return queryOptions({
    queryKey: contractKeys.contract,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const raw = (await api.GET('/api/v1/catalog/training-contract', { signal })).data;
      const parsed = contractSchema.safeParse(raw ?? {});
      // A contract that cannot be read leaves the form without parameters and presets, never broken.
      return parsed.success ? parsed.data : { version: 0, families: [], parameters: [], presets: [] };
    },
  });
}

/** The parameters of one family, the plain ones first and the Advanced ones after, in the contract's order. */
export function parametersForFamily(contract: TrainingContract | undefined, family: string | undefined): ContractParameter[] {
  if (!contract || !family) return [];
  const parameters = contract.parameters.filter((parameter) => parameter.families.includes(family));
  return [...parameters.filter((parameter) => !parameter.advanced), ...parameters.filter((parameter) => parameter.advanced)];
}

/** The preset the contract marks as the default, if any. */
export function defaultPreset(contract: TrainingContract | undefined): ContractPreset | undefined {
  return contract?.presets.find((preset) => preset.default);
}

/** The preset with this id, if the contract has one. */
export function presetById(contract: TrainingContract | undefined, id: string | null | undefined): ContractPreset | undefined {
  return id == null ? undefined : contract?.presets.find((preset) => preset.id === id);
}

/** The relative-time line of a preset card, in words, from the contract's numbers. */
export function relativeTimeLine(preset: ContractPreset, baseline: ContractPreset | undefined): string | undefined {
  if (preset.relativeTime == null || baseline?.relativeTime == null) return undefined;
  if (preset.relativeTime === baseline.relativeTime) return 'Recommended.';
  return preset.relativeTime < baseline.relativeTime
    ? `About ${preset.relativeTime}x the time of ${baseline.label}`
    : `Up to ${preset.relativeTime}x the time of ${baseline.label}`;
}
