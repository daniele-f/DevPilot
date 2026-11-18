import { InjectionToken, Signal, signal } from '@angular/core';
import type { CodexRun } from './codex-runs';
import type { AcceptanceCriterion } from './models';

export interface PreviewChecklistValue {
  criteria: AcceptanceCriterion[];
  revision: string;
}
export const PREVIEW_CHECKLIST = new InjectionToken<{
  read(): Promise<PreviewChecklistValue>;
  update(change: { index: number; completed: boolean; revision: string }): Promise<PreviewChecklistValue>;
}>('Preview checklist', {
  providedIn: 'root', factory: () => ({
    read: async () => ({ criteria: [], revision: '' }),
    update: async () => { throw new Error('Preview checklist is unavailable.'); },
  }),
});

export const PREVIEW_STATUS = new InjectionToken<() => Promise<{ status: CodexRun['status']; approval?: boolean } | null>>('Preview status', {
  providedIn: 'root', factory: () => async () => null,
});

export interface PreviewContext {
  cardNumber: number;
  cardTitle: string;
  mainUrl: string;
}

// Production and non-preview workspaces have no preview identity.
export const PREVIEW_CONTEXT = new InjectionToken<Signal<PreviewContext | null>>('Preview context', {
  providedIn: 'root', factory: () => signal<PreviewContext | null>(null).asReadonly(),
});
