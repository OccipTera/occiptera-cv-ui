import { useState } from 'react';
import { Button } from '@/shared/ui/Button.tsx';

/** The theme to paint before the app (and its preferences) have loaded: this browser's last choice, else the device's. */
export function startingTheme(): 'light' | 'dark' {
  try {
    const remembered = window.localStorage.getItem('cvf.theme');
    if (remembered === 'light' || remembered === 'dark') return remembered;
  } catch {
    // storage blocked: follow the device
  }
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * The page a visitor sees before signing in: the brand, what the product does, and the ways in.
 * Google and Facebook go through the same Entra sign-in (the provider is chosen on its page).
 */
export function SignInPage({ onSignIn }: { onSignIn: () => Promise<void> }) {
  const theme = startingTheme();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await onSignIn();
    } catch (cause) {
      setBusy(false);
      setError(cause instanceof Error ? cause.message : 'Sign-in could not start.');
    }
  }

  return (
    <div className="auth-view">
      <div className="auth-card">
        <img className="auth-logo" src={theme === 'dark' ? '/occiptera-logo-dark.png' : '/occiptera-logo-light.png'} alt="OccipTera Foundry" />
        <h1 className="auth-title">OccipTera Foundry</h1>
        <p className="auth-subtitle">Turn sparse object prompts into dense, reviewable video datasets.</p>
        {error ? (
          <div className="auth-error" role="alert">
            {error}
          </div>
        ) : null}
        <div className="auth-actions">
          <Button variant="primary" className="auth-btn" busy={busy} onClick={() => void go()}>
            Sign in
          </Button>
          <Button variant="ghost" className="auth-btn" disabled={busy} onClick={() => void go()}>
            Create account
          </Button>
        </div>
        <div className="auth-social">
          <span className="auth-social-label">or continue with</span>
          <div className="auth-social-buttons">
            <Button variant="outline" className="auth-social-btn" disabled={busy} onClick={() => void go()}>
              Google
            </Button>
            <Button variant="outline" className="auth-social-btn" disabled={busy} onClick={() => void go()}>
              Facebook
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
