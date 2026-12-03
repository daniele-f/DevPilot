import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SettingsPreferences } from '../core/settings-preferences';
import { CardTimestamp } from './card-timestamp';

afterEach(() => {
  localStorage.removeItem('devpilot-date-format');
  localStorage.removeItem('devpilot-time-format');
  TestBed.resetTestingModule();
});

function renderTimestamp(year: number) {
  const timestamp = new Date(year, 0, 15, 18, 30, 45).toISOString();
  const fixture = TestBed.createComponent(CardTimestamp);
  const preferences = TestBed.inject(SettingsPreferences);
  preferences.setDateFormat('day-first');
  preferences.setTimeFormat('12-hour');
  fixture.componentRef.setInput('timestamp', timestamp);
  fixture.detectChanges();
  const time: HTMLTimeElement = fixture.nativeElement.querySelector('time');
  return { time, timestamp };
}

describe('Card timestamp', () => {
  it('omits the current year from the label but keeps it in the full hover timestamp', () => {
    const year = new Date().getFullYear();
    const { time, timestamp } = renderTimestamp(year);

    expect(time.textContent?.trim()).toBe('15/01 · 6:30 PM');
    expect(time.title).toMatch(new RegExp(`^15/01/${year} · 6:30:45 PM GMT[+-]\\d+$`));
    expect(time.dateTime).toBe(timestamp);
  });

  it('keeps the year in the label for dates outside the current year', () => {
    const year = new Date().getFullYear() - 1;
    const { time } = renderTimestamp(year);

    expect(time.textContent?.trim()).toBe(`15/01/${year} · 6:30 PM`);
  });
});
