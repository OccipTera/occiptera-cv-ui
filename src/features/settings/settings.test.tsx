import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { DEFAULT_PALETTE, nextPaletteColor } from '@/shared/lib/color.ts';
import { resolveTheme } from './ThemeApplier.tsx';

interface Server {
  mock: MockApi;
  prefs: Record<string, unknown>;
  patches: Array<Record<string, unknown>>;
}

function server(prefs: Record<string, unknown> = {}, refuse = false): Server {
  const mock = mockApi();
  const s: Server = { mock, prefs, patches: [] };
  mock.on('GET', '/api/v1/me/preferences', () => s.prefs);
  mock.on('PATCH', '/api/v1/me/preferences', async (request) => {
    const body = (await request.json()) as Record<string, unknown>;
    s.patches.push(body);
    if (refuse) return json({ code: 'validation.failed', detail: 'No.' }, 422);
    s.prefs = { ...s.prefs, ...body };
    return s.prefs;
  });
  return s;
}

/** Opens the Settings page from the rail and waits for the panel to load. */
async function openSettings(s: Server) {
  const view = await renderApp('/', s.mock);
  await userEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  const sections = await screen.findByRole('navigation', { name: 'Settings sections' });
  return { ...view, sections };
}

describe('the settings page', () => {
  it('opens from the rail button as a page, with General, Labels and Training sections', async () => {
    const { sections, router } = await openSettings(server());
    expect(router.state.location.pathname).toBe('/settings');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(within(sections).getByRole('button', { name: 'General' })).toHaveAttribute('aria-current', 'page');
    expect(within(sections).getByRole('button', { name: 'Labels' })).toBeInTheDocument();
    expect(within(sections).getByRole('button', { name: 'Training' })).toBeInTheDocument();
  });

  it('saves the theme at once, paints it, and says it saved', async () => {
    const s = server({ theme: 'light' });
    await openSettings(s);
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(s.patches).toEqual([{ theme: 'dark' }]));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    const saved = await screen.findByText('Saved');
    expect(saved).toHaveRole('status');
  });

  it('saves the output panel switch at once, with only that key', async () => {
    const s = server({ theme: 'light' });
    await openSettings(s);
    await userEvent.click(screen.getByRole('switch', { name: 'Keep the output panel closed' }));
    await waitFor(() => expect(s.patches).toEqual([{ terminalDockCollapsed: false }]));
  });

  it('saves the notification switch once the browser allows it, and off again', async () => {
    const original = (globalThis as { Notification?: unknown }).Notification;
    (globalThis as { Notification?: unknown }).Notification = { permission: 'default', requestPermission: vi.fn().mockResolvedValue('granted') };
    window.localStorage.clear();
    try {
      await openSettings(server());
      const notify = screen.getByRole('switch', { name: 'Tell me when a run ends' });
      expect(notify).not.toBeDisabled();
      await userEvent.click(notify);
      await waitFor(() => expect(window.localStorage.getItem('cvf.notifyWhenHidden')).toBe('1'));
      expect(screen.getByRole('switch', { name: 'Tell me when a run ends' })).toBeChecked();
      await userEvent.click(screen.getByRole('switch', { name: 'Tell me when a run ends' }));
      await waitFor(() => expect(window.localStorage.getItem('cvf.notifyWhenHidden')).toBeNull());
      expect(screen.getByRole('switch', { name: 'Tell me when a run ends' })).not.toBeChecked();
    } finally {
      (globalThis as { Notification?: unknown }).Notification = original;
    }
  });

  it('adds, removes and edits label colours, saving each change at once', async () => {
    const s = server({ classPalette: ['#ef4444', '#22c55e'] });
    await openSettings(s);
    await userEvent.click(screen.getByRole('button', { name: 'Labels' }));
    const swatches = screen.getByRole('list', { name: 'Label colours' });
    expect(within(swatches).getAllByLabelText(/^Colour/)).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Add a colour' }));
    await waitFor(() => expect(s.patches).toEqual([{ classPalette: ['#ef4444', '#22c55e', '#3b82f6'] }]));
    await userEvent.click(screen.getByRole('button', { name: 'Remove colour 1' }));
    await waitFor(() => expect(s.patches).toEqual([{ classPalette: ['#ef4444', '#22c55e', '#3b82f6'] }, { classPalette: ['#22c55e', '#3b82f6'] }]));
  });

  it('keeps at least one colour', async () => {
    await openSettings(server({ classPalette: ['#ef4444'] }));
    await userEvent.click(screen.getByRole('button', { name: 'Labels' }));
    expect(screen.getByRole('button', { name: 'Remove colour 1' })).toBeDisabled();
  });

  it('resets the label colours to the standard ones after the confirm', async () => {
    const s = server({ classPalette: ['#ef4444'] });
    await openSettings(s);
    await userEvent.click(screen.getByRole('button', { name: 'Labels' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset to the standard colours' }));
    const confirm = await screen.findByRole('dialog', { name: 'Reset label colours' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Reset colours' }));
    await waitFor(() => expect(s.patches).toEqual([{ classPalette: [...DEFAULT_PALETTE] }]));
  });

  it('saves training defaults a moment after the last keystroke', async () => {
    const s = server();
    await openSettings(s);
    await userEvent.click(screen.getByRole('button', { name: 'Training' }));
    const epochs = screen.getByLabelText('Epochs');
    await userEvent.clear(epochs);
    await userEvent.type(epochs, '80');
    // Not on the keystroke: the save waits out its half-second.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(s.patches).toEqual([]);
    await waitFor(() => expect(s.patches).toEqual([{ trainingDefaults: { epochs: 80, batchSize: 16, imageSize: 640 } }]));
  });

  it('shows an alert for a number out of bounds and sends nothing for it', async () => {
    const s = server();
    await openSettings(s);
    await userEvent.click(screen.getByRole('button', { name: 'Training' }));
    const epochs = screen.getByLabelText('Epochs');
    await userEvent.clear(epochs);
    await userEvent.type(epochs, '5000');
    const alert = await screen.findByText('Enter a whole number from 1 to 1000.');
    expect(alert).toHaveRole('alert');
    expect(s.patches).toEqual([]);
  });

  it('comes back to the old value and says Not saved when the server refuses', async () => {
    const s = server({ theme: 'light' }, true);
    await openSettings(s);
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(s.patches).toHaveLength(1));
    const notSaved = await screen.findByText('Not saved');
    expect(notSaved).toHaveRole('status');
    expect(document.documentElement.dataset.theme).not.toBe('dark');
    expect(screen.getByRole('radio', { name: 'Dark' })).not.toHaveAttribute('aria-checked', 'true');
  });
});

describe('the theme choice in the account menu', () => {
  it('paints the chosen theme and saves the choice', async () => {
    const s = server({ theme: 'light' });
    await renderApp('/', s.mock);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    await userEvent.click(await screen.findByRole('button', { name: 'Account: Test User' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Dark' }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(s.patches).toEqual([{ theme: 'dark' }]);
  });
});

describe('the guided tour', () => {
  it('does not open by itself on a first visit', async () => {
    window.localStorage.clear();
    await renderApp('/', server().mock);
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('dialog', { name: 'Guided tour' })).toBeNull();
  });

  it('opens from the Help button at step 1, goes forward and back, and starts again after Skip', async () => {
    await renderApp('/', server().mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Help' }));
    let tour = await screen.findByRole('dialog', { name: 'Guided tour' });
    expect(within(tour).getByText('Step 1 of 6')).toBeInTheDocument();
    await userEvent.click(within(tour).getByRole('button', { name: 'Next' }));
    expect(within(tour).getByRole('heading', { name: '1 · Annotate' })).toBeInTheDocument();
    await userEvent.click(within(tour).getByRole('button', { name: 'Back' }));
    expect(within(tour).getByText('Step 1 of 6')).toBeInTheDocument();
    await userEvent.click(within(tour).getByRole('button', { name: 'Next' }));
    await userEvent.click(within(tour).getByRole('button', { name: 'Skip' }));
    expect(screen.queryByRole('dialog', { name: 'Guided tour' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Help' }));
    tour = await screen.findByRole('dialog', { name: 'Guided tour' });
    expect(within(tour).getByText('Step 1 of 6')).toBeInTheDocument();
  });

  it('closes with Get started on the last step', async () => {
    await renderApp('/', server().mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Help' }));
    const tour = await screen.findByRole('dialog', { name: 'Guided tour' });
    for (let i = 0; i < 5; i += 1) await userEvent.click(within(tour).getByRole('button', { name: 'Next' }));
    expect(within(tour).getByText('Step 6 of 6')).toBeInTheDocument();
    await userEvent.click(within(tour).getByRole('button', { name: 'Get started' }));
    expect(screen.queryByRole('dialog', { name: 'Guided tour' })).toBeNull();
  });
});

describe('theme and palette rules', () => {
  it('"system" follows the device', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme(undefined, false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('new labels take the saved colours in order and wrap around', () => {
    const palette = ['#111111', '#222222'];
    expect([0, 1, 2].map((i) => nextPaletteColor(i, palette))).toEqual(['#111111', '#222222', '#111111']);
    expect(nextPaletteColor(0, [])).toMatch(/^#/);
  });
});
