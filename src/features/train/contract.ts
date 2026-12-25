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

/** One per-epoch number the contract declares: its id, label, sentence, and how it is judged. */
const metricSchema = z.object({
  id: z.string(),
  label: z.string(),
  help: z.string(),
  unit: z.string().optional().catch(''),
  better: z.enum(['higher', 'lower']).optional().catch(undefined),
  families: z.array(z.string()).catch([]),
  split: z.enum(['train', 'val']).optional().catch(undefined),
  quantity: z.string().optional().catch(undefined),
  bands: z.record(z.string(), z.number()).optional().catch(undefined),
});

/** One named set of metrics behind a switch in a chart card. */
const viewSchema = z.object({
  id: z.string(),
  label: z.string(),
  metrics: z.array(z.string()).catch([]),
  /** The families the view belongs to; absent means every family. */
  families: z.array(z.string()).optional().catch(undefined),
});

/** One chart the contract declares: its title, sentence, y domain, and the metrics (or views) it draws. */
const chartSchema = z.object({
  id: z.string(),
  title: z.string(),
  help: z.string(),
  y: z.union([z.literal('auto'), z.tuple([z.number(), z.number()])]).catch('auto'),
  overfitting: z.boolean().optional().catch(false),
  metrics: z.array(z.string()).catch([]),
  views: z.array(viewSchema).catch([]),
  /** The families the chart belongs to; absent means every family. */
  families: z.array(z.string()).optional().catch(undefined),
});

/** One per-family sentence of a document: the families it speaks to and the sentence it gives them. */
const documentHelpSchema = z.object({ families: z.array(z.string()).catch([]), help: z.string().catch('') });

/** One result document type the contract declares: its id, title and sentence. */
const documentSchema = z.object({
  id: z.string(),
  title: z.string(),
  help: z.string(),
  /** The sentence per family, when the document's sentence differs between families; absent means every family reads `help`. */
  helpFor: z.array(documentHelpSchema).optional().catch(undefined),
});

/** One task the contract declares: the base-model picker groups the models by it. */
const taskSchema = z.object({
  id: z.string(),
  label: z.string(),
  help: z.string().optional().catch(''),
});

/** One score tile: a metric id, or an id with the label the tile shows. */
const tileSchema = z.union([z.string(), z.object({ metric: z.string(), label: z.string().optional() })]);

/**
 * One licence record: the SPDX code of the training code and of the weights, whether hosted commercial use is
 * allowed, the obligations it carries, the terms' source and the date they were checked, and the family's warning.
 * An old string (the placeholder type before #242) or any other bad value reads as null: "not recorded". A record
 * whose `code` is empty or not a string counts as not recorded too: the whole record reads as null.
 */
export const licenceSchema = z
  .object({
    code: z.string().catch(''),
    weights: z.string().catch(''),
    commercialHostedUse: z.string().catch(''),
    obligations: z.array(z.string()).catch([]),
    texts: z.array(z.string()).catch([]),
    source: z.string().catch(''),
    checkedOn: z.string().catch(''),
    warning: z.string().optional().catch(undefined),
  })
  .transform((licence) => (licence.code === '' ? null : licence))
  .nullable()
  .optional()
  .catch(null);
export type ContractLicence = z.infer<typeof licenceSchema>;

/** The licence code without its trailing "-only" or "-or-later": "AGPL-3.0-only" reads as "AGPL-3.0". */
export const shortCode = (code: string): string => code.replace(/-(?:only|or-later)$/, '');

/**
 * The tier a family or a model belongs to. A tier that is present but not `free` or `licensed` reads as
 * `licensed` (fail-closed); an absent tier stays absent, and the page treats it as free (#242).
 */
export const tierSchema = z.enum(['free', 'licensed']).optional().catch('licensed');
export type ContractTier = z.infer<typeof tierSchema>;

