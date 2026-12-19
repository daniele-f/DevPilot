import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { formatDate } from '@angular/common';
import { dateFormatOptions, SettingsPreferences } from '../core/settings-preferences';
import { CardTimestamp } from './card-timestamp';

afterEach(() => {
  localStorage.removeItem('devpilot-date-format');
  localStorage.removeItem('devpilot-time-format');
  localStorage.removeItem('devpilot-show-current-year');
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
  it('groups date formats by order while keeping the abbreviated month-first default', () => {
    localStorage.removeItem('devpilot-date-format');
    expect(new SettingsPreferences().dateFormat()).toBe('month-name');
    expect(dateFormatOptions.map(option => option.key)).toEqual([
      'day-month-name', 'day-first', 'day-first-dash', 'day-first-dot',
      'month-name', 'month-first', 'month-first-dash', 'month-first-dot', 'year-first',
    ]);
  });

  it.each([
    ['full-month-name', 'month-name'],
    ['day-full-month-name', 'day-month-name'],
  ])('preserves the date order for retired format %s', (saved, expected) => {
    localStorage.setItem('devpilot-date-format', saved);
    expect(new SettingsPreferences().dateFormat()).toBe(expected);
    expect(dateFormatOptions.map(option => option.key)).not.toContain(saved);
  });

  it.each(dateFormatOptions)('restores $key for short dates, full dates and timestamps', option => {
    const preferences = TestBed.inject(SettingsPreferences);
    preferences.setDateFormat(option.key);
    preferences.setTimeFormat('24-hour');
    const restored = new SettingsPreferences();
    const year = new Date().getFullYear();
    const value = new Date(year, 10, 29, 18, 30).getTime();
    const formats = restored.timestampFormats(value);
    const short = option.label.replace(/^2026-/, '').replace(/[, ./-]+2026$/, '');
    expect(restored.dateFormat()).toBe(option.key);
    expect(formatDate(value, formats.shortDate, 'en-US')).toBe(short);
    expect(formatDate(value, formats.dateTime, 'en-US')).toBe(short + ' · 18:30');
    restored.setShowCurrentYear(true);
    const reloaded = new SettingsPreferences();
    expect(reloaded.showCurrentYear()).toBe(true);
    const full = option.label.replace('2026', String(year));
    expect(formatDate(value, reloaded.timestampFormats(value).shortDate, 'en-US')).toBe(full);
    expect(formatDate(value, reloaded.timestampFormats(value).dateTime, 'en-US')).toBe(full + ' · 18:30');
    reloaded.setShowCurrentYear(false);
    const next = new Date(year + 1, 10, 29).getTime();
    expect(formatDate(next, reloaded.timestampFormats(next).shortDate, 'en-US')).toBe(option.label.replace('2026', String(year + 1)));
  });

  it('omits the current year from both label and hover timestamp by default', () => {
    const year = new Date().getFullYear();
    const { time, timestamp } = renderTimestamp(year);

    expect(time.textContent?.trim()).toBe('15/01 · 6:30 PM');
    expect(time.title).toMatch(/^15\/01 · 6:30:45 PM GMT[+-]\d+$/);
    expect(time.dateTime).toBe(timestamp);
  });

  it('keeps the year in the label for dates outside the current year', () => {
    const year = new Date().getFullYear() - 1;
    const { time } = renderTimestamp(year);

    expect(time.textContent?.trim()).toBe(`15/01/${year} · 6:30 PM`);
  });
});
