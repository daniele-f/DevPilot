import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BrowserNotifications, type BrowserNotificationEntry } from './browser-notifications';

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('Notification', undefined);
});
afterEach(() => vi.unstubAllGlobals());

it('uses native delivery, filters events and opens only the linked story once', async () => {
  const notify = vi.fn<NonNullable<Window['__devpilotNotify']>>().mockResolvedValue(true);
  vi.stubGlobal('__devpilotNotify', notify);
  const service = new BrowserNotifications();
  const open = vi.fn();
  service.onCardOpen(open);
  expect(await service.setEnabled(true)).toBe(true);
  service.setKindEnabled('failure', false);
  const item: BrowserNotificationEntry = {
    itemId: 'story', projectId: 'project', version: 'v1', kind: 'review', title: 'Review', body: 'Ready',
  };
  service.observe([]);
  service.observe([item, { ...item, kind: 'failure' }]);
  service.observe([item]);
  expect(notify.mock.calls.map(([args]) => args.kind)).toEqual(['check', 'review']);
  const detail = notify.mock.calls[1][0].token;
  for (const token of ['unknown', detail, detail])
    window.dispatchEvent(new CustomEvent('devpilot-toast', { detail: token }));
  expect(open).toHaveBeenCalledExactlyOnceWith('story', 'project');
});

it('keeps the master switch off when Windows blocks notifications', async () => {
  vi.stubGlobal('__devpilotNotify', vi.fn(async () => false));
  const service = new BrowserNotifications();
  expect(await service.setEnabled(true)).toBe(false);
  expect(service.permissionWarning()).toContain('Windows notifications are blocked');
  expect(service.preferences().enabled).toBe(false);
});

it('reports the failing Windows operation and HRESULT', async () => {
  vi.stubGlobal('__devpilotNotify', vi.fn().mockRejectedValue('settings:0x80070005'));
  const service = new BrowserNotifications();
  expect(await service.setEnabled(true)).toBe(false);
  expect(service.permissionWarning()).toContain('read Windows notification permissions (0x80070005)');
});

it('uses browser permission when there is no native bridge', async () => {
  vi.stubGlobal('isSecureContext', true);
  const requestPermission = vi.fn(async () => 'granted');
  vi.stubGlobal('Notification', { permission: 'default', requestPermission });
  const service = new BrowserNotifications();
  expect(await service.setEnabled(true)).toBe(true);
  expect(requestPermission).toHaveBeenCalledOnce();
});
