import { InjectionToken, Signal, signal } from '@angular/core';

export const PREVIEW_STORY_NUMBER = new InjectionToken<Signal<number | null>>('Preview story number', {
  providedIn: 'root',
  factory: () => signal<number | null>(null).asReadonly(),
});
