import { targetValue, type Targets } from '@/features/compute/types.ts';
import type { Preferences } from './preferences.ts';

/**
 * Where the Track and Train pages start the choice of place, from the saved "Where to run first".
 * "Cloud GPU" starts at the cloud and "Linked Resources" at the first linked machine that can take the work now. "The last place I
 * used" (or nothing saved) gives null, so the page keeps its own rule: the place used last, else the server's default. The person
 * can still pick another place on the page, and a place that cannot run the work is handled by the picker as before.
 */
export function firstPlaceFor(runFirst: Preferences['runFirst'], targets: Targets | undefined): string | null {
  if (runFirst === 'cloud') return 'cloud';
  if (runFirst === 'machine') {
    const machine = targets?.targets.find((t) => t.type === 'machine' && t.available && t.machineId);
    return machine ? targetValue({ type: 'machine', machineId: machine.machineId! }) : null;
  }
  return null;
}
