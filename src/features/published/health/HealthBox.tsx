import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Activity, CircleAlert, CircleCheck, ExternalLink, RotateCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { relativeTime } from '@/shared/lib/format.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { useCheckHealth, versionHealthOptions, type HealthReport } from './queries.ts';
import './health.css';

/** "2 h ago", or "just now" in the middle of a sentence. */
export const ago = (iso: string | null | undefined) => relativeTime(iso).replace(/^Just now$/, 'just now');

/** "40 seconds ago" while a check has just begun (the shared helper says "Just now" under 45 s), then the usual words. */
export function startedAgo(iso: string, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds} seconds ago`;
  return relativeTime(iso, now);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "4 warnings, 3 notes": the same words in the box and on the report. */
export function countsText(summary: HealthReport['summary']): string {
  return [summary.warnings > 0 ? plural(summary.warnings, 'warning', 'warnings') : '', summary.notes > 0 ? plural(summary.notes, 'note', 'notes') : ''].filter(Boolean).join(', ');
}

/** The reason a start was refused or failed, from the API's own sentence. */
export function CheckError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="hb-error">
      {error instanceof Error && error.message ? error.message : 'The check could not be started.'}
    </p>
  );
}

/**
 * The Health box of a ready version on the dataset page: checking (with progress), done with warnings (the headline and a way to the
 * report), done and clean, not checked yet (a button), or failed (the reason and a button). Every sentence about the data comes from the report.
 */
export function HealthBox({ datasetId, versionId, versionName }: { datasetId: string; versionId: string; versionName: string }) {
  const api = useApi();
  const health = useQuery(versionHealthOptions(api, datasetId, versionId));
  const check = useCheckHealth(datasetId, versionId);
  const data = health.data;
  const report = data?.state === 'ready' ? data.report : null;
  const reportLink = (
    <Link to="/datasets/$datasetId/$versionId/health" params={{ datasetId, versionId }} className="btn btn-primary btn-sm">
      <ExternalLink aria-hidden="true" />
      Open health report
    </Link>
  );
  const startButton = (label: string, icon: 'check' | 'again') => (
    <Button size="sm" variant="secondary" busy={check.isPending} icon={icon === 'check' ? <ShieldCheck aria-hidden="true" /> : <RotateCw aria-hidden="true" />} onClick={() => check.mutate()}>
      {label}
    </Button>
  );

  let status: string | null = null;
  let statusClass = '';
  let body;
  if (health.isPending) {
    body = (
      <div className="hb-body">
        <Skeleton shape="lines" count={2} label="Loading health" />
      </div>
    );
  } else if (!data) {
    body = (
      <div className="hb-body">
        <p className="muted">The health of this version could not be read.</p>
      </div>
    );
  } else if (data.state === 'queued' || data.state === 'running') {
    body = (
      <div className="hb-body">
        <ProgressBar percent={data.percent} label="Checking this version" />
        {data.startedAt ? <span className="muted">Started {startedAgo(data.startedAt)}</span> : null}
      </div>
    );
  } else if (data.state === 'none') {
    body = (
      <div className="hb-body">
        <p className="hb-sentence">Not checked yet. This version was published before health checks existed.</p>
        <div className="hb-foot">{startButton('Check this version', 'check')}</div>
        <CheckError error={check.error} />
      </div>
    );
  } else if (data.state === 'ready' && report) {
    const when = <span className="muted">Checked {ago(data.finishedAt ?? report.createdAt)}</span>;
    if (report.summary.warnings > 0) {
      status = countsText(report.summary);
      const warnings = report.checks.filter((c) => c.status === 'warning');
      const shown = warnings.slice(0, 5);
      const hidden = warnings.length - shown.length;
      body = (
        <div className="hb-body">
          {shown.length > 0 ? (
            <ul className="hb-warnings">
              {shown.map((c, index) => (
                <li key={`${c.id}-${index}`} className="hb-warning">
                  <TriangleAlert aria-hidden="true" />
                  <span className="hb-warning-title">{c.title}</span>
                  {c.reason ? <span className="hb-warning-reason">{c.reason}</span> : null}
                </li>
              ))}
              {hidden > 0 ? <li className="hb-advice">and {hidden} more in the report</li> : null}
            </ul>
          ) : (
            <>
              <p className="hb-headline">
                <TriangleAlert aria-hidden="true" />
                {report.headline?.title || 'This version has warnings'}
              </p>
              {report.headline?.text ? <p className="hb-sentence">{report.headline.text}</p> : null}
            </>
          )}
          <p className="hb-advice">Warnings are advice and do not block training.</p>
          <div className="hb-foot">
            {reportLink}
            {when}
          </div>
        </div>
      );
    } else {
      status = report.summary.notes > 0 ? countsText(report.summary) : 'All checks passed';
      statusClass = ' ok';
      body = (
        <div className="hb-body">
          <p className="hb-line hb-ok">
            <CircleCheck aria-hidden="true" />
            <strong>No problems found</strong>
          </p>
          <div className="hb-foot">
            {reportLink}
            {when}
          </div>
        </div>
      );
    }
  } else {
    // failed, or done with a report that could not be read
    status = 'Check failed';
    body = (
      <div className="hb-body">
        <p className="hb-line hb-fail">
          <CircleAlert aria-hidden="true" />
          <span>The check could not finish{data.error ? `: ${data.error}` : '.'}</span>
        </p>
        <div className="hb-foot">{startButton('Check again', 'again')}</div>
        <CheckError error={check.error} />
      </div>
    );
  }

  return (
    <section className="box hb-box" aria-label="Health of the version">
      <div className="box-head">
        <h2 className="box-title">
          <Activity aria-hidden="true" /> Health
        </h2>
        {status ? <span className={`hb-status${statusClass}${data?.state === 'failed' || (data?.state === 'ready' && !report) ? ' bad' : ''}`}>{status}</span> : null}
        <span className="box-count hb-version">{versionName}</span>
      </div>
      {body}
    </section>
  );
}
