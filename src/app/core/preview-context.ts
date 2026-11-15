import { InjectionToken, Signal, signal } from '@angular/core';

export interface PreviewContext {
  cardNumber: number;
  cardTitle: string;
  mainUrl: string;
}

// Production and non-preview workspaces have no preview identity.
export const PREVIEW_CONTEXT = new InjectionToken<Signal<PreviewContext | null>>('Preview context', {
  providedIn: 'root', factory: () => signal<PreviewContext | null>(null).asReadonly(),
});
