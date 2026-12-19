import { computed, Injectable, signal } from '@angular/core';

const CODEX_STATS_STORAGE_KEY = 'devpilot-show-codex-stats';
const DATE_FORMAT_STORAGE_KEY = 'devpilot-date-format';
const SHOW_CURRENT_YEAR_STORAGE_KEY = 'devpilot-show-current-year';
const TIME_FORMAT_STORAGE_KEY = 'devpilot-time-format';
const STORY_SECTIONS_STORAGE_KEY = 'devpilot-story-sections';

const defaultDateFormat = { key: 'month-name', label: 'Nov 29, 2026', pattern: 'MMM d, y', withoutYear: 'MMM d' } as const;

export const dateFormatOptions = [
  { key: 'day-month-name', label: '29 Nov 2026', pattern: 'd MMM y', withoutYear: 'd MMM' },
  { key: 'day-first', label: '29/11/2026', pattern: 'dd/MM/yyyy', withoutYear: 'dd/MM' },
  { key: 'day-first-dash', label: '29-11-2026', pattern: 'dd-MM-yyyy', withoutYear: 'dd-MM' },
  { key: 'day-first-dot', label: '29.11.2026', pattern: 'dd.MM.yyyy', withoutYear: 'dd.MM' },
  defaultDateFormat,
  { key: 'month-first', label: '11/29/2026', pattern: 'MM/dd/yyyy', withoutYear: 'MM/dd' },
  { key: 'month-first-dash', label: '11-29-2026', pattern: 'MM-dd-yyyy', withoutYear: 'MM-dd' },
  { key: 'month-first-dot', label: '11.29.2026', pattern: 'MM.dd.yyyy', withoutYear: 'MM.dd' },
  { key: 'year-first', label: '2026-11-29', pattern: 'yyyy-MM-dd', withoutYear: 'MM-dd' },
] as const;

export const timeFormatOptions = [
  { key: '24-hour', label: '24-hour (18:30)', pattern: 'HH:mm', withSeconds: 'HH:mm:ss' },
  { key: '12-hour', label: '12-hour (6:30 PM)', pattern: 'h:mm a', withSeconds: 'h:mm:ss a' },
] as const;

type DateFormat = (typeof dateFormatOptions)[number];
type TimeFormat = (typeof timeFormatOptions)[number];
type Timestamp = string | number | null | undefined;

function timestampFormatsFor(date: DateFormat, time: TimeFormat, showCurrentYear = false) {
  const formats = (pattern: string) => ({
    date: pattern,
    fullDate: pattern,
    shortDate: pattern,
    time: time.pattern,
    timeSeconds: time.withSeconds,
    dateTime: pattern + ' · ' + time.pattern,
    compactDateTime: pattern + ' · ' + time.pattern,
    dateTimeSeconds: pattern + ' · ' + time.withSeconds,
    dateTimeZone: pattern + ' · ' + time.withSeconds + ' z',
  });
  const withYear = formats(date.pattern);
  const currentYear = showCurrentYear ? withYear : formats(date.withoutYear);
  return (value: Timestamp) => value == null || new Date(value).getFullYear() === new Date().getFullYear()
    ? currentYear : withYear;
}

export const defaultTimestampFormats = timestampFormatsFor(defaultDateFormat, timeFormatOptions[0]);

export const codexStatOptions = [
  { key: 'limits', label: 'Limits' },
  { key: 'cpu', label: 'CPU' },
  { key: 'memory', label: 'Memory' },
] as const;

type CodexStat = (typeof codexStatOptions)[number]['key'];
export type CodexStatsVisibility = Readonly<Record<CodexStat, boolean>>;

export const defaultCodexStatsVisibility: CodexStatsVisibility = {
  limits: true, cpu: false, memory: false,
};

function readCodexStatVisibility(stat: `sidebar-${CodexStat}`): boolean | undefined {
  const saved = localStorage.getItem(`${CODEX_STATS_STORAGE_KEY}-${stat}`);
  return saved === 'true' ? true : saved === 'false' ? false : undefined;
}

/** Browser-local display preferences retained when the Settings page is recreated. */
@Injectable({ providedIn: 'root' })
export class SettingsPreferences {
  private readonly storySections = signal<Record<string, boolean>>({});

  storySectionExpanded(section: string): boolean {
    return this.storySections()[section] ?? false;
  }

