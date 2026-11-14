import type { EpochPoint } from './runs.ts';
import styles from './EpochChart.module.css';

interface SeriesProps {
  title: string;
  hint: string;
  values: Array<{ epoch: number; value: number }>;
  color: string;
}

const W = 260;
const H = 90;
const PAD = 6;

function Series({ title, hint, values, color }: SeriesProps) {
  const last = values[values.length - 1];
  const description = last
    ? `${title}: ${last.value.toFixed(3)} after epoch ${last.epoch} (${hint})`
    : `${title}: no data yet`;
  if (!last) {
    return (
      <figure className={styles.series}>
        <figcaption>{title}</figcaption>
        <div className={styles.empty} role="img" aria-label={description}>
          Waiting for the first epoch…
        </div>
      </figure>
    );
  }
  const lo = Math.min(...values.map((v) => v.value));
  const hi = Math.max(...values.map((v) => v.value));
  const span = hi - lo || 1;
  const x = (i: number) => PAD + (values.length === 1 ? (W - 2 * PAD) / 2 : (i * (W - 2 * PAD)) / (values.length - 1));
  const y = (v: number) => H - PAD - ((v - lo) / span) * (H - 2 * PAD);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v.value).toFixed(1)}`).join(' ');
  return (
    <figure className={styles.series}>
      <figcaption>
        {title} <span className={styles.latest}>{last.value.toFixed(3)}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={description} className={styles.svg}>
        <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        {values.map((v, i) => (
          <circle key={v.epoch} cx={x(i)} cy={y(v.value)} r="2.5" fill={color} />
        ))}
      </svg>
      <span className={styles.hint}>{hint}</span>
    </figure>
  );
}

/** Two small charts of how training is going: the box loss (down is good) and mAP50-95 (up is good). */
export function EpochChart({ epochs }: { epochs: EpochPoint[] }) {
  const loss = epochs.flatMap((e) => (e.boxLoss == null ? [] : [{ epoch: e.epoch, value: e.boxLoss }]));
  const map = epochs.flatMap((e) => (e.map5095 == null ? [] : [{ epoch: e.epoch, value: e.map5095 }]));
  return (
    <div className={styles.charts}>
      <Series title="Box loss" hint="lower is better" values={loss} color="var(--danger)" />
      <Series title="mAP50-95" hint="higher is better" values={map} color="var(--success)" />
    </div>
  );
}
