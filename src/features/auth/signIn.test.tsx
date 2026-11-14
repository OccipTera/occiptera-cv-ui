import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignInPage } from './SignInPage.tsx';

describe('the sign-in landing page', () => {
  it('shows the brand and the ways in, and signs in only when asked', async () => {
    const onSignIn = vi.fn(async () => {});
    render(<SignInPage onSignIn={onSignIn} />);
    expect(screen.getByRole('heading', { name: 'OccipTera Foundry' })).toBeInTheDocument();
    expect(screen.getByText(/reviewable video datasets/)).toBeInTheDocument();
    expect(onSignIn).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it.each(['Create account', 'Google', 'Facebook'])('%s uses the same sign-in, and waits while the browser leaves', async (name) => {
    const onSignIn = vi.fn(async () => {});
    render(<SignInPage onSignIn={onSignIn} />);
    await userEvent.click(screen.getByRole('button', { name }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  });

  it('says what went wrong and lets the person try again', async () => {
    const onSignIn = vi.fn(async () => {
      throw new Error('The sign-in page could not be reached.');
    });
    render(<SignInPage onSignIn={onSignIn} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be reached');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });
});
