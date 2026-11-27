import { Injectable, signal } from '@angular/core';

const INITIALIZATION_STORAGE_KEY = 'devpilot-initialization-expanded';
const CODEX_STATS_STORAGE_KEY = 'devpilot-show-codex-stats';

/** Browser-local display preferences retained when the Settings page is recreated. */
@Injectable({ providedIn: 'root' })
export class SettingsPreferences {
  private readonly expanded = signal(true);
  readonly initializationExpanded = this.expanded.asReadonly();
  private readonly codexStatsVisible = signal(true);
  readonly showCodexStats = this.codexStatsVisible.asReadonly();

  constructor() {
    try {
      const saved = localStorage.getItem(INITIALIZATION_STORAGE_KEY);
      if (saved === 'true' || saved === 'false') this.expanded.set(saved === 'true');
      this.codexStatsVisible.set(localStorage.getItem(CODEX_STATS_STORAGE_KEY) !== 'false');
    } catch { /* Keep the default for any preference that could not be read. */ }
  }

  setInitializationExpanded(value: boolean): void {
    if (this.expanded() === value) return;
    this.expanded.set(value);
    try { localStorage.setItem(INITIALIZATION_STORAGE_KEY, String(value)); }
    catch { /* The in-memory choice still survives navigation without storage. */ }
  }

  setShowCodexStats(value: boolean): void {
    if (this.codexStatsVisible() === value) return;
    this.codexStatsVisible.set(value);
    try { localStorage.setItem(CODEX_STATS_STORAGE_KEY, String(value)); }
    catch { /* The in-memory choice still survives navigation without storage. */ }
  }
}
