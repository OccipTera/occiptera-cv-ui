import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { nextPaletteColor } from '@/shared/lib/color.ts';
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

async function openSettings(s: Server) {
  const view = await renderApp('/', s.mock);
  await userEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  const dialog = await screen.findByRole('dialog', { name: 'Settings' });
  await within(dialog).findByRole('tab', { name: 'General' });
  return { ...view, dialog };
}

describe('the settings dialog', () => {
  it('opens from the gear in the side rail, with General and Training tabs', async () => {
    const { dialog } = await openSettings(server());
    expect(within(dialog).getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('tab', { name: 'Training' })).toBeInTheDocument();
  });

  it('changes nothing until Save, and Cancel leaves everything as it was', async () => {
    const s = server({ theme: 'light' });
    const { dialog } = await openSettings(s);
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).not.toBe('dark');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
    expect(s.patches).toEqual([]);
  });

  it('saves only what changed, paints the theme and closes', async () => {
    const s = server({ theme: 'light' });
    const { dialog } = await openSettings(s);
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Dark' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /output panel/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.patches).toEqual([{ theme: 'dark', terminalDockCollapsed: true }]));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull());
  });

  it('keeps the dialog open and the old values when the server refuses', async () => {
    const s = server({ theme: 'light' }, true);
    const { dialog } = await openSettings(s);
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Dark' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.patches).toHaveLength(1));
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).not.toBe('dark');
  });

  it('edits the label colours', async () => {
    const s = server({ classPalette: ['#ef4444', '#22c55e'] });
    const { dialog } = await openSettings(s);
    const swatches = within(dialog).getByRole('list', { name: 'Label colours' });
    expect(swatches.querySelectorAll('input[type="color"]')).toHaveLength(2);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a colour' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove colour 1' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.patches).toEqual([{ classPalette: ['#22c55e', '#3b82f6'] }]));
  });

  it('keeps at least one colour', async () => {
    const { dialog } = await openSettings(server({ classPalette: ['#ef4444'] }));
    expect(within(dialog).getByRole('button', { name: 'Remove colour 1' })).toBeDisabled();
  });

  it('saves training defaults, and refuses numbers the server would', async () => {
    const s = server();
    const { dialog } = await openSettings(s);
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Training' }));
    const epochs = within(dialog).getByLabelText('Epochs');
    await userEvent.clear(epochs);
    await userEvent.type(epochs, '5000');
    expect(await within(dialog).findByText('Enter a whole number from 1 to 1000.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.clear(epochs);
    await userEvent.type(epochs, '80');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.patches).toEqual([{ trainingDefaults: { epochs: 80, batchSize: 16, imageSize: 640 } }]));
  });

  it('is also reachable as a page, which goes Home when closed', async () => {
    const { router } = await renderApp('/settings', server().mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});

describe('the theme switch in the side rail', () => {
  it('flips between light and dark and saves the choice', async () => {
    const s = server({ theme: 'light' });
    await renderApp('/', s.mock);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    await userEvent.click(await screen.findByRole('button', { name: 'Toggle theme' }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(s.patches).toEqual([{ theme: 'dark' }]);
    expect(screen.getByAltText('OccipTera Foundry')).toHaveAttribute('src', '/occiptera-logo-dark.png');
  });
});

describe('the guided tour', () => {
  it('opens on the first visit, walks through the steps, and is not shown again once finished', async () => {
    window.localStorage.removeItem('onboarding_done');
    const { unmount } = await renderApp('/', server().mock);
    const tour = await screen.findByRole('dialog', { name: 'Guided tour' });
    expect(within(tour).getByText('Step 1 of 6')).toBeInTheDocument();
    await userEvent.click(within(tour).getByRole('button', { name: 'Next' }));
    expect(within(tour).getByRole('heading', { name: '1 · Annotate' })).toBeInTheDocument();
    await userEvent.click(within(tour).getByRole('button', { name: 'Back' }));
    expect(within(tour).getByText('Step 1 of 6')).toBeInTheDocument();
    await userEvent.click(within(tour).getByRole('button', { name: 'Skip' }));
    expect(screen.queryByRole('dialog', { name: 'Guided tour' })).toBeNull();
    unmount();
    await renderApp('/', server().mock);
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.queryByRole('dialog', { name: 'Guided tour' })).toBeNull();
  });

  it('can be opened again from the ? button', async () => {
    await renderApp('/', server().mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Guided tour' }));
    expect(await screen.findByRole('dialog', { name: 'Guided tour' })).toBeInTheDocument();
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
