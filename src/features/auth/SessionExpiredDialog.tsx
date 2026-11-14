import { useServices } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { useSessionState } from './sessionState.ts';

/**
 * Shown when the API refused our token and it could not be renewed. It never redirects
 * by itself, so nothing on screen is lost; "Sign in again" first lets the page save
 * unsaved work (see onBeforeSignIn), then goes to the sign-in page.
 */
export function SessionExpiredDialog() {
  const expired = useSessionState((state) => state.expired);
  const { session } = useServices();
  if (!expired || !session) return null;
  return (
    <Modal
      title="Your session has ended"
      dismissible={false}
      footer={<Button variant="primary" onClick={() => void session.signIn()}>Sign in again</Button>}
    >
      <p>Sign in again to carry on. Anything you had not saved is kept and restored afterwards.</p>
    </Modal>
  );
}
