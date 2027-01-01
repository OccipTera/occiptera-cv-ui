import { useMemo } from 'react';
import { usePreferences } from '@/features/settings/preferences.ts';
import { nextPaletteColor } from '@/shared/lib/color.ts';

/**
 * The colour of a class: the person's own palette indexed by the class id, the same function the Annotate page uses
 * for its classes, so a box and its dot in "In this frame" agree.
 */
export function useClassColour(): (classId: number) => string {
  const palette = usePreferences().classPalette;
  return useMemo(() => (classId: number) => nextPaletteColor(classId, palette), [palette]);
}