import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'devpilot-timeline-preferences';

/** Browser-local display choices shared by every story panel. */
@Injectable({ providedIn: 'root' })
export class TimelinePreferences {
  private readonly order = signal(false);
  private readonly activities = signal(true);
  readonly newestFirst = this.order.asReadonly();
  readonly showActivities = this.activities.asReadonly();

  constructor() {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
      const preferences = saved as Record<string, unknown>;
      if (typeof preferences['newestFirst'] === 'boolean') this.order.set(preferences['newestFirst']);
      if (typeof preferences['showActivities'] === 'boolean') this.activities.set(preferences['showActivities']);
    } catch { /* Keep defaults when storage is unavailable or malformed. */ }
  }

  toggleOrder(): void {
    this.order.update(value => !value);
    this.save();
  }

  setShowActivities(value: boolean): void {
    this.activities.set(value);
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        newestFirst: this.newestFirst(), showActivities: this.showActivities(),
      }));
    } catch { /* The shared in-memory choices still work without storage. */ }
  }
}
