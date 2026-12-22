import type { ContractTier } from './contract.ts';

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
