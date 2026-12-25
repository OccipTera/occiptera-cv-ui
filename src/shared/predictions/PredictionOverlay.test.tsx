import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PredictionOverlay } from './PredictionOverlay.tsx';

describe('PredictionOverlay', () => {
  it('draws a box in normalised coordinates with its label as text', () => {
    const { container } = render(<PredictionOverlay items={[{ box: [0.1, 0.2, 0.5, 0.8], colour: '#3b82f6', label: 'car 0.92' }]} />);
    const rect = container.querySelector('rect.res-box')!;
    expect(rect).toHaveAttribute('x', '0.1000');
    expect(rect).toHaveAttribute('width', '0.4000');
    expect(rect).toHaveAttribute('stroke', '#3b82f6');
    expect(container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 1 1');
    expect(container.querySelector('.res-label')).toHaveTextContent('car 0.92');
    expect(container.querySelector('.res-label')).toHaveStyle({ left: '10.00%', top: '20.00%' });
  });

  it('marks a label that would leave the picture at the top, and omits labels on request', () => {
    const { container, rerender } = render(<PredictionOverlay items={[{ box: [0.1, 0.01, 0.5, 0.8], label: 'x' }]} />);
    expect(container.querySelector('.res-label')).toHaveAttribute('data-inside');
    rerender(<PredictionOverlay items={[{ box: [0.1, 0.01, 0.5, 0.8], label: 'x' }]} labels={false} />);
    expect(container.querySelector('.res-label')).toBeNull();
  });

  it('draws an outline only from finite points', () => {
    const { container } = render(<PredictionOverlay items={[{ box: [0, 0, 1, 1], polygon: [[0, 0], [Number.NaN, 1], [1, 1]] }]} />);
    expect(container.querySelector('polygon')).toHaveAttribute('points', '0.0000,0.0000 1.0000,1.0000');
  });

  it('gives a scored box its outcome and a labelled box a dash class, so colour is not the only cue', () => {
    const { container } = render(
      <PredictionOverlay
        items={[
          { box: [0.1, 0.2, 0.3, 0.4], outcome: 'missed', kind: 'truth', label: 'car' },
          { box: [0.5, 0.2, 0.7, 0.4], outcome: 'false-alarm', kind: 'prediction', label: 'car 0.40' },
        ]}
      />,
    );
    const [truth, prediction] = [...container.querySelectorAll('rect.res-box')];
    expect(truth).toHaveClass('res-box-truth');
    expect(truth).toHaveAttribute('data-outcome', 'missed');
    expect(truth).not.toHaveAttribute('stroke');
    expect(prediction).toHaveClass('res-box-prediction');
    expect(prediction).toHaveAttribute('data-outcome', 'false-alarm');
  });

  it('never turns a label into markup', () => {
    const { container } = render(<PredictionOverlay items={[{ box: [0.1, 0.2, 0.5, 0.8], label: '<img src=x onerror=alert(1)>' }]} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.res-label')).toHaveTextContent('<img src=x onerror=alert(1)>');
  });
});
