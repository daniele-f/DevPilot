import { AUTH } from "./auth";
import { REPOSITORY } from "./repository";
import { LocalApi, LocalAuth, LocalRepository } from "./local";
import { AI_CONNECTIONS } from "./connections";
import { LocalConnections } from "./local-connections";
import { CODEX_RUNS, LocalCodexRuns } from './codex-runs';
import { signal } from '@angular/core';
import { PREVIEW_STORY_NUMBER } from './preview-context';
export function localProviders() {
  const api = new LocalApi();
  const auth = new LocalAuth(api);
  const previewStoryNumber = signal<number | null>(null);
  void api.call<{ preview_story_number?: number | null }>('/health')
    .then(context => previewStoryNumber.set(context.preview_story_number ?? null))
    .catch(() => {});
  return [
    { provide: PREVIEW_STORY_NUMBER, useValue: previewStoryNumber.asReadonly() },
    { provide: CODEX_RUNS, useValue: new LocalCodexRuns(api) },
    { provide: AI_CONNECTIONS, useValue: new LocalConnections(api) },
    { provide: AUTH, useValue: auth },
    {
      provide: REPOSITORY,
      useValue: new LocalRepository(api),
    },
  ];
}
