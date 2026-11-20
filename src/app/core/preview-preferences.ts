import { Injectable, InjectionToken, effect, inject, signal, untracked } from '@angular/core';
import { AUTH } from './auth';
import { PREVIEW_CONTEXT } from './preview-context';

export interface PreviewDisplayPreferences {
  checklistLeft: boolean;
  newestFirst: boolean;
  checklistMinimized: boolean;
}

export const PREVIEW_PREFERENCES = new InjectionToken<{
  read(): Promise<PreviewDisplayPreferences>;
  update(change: Partial<PreviewDisplayPreferences>): Promise<PreviewDisplayPreferences>;
}>('Preview preferences API', {
  providedIn: 'root', factory: () => ({
    read: async () => ({ checklistLeft: false, newestFirst: false, checklistMinimized: false }),
    update: async () => { throw new Error('Preview preferences are unavailable.'); },
  }),
});

@Injectable({ providedIn: 'root' })
export class PreviewPreferences {
  private readonly context = inject(PREVIEW_CONTEXT);
  private readonly auth = inject(AUTH);
  private readonly api = inject(PREVIEW_PREFERENCES);
  readonly checklistLeft = signal(false);
  readonly newestFirst = signal(false);
  readonly checklistMinimized = signal(false);
  private generation = 0;
  private edited = new Set<keyof PreviewDisplayPreferences>();
  private writes: Promise<unknown> = Promise.resolve();

  constructor() {
    effect(onCleanup => {
      const preview = this.context();
      const user = this.auth?.user();
      const generation = ++this.generation;
      this.edited = new Set();
      this.checklistLeft.set(false);
      this.newestFirst.set(false);
      this.checklistMinimized.set(false);
      onCleanup(() => { this.generation++; });
      if (!preview || !user) return;
      untracked(() => {
        void this.api.read().then(value => {
          if (generation !== this.generation) return;
          if (!this.edited.has('checklistLeft') && typeof value.checklistLeft === 'boolean')
            this.checklistLeft.set(value.checklistLeft);
          if (!this.edited.has('newestFirst') && typeof value.newestFirst === 'boolean')
            this.newestFirst.set(value.newestFirst);
          if (!this.edited.has('checklistMinimized') && typeof value.checklistMinimized === 'boolean')
            this.checklistMinimized.set(value.checklistMinimized);
        }).catch(() => { /* Display controls remain usable if the host is unavailable. */ });
      });
    });
  }

  set(key: keyof PreviewDisplayPreferences, value: boolean): void {
    this[key].set(value);
    this.edited.add(key);
    const userId = this.auth?.user()?.id;
    if (!this.context() || !userId) return;
    const generation = this.generation;
    // Preserve click order and never send an old account's queued choices after sign-out.
    this.writes = this.writes.catch(() => {}).then(async () => {
      if (generation === this.generation && this.auth?.user()?.id === userId)
        await this.api.update({ [key]: value });
    }).catch(() => { /* Keep the current choice in memory while offline. */ });
  }
}
