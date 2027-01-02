import type { ReactNode } from 'react';

/** A card of settings with its heading. Each section of the Settings page is made of these. */
export function SettingsCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="settings-card" aria-label={title}>
      <div className="settings-card-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One setting: its name and what it does on the left, its control on the right. `hintId` lets the control point at the hint. */
export function SettingsRow({ title, hint, hintId, children }: { title: string; hint?: string; hintId?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <span>
        <b>{title}</b>
        {hint ? (
          <span className="settings-hint" id={hintId}>
            {hint}
          </span>
        ) : null}
      </span>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}
