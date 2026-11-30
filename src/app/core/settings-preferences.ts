import { computed, Injectable, signal } from '@angular/core';

const INITIALIZATION_STORAGE_KEY = 'devpilot-initialization-expanded';
const CODEX_STATS_STORAGE_KEY = 'devpilot-show-codex-stats';
const DATE_FORMAT_STORAGE_KEY = 'devpilot-date-format';
const TIME_FORMAT_STORAGE_KEY = 'devpilot-time-format';

export const dateFormatOptions = [
  { key: 'month-name', label: 'Nov 29', pattern: 'MMM d, y', withoutYear: 'MMM d' },
  { key: 'day-first', label: '29/11', pattern: 'dd/MM/yyyy', withoutYear: 'dd/MM' },
  { key: 'month-first', label: '11/29', pattern: 'MM/dd/yyyy', withoutYear: 'MM/dd' },
  { key: 'year-first', label: '11-29', pattern: 'yyyy-MM-dd', withoutYear: 'MM-dd' },
] as const;

export const timeFormatOptions = [
  { key: '24-hour', label: '24-hour (18:30)', pattern: 'HH:mm', withSeconds: 'HH:mm:ss' },
  { key: '12-hour', label: '12-hour (6:30 PM)', pattern: 'h:mm a', withSeconds: 'h:mm:ss a' },
] as const;

type DateFormat = (typeof dateFormatOptions)[number];
type TimeFormat = (typeof timeFormatOptions)[number];
type Timestamp = string | number | null | undefined;

function timestampFormatsFor(date: DateFormat, time: TimeFormat) {
  const withYear = {
    date: date.pattern,
    fullDate: date.pattern,
    time: time.pattern,
    timeSeconds: time.withSeconds,
    dateTime: `${date.pattern} · ${time.pattern}`,
    dateTimeSeconds: `${date.pattern} · ${time.withSeconds}`,
    dateTimeZone: `${date.pattern} · ${time.withSeconds} z`,
  };
  const withoutYear = { ...withYear, date: date.withoutYear };
  return (value: Timestamp) => value != null && new Date(value).getFullYear() < new Date().getFullYear()
    ? withYear : withoutYear;
}

export const defaultTimestampFormats = timestampFormatsFor(dateFormatOptions[0], timeFormatOptions[0]);

export const codexStatOptions = [
  { key: 'limits', label: 'Limits' },
  { key: 'cpu', label: 'CPU' },
  { key: 'memory', label: 'Memory' },
] as const;

type CodexStat = (typeof codexStatOptions)[number]['key'];
export type CodexStatsVisibility = Readonly<Record<CodexStat, boolean>>;

export const defaultCodexStatsVisibility: CodexStatsVisibility = {
  limits: true, cpu: true, memory: true,
};

function readCodexStatVisibility(stat: CodexStat | 'fiveHour' | 'weekly'): boolean | undefined {
  const saved = localStorage.getItem(`${CODEX_STATS_STORAGE_KEY}-${stat}`);
  return saved === 'true' ? true : saved === 'false' ? false : undefined;
}

/** Browser-local display preferences retained when the Settings page is recreated. */
@Injectable({ providedIn: 'root' })
export class SettingsPreferences {
  private readonly expanded = signal(true);
  readonly initializationExpanded = this.expanded.asReadonly();
  private readonly codexStatsVisible = signal(defaultCodexStatsVisibility);
  readonly codexStatsVisibility = this.codexStatsVisible.asReadonly();
  private readonly selectedDateFormat = signal<DateFormat>(dateFormatOptions[0]);
  private readonly selectedTimeFormat = signal<TimeFormat>(timeFormatOptions[0]);
  readonly dateFormat = computed(() => this.selectedDateFormat().key);
  readonly timeFormat = computed(() => this.selectedTimeFormat().key);
  private readonly selectTimestampFormats = computed(() => timestampFormatsFor(this.selectedDateFormat(), this.selectedTimeFormat()));
  readonly timestampFormats = (value: Timestamp) => this.selectTimestampFormats()(value);

  constructor() {
    try {
      const saved = localStorage.getItem(INITIALIZATION_STORAGE_KEY);
      if (saved === 'true' || saved === 'false') this.expanded.set(saved === 'true');
      const legacyVisible = localStorage.getItem(CODEX_STATS_STORAGE_KEY) !== 'false';
      this.codexStatsVisible.set({
        // Keep limits visible if either window was visible before the settings were combined.
        limits: readCodexStatVisibility('limits') ?? (
          (readCodexStatVisibility('fiveHour') ?? legacyVisible) ||
          (readCodexStatVisibility('weekly') ?? legacyVisible)
        ),
        cpu: readCodexStatVisibility('cpu') ?? legacyVisible,
        memory: readCodexStatVisibility('memory') ?? legacyVisible,
      });
      const dateFormat = localStorage.getItem(DATE_FORMAT_STORAGE_KEY);
      const timeFormat = localStorage.getItem(TIME_FORMAT_STORAGE_KEY);
      this.selectedDateFormat.set(dateFormatOptions.find(option => option.key === dateFormat) ?? dateFormatOptions[0]);
      this.selectedTimeFormat.set(timeFormatOptions.find(option => option.key === timeFormat) ?? timeFormatOptions[0]);
    } catch { /* Keep the default for any preference that could not be read. */ }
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

  setInitializationExpanded(value: boolean): void {
    if (this.expanded() === value) return;
    this.expanded.set(value);
    try { localStorage.setItem(INITIALIZATION_STORAGE_KEY, String(value)); }
    catch { /* The in-memory choice still survives navigation without storage. */ }
  }

  setCodexStatVisible(stat: CodexStat, visible: boolean): void {
    if (this.codexStatsVisible()[stat] === visible) return;
    this.codexStatsVisible.update(current => ({ ...current, [stat]: visible }));
    try { localStorage.setItem(`${CODEX_STATS_STORAGE_KEY}-${stat}`, String(visible)); }
    catch { /* The in-memory choice still survives navigation without storage. */ }
  }
}
