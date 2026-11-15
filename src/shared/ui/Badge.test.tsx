import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from './Badge.tsx';

describe('Badge', () => {
  it('renders its text with the neutral class by default', () => {
    render(<Badge>Draft</Badge>);
    expect(screen.getByText('Draft')).toHaveClass('job-badge', 'job-badge--draft');
  });

  it.each([
    ['success', 'job-badge--completed'],
    ['info', 'job-badge--progress'],
    ['danger', 'job-badge--failed'],
    ['warn', 'job-badge--cancelled'],
  ] as const)('maps the %s tone to %s', (tone, className) => {
    render(<Badge tone={tone}>Status</Badge>);
    expect(screen.getByText('Status')).toHaveClass('job-badge', className);
  });
});
