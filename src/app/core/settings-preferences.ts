import { Injectable, signal } from '@angular/core';

const INITIALIZATION_STORAGE_KEY = 'devpilot-initialization-expanded';
const CODEX_STATS_STORAGE_KEY = 'devpilot-show-codex-stats';
const CODEX_STATS_BUTTON_STORAGE_KEY = 'devpilot-separate-codex-stats-button';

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
  private readonly separateStatsButton = signal(false);
  readonly separateCodexStatsButton = this.separateStatsButton.asReadonly();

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
      this.separateStatsButton.set(localStorage.getItem(CODEX_STATS_BUTTON_STORAGE_KEY) === 'true');
    } catch { /* Keep the default for any preference that could not be read. */ }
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

  setSeparateCodexStatsButton(value: boolean): void {
    this.separateStatsButton.set(value);
    try { localStorage.setItem(CODEX_STATS_BUTTON_STORAGE_KEY, String(value)); }
    catch { /* The in-memory choice still survives navigation without storage. */ }
  }
}
