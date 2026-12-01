import { Injectable, InjectionToken, effect, inject, signal, untracked } from '@angular/core';
import { AUTH } from './auth';
import { PREVIEW_CONTEXT } from './preview-context';

interface PreviewDisplayToggles {
  checklistLeft: boolean;
  newestFirst: boolean;
  checklistMinimized: boolean;
}

export interface PreviewDisplayPreferences extends PreviewDisplayToggles {
  checklistScrollTop?: number;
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
  readonly checklistScrollTop = signal<number | null>(null);
  private generation = 0;
  private edited = new Set<keyof PreviewDisplayToggles>();
  private writes: Promise<unknown> = Promise.resolve();
  private scrollTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(onCleanup => {
      const preview = this.context();
      const user = this.auth?.user();
      const generation = ++this.generation;
      this.edited = new Set();
      this.checklistLeft.set(false);
      this.newestFirst.set(false);
      this.checklistMinimized.set(false);
      this.checklistScrollTop.set(null);
      onCleanup(() => {
        this.generation++;
        clearTimeout(this.scrollTimer);
        this.scrollTimer = undefined;
      });
      if (!preview || !user) {
        this.checklistScrollTop.set(0);
        return;
      }
      untracked(() => {
        void this.api.read().then(value => {
          if (generation !== this.generation) return;
          if (!this.edited.has('checklistLeft') && typeof value.checklistLeft === 'boolean')
            this.checklistLeft.set(value.checklistLeft);
          if (!this.edited.has('newestFirst') && typeof value.newestFirst === 'boolean')
            this.newestFirst.set(value.newestFirst);
          if (!this.edited.has('checklistMinimized') && typeof value.checklistMinimized === 'boolean')
            this.checklistMinimized.set(value.checklistMinimized);
          this.checklistScrollTop.set(value.checklistScrollTop ?? 0);
        }).catch(() => {
          if (generation === this.generation) this.checklistScrollTop.set(0);
        });
      });
    });
  }

  set(key: keyof PreviewDisplayToggles, value: boolean): void {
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

  rememberChecklistScroll(scrollTop: number): void {
    this.checklistScrollTop.set(scrollTop);
    clearTimeout(this.scrollTimer);
    this.scrollTimer = setTimeout(() => this.flushChecklistScroll(), 200);
  }

  flushChecklistScroll(): void {
    if (this.scrollTimer === undefined) return;
    clearTimeout(this.scrollTimer);
    this.scrollTimer = undefined;
    const checklistScrollTop = this.checklistScrollTop();
    if (checklistScrollTop === null || !this.context() || !this.auth?.user()) return;
    void this.api.update({ checklistScrollTop }).catch(() => { /* Retain the position while this preview is open. */ });
  }
}