/** One entry of a closed vocabulary the contract declares (an obligation id, or a hosted-use id), with its plain text. */
const vocabularyEntrySchema = z.object({ id: z.string(), label: z.string() });

/** One model family: its id, label, sentence, and the task, layout, runner, weights, licence, tier, best metric and tiles it owns. */
const familySchema = z.object({
  id: z.string(),
  label: z.string(),
  help: z.string().optional().catch(''),
  task: z.string().nullable().optional().catch(null),
  layout: z.string().nullable().optional().catch(null),
  runner: z.string().nullable().optional().catch(null),
  weights: z.string().nullable().optional().catch(null),
  licence: licenceSchema,
  tier: tierSchema,
  /** The metric this family's best score is; the contract's global `best` when absent. */
  best: z.string().optional().catch(undefined),
  /** The score tiles this family shows; the contract's global `tiles` when absent. */
  tiles: z.array(tileSchema).optional().catch(undefined),
  /** Present when a model of this family can be scored on a dataset version (#264): the metrics its evaluation reports. */
  evaluation: z.object({ metrics: z.array(z.string()).catch([]) }).optional().catch(undefined),
});

/** The texts of the Evaluate page (#264), as the contract's top-level `evaluation` block gives them. */
const evaluationTextSchema = z.object({
  title: z.string().catch('Evaluate a model'),
  help: z.string().catch(''),
  splits: z.array(z.object({ id: z.string(), label: z.string().catch(''), help: z.string().catch('') })).catch([]),
  overlapNotes: z.object({ sameVersion: z.string().catch(''), sameVideo: z.string().catch('') }).catch({ sameVersion: '', sameVideo: '' }),
  confusion: z.string().catch(''),
  worstFramesHelp: z.string().catch(''),
  classNotice: z.string().catch(''),
});
export type ContractEvaluationText = z.infer<typeof evaluationTextSchema>;

const contractSchema = z.object({
  version: z.number().optional().catch(0),
  tasks: z.array(taskSchema).catch([]),
  families: z.array(familySchema).catch([]),
  /** The closed vocabulary of obligation ids the licence records refer to, with their plain text. */
  obligations: z.array(vocabularyEntrySchema).catch([]),
  /** The closed vocabulary of hosted-use ids the licence records refer to, with their plain text. */
  hostedUse: z.array(vocabularyEntrySchema).catch([]),
  parameters: z.array(parameterSchema).catch([]),
  presets: z.array(presetSchema).catch([]),
  metrics: z.array(metricSchema).catch([]),
  charts: z.array(chartSchema).catch([]),
  tiles: z.array(tileSchema).catch([]),
  best: z.string().optional().catch(undefined),
  documents: z.array(documentSchema).catch([]),
  /** The texts of the Evaluate page; absent from an older API. */
  evaluation: evaluationTextSchema.optional().catch(undefined),
});

export type TrainingContract = z.infer<typeof contractSchema>;
export type ContractParameter = z.infer<typeof parameterSchema>;
export type ContractPreset = z.infer<typeof presetSchema>;
export type ContractMetric = z.infer<typeof metricSchema>;
export type ContractChart = z.infer<typeof chartSchema>;
export type ContractView = z.infer<typeof viewSchema>;
export type ContractDocument = z.infer<typeof documentSchema>;
export type ContractTask = z.infer<typeof taskSchema>;
export type ContractFamily = z.infer<typeof familySchema>;
export type ContractTile = z.infer<typeof tileSchema>;

/** One tile entry as the metric it reads and the label it shows: a plain string is its own metric id. */
export function tileMetric(tile: ContractTile): { metric: string; label?: string } {
  return typeof tile === 'string' ? { metric: tile } : { metric: tile.metric, label: tile.label };
}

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
      return parsed.success ? parsed.data : { version: 0, tasks: [], families: [], parameters: [], presets: [], metrics: [], charts: [], tiles: [], obligations: [], hostedUse: [], documents: [] };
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
