import { Ban, CircleCheck, Info, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { countsText } from './helpers.tsx';
import type { CheckStatus, HealthReport } from './queries.ts';

const STATUS: Record<CheckStatus, { label: string; cls: string; Icon: typeof Info }> = {
  warning: { label: 'Warning', cls: 'warn', Icon: TriangleAlert },
  note: { label: 'Note', cls: 'note', Icon: Info },
  passed: { label: 'Passed', cls: 'pass', Icon: CircleCheck },
  skipped: { label: 'Skipped', cls: 'skip', Icon: Ban },
};
const ORDER: CheckStatus[] = ['warning', 'note', 'passed', 'skipped'];

function StatusCell({ status }: { status: CheckStatus }) {
  const { label, cls, Icon } = STATUS[status];
  return (
    <span className={`hr-st ${cls}`}>
      <Icon aria-hidden="true" />
      {label}
    </span>
  );
}

function countText(check: HealthReport['checks'][number]): string {
  if (check.total > 0) return `${check.count.toLocaleString('en-US')} / ${check.total.toLocaleString('en-US')}`;
  return check.count > 0 ? check.count.toLocaleString('en-US') : '';
}

/** The unit of each check's count, so the number reads as what it counts; an id the map does not know falls back to "checked". */
const CHECK_UNITS: Record<string, string> = {
  masks: 'masks checked',
  'class-balance': 'classes',
  'split-tracks': 'tracked objects',
  'split-neighbours': 'validation frames',
  'near-duplicates-across': 'validation frames',
  'near-duplicates-within': 'frames compared',
  'box-sanity': 'boxes flagged',
  'tiny-boxes': 'boxes',
  'empty-frames': 'frames',
};

/**
 * The checks of a report, warnings first. The Health tab gives it its own summary line, a header action and a right-hand
 * cell per row ("Show images"); the report page leaves all three out.
 */
export function ChecksBox({ report, summary, headerAction, rowAction }: { report: HealthReport; summary?: string; headerAction?: ReactNode; rowAction?: (check: HealthReport['checks'][number]) => ReactNode }) {
  const checks = useMemo(() => [...report.checks].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)), [report.checks]);
  return (
    <section className="box" aria-label="Checks">
      <div className="box-head">
        <h2 className="box-title">
          <ShieldCheck aria-hidden="true" /> Checks
        </h2>
        <span className="box-count">{summary ?? (countsText(report.summary) || 'All checks passed')}</span>
        {headerAction}
      </div>
      <div className="dt-wrap">
        <table className="dt">
          <thead>
            <tr>
              <th>Status</th>
              <th>Check</th>
              <th>Finding</th>
              <th className="num" title="Flagged / checked">Count</th>
              {rowAction ? (
                <th className="num">
                  <span className="visually-hidden">Show images</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {checks.map((check) => (
              <tr key={check.id} className={check.status === 'skipped' ? 'skipped' : undefined}>
                <td className="shrink">
                  <StatusCell status={check.status} />
                </td>
                <td className="nowrap">
                  <span className="dt-strong">{check.title}</span>
                </td>
                <td className="finding">{check.reason}</td>
                <td className="num">
                  {countText(check) ? (
                    <>
                      {countText(check)} <span className="hr-unit">{CHECK_UNITS[check.id] ?? 'checked'}</span>
                    </>
                  ) : (
                    <span className="muted">-</span>
                  )}
                </td>
                {rowAction ? <td className="num">{rowAction(check)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
