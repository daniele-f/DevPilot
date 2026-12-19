import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { BrowserNotifications } from '../core/browser-notifications';
import { SettingsPage } from './settings-page';

afterEach(() => {
  TestBed.resetTestingModule();
  vi.unstubAllGlobals();
});

it('preserves child switches when stats are off or notification permission is denied', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  const preferences = signal({ enabled: false, question: true, approval: false, failure: true, review: true });
  const setEnabled = vi.fn(async () => false);
  const setKindEnabled = vi.fn();
  TestBed.configureTestingModule({ providers: [{
    provide: BrowserNotifications,
    useValue: { preferences, setEnabled, setKindEnabled, permissionWarning: () => '' },
  }] });
  const fixture = TestBed.createComponent(SettingsPage);
  fixture.componentRef.setInput('theme', 'light');
  fixture.componentRef.setInput('local', true);
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  const switches = (section: string) => Array.from(
    host.querySelectorAll<HTMLInputElement>('#settings-' + section + ' .switch-group input[role="switch"]'),
  );
  const stats = switches('appearance');
  expect(stats).toHaveLength(4);
  expect(stats.map(input => input.checked)).toEqual([true, true, false, false]);
  stats[2].click();
  fixture.detectChanges();
  stats[0].click();
  fixture.detectChanges();
  expect(stats.slice(1).every(input => input.disabled)).toBe(true);
  stats[0].click();
  fixture.detectChanges();
  expect(stats.map(input => input.checked)).toEqual([true, true, true, false]);

  const notifications = switches('notifications');
  expect(notifications).toHaveLength(5);
  expect(host.querySelector('#settings-notifications')?.textContent).not.toContain('Send test notification');
  notifications[0].click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(setEnabled).toHaveBeenCalledWith(true);
  expect(notifications.slice(1).every(input => input.disabled)).toBe(true);
  expect(notifications.map(input => input.checked)).toEqual([false, true, false, true, true]);
  preferences.update(current => ({ ...current, enabled: true }));
  fixture.detectChanges();
  notifications[2].click();
  expect(setKindEnabled).toHaveBeenCalledWith('approval', true);
});
