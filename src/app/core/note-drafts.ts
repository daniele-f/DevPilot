import { Injectable, inject, signal } from '@angular/core';
import { AUTH } from './auth';
import { Item } from './models';

/** Private, browser-local composer text; never published as a story note. */
@Injectable({ providedIn: 'root' })
export class NoteDrafts {
  private readonly auth = inject(AUTH);
  private readonly revision = signal(0);
  private readonly cache = new Map<string, string>();
  private readonly storageFailures = new Set<string>();
  readonly storageFailed = signal(false);

  /** Also identifies editor history and AI suggestions across account changes. */
  context(item: Item, purpose = 'note'): string {
    const identity = [this.auth.user()?.id, item.project_id, item.id];
    // Keep existing note keys intact; other composers have independent drafts.
    if (purpose !== 'note') identity.push(purpose);
    return `devpilot:note-draft:${JSON.stringify(identity)}`;
  }

  get(item: Item, purpose = 'note'): string {
    return this.read(this.context(item, purpose));
  }

  private read(key: string): string {
    this.revision();
    if (this.cache.has(key)) return this.cache.get(key)!;
    let body = '';
    try { body = localStorage.getItem(key) ?? ''; }
    catch { this.storageResult(key, true); }
    this.cache.set(key, body);
    return body;
  }

  set(item: Item, body: string, purpose = 'note'): void {
    this.write(this.context(item, purpose), body);
  }

  /** Capture before awaiting a send, so navigation cannot clear another draft. */
  clearOnSuccess(item: Item, body: string, purpose = 'note'): () => void {
    const key = this.context(item, purpose);
    let storedAtSend: string | null | undefined;
    try { storedAtSend = localStorage.getItem(key); }
    catch { this.storageResult(key, true); }
    return () => {
      if (this.read(key) !== body) return;
      try {
        const storedNow = localStorage.getItem(key);
        // Another tab may have changed storage without updating this cache.
        const changedElsewhere = storedAtSend === undefined
          ? storedNow !== null && storedNow !== body : storedNow !== storedAtSend;
        if (changedElsewhere) {
          this.cache.set(key, storedNow ?? '');
          this.storageResult(key, false);
          this.revision.update(value => value + 1);
          return;
        }
      } catch { this.storageResult(key, true); }
      this.write(key, '');
    };
  }

  private storageResult(key: string, failed: boolean): void {
    if (failed) this.storageFailures.add(key);
    else this.storageFailures.delete(key);
    this.storageFailed.set(this.storageFailures.size > 0);
  }

  private write(key: string, body: string): void {
    const value = body.trim() ? body : '';
    this.cache.set(key, body);
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      this.storageResult(key, false);
    } catch { this.storageResult(key, true); }
    this.revision.update(value => value + 1);
  }
}
