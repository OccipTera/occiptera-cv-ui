import { useToasts } from '@/shared/ui/toast.ts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PALETTE } from '@/shared/lib/color.ts';
import { json, mockApi, type MockApi } from '@/test/mockApi.ts';
import { renderApp } from '@/test/renderApp.tsx';
import { NOTIFICATION_KINDS, NOTIFICATION_ROWS, rowState, withChange } from './notificationChoices.ts';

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

const wantedEverywhere = Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, { bell: true, browser: true }]));

describe('the notification choices', () => {
  it('treats a kind with nothing saved as wanted, and a row whose kinds disagree as mixed', () => {
    const tracking = NOTIFICATION_ROWS[0]!;
    expect(rowState(undefined, tracking, 'bell')).toBe('on');
    expect(rowState({ tracking: { bell: false, browser: true } }, tracking, 'bell')).toBe('mixed');
    expect(rowState({ tracking: { bell: false, browser: true }, quality: { bell: false, browser: true } }, tracking, 'bell')).toBe('off');
  });

  it('sends every kind with both choices, changing only the kinds of the row and column', () => {
    const next = withChange(undefined, NOTIFICATION_ROWS[2]!, 'browser', false);
    expect(Object.keys(next).sort()).toEqual([...NOTIFICATION_KINDS].sort());
    expect(next.evaluation).toEqual({ bell: true, browser: false });
    expect(next.prediction).toEqual({ bell: true, browser: false });
    expect(next.training).toEqual({ bell: true, browser: true });
  });

  it('knows only the kinds the API keeps a choice for', () => {
    expect([...NOTIFICATION_KINDS].sort()).toEqual(['evaluation', 'export', 'prediction', 'publish', 'quality', 'tracking', 'training', 'upload']);
  });
});

