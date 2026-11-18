interface Props {
  /** 0-100. */
  percent: number;
  label?: string;
  /** A secondary line under the label, e.g. an ETA ("2 min left"). */
  detail?: string;
  done?: boolean;
}

export function ProgressBar({ percent, label, detail, done = false }: Props) {
  const value = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <div
      className={`job-progress${done ? ' job-progress--done' : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      aria-label={label}
    >
      <div className="job-progress-track">
        <div className="job-progress-fill" style={{ width: `${value}%` }} />
      </div>
      {label ? <span className="job-progress-label">{label}</span> : null}
      {detail ? <span className="job-progress-label">{detail}</span> : null}
    </div>
  );
}
