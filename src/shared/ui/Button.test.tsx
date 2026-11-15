import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';

describe('Button', () => {
  it('renders its label', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('fires onClick when clicked', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not fire onClick when disabled', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is disabled while busy and reports aria-busy', () => {
    render(<Button busy>Working</Button>);
    const button = screen.getByRole('button', { name: 'Working' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('does not fire onClick while busy', async () => {
    const onClick = vi.fn();
    render(
      <Button busy onClick={onClick}>
        Working
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Working' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('emits the default variant and no size class', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass('btn', 'btn-secondary');
    expect(screen.getByRole('button', { name: 'Save' })).not.toHaveClass('btn-sm');
    expect(screen.getByRole('button', { name: 'Save' })).not.toHaveClass('btn-xs');
  });

  it.each(['primary', 'danger', 'ghost', 'outline', 'success'] as const)('emits the %s variant class', (variant) => {
    render(<Button variant={variant}>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass(`btn-${variant}`);
  });

  it.each(['sm', 'xs'] as const)('emits the %s size class', (size) => {
    render(<Button size={size}>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass(`btn-${size}`);
  });

  it('keeps a caller-supplied className alongside the emitted ones', () => {
    render(
      <Button className="my-extra">Save</Button>,
    );
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass('btn', 'btn-secondary', 'my-extra');
  });

  it('spreads extra attributes onto the button', () => {
    render(<Button data-testid="save-btn">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('data-testid', 'save-btn');
  });
});