describe('Notifications in Settings', () => {
  const original = (globalThis as { Notification?: unknown }).Notification;
  afterEach(() => {
    (globalThis as { Notification?: unknown }).Notification = original;
    window.localStorage.clear();
  });

  it('is in the list, and shows each kind of work with In OccipLab and Browser only', async () => {
    await renderApp('/settings/notifications', server().mock);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Event', 'In OccipLab', 'Browser']);
    expect(within(table).getAllByRole('rowheader').map((header) => header.textContent)).toEqual([
      'TrackingFinished or failed, and frames to review',
      'TrainingFinished or failed',
      'Evaluate and tryResults ready or failed',
      'Uploads and exportsReady or failed',
    ]);
    expect(screen.getByRole('link', { name: 'Notifications' })).toHaveAttribute('aria-current', 'page');
    // Everything is wanted until the person says otherwise.
    for (const box of within(table).getAllByRole('checkbox')) expect(box).toBeChecked();
    expect(screen.getByText('A failure always comes through, whatever is off here.')).toBeInTheDocument();
  });

  it('names each box by its row and column', async () => {
    await renderApp('/settings/notifications', server().mock);
    expect(await screen.findByRole('checkbox', { name: 'Tracking, in OccipLab' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Uploads and exports, browser' })).toBeInTheDocument();
  });

  it('saves a box at once with every kind, and the row shows the saved choice', async () => {
    const s = server();
    await renderApp('/settings/notifications', s.mock);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Evaluate and try, browser' }));
    await waitFor(() => expect(s.patches).toHaveLength(1));
    expect(s.patches[0]).toEqual({ notifications: { ...wantedEverywhere, evaluation: { bell: true, browser: false }, prediction: { bell: true, browser: false } } });
    expect(screen.getByRole('checkbox', { name: 'Evaluate and try, browser' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Evaluate and try, in OccipLab' })).toBeChecked();
    expect(await screen.findByText('Saved')).toHaveRole('status');
  });

  it('shows saved choices and keeps the ones already made when another box changes', async () => {
    const s = server({ notifications: { ...wantedEverywhere, training: { bell: false, browser: true } } });
    await renderApp('/settings/notifications', s.mock);
    expect(await screen.findByRole('checkbox', { name: 'Training, in OccipLab' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tracking, in OccipLab' }));
    await waitFor(() => expect(s.patches).toHaveLength(1));
    const sent = s.patches[0]!.notifications as Record<string, { bell: boolean; browser: boolean }>;
    expect(sent.training).toEqual({ bell: false, browser: true });
    expect(sent.tracking!.bell).toBe(false);
    expect(sent.quality!.bell).toBe(false);
  });

  it('shows a dash when the kinds of a row disagree, and one click turns them all on', async () => {
    const s = server({ notifications: { ...wantedEverywhere, upload: { bell: false, browser: true } } });
    await renderApp('/settings/notifications', s.mock);
    const box = (await screen.findByRole('checkbox', { name: 'Uploads and exports, in OccipLab' })) as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    await userEvent.click(box);
    await waitFor(() => expect(s.patches).toHaveLength(1));
    const sent = s.patches[0]!.notifications as Record<string, { bell: boolean }>;
    expect([sent.upload!.bell, sent.export!.bell, sent.publish!.bell]).toEqual([true, true, true]);
  });

  it('works from the keyboard', async () => {
    const s = server();
    await renderApp('/settings/notifications', s.mock);
    const box = await screen.findByRole('checkbox', { name: 'Training, browser' });
    box.focus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(s.patches).toHaveLength(1));
    expect((s.patches[0]!.notifications as Record<string, { browser: boolean }>).training!.browser).toBe(false);
  });

  it('puts the old value back and says Not saved when the server refuses', async () => {
    const s = server({}, true);
    await renderApp('/settings/notifications', s.mock);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Training, in OccipLab' }));
    expect(await screen.findByText('Not saved')).toHaveRole('status');
    expect(screen.getByRole('checkbox', { name: 'Training, in OccipLab' })).toBeChecked();
  });

  it('says the settings could not be loaded, and tries again', async () => {
    const s = server();
    let fail = true;
    s.mock.on('GET', '/api/v1/me/preferences', () => (fail ? json({ code: 'http.500', detail: 'Down.' }, 500) : s.prefs));
    await renderApp('/settings/notifications', s.mock);
    const alert = (await screen.findByText('Your settings could not be loaded.')).closest('[role="alert"]') as HTMLElement;
    fail = false;
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('checkbox', { name: 'Training, browser' })).toBeChecked();
  });

  it('shows a placeholder while the choices load', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/me/preferences', () => new Promise(() => undefined));
    await renderApp('/settings/notifications', s.mock);
    expect(await screen.findByRole('status', { name: 'Loading your settings' })).toBeInTheDocument();
  });

  it('turns the browser switch on once the browser allows it, and off again', async () => {
    (globalThis as { Notification?: unknown }).Notification = { permission: 'default', requestPermission: vi.fn().mockResolvedValue('granted') };
    window.localStorage.clear();
    await renderApp('/settings/notifications', server().mock);
    const notify = await screen.findByRole('switch', { name: 'Browser notifications' });
    expect(notify).not.toBeChecked();
    expect(notify).toHaveAccessibleDescription(/permission stays in this browser/);
    await userEvent.click(notify);
    await waitFor(() => expect(window.localStorage.getItem('cvf.notifyWhenHidden')).toBe('1'));
    expect(screen.getByRole('switch', { name: 'Browser notifications' })).toBeChecked();
    await userEvent.click(screen.getByRole('switch', { name: 'Browser notifications' }));
    await waitFor(() => expect(window.localStorage.getItem('cvf.notifyWhenHidden')).toBeNull());
    expect(screen.getByRole('switch', { name: 'Browser notifications' })).not.toBeChecked();
  });

  it('turns the switch back off with a message when the browser refuses the permission', async () => {
    const browser = { permission: 'default', requestPermission: vi.fn().mockImplementation(async () => (browser.permission = 'denied')) };
    (globalThis as { Notification?: unknown }).Notification = browser;
    window.localStorage.clear();
    await renderApp('/settings/notifications', server().mock);
    await userEvent.click(await screen.findByRole('switch', { name: 'Browser notifications' }));
    expect(await screen.findByText(/Notifications are blocked for this site in your browser/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Browser notifications' })).not.toBeChecked();
    expect(window.localStorage.getItem('cvf.notifyWhenHidden')).toBeNull();
  });

  it('does not say blocked when the permission prompt was only closed', async () => {
    useToasts.setState({ toasts: [] });
    (globalThis as { Notification?: unknown }).Notification = { permission: 'default', requestPermission: vi.fn().mockResolvedValue('default') };
    window.localStorage.clear();
    await renderApp('/settings/notifications', server().mock);
    await userEvent.click(await screen.findByRole('switch', { name: 'Browser notifications' }));
    expect(await screen.findByText(/stay off until you allow them/)).toBeInTheDocument();
    expect(screen.queryByText(/Notifications are blocked for this site in your browser/)).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Browser notifications' })).not.toBeChecked();
  });

  it('says the permission is blocked when the browser already refused it, and disables the switch when there is no support', async () => {
    (globalThis as { Notification?: unknown }).Notification = { permission: 'denied', requestPermission: vi.fn() };
    const blocked = await renderApp('/settings/notifications', server().mock);
    expect(await screen.findByRole('switch', { name: 'Browser notifications' })).toHaveAccessibleDescription(/Blocked for this site/);
    blocked.unmount();
    delete (globalThis as { Notification?: unknown }).Notification;
    await renderApp('/settings/notifications', server().mock);
    const none = await screen.findByRole('switch', { name: 'Browser notifications' });
    expect(none).toBeDisabled();
    expect(none).toHaveAccessibleDescription('This browser cannot show notifications.');
  });
});

describe('Labels in Settings', () => {
  it('shows the saved colours in order, each with its number, its value and a named remove button, and the same colours on a frame', async () => {
    await renderApp('/settings/labels', server({ classPalette: ['#ef4444', '#22c55e'] }).mock);
    const list = await screen.findByRole('list', { name: 'Label colours' });
    expect(within(list).getAllByLabelText(/^Colour/).map((input) => (input as HTMLInputElement).value)).toEqual(['#ef4444', '#22c55e']);
    expect(within(list).getByText('#22c55e')).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Remove colour 2' })).toBeInTheDocument();
    expect(screen.getByText('New labels take these colours in order. Labels you already made keep theirs.')).toBeInTheDocument();
    const frame = screen.getByRole('region', { name: 'On a frame' });
    expect(within(frame).getByText('car').style.background).toBe('#ef4444');
    expect(within(frame).getByText('truck').style.background).toBe('#22c55e');
    expect(within(frame).getByText('van').style.background).toBe('#ef4444');
  });

  it('starts from the standard colours when none are saved', async () => {
    await renderApp('/settings/labels', server().mock);
    const list = await screen.findByRole('list', { name: 'Label colours' });
    expect(within(list).getAllByLabelText(/^Colour/)).toHaveLength(DEFAULT_PALETTE.length);
  });

  it('adds the next standard colour and removes one, saving each change at once', async () => {
    const s = server({ classPalette: ['#ef4444', '#22c55e'] });
    await renderApp('/settings/labels', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a colour' }));
    await waitFor(() => expect(s.patches).toEqual([{ classPalette: ['#ef4444', '#22c55e', '#22c55e'] }]));
    await userEvent.click(screen.getByRole('button', { name: 'Remove colour 1' }));
    await waitFor(() => expect(s.patches).toHaveLength(2));
    expect(s.patches[1]).toEqual({ classPalette: ['#22c55e', '#22c55e'] });
  });

  it('saves an edited colour once, when the picker settles, in lower case', async () => {
    const s = server({ classPalette: ['#ef4444', '#22c55e'] });
    await renderApp('/settings/labels', s.mock);
    const input = (await screen.findByLabelText('Colour 2')) as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, '#ABCDEF');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(s.patches).toEqual([]);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => expect(s.patches).toEqual([{ classPalette: ['#ef4444', '#abcdef'] }]));
  });

  it('keeps at least one colour and at most 32', async () => {
    const one = await renderApp('/settings/labels', server({ classPalette: ['#ef4444'] }).mock);
    expect(await screen.findByRole('button', { name: 'Remove colour 1' })).toBeDisabled();
    one.unmount();
    const full = Array.from({ length: 32 }, (_, i) => `#${(i + 16).toString(16).padStart(2, '0')}0000`);
    await renderApp('/settings/labels', server({ classPalette: full }).mock);
    expect(await screen.findByRole('button', { name: 'Add a colour' })).toBeDisabled();
    expect(screen.getByText(/the most colours a list can hold \(32\)/)).toBeInTheDocument();
  });

  it('resets to the standard colours only after the question, and Cancel changes nothing', async () => {
    const s = server({ classPalette: ['#ef4444'] });
    await renderApp('/settings/labels', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Reset' }));
    let confirm = await screen.findByRole('dialog', { name: 'Reset label colours' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(s.patches).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    confirm = await screen.findByRole('dialog', { name: 'Reset label colours' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Reset colours' }));
    await waitFor(() => expect(s.patches).toEqual([{ classPalette: [...DEFAULT_PALETTE] }]));
  });

  it('puts the colours back and says Not saved when the server refuses', async () => {
    const s = server({ classPalette: ['#ef4444', '#22c55e'] }, true);
    await renderApp('/settings/labels', s.mock);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove colour 1' }));
    expect(await screen.findByText('Not saved')).toHaveRole('status');
    expect(within(screen.getByRole('list', { name: 'Label colours' })).getAllByLabelText(/^Colour/)).toHaveLength(2);
  });

  it('says the settings could not be loaded', async () => {
    const s = server();
    s.mock.on('GET', '/api/v1/me/preferences', () => json({ code: 'http.500', detail: 'Down.' }, 500));
    await renderApp('/settings/labels', s.mock);
    expect(await screen.findByText('Your settings could not be loaded.')).toBeInTheDocument();
  });
});
