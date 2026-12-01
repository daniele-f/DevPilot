import { AUTH } from "./auth";
import { REPOSITORY } from "./repository";
import { LocalApi, LocalAuth, LocalRepository } from "./local";
import { AI_CONNECTIONS } from "./connections";
import { LocalConnections } from "./local-connections";
import { CODEX_RUNS, LocalCodexRuns } from './codex-runs';
import { PREVIEW_CONTEXT, PREVIEW_STATUS, PREVIEW_CHECKLIST, PreviewContext } from './preview-context';
import { effect, signal } from '@angular/core';
import { PREVIEW_PREFERENCES, PreviewDisplayPreferences } from './preview-preferences';
export function localProviders() {
  const api = new LocalApi();
  const auth = new LocalAuth(api);
  return [
    { provide: PREVIEW_PREFERENCES, useValue: {
      read: () => api.call('/preview-preferences'),
      update: (change: Partial<PreviewDisplayPreferences>) =>
        api.call('/preview-preferences', 'PATCH', change, undefined, change.checklistScrollTop !== undefined),
    } },
    { provide: PREVIEW_CHECKLIST, useValue: {
      read: () => api.call('/preview-checklist'),
      update: (change: { index: number; completed: boolean; revision: string }) => api.call('/preview-checklist', 'PATCH', change),
    } },
    { provide: PREVIEW_STATUS, useValue: () => api.call('/preview-status') },
    { provide: PREVIEW_CONTEXT, useFactory: () => {
      const context = signal<PreviewContext | null>(null);
      effect(onCleanup => {
        let current = true;
        onCleanup(() => { current = false; });
        context.set(null);
        if (!auth.user()) return;
        void api.call<PreviewContext | null>('/preview-context').then(value => {
          if (!current || !value || !Number.isSafeInteger(value.cardNumber) || typeof value.cardTitle !== 'string') return;
          const main = new URL(value.mainUrl);
          if (main.protocol === 'http:' || main.protocol === 'https:') context.set(value);
        }).catch(() => { /* Normal workspaces and older APIs have no preview identity. */ });
      });
      return context.asReadonly();
    } },
    { provide: CODEX_RUNS, useValue: new LocalCodexRuns(api) },
    { provide: AI_CONNECTIONS, useValue: new LocalConnections(api) },
    { provide: AUTH, useValue: auth },
    {
      provide: REPOSITORY,
      useValue: new LocalRepository(api),
    },
  ];
}
