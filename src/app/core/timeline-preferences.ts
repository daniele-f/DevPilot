import { Injectable, computed, inject, signal } from '@angular/core';
import { PREVIEW_CONTEXT } from './preview-context';
import { PreviewPreferences } from './preview-preferences';

const STORAGE_KEY = 'devpilot-timeline-preferences';

/** Display choices shared by every story panel; previews persist order on the host. */
@Injectable({ providedIn: 'root' })
export class TimelinePreferences {
  private readonly preview = inject(PREVIEW_CONTEXT);
  private readonly preferences = inject(PreviewPreferences);
  private readonly order = signal(false);
  private readonly activities = signal(true);
  private readonly notes = signal(true);
  readonly newestFirst = computed(() => this.preview() ? this.preferences.newestFirst() : this.order());
  readonly showActivities = this.activities.asReadonly();
  readonly showNotes = this.notes.asReadonly();

  constructor() {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
      const preferences = saved as Record<string, unknown>;
      if (typeof preferences['newestFirst'] === 'boolean') this.order.set(preferences['newestFirst']);
      if (typeof preferences['showActivities'] === 'boolean') this.activities.set(preferences['showActivities']);
      if (typeof preferences['showNotes'] === 'boolean') this.notes.set(preferences['showNotes']);
    } catch { /* Keep defaults when storage is unavailable or malformed. */ }
  }

  toggleOrder(): void {
    if (this.preview()) {
      this.preferences.set('newestFirst', !this.newestFirst());
      return;
    }
    this.order.update(value => !value);
    this.save();
  }

  setShowActivities(value: boolean): void {
    this.activities.set(value);
    this.save();
  }

  setShowNotes(value: boolean): void {
    this.notes.set(value);
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        newestFirst: this.newestFirst(), showActivities: this.showActivities(), showNotes: this.showNotes(),
      }));
    } catch { /* The shared in-memory choices still work without storage. */ }
  }
}