  setStorySectionExpanded(section: string, expanded: boolean): void {
    if (this.storySectionExpanded(section) !== expanded) {
      this.storySections.update(current => ({ ...current, [section]: expanded }));
      try { localStorage.setItem(STORY_SECTIONS_STORAGE_KEY, JSON.stringify(this.storySections())); }
      catch { /* The in-memory choice still survives navigation. */ }
    }
  }
  private readonly statsEnabled = signal(true);
  readonly showStats = this.statsEnabled.asReadonly();
  private readonly sidebarStats = signal(defaultCodexStatsVisibility);
  readonly sidebarStatsVisibility = this.sidebarStats.asReadonly();
  private readonly selectedDateFormat = signal<DateFormat>(defaultDateFormat);
  private readonly selectedTimeFormat = signal<TimeFormat>(timeFormatOptions[0]);
  readonly dateFormat = computed(() => this.selectedDateFormat().key);
  readonly timeFormat = computed(() => this.selectedTimeFormat().key);
  private readonly currentYearVisible = signal(false);
  readonly showCurrentYear = this.currentYearVisible.asReadonly();
  private readonly selectTimestampFormats = computed(() => timestampFormatsFor(this.selectedDateFormat(), this.selectedTimeFormat(), this.showCurrentYear()));
  readonly timestampFormats = (value: Timestamp) => this.selectTimestampFormats()(value);

  constructor() {
    try {
      const sections: unknown = JSON.parse(localStorage.getItem(STORY_SECTIONS_STORAGE_KEY) ?? '{}');
      if (sections && typeof sections === 'object' && !Array.isArray(sections)) {
        this.storySections.set(Object.fromEntries(Object.entries(sections).filter(([, value]) => typeof value === 'boolean')));
      }
    } catch { /* Keep sections collapsed if storage is unavailable or malformed. */ }
    try {
      this.statsEnabled.set(localStorage.getItem(CODEX_STATS_STORAGE_KEY) !== 'false');
      this.sidebarStats.set({
        limits: readCodexStatVisibility('sidebar-limits') ?? defaultCodexStatsVisibility.limits,
        cpu: readCodexStatVisibility('sidebar-cpu') ?? defaultCodexStatsVisibility.cpu,
        memory: readCodexStatVisibility('sidebar-memory') ?? defaultCodexStatsVisibility.memory,
      });
      this.currentYearVisible.set(localStorage.getItem(SHOW_CURRENT_YEAR_STORAGE_KEY) === 'true');
      const savedDate = localStorage.getItem(DATE_FORMAT_STORAGE_KEY);
      const dateFormat = savedDate === 'day-full-month-name' ? 'day-month-name'
        : savedDate === 'full-month-name' ? 'month-name' : savedDate;
      const timeFormat = localStorage.getItem(TIME_FORMAT_STORAGE_KEY);
      this.selectedDateFormat.set(dateFormatOptions.find(option => option.key === dateFormat) ?? defaultDateFormat);
      this.selectedTimeFormat.set(timeFormatOptions.find(option => option.key === timeFormat) ?? timeFormatOptions[0]);
    } catch { /* Keep the default for any preference that could not be read. */ }
  }

  setShowCurrentYear(visible: boolean): void {
    this.currentYearVisible.set(visible);
    try { localStorage.setItem(SHOW_CURRENT_YEAR_STORAGE_KEY, String(visible)); }
    catch { /* Keep the in-memory preference when storage is unavailable. */ }
  }

  setDateFormat(key: string): void {
    const option = dateFormatOptions.find(candidate => candidate.key === key);
    if (!option || option === this.selectedDateFormat()) return;
    this.selectedDateFormat.set(option);
    try { localStorage.setItem(DATE_FORMAT_STORAGE_KEY, option.key); }
    catch { /* Keep the in-memory preference when storage is unavailable. */ }
  }

  setTimeFormat(key: string): void {
    const option = timeFormatOptions.find(candidate => candidate.key === key);
    if (!option || option === this.selectedTimeFormat()) return;
    this.selectedTimeFormat.set(option);
    try { localStorage.setItem(TIME_FORMAT_STORAGE_KEY, option.key); }
    catch { /* Keep the in-memory preference when storage is unavailable. */ }
  }

  setShowStats(enabled: boolean): void {
    this.statsEnabled.set(enabled);
    try { localStorage.setItem(CODEX_STATS_STORAGE_KEY, String(enabled)); }
    catch { /* Retain the setting for this session. */ }
  }

  setSidebarStatVisible(stat: CodexStat, visible: boolean): void {
    this.sidebarStats.update(current => ({ ...current, [stat]: visible }));
    try { localStorage.setItem(CODEX_STATS_STORAGE_KEY + '-sidebar-' + stat, String(visible)); }
    catch { /* Retain the setting for this session. */ }
  }
}
