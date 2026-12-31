import type { ContractTier, TrainingContract } from './contract.ts';

/**
 * The effective tier of a model: the stricter of its own tier and its family's tier (#242). A model-level
 * `free` never overrides a family `licensed`, and a model-level `licensed` in a free family makes it licensed.
 * An absent tier reads as no tier, so a model with neither tier of its own is free.
 */
export function effectiveTier(modelTier: ContractTier, familyTier: ContractTier): ContractTier {
  return modelTier === 'licensed' || familyTier === 'licensed' ? 'licensed' : 'free';
}

/**
 * Whether the account may use a model of this tier. Until accounts and billing exist (#212) nobody is
 * entitled to a licensed model, so the gate is one hook; #212 replaces it with the real entitlement check.
 */
export function useTierAllowed(): (tier: string | undefined) => boolean {
  return (tier) => tier !== 'licensed';
}

/**
 * Whether a run's tier is one the account holds (#242), the rule the Compare runs page applies to its
 * candidates: the model the run's settings name, looked up in the catalogue (else the settings' own family),
 * the effective tier — the stricter of the model's and the family's — and the account's rule. A run whose
 * family the contract does not name is not held, as the API counts an unknown tier as licensed.
 */
export function tierHeld(
  settings: Record<string, unknown> | null | undefined,
  models: readonly { id: string; family?: string; tier?: ContractTier }[],
  contract: TrainingContract | undefined,
  tierAllowed: (tier: string | undefined) => boolean,
): boolean {
  const modelId = settings?.modelId == null ? null : String(settings.modelId);
  const model = modelId == null ? undefined : models.find((candidate) => candidate.id === modelId);
  const familyId = model?.family ?? (settings?.family == null ? null : String(settings.family));
  const family = familyId == null ? undefined : contract?.families.find((candidate) => candidate.id === familyId);
  return family != null && tierAllowed(effectiveTier(model?.tier, family.tier));
}
