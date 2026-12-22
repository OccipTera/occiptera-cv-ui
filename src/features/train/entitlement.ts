/**
 * Whether the account may use a model of this tier. Until accounts and billing exist (#212) nobody is
 * entitled to a licensed model, so the gate is one hook; #212 replaces it with the real entitlement check.
 */
export function useTierAllowed(): (tier: string | undefined) => boolean {
  return (tier) => tier !== 'licensed';
}