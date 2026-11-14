import styles from './ProgressBar.module.css';

interface Props {
  /** 0-100. */
  percent: number;
  label?: string;
  done?: boolean;
}

export function ProgressBar({ percent, label, done = false }: Props) {
  const value = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <div
      className={`${styles.bar} ${done ? styles.done : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      aria-label={label}
    >
      <div className={styles.track}>
        <div className={styles.fill} style={{ width: `${value}%` }} />
      </div>
      {label ? <span className={styles.label}>{label}</span> : null}
    </div>
  );
}
