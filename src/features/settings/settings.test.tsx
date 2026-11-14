import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { resolveTheme } from './ThemeApplier.tsx';
import { nextPaletteColor } from '@/shared/lib/color.ts';

interface Server {
  mock: MockApi;
  prefs: Record<string, unknown>;
  patches: Array<Record<string, unknown>>;
}

function server(prefs: Record<string, unknown> = {}, refuse = false): Server {
  const mock = mockApi();
  const s: Server = { mock, prefs, patches: [] };
  mock.on('GET', '/api/v1/jobs', () => ({ items: [], total: 0, nextCursor: null }));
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

describe('settings', () => {
  it('saves the theme on the server and paints it at once', async () => {
    const s = server({ theme: 'light' });
    await renderApp('/settings', s.mock);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    await userEvent.click(await screen.findByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(s.patches).toEqual([{ theme: 'dark' }]);
  });

  it('puts the old choice back when the server refuses the change', async () => {
    const s = server({ theme: 'light' }, true);
    await renderApp('/settings', s.mock);
    await userEvent.click(await screen.findByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked());
  });

  it('saves the collapsed output panel choice', async () => {
    const s = server();
    await renderApp('/settings', s.mock);
    await userEvent.click(await screen.findByRole('checkbox', { name: /output panel/ }));
    await waitFor(() => expect(s.patches).toEqual([{ terminalDockCollapsed: true }]));
  });

  it('edits the label colours and saves them together', async () => {
    const s = server({ classPalette: ['#ef4444', '#22c55e'] });
    await renderApp('/settings', s.mock);
    const swatches = await screen.findByRole('list', { name: 'Label colours' });
    expect(swatches.querySelectorAll('input[type="color"]')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Add a colour' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove colour 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save colours' }));
    await waitFor(() => expect(s.patches).toEqual([{ classPalette: ['#22c55e', '#3b82f6'] }]));
  });

  it('keeps at least one colour', async () => {
    await renderApp('/settings', server({ classPalette: ['#ef4444'] }).mock);
    expect(await screen.findByRole('button', { name: 'Remove colour 1' })).toBeDisabled();
  });

  it('saves training defaults, and refuses numbers the server would', async () => {
    const s = server();
    await renderApp('/settings', s.mock);
    await userEvent.click(await screen.findByRole('tab', { name: 'Training' }));
    const epochs = screen.getByLabelText(/^Epochs/);
    await userEvent.clear(epochs);
    await userEvent.type(epochs, '5000');
    expect(await screen.findByText('Enter a whole number from 1 to 1000.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save defaults' })).toBeDisabled();
    await userEvent.clear(epochs);
    await userEvent.type(epochs, '80');
    await userEvent.click(screen.getByRole('button', { name: 'Save defaults' }));
    await waitFor(() => expect(s.patches).toEqual([{ trainingDefaults: { epochs: 80, batchSize: 16, imageSize: 640 } }]));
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
