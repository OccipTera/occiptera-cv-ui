import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInPage } from './SignInPage.tsx';

const never = () => new Promise<void>(() => {});

const originalMatchMedia = window.matchMedia;

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: originalMatchMedia });
  vi.restoreAllMocks();
});

describe('the sign-in page', () => {
  it('shows the default providers in order, and no GitHub', () => {
    const onSignIn = vi.fn(never);
    render(<SignInPage onSignIn={onSignIn} />);
    expect(onSignIn).not.toHaveBeenCalled();
    const names = screen.getAllByRole('button').map((button) => button.textContent);
    expect(names).toEqual(['Continue with Google', 'Continue with Microsoft', 'Continue with Facebook', 'Continue with email']);
    expect(screen.queryByRole('button', { name: /GitHub/ })).toBeNull();
  });

  it('shows exactly the listed providers, in that order', () => {
    render(<SignInPage onSignIn={vi.fn(never)} providers={['github']} />);
    const names = screen.getAllByRole('button').map((button) => button.textContent);
    expect(names).toEqual(['Continue with GitHub', 'Continue with email']);
  });

  it('the email flow passes the address on', async () => {
    const onSignIn = vi.fn(never);
    render(<SignInPage onSignIn={onSignIn} />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue with email' }));
    expect(screen.getByRole('heading', { name: 'Continue with email' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Work or personal email'), 'you@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onSignIn).toHaveBeenCalledWith({ via: 'email', email: 'you@example.com' });
    expect(screen.getByRole('status')).toHaveTextContent('Checking your email');
    expect(screen.getByRole('status')).toHaveTextContent('This only takes a moment.');
  });

  it('cancelling on Connecting shows the notice naming the provider', async () => {
    render(<SignInPage onSignIn={vi.fn(never)} />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(screen.getByRole('status')).toHaveTextContent('Opening Google');
    expect(screen.getByRole('status')).toHaveTextContent('Approve the sign-in on the Google page. You will come back to OccipLab Home.');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alert')).toHaveTextContent("Sign-in with Google didn't finish. Try again or choose another option.");
  });

  it('a rejected sign-in shows the notice and logs the cause', async () => {
    const cause = new Error('The sign-in page could not be reached.');
    const onSignIn = vi.fn(async () => {
      throw cause;
    });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<SignInPage onSignIn={onSignIn} />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Microsoft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Sign-in with Microsoft didn't finish. Try again or choose another option.");
    expect(spy).toHaveBeenCalledWith(cause);
  });

  it('the failed prop starts on Not finished naming it', () => {
    render(<SignInPage onSignIn={vi.fn(never)} failed="facebook" />);
    expect(screen.getByRole('alert')).toHaveTextContent("Sign-in with Facebook didn't finish. Try again or choose another option.");
    expect(screen.getByRole('heading', { name: 'Sign in to OccipLab' })).toBeInTheDocument();
  });

  it('the linked screen names the email and provider, and its button signs in with that provider', async () => {
    const onSignIn = vi.fn(never);
    render(<SignInPage onSignIn={onSignIn} linked={{ email: 'alex@example.com', provider: 'google' }} />);
    expect(screen.getByRole('heading', { name: 'You already have an account' })).toBeInTheDocument();
    expect(screen.getByText('alex@example.com')).toBeInTheDocument();
    expect(screen.getByText(/signs in with Google\. Continue with Google to open the same jobs, datasets and models\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(onSignIn).toHaveBeenCalledWith({ via: 'google' });
  });

  it('"Use a different account" returns to the Start screen', async () => {
    render(<SignInPage onSignIn={vi.fn(never)} linked={{ email: 'alex@example.com', provider: 'microsoft' }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Use a different account' }));
    expect(screen.getByRole('heading', { name: 'Sign in to OccipLab' })).toBeInTheDocument();
  });

  it('the terms line follows the addresses that are present', () => {
    const both = render(<SignInPage onSignIn={vi.fn(never)} termsUrl="https://a.test/terms" privacyUrl="https://a.test/privacy" />);
    expect(both.container.querySelector('.auth-terms')?.textContent).toBe('By continuing you agree to the Terms and Privacy Policy.');
    both.unmount();
    const termsOnly = render(<SignInPage onSignIn={vi.fn(never)} termsUrl="https://a.test/terms" />);
    expect(termsOnly.container.querySelector('.auth-terms')?.textContent).toBe('By continuing you agree to the Terms.');
    expect(termsOnly.container.querySelectorAll('a').length).toBe(1);
    termsOnly.unmount();
    const privacyOnly = render(<SignInPage onSignIn={vi.fn(never)} privacyUrl="https://a.test/privacy" />);
    expect(privacyOnly.container.querySelector('.auth-terms')?.textContent).toBe('By continuing you agree to the Privacy Policy.');
    privacyOnly.unmount();
    const none = render(<SignInPage onSignIn={vi.fn(never)} />);
    expect(none.container.querySelector('.auth-terms')).toBeNull();
    none.unmount();
  });

  it('the picture panel is absent when the width query says narrow, and present when it says wide', () => {
    stubMatchMedia(false);
    const { unmount } = render(<SignInPage onSignIn={vi.fn(never)} />);
    expect(document.querySelector('.auth-picture')).toBeNull();
    unmount();
    stubMatchMedia(true);
    render(<SignInPage onSignIn={vi.fn(never)} />);
    expect(document.querySelector('.auth-picture')).not.toBeNull();
    expect(document.querySelectorAll('g.auth-box').length).toBe(7);
  });

  it('focus moves to the heading when the screen changes, and to the field on Email', async () => {
    render(<SignInPage onSignIn={vi.fn(never)} />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Opening Google' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Sign in to OccipLab' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue with email' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Work or personal email'));
  });

  it('the browser Back button on Connecting returns to Start', async () => {
    render(<SignInPage onSignIn={vi.fn(never)} />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Microsoft' }));
    expect(screen.getByRole('status')).toBeInTheDocument();
    const event = new Event('pageshow');
    Object.defineProperty(event, 'persisted', { value: true });
    await act(async () => {
      window.dispatchEvent(event);
    });
    expect(screen.getByRole('heading', { name: 'Sign in to OccipLab' })).toBeInTheDocument();
  });
});