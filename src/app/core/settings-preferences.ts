import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'devpilot-initialization-expanded';

/** Device-local display preference retained when the Settings page is recreated. */
@Injectable({ providedIn: 'root' })
export class SettingsPreferences {
  private readonly expanded = signal(true);
  readonly initializationExpanded = this.expanded.asReadonly();

  constructor() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'true' || saved === 'false') this.expanded.set(saved === 'true');
    } catch { /* Keep the initial expanded state when storage is unavailable. */ }
  }

  setInitializationExpanded(value: boolean): void {
    if (this.expanded() === value) return;
    this.expanded.set(value);
    try { localStorage.setItem(STORAGE_KEY, String(value)); }
    catch { /* The in-memory choice still survives navigation without storage. */ }
  }
}
