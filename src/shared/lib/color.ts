/** A small curated palette so new labels get distinct, readable colours. */
const PALETTE = [
  '#ef4444', '#f59e0b', '#22c55e', '#06b6d4', '#3b82f6',
  '#8b5cf6', '#ec4899', '#84cc16', '#14b8a6', '#f97316',
];

export const DEFAULT_PALETTE: readonly string[] = PALETTE;

/** The colour for the next label; `palette` is the person's own list when they saved one. */
export function nextPaletteColor(usedCount: number, palette: readonly string[] = PALETTE): string {
  const colors = palette.length > 0 ? palette : PALETTE;
  return colors[usedCount % colors.length]!;
}

/** Black or white text, whichever reads better on `hex`. */
export function contrastText(hex: string): string {
  const value = Number.parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const luminance = (0.299 * ((value >> 16) & 255) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255)) / 255;
  return luminance > 0.6 ? '#08060d' : '#ffffff';
}
