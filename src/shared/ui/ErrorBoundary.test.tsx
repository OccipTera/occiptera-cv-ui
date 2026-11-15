import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary.tsx';

function Boom({ fail }: { fail: boolean }) {
  if (fail) throw new Error('exploded');
  return <p>fine</p>;
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders a normal child without the fallback', () => {
    render(
      <ErrorBoundary>
        <p>hello</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('hello')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the default fallback when a child throws', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom fail />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('exploded')).toBeInTheDocument();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('recovers when the child stops throwing after a reset', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary>
        <Boom fail />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    // Resetting while the child still throws re-enters the error state.
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      <ErrorBoundary>
        <Boom fail={false} />
      </ErrorBoundary>,
    );
    // The boundary keeps its error state until the user resets again.
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('fine')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders a custom fallback and recovers through its reset', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fallback = (error: Error, onReset: () => void) => (
      <div role="alert">
        <span>{error.message}</span>
        <button type="button" onClick={onReset}>
          Recover
        </button>
      </div>
    );
    const { rerender } = render(
      <ErrorBoundary fallback={fallback}>
        <Boom fail />
      </ErrorBoundary>,
    );
    expect(screen.getByText('exploded')).toBeInTheDocument();
    // Resetting while the child still throws re-enters the error state.
    await userEvent.click(screen.getByRole('button', { name: 'Recover' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      <ErrorBoundary fallback={fallback}>
        <Boom fail={false} />
      </ErrorBoundary>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Recover' }));
    expect(screen.getByText('fine')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
