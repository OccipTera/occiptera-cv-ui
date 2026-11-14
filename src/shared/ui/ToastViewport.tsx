import { useToasts } from './toast.ts';
import styles from './ToastViewport.module.css';

export function ToastViewport() {
  const toasts = useToasts((state) => state.toasts);
  const dismiss = useToasts((state) => state.dismiss);
  return (
    <div className={styles.viewport} role="region" aria-label="Notifications">
      {toasts.map((item) => (
        <div key={item.id} className={`${styles.toast} ${styles[item.tone]}`} role={item.tone === 'error' ? 'alert' : 'status'}>
          <span>{item.message}</span>
          <button type="button" className={styles.close} aria-label="Dismiss" onClick={() => dismiss(item.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
