// Dev-only harness for the sign-in page (#780): e2e/sign-in.mjs drives it at the mock's states and sizes.
// The query picks the theme, the provider list, the failed provider and the linked screen; onSignIn never resolves,
// so the page stays on Connecting the way it does while the browser leaves.
import { createRoot } from 'react-dom/client';
import { SignInPage, type Provider } from '../src/features/auth/SignInPage.tsx';
import '../src/shared/styles/tokens.css';
import '../src/shared/styles/global.css';

const query = new URLSearchParams(window.location.search);
const theme = query.get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;

const providers = (query.get('providers') ?? 'google,microsoft,facebook')
  .split(',')
  .filter(Boolean) as Provider[];
const failedParam = query.get('failed');
const failed = failedParam === 'email' ? 'email' : failedParam ? (failedParam.toLowerCase() as Provider) : undefined;
const linked = query.get('linked') === '1' ? { email: 'alex@example.com', provider: 'google' as Provider } : undefined;

createRoot(document.getElementById('root')!).render(
  <SignInPage
    onSignIn={() => new Promise<void>(() => {})}
    providers={providers}
    failed={failed}
    linked={linked}
    termsUrl="#terms"
    privacyUrl="#privacy"
  />,
);
