import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import contractFixture from '@/test/fixtures/training-contract.json';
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

/** Opens the Settings page from the rail and waits for the list to show. */
async function openSettings(s: Server) {
  const view = await renderApp('/', s.mock);
  await userEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  const sections = await screen.findByRole('navigation', { name: 'Settings sections' });
  await screen.findByRole('radiogroup', { name: 'Theme' });
  return { ...view, sections };
}

describe('the settings page', () => {
  it('opens from the rail button as one page, with General, Notifications and Labels under OccipLab and no empty group heading', async () => {
    const { sections, router } = await openSettings(server());
    expect(router.state.location.pathname).toBe('/settings');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(within(sections).getByRole('link', { name: 'General' })).toHaveAttribute('aria-current', 'page');
    expect(within(sections).getAllByRole('link').map((link) => link.textContent)).toEqual(['General', 'Notifications', 'Labels']);
    expect(within(sections).getByRole('heading', { name: 'OccipLab' })).toBeInTheDocument();
    expect(within(sections).queryByRole('heading', { name: 'Account' })).toBeNull();
    // Linked Resources is not part of this page.
    expect(within(sections).queryByRole('link', { name: 'Linked Resources' })).toBeNull();
  });

  it('shows the General settings in two cards, with each hint tied to its control', async () => {
    await openSettings(server({ theme: 'dark' }));
    expect(screen.getByRole('region', { name: 'Appearance' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Jobs and training' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Keep the Output closed' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Keep the Output closed' })).toHaveAccessibleDescription('Inside a job or run it stays one line until you open it.');
    expect(screen.getByRole('combobox', { name: 'Where to run first' })).toHaveAccessibleDescription('Chosen for you when you track or train. You can change it each time.');
    expect(screen.getByRole('radiogroup', { name: 'Side panel' })).toHaveAccessibleDescription('Annotate and Review always start collapsed, so the video gets the room.');
  });

  it('opens each section at its own address, and an unknown address goes to General', async () => {
    const direct = await renderApp('/settings', server().mock);
    expect(await screen.findByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument();
    direct.unmount();
    const labels = await renderApp('/settings/labels', server().mock);
    await screen.findByRole('region', { name: 'Label colours' });
    expect(labels.router.state.location.pathname).toBe('/settings/labels');
    labels.unmount();
    const notifications = await renderApp('/settings/notifications', server().mock);
    await screen.findByRole('region', { name: 'What to tell you about' });
    expect(notifications.router.state.location.pathname).toBe('/settings/notifications');
  });

  it('keeps Linked Resources on its own address, outside this page', async () => {
    await renderApp('/settings/machines', server().mock);
    expect(await screen.findByRole('heading', { level: 1, name: 'Linked Resources' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Settings sections' })).toBeNull();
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

  it('saves the side panel choice on the server and applies it to the panel', async () => {
    const s = server();
    await openSettings(s);
    const panel = screen.getByRole('complementary', { name: 'Navigation' });
    expect(panel).not.toHaveClass('collapsed');
    await userEvent.click(screen.getByRole('radio', { name: 'Collapsed' }));
    await waitFor(() => expect(s.patches).toEqual([{ sidePanel: 'collapsed' }]));
    expect(panel).toHaveClass('collapsed');
    expect(screen.getByRole('radio', { name: 'Collapsed' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Open' }));
    await waitFor(() => expect(s.patches).toHaveLength(2));
    expect(panel).not.toHaveClass('collapsed');
  });

  it('saves where to run first, starting at the last place used', async () => {
    const s = server();
    await openSettings(s);
    const run = screen.getByRole('combobox', { name: 'Where to run first' });
    expect(run).toHaveTextContent('The last place I used');
    await userEvent.click(run);
    await userEvent.click(await screen.findByRole('option', { name: 'Linked Resources' }));
    await waitFor(() => expect(s.patches).toEqual([{ runFirst: 'machine' }]));
    expect(screen.getByRole('combobox', { name: 'Where to run first' })).toHaveTextContent('Linked Resources');
  });

  it('names the training presets from the training contract and saves the choice', async () => {
    const s = server({ trainingDefaults: { preset: 'balanced' } });
    s.mock.on('GET', '/api/v1/catalog/training-contract', () => contractFixture);
    await openSettings(s);
    const preset = screen.getByRole('combobox', { name: 'Training preset' });
    await waitFor(() => expect(preset).toHaveTextContent('Balanced'));
    await userEvent.click(preset);
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Fast', 'Balanced', 'Best']);
    await userEvent.click(screen.getByRole('option', { name: 'Best' }));
    await waitFor(() => expect(s.patches).toEqual([{ trainingDefaults: { preset: 'best' } }]));
  });

  it('disables the preset choice and says why when the training contract cannot be read', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/catalog/training-contract', () => json({ code: 'http.500' }, 500));
    await openSettings(s);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Training preset' })).toBeDisabled());
    expect(screen.getByText('The presets could not be loaded.')).toBeInTheDocument();
  });

  it('saves the output panel switch at once, with only that key, and it works from the keyboard', async () => {
    const s = server({ theme: 'light' });
    await openSettings(s);
    const output = screen.getByRole('switch', { name: 'Keep the Output closed' });
    output.focus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(s.patches).toEqual([{ terminalDockCollapsed: false }]));
  });

  it('moves between the theme choices with the arrow keys', async () => {
    const s = server({ theme: 'light' });
    await openSettings(s);
    screen.getByRole('radio', { name: 'Light' }).focus();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    await waitFor(() => expect(s.patches).toEqual([{ theme: 'dark' }]));
  });

  it('comes back to the old value and says Not saved when the server refuses', async () => {
    const s = server({ theme: 'light' }, true);
    await openSettings(s);
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(s.patches).toHaveLength(1));
    const notSaved = await screen.findByText('Not saved');
    expect(notSaved).toHaveRole('status');
    expect(document.documentElement.dataset.theme).not.toBe('dark');
    expect(screen.getByRole('radio', { name: 'Dark' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
  });

  it('says the settings could not be loaded, keeps the list, and tries again', async () => {
    const s = server({ theme: 'dark' });
    let fail = true;
    s.mock.on('GET', '/api/v1/me/preferences', () => (fail ? json({ code: 'http.500', detail: 'Down.' }, 500) : s.prefs));
    await renderApp('/settings', s.mock);
    const alert = (await screen.findByText('Your settings could not be loaded.')).closest('[role="alert"]') as HTMLElement;
    expect(alert).not.toBeNull();
    expect(screen.getByRole('navigation', { name: 'Settings sections' })).toBeInTheDocument();
    fail = false;
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('radio', { name: 'Dark' })).toBeChecked();
  });

  it('shows a placeholder while the settings load', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/me/preferences', () => new Promise(() => undefined));
    await renderApp('/settings', s.mock);
    expect(await screen.findByRole('status', { name: 'Loading your settings' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Settings sections' })).toBeInTheDocument();
  });

  it('sends what the browser kept for the panel once, even with the page and the panel both showing it', async () => {
    window.localStorage.setItem('cvf.sidePanel', 'collapsed');
    const s = server();
    await renderApp('/settings', s.mock);
    await screen.findByRole('radiogroup', { name: 'Side panel' });
    await waitFor(() => expect(window.localStorage.getItem('cvf.sidePanel')).toBeNull());
    expect(s.patches).toEqual([{ sidePanel: 'collapsed' }]);
    expect(screen.getByRole('radio', { name: 'Collapsed' })).toBeChecked();
  });

  it('puts the current entry of the list in view under 800 px', async () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockReturnValue(500);
    try {
      const { sections } = await openSettings(server());
      expect(sections.scrollLeft).toBeGreaterThan(0);
    } finally {
      scrolled.mockRestore();
    }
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
