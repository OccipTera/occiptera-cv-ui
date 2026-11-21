import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

/** The button to the next step, shown in the job bar. Each step page says what it is and whether it can be used yet. */
export interface NextAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Why it is disabled, shown as a tooltip. */
  reason?: string;
}

const Ctx = createContext<{ action: NextAction | null; set: (action: NextAction | null) => void } | null>(null);

/** Holds the next action registered by the page in view; the job bar reads it. */
export function NextActionProvider({ children }: { children: ReactNode }) {
  const [action, set] = useState<NextAction | null>(null);
  const value = useMemo(() => ({ action, set }), [action]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCurrentNextAction(): NextAction | null {
  return useContext(Ctx)?.action ?? null;
}

/** A step page registers its next-step button with the job bar. Outside a job bar this does nothing. */
export function useNextAction(action: NextAction | null): void {
  const ctx = useContext(Ctx);
  const set = ctx?.set;
  // The click handler changes every render; the bar always calls the latest one.
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });
  const label = action?.label;
  const disabled = action?.disabled;
  const reason = action?.reason;
  useEffect(() => {
    if (!set || label === undefined) return undefined;
    set({ label, disabled, reason, onClick: () => latest.current?.onClick() } as NextAction);
    return () => set(null);
  }, [set, label, disabled, reason]);
}
