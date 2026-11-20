import { Injectable, inject } from '@angular/core';
import { AUTH } from './auth';
import { NoteImageUpload } from './note-images';

export interface DraftImage {
  upload: NoteImageUpload;
  size: number;
}

export interface ImageDraft {
  body: string;
  baseline: string;
  pending: DraftImage[];
}

/** Private browser drafts. IndexedDB can hold image files beyond localStorage's quota. */
@Injectable({ providedIn: 'root' })
export class ImageDrafts {
  private readonly auth = inject(AUTH);
  private database?: Promise<IDBDatabase>;
  private readonly memory = new Map<string, ImageDraft | undefined>();
  private readonly writes = new Map<string, Promise<void>>();
  private readonly written = new Map<string, ImageDraft | undefined>();

  key(project: string, item: string, field: string): string {
    return JSON.stringify([this.auth.user()?.id, project, item, field]);
  }

  peek(key: string): ImageDraft | undefined { return this.memory.get(key); }

  private open(): Promise<IDBDatabase> {
    if (!this.database) {
      this.database = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === 'undefined') { reject(new Error('Image draft storage is unavailable.')); return; }
        const request = indexedDB.open('devpilot-image-drafts', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('drafts');
        request.onerror = () => reject(request.error ?? new Error('Image draft storage is unavailable.'));
        request.onblocked = () => reject(new Error('Image draft storage is blocked by another tab.'));
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); this.database = undefined; };
          resolve(db);
        };
      }).catch(error => { this.database = undefined; throw error; });
    }
    return this.database;
  }

  async load(key: string): Promise<ImageDraft | undefined> {
    const writing = this.writes.get(key);
    if (writing) await writing.catch(() => {});
    if (this.memory.has(key)) return this.memory.get(key);
    const db = await this.open();
    const value = await new Promise<unknown>((resolve, reject) => {
      const transaction = db.transaction('drafts', 'readonly');
      const request = transaction.objectStore('drafts').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error);
    });
    // An edit made while the read was in flight takes precedence.
    if (this.memory.has(key)) return this.memory.get(key);
    const draft = this.valid(value) ? value : undefined;
    this.memory.set(key, draft);
    this.written.set(key, draft);
    return draft;
  }

  save(key: string, draft: ImageDraft | undefined): Promise<void> {
    this.memory.set(key, draft);
    // Serialize puts/deletes for each field so late writes cannot resurrect a
    // posted or removed attachment draft.
    const previous = this.writes.get(key) ?? Promise.resolve();
    const writing = previous.catch(() => {}).then(async () => {
      const db = await this.open();
      const snapshot = this.memory.get(key);
      if (this.written.has(key) && this.written.get(key) === snapshot) return;
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('drafts', 'readwrite');
        const store = transaction.objectStore('drafts');
        if (snapshot) store.put(snapshot, key); else store.delete(key);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
      this.written.set(key, snapshot);
    });
    this.writes.set(key, writing);
    void writing.finally(() => { if (this.writes.get(key) === writing) this.writes.delete(key); }).catch(() => {});
    return writing;
  }

  private valid(value: unknown): value is ImageDraft {
    if (!value || typeof value !== 'object') return false;
    const draft = value as ImageDraft;
    return typeof draft.body === 'string' && draft.body.length <= 50000 &&
      typeof draft.baseline === 'string' && draft.baseline.length <= 50000 &&
      Array.isArray(draft.pending) && draft.pending.length <= 3 && draft.pending.every(image =>
        image && image.size > 0 && image.size <= 5242880 && image.upload &&
        typeof image.upload.name === 'string' && image.upload.name.length <= 100 &&
        ['image/png', 'image/jpeg', 'image/webp'].includes(image.upload.mime_type) &&
        typeof image.upload.data_base64 === 'string' && image.upload.data_base64.length <= 6990508 &&
        /^[A-Za-z0-9+/]*={0,2}$/.test(image.upload.data_base64));
  }
}
