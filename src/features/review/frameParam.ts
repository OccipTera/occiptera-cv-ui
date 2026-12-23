/** The frame a review address names (`?frame=`): a whole number, 0 or more, as a number or as digits. Anything else is no frame. */
export function frameParam(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  if (typeof value === 'string' && /^\d{1,9}$/.test(value)) return Number(value);
  return undefined;
}
