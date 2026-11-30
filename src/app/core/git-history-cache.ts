import type { GitFileChange } from './git-graph';

type IndexEntry = { key: string; bytes: number };
let database: Promise<IDBDatabase> | undefined;

function openCache(): Promise<IDBDatabase> {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('devpilot-git-history-cache', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('entries');
      request.result.createObjectStore('recency');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
  }).catch(error => { database = undefined; throw error; });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

class RecentEntries<T> {
  private readonly memory = new Map<string, T>();
  private memoryIndex: IndexEntry[] = [];

  constructor(private readonly scope: string, private readonly limit: number,
    private readonly byteLimit: number, private readonly size: (value: T) => number) {}

  private touch(index: IndexEntry[], key: string, bytes: number, evict: (key: string) => void) {
    const next = index.filter(entry => entry.key !== key);
    next.push({ key, bytes });
    let total = next.reduce((sum, entry) => sum + entry.bytes, 0);
    while (next.length > this.limit || total > this.byteLimit) {
      const oldest = next.shift()!;
      total -= oldest.bytes;
      evict(oldest.key);
    }
    return next;
  }

  async access(key: string, update?: (old?: T) => T): Promise<T | undefined> {
    try {
      const db = await openCache();
      // Serialize each touch, merge and eviction across tabs, without reading other patches.
      const tx = db.transaction(['entries', 'recency'], 'readwrite');
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      const entries = tx.objectStore('entries');
      const recency = tx.objectStore('recency');
      const id = [this.scope, key];
      const operation = async () => {
        const old = await result<T | undefined>(entries.get(id));
        const value = update ? update(old) : old;
        if (value === undefined) return;
        const bytes = this.size(value);
        if (bytes > this.byteLimit) return;
        const index: IndexEntry[] = await result(recency.get(this.scope)) ?? [];
        if (update) entries.put(value, id);
        recency.put(this.touch(index, key, bytes, victim => entries.delete([this.scope, victim])), this.scope);
        return value;
      };
      const [value] = await Promise.all([operation(), done]);
      return value;
    } catch {
      // Browsers with unavailable storage can still reuse entries during this session.
      const old = this.memory.get(key);
      const value = update ? update(old) : old;
      if (value === undefined) return;
      const bytes = this.size(value);
      if (bytes > this.byteLimit) return;
      this.memory.set(key, value);
      this.memoryIndex = this.touch(this.memoryIndex, key, bytes, victim => this.memory.delete(victim));
      return value;
    }
  }
}

export class GitHistoryCache {
  private readonly lists: RecentEntries<{ files: GitFileChange[] }>;
  private readonly diffs: RecentEntries<{ compact?: string; full?: string }>;

  constructor(account: string | null, project: string | null) {
    this.lists = new RecentEntries(JSON.stringify([account, project, 'lists']), 100, 4 * 1024 * 1024,
      value => value.files.reduce((sum, file) => sum + 64 + 2 * (file.path.length + file.status.length), 0));
    this.diffs = new RecentEntries(JSON.stringify([account, project, 'diffs']), 20, 16 * 1024 * 1024,
      value => 2 * ((value.compact?.length ?? 0) + (value.full?.length ?? 0)));
  }

  async changes(hash: string, signal: AbortSignal, load: () => Promise<{ files: GitFileChange[] }>) {
    const cached = await this.lists.access(hash);
    signal.throwIfAborted();
    if (cached) return cached;
    const value = await load();
    if (!signal.aborted && Array.isArray(value.files)) await this.lists.access(hash, () => value);
    return value;
  }

  async diff(hash: string, path: string, full: boolean, signal: AbortSignal, load: () => Promise<{ patch: string }>) {
    const key = hash + ':' + path;
    const mode = full ? 'full' : 'compact';
    const cached = (await this.diffs.access(key))?.[mode];
    signal.throwIfAborted();
    if (cached !== undefined) return { patch: cached };
    const value = await load();
    if (!signal.aborted && typeof value.patch === 'string') {
      await this.diffs.access(key, old => ({ ...old, [mode]: value.patch }));
    }
    return value;
  }
}
