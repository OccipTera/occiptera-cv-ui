import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { useState } from 'react';
import contractFixture from '@/test/fixtures/training-contract.json';
import { parametersForFamily, type TrainingContract } from '../contract.ts';
import { SettingsPanel } from './SettingsPanel.tsx';

const contract = contractFixture as unknown as TrainingContract;
const family = 'ultralytics.detect';
const parameters = parametersForFamily(contract, family);

/** The unlocked panel the way the Train page will use it: the parent holds the values and answers changes. */
function Unlocked({ onValueChange, initial = { epochs: '50' } }: { onValueChange: (id: string, value: string) => void; initial?: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>(initial);
  return (
    <SettingsPanel
      parameters={parameters}
      values={values}
      onValueChange={(id, value) => {
        setValues((prev) => ({ ...prev, [id]: value }));
        onValueChange(id, value);
      }}
    />
  );
}

beforeEach(() => window.localStorage.clear());

/** The locked panel's one read-only line: its key and its value, as a person reads them. */
const line = (key: string) => {
  const row = screen.getByText(key, { selector: '.setpanel-key' }).closest('.setpanel-line');
  return row?.querySelector('.setpanel-value')?.textContent ?? null;
};

describe('the settings panel, locked', () => {
  it('shows the values the run used as read-only lines and "Not recorded" for the ones it did not record', () => {
    render(<SettingsPanel locked parameters={parameters} values={{ epochs: '50', augmentation: 'standard', learningRate: 'auto' }} where={[{ key: 'GPU', value: 'RTX 3090' }]} />);
    expect(line('Epochs')).toBe('50');
    expect(line('Batch size')).toBe('Not recorded');
    expect(line('Image size')).toBe('Not recorded');
    expect(line('Learning rate')).toBe('Automatic');
    expect(line('Augmentation')).toBe('Standard');
    expect(line('GPU')).toBe('RTX 3090');
    // Locked means read-only: no control a person could change.
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('shows the preset and the base model lines, and "Not recorded" when the run named neither', () => {
    const { unmount } = render(<SettingsPanel locked parameters={parameters} presets={contract.presets} preset="balanced" model="yolo26n" />);
    expect(screen.getByText('Balanced')).toBeInTheDocument();
    expect(screen.getByText('yolo26n')).toBeInTheDocument();
    unmount();
    render(<SettingsPanel locked parameters={parameters} />);
    expect(screen.getAllByText('Not recorded').length).toBeGreaterThanOrEqual(2);
  });

  it('keeps Advanced closed at first and opens it on a click', async () => {
    render(<SettingsPanel locked parameters={parameters} values={{ epochs: '50' }} />);
    const advanced = document.querySelector('.setpanel-advanced') as HTMLDetailsElement;
    expect(advanced.open).toBe(false);
    await userEvent.click(within(advanced).getByText('Advanced'));
    expect(advanced.open).toBe(true);
    expect(line('Learning rate')).toBe('Not recorded');
  });
});

describe('the settings panel, unlocked', () => {
  it('offers editable controls and reports a change with the parameter id', async () => {
    const onValueChange = vi.fn();
    render(<Unlocked onValueChange={onValueChange} />);
    const epochs = screen.getByRole('spinbutton', { name: 'Epochs' });
    await userEvent.clear(epochs);
    await userEvent.type(epochs, '10');
    expect(onValueChange).toHaveBeenCalledWith('epochs', '10');
    expect(screen.getByRole('spinbutton', { name: 'Epochs' })).toHaveValue(10);
  });

  it('offers the preset cards and the base model list as controls', async () => {
    const onPresetChange = vi.fn();
    const onModelChange = vi.fn();
    render(
      <SettingsPanel
        parameters={parameters}
        values={{}}
        onValueChange={() => undefined}
        presets={contract.presets}
        preset="balanced"
        onPresetChange={onPresetChange}
        onModelChange={onModelChange}
        modelOptions={[{ value: 'yolo26n', label: 'yolo26n' }]}
      />,
    );
    await userEvent.click(screen.getByRole('radio', { name: /Fast/ }));
    expect(onPresetChange).toHaveBeenCalledWith('fast');
    await userEvent.click(screen.getByRole('combobox', { name: 'Base model' }));
    await userEvent.click(await screen.findByRole('option', { name: 'yolo26n' }));
    expect(onModelChange).toHaveBeenCalledWith('yolo26n');
  });

  it('keeps Advanced closed at first, as the locked panel does', () => {
    render(<SettingsPanel parameters={parameters} values={{}} onValueChange={() => undefined} />);
    expect((document.querySelector('.setpanel-advanced') as HTMLDetailsElement).open).toBe(false);
  });

  it('shows the parent\'s own base model control, licence note, where control and custom note', () => {
    render(
      <SettingsPanel
        parameters={parameters}
        values={{}}
        onValueChange={() => undefined}
        onModelChange={() => undefined}
        customNote={<span className="dbg-custom">Custom, from Fast</span>}
        modelControl={<span className="dbg-control">the list</span>}
        modelNote={<span className="dbg-note">the licence</span>}
        whereControl={<span className="dbg-where">the picker</span>}
      />,
    );
    expect(screen.getByText('Custom, from Fast')).toBeInTheDocument();
    expect(screen.getByText('the list')).toBeInTheDocument();
    expect(screen.getByText('the licence')).toBeInTheDocument();
    expect(screen.getByText('the picker')).toBeInTheDocument();
    // The parent's control replaces the plain select: there is no Base model combobox to open.
    expect(screen.queryByRole('combobox', { name: 'Base model' })).toBeNull();
  });

  it('shows skeletons instead of the controls while the contract or the models load', () => {
    render(<SettingsPanel parameters={parameters} values={{}} onValueChange={() => undefined} loading />);
    expect(screen.getByRole('status', { name: 'Loading the settings' })).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('the narrow strip', () => {
  it('hides the panel to the strip, remembers the choice in this browser and shows it again', async () => {
    const first = render(<SettingsPanel locked parameters={parameters} />);
    await userEvent.click(screen.getByRole('button', { name: 'Hide settings used' }));
    expect(screen.queryByRole('heading', { name: 'Settings used' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Show settings used' })).toHaveAttribute('aria-expanded', 'false');
    first.unmount();
    // A later mount in the same browser starts hidden: the choice is remembered.
    render(<SettingsPanel locked parameters={parameters} />);
    expect(screen.queryByRole('heading', { name: 'Settings used' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show settings used' }));
    expect(screen.getByRole('heading', { name: 'Settings used' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide settings used' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('starts shown when the browser holds no choice', () => {
    render(<SettingsPanel locked parameters={parameters} />);
    expect(screen.getByRole('heading', { name: 'Settings used' })).toBeInTheDocument();
  });
});
