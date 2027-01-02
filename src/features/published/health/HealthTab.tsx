import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChartBar, CircleAlert, Loader, RotateCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { CreateJobDialog } from '@/features/jobs/CreateJobDialog.tsx';
import { Chart } from '@/shared/charts/Chart.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { Readiness, type ReadinessItem } from '../readiness/Readiness.tsx';
import { ChecksBox } from './ChecksBox.tsx';
import { chartSpecs } from './charts.ts';
import { ago, CheckError, countsText } from './helpers.tsx';
import { useCheckHealth, versionHealthOptions, type HealthReport } from './queries.ts';
import './health.css';

/**
 * The finding the Images tab's filter understands for each check that flags frames: the finding filter takes the
 * finding's own reason, so a check maps to the reason its flagged frames carry. A check the map does not know, or
 * whose reason no flagged frame carries, has no "Show images" link.
 */
const CHECK_FINDINGS: Record<string, string> = {
  'split-neighbours': 'Near copy',
  'near-duplicates-across': 'Near copy',
  'near-duplicates-within': 'Near copy',
  'tiny-boxes': 'Tiny box',
  'empty-frames': 'No boxes',
  masks: 'Empty mask',
};

/** "4 warnings, 2 notes, 3 passed. Checked 6 d ago. Warnings never block training.", the mock's line above the checks. */
function summaryLine(report: HealthReport, finishedAt: string | null | undefined): string {
  const passed = report.checks.filter((c) => c.status === 'passed').length;
  const counts = countsText(report.summary) ? [countsText(report.summary), passed > 0 ? `${passed} passed` : ''].filter(Boolean).join(', ') : 'All checks passed';
  const never = report.summary.warnings > 0 ? ' Warnings never block training.' : '';
  return `${counts}. Checked ${ago(finishedAt ?? report.createdAt)}.${never}`;
}

interface Props {
  datasetId: string;
  versionId: string;
  /** The job the version came from, when it still exists; the readiness cards link to its Review only with it. */
  jobId: string | null;
  readiness: ReadinessItem[] | null | undefined;
}

/**
 * The Health tab of the dataset page: the report's headline, the readiness warnings as cards, the checks with a
 * "Show images" link per check that flags frames, and the four distribution charts. The states (loading, error,
 * none, checking, failed, ready) are the version health query's.
 */
export function HealthTab({ datasetId, versionId, jobId, readiness }: Props) {
  const api = useApi();
  const health = useQuery(versionHealthOptions(api, datasetId, versionId));
  const check = useCheckHealth(datasetId, versionId);
  const [newJob, setNewJob] = useState(false);
  const data = health.data;
  const report = data?.state === 'ready' ? data.report : null;

  let body;
  if (health.isPending) {
    body = (
      <section className="box" aria-label="Health of the version">
        <div className="box-head">
          <h2 className="box-title">
            <ShieldCheck aria-hidden="true" /> Checks
          </h2>
        </div>
        <div className="box-body">
          <Skeleton shape="lines" count={6} label="Loading health" />
        </div>
      </section>
    );
  } else if (!data) {
    body = (
      <section className="box hb-box" aria-label="Health of the version">
        <div className="hb-body">
          <p role="alert" className="hb-error">
            The health of this version could not be read.
          </p>
          <div className="hb-foot">
            <Button size="sm" onClick={() => void health.refetch()}>
              Try again
            </Button>
          </div>
        </div>
      </section>
    );
  } else if (data.state === 'queued' || data.state === 'running') {
    body = (
      <section className="box hb-box" aria-label="Checking">
        <div className="hb-body">
          <p className="hb-line">
            <Loader className="hb-spin" aria-hidden="true" />
            Checking this version...
          </p>
          <ProgressBar percent={data.percent} label="Checking this version" />
          <span className="muted">The report appears here when the check ends.</span>
        </div>
      </section>
    );
  } else if (data.state === 'none') {
    body = (
      <section className="box hb-box" aria-label="Not checked">
        <div className="hb-body">
          <p className="hb-sentence">This version has not been checked yet.</p>
          <div className="hb-foot">
            <Button size="sm" variant="primary" busy={check.isPending} icon={<ShieldCheck aria-hidden="true" />} onClick={() => check.mutate()}>
              Check this version
            </Button>
          </div>
          <CheckError error={check.error} />
        </div>
      </section>
    );
  } else if (!report) {
    body = (
      <section className="box hb-box" aria-label="Check failed">
        <div className="hb-body">
          <p className="hb-line hb-fail">
            <CircleAlert aria-hidden="true" />
            <span>The check could not finish{data.error ? `: ${data.error}` : '.'}</span>
          </p>
          <div className="hb-foot">
            <Button size="sm" busy={check.isPending} icon={<RotateCw aria-hidden="true" />} onClick={() => check.mutate()}>
              Check again
            </Button>
          </div>
          <CheckError error={check.error} />
        </div>
      </section>
    );
  } else {
    const flaggedReasons = new Set(report.flagged.flatMap((f) => f.reasons));
    body = (
      <>
        <ChecksBox
          report={report}
          summary={summaryLine(report, data.finishedAt)}
          headerAction={
            <Button size="sm" busy={check.isPending} icon={<RotateCw aria-hidden="true" />} onClick={() => check.mutate()}>
              Check again
            </Button>
          }
          rowAction={(c) => {
            const finding = CHECK_FINDINGS[c.id];
            if (!finding || !flaggedReasons.has(finding)) return null;
            return (
              <Link to="/datasets/$datasetId" params={{ datasetId }} search={{ version: versionId, tab: 'images', finding }} className="ht-show">
                Show images
              </Link>
            );
          }}
        />
        <div className="ht-dist">
          <div className="ht-dist-head">
            <h2 className="ht-dist-title">Distribution</h2>
            <ul className="chart-legend chart-legend--plain" aria-label="Distribution series">
              <li className="chart-legend-item">
                <svg viewBox="0 0 10 10" aria-hidden="true">
                  <rect width="10" height="10" rx="2" fill="var(--accent)" />
                </svg>
                Train
              </li>
              <li className="chart-legend-item">
                <svg viewBox="0 0 10 10" aria-hidden="true">
                  <rect width="10" height="10" rx="2" fill="var(--brand-orange)" />
                </svg>
                Validation
              </li>
            </ul>
          </div>
          <div className="ht-charts">
            {chartSpecs(report).map((spec) => (
              <section key={spec.title} className="box" aria-label={spec.title}>
                <div className="box-head">
                  <h2 className="box-title">
                    <ChartBar aria-hidden="true" /> {spec.title}
                  </h2>
                </div>
                <div className="hr-chart">
                  <Chart spec={spec} />
                </div>
              </section>
            ))}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {report?.headline ? (
        <section className="hr-callout" aria-label="Headline">
          <h2 className="hr-callout-title">
            <TriangleAlert aria-hidden="true" />
            {report.headline.title}
          </h2>
          <p>{report.headline.text}</p>
          {report.headline.nextStep ? (
            <div className="hr-next-row">
              <p className="hr-next">
                <span>Next step:</span> {report.headline.nextStep}
              </p>
              <Button size="sm" onClick={() => setNewJob(true)}>
                Upload a different video
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
      {/* The readiness warnings belong to the version, not to the check, so they stand above any health state. */}
      <Readiness variant="cards" items={readiness} jobId={jobId} />
      {body}
      {newJob ? <CreateJobDialog onClose={() => setNewJob(false)} /> : null}
    </>
  );
}
