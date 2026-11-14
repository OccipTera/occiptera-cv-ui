import { useToasts } from './toast.ts';

/** Notifications, stacked bottom right in the look of the first client. */
export function ToastViewport() {
  const toasts = useToasts((state) => state.toasts);
  return (
    <div className="toast-stack" role="region" aria-label="Notifications">
      {toasts.map((item) => (
        <div
          key={item.id}
          className={`toast toast-visible${item.tone === 'info' ? '' : ` toast-${item.tone}`}`}
          role={item.tone === 'error' ? 'alert' : 'status'}
        >
          {item.message}
        </div>
      ))}
    </div>
  );
}
