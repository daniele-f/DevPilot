import { Injectable, inject, signal } from '@angular/core';
import { AUTH } from './auth';
import { Item } from './models';

/** Private, browser-local composer text; never published as a story note. */
@Injectable({ providedIn: 'root' })
export class NoteDrafts {
  private readonly auth = inject(AUTH);
  private readonly revision = signal(0);
  private readonly cache = new Map<string, string>();
  readonly storageFailed = signal(false);

  private key(item: Item): string {
    return `devpilot:note-draft:${JSON.stringify([this.auth.user()?.id, item.project_id, item.id])}`;
  }

  get(item: Item): string {
    this.revision();
    const key = this.key(item);
    if (this.cache.has(key)) return this.cache.get(key)!;
    let body = '';
    try { body = localStorage.getItem(key) ?? ''; }
    catch { this.storageFailed.set(true); }
    this.cache.set(key, body);
    return body;
  }

  set(item: Item, body: string): void {
    const key = this.key(item);
    const value = body.trim() ? body : '';
    this.cache.set(key, body);
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      this.storageFailed.set(false);
    } catch { this.storageFailed.set(true); }
    this.revision.update(value => value + 1);
  }
}
