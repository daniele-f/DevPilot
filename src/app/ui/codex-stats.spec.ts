import { BreakpointObserver } from '@angular/cdk/layout';
import { of } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsPreferences } from '../core/settings-preferences';
import { CODEX_RUNS } from '../core/codex-runs';
import { CodexStats } from './codex-stats';

const none = { limits: false, cpu: false, memory: false };

afterEach(() => {
  TestBed.resetTestingModule();
  vi.unstubAllGlobals();
});

describe('Codex stats surfaces', () => {
  it('defaults to enabled limits only on a fresh install', () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const prefs = new SettingsPreferences();
    expect(prefs.showStats()).toBe(true);
    expect(prefs.sidebarStatsVisibility()).toEqual({ limits: true, cpu: false, memory: false });
  });

  it('ignores stale popup keys and remembers sidebar choices', () => {
    const values = new Map([['devpilot-show-codex-stats-cpu', 'true'], ['devpilot-show-codex-stats-sidebar-memory', 'true']]);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    const prefs = new SettingsPreferences();
    expect(prefs.showStats()).toBe(true);
    expect(prefs.sidebarStatsVisibility()).toEqual({ limits: true, cpu: false, memory: true });
    prefs.setSidebarStatVisible('cpu', true);
    prefs.setSidebarStatVisible('memory', false);
    prefs.setShowStats(false);
    const restored = new SettingsPreferences();
    expect(restored.showStats()).toBe(false);
    restored.setShowStats(true);
    expect(new SettingsPreferences().showStats()).toBe(true);
    expect(restored.sidebarStatsVisibility()).toEqual({ limits: true, cpu: true, memory: false });
  });

  it('renders only enabled sidebar readings without a trigger', () => {
    const fixture = TestBed.createComponent(CodexStats);
    const host: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('sample', true);
    fixture.componentRef.setInput('sidebarVisibility', none);
    fixture.detectChanges();
    expect(host.querySelector('.sidebar-panel, button, h2')).toBeNull();
    fixture.componentRef.setInput('sidebarVisibility', { limits: true, cpu: true, memory: true });
    fixture.detectChanges();
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelectorAll('.progress-track')).toHaveLength(2);
    expect(host.textContent).toContain('Weekly limit');
    expect(host.textContent).toContain('42% left');
    expect(host.querySelectorAll('.reset-meta')).toHaveLength(2);
    expect(Array.from(host.querySelectorAll('h2'), h => h.textContent)).toEqual(['Codex']);
    expect(Array.from(host.querySelectorAll('dt'), dt => dt.textContent)).toContain('CPU');
    expect(host.textContent).toContain('RAM usage');
    expect(host.textContent).not.toContain('of host capacity');
    expect(host.querySelectorAll('.reset-meta > span')).toHaveLength(4);
  });

  function desktop() {
    TestBed.configureTestingModule({ providers: [
      { provide: BreakpointObserver, useValue: { observe: () => of({ matches: true, breakpoints: {} }) } },
    ] });
  }

  it('opens only enabled readings when collapsed and closes on expansion', () => {
    desktop();
    const fixture = TestBed.createComponent(CodexStats);
    const host: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('sample', true);
    fixture.detectChanges();
    const titles = Array.from(host.querySelectorAll<HTMLElement>('.reset-meta [title]'), date => date.title);
    expect(titles).toHaveLength(2);
    fixture.componentRef.setInput('collapsed', true);
    fixture.detectChanges();
    expect(host.querySelector('button')?.textContent).toContain('5-hour limit - 74% left');
    fixture.componentRef.setInput('sidebarVisibility', { ...none, cpu: true, memory: true });
    fixture.detectChanges();
    expect(host.querySelector('button')?.textContent).toContain('Codex CPU - 2.4% of host capacity');
    fixture.componentRef.setInput('sidebarVisibility', none);
    fixture.detectChanges();
    expect(host.querySelector('button')).toBeNull();
    fixture.componentRef.setInput('sidebarVisibility', { ...none, memory: true });
    fixture.detectChanges();
    expect(host.querySelector('button')?.textContent).toContain('Codex RAM - 7.5% of physical RAM');
    host.querySelector('button')!.click();
    fixture.detectChanges();
    const popup = document.querySelector('#codex-stats-panel')!;
    expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
    expect(popup.hasAttribute('inert')).toBe(false);
    expect(popup.matches('.staged-popup')).toBe(true);
    expect(popup.querySelector(':scope > .popup-content')).not.toBeNull();
    expect(Array.from(popup.querySelectorAll('h2'), h => h.textContent)).toEqual(['Codex']);
    expect(Array.from(popup.querySelectorAll('dt'), dt => dt.textContent)).toEqual(['RAM usage']);
    expect(popup.querySelector('.reset-meta')).toBeNull();
    expect(popup.textContent).not.toContain('of host capacity');
    fixture.componentRef.setInput('sidebarVisibility', { limits: true, cpu: true, memory: true });
    fixture.detectChanges();
    for (const title of titles) expect(popup.textContent).toContain(title);
    expect(popup.textContent).toContain('of host capacity');
    expect(popup.textContent).toContain('RAM usage');
    fixture.componentRef.setInput('collapsed', false);
    fixture.detectChanges();
    expect(document.querySelector('#codex-stats-panel')).toBeNull();
    fixture.componentRef.setInput('collapsed', true);
    fixture.detectChanges();
    expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('polls only host stats for a RAM ring even when the popup opens', async () => {
    desktop();
    const statsUsage = vi.fn(async () => null);
    const statsCpu = vi.fn(async () => ({ percent: 5, memoryBytes: 123, memoryPercent: null }));
    TestBed.configureTestingModule({ providers: [{ provide: CODEX_RUNS, useValue: { statsUsage, statsCpu } }] });
    const fixture = TestBed.createComponent(CodexStats);
    fixture.componentRef.setInput('sidebarVisibility', { ...none, memory: true });
    fixture.componentRef.setInput('collapsed', true);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button');
    expect(button.textContent).toContain('RAM loading');
    // The host poll can still be awaiting its first result when Angular is stable.
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(button.textContent).toContain('RAM unavailable');
    });
    expect(statsUsage).not.toHaveBeenCalled();
    button.click();
    fixture.detectChanges();
    expect(statsUsage).not.toHaveBeenCalled();
    expect(statsCpu).toHaveBeenCalledTimes(1);
  });

  it('keeps unavailable limits clickable and polls host stats only on demand', async () => {
    desktop();
    const statsUsage = vi.fn(async (_signal: AbortSignal) => null);
    const statsCpu = vi.fn(async (_signal: AbortSignal) => null);
    TestBed.configureTestingModule({ providers: [{ provide: CODEX_RUNS, useValue: { statsUsage, statsCpu } }] });
    const fixture = TestBed.createComponent(CodexStats);
    fixture.componentRef.setInput('collapsed', true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(statsCpu).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('button').click();
    fixture.detectChanges();
    expect(statsUsage).toHaveBeenCalledTimes(1);
    expect(statsCpu).not.toHaveBeenCalled();
    fixture.componentRef.setInput('sidebarVisibility', { ...none, limits: true, cpu: true });
    fixture.detectChanges();
    expect(statsCpu).toHaveBeenCalledTimes(1);
    fixture.destroy();
    expect(statsUsage.mock.calls[0][0].aborted).toBe(true);
    expect(statsCpu.mock.calls[0][0].aborted).toBe(true);
    expect(document.querySelector('#codex-stats-panel')).toBeNull();
  });
});
