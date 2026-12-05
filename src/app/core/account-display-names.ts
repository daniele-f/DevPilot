import { computed, effect, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { AUTH, type AccountDisplayName } from './auth';

type LoadState = AccountDisplayName | 'loading' | 'error';

function validName(name: string): boolean {
  return Boolean(name && name.length <= 80 && !/[\0\r\n]/.test(name));
}

@Injectable({ providedIn: 'root' })
export class AccountDisplayNames {
  private readonly auth = inject(AUTH);
  private readonly accountId = computed(() => this.auth?.recovery() ? null : this.auth?.user()?.id ?? null);
  private readonly revision = signal(0);
  private readonly state = linkedSignal<LoadState>(() => {
    this.accountId();
    this.revision();
    return 'loading';
  });
  readonly loading = computed(() => this.state() === 'loading');
  readonly failed = computed(() => this.state() === 'error');
  readonly editable = computed(() => {
    const state = this.state();
    return typeof state === 'object' && !state.readOnly;
  });
  readonly label = computed(() => {
    const state = this.state();
    return (typeof state === 'object' && state.name) ||
      this.auth?.user()?.email?.split('@')[0] || 'DevPilot account';
  });

  constructor() {
    effect(onCleanup => {
      const id = this.accountId();
      const revision = this.revision();
      if (!id) return;
      let active = true;
      onCleanup(() => { active = false; });
      void this.load(id, () => active && this.accountId() === id && this.revision() === revision);
    });
  }

  readonly retry = (): void => this.revision.update(value => value + 1);

  readonly save = async (value: string): Promise<void> => {
    const id = this.accountId();
    const previous = this.state();
    const name = value.trim();
    if (!id || typeof previous !== 'object' || previous.readOnly || !validName(name))
      throw new Error('Display name cannot be saved.');
    const saved = await this.auth.writeDisplayName(id, name);
    if (this.accountId() === id && this.state() === previous) this.state.set(saved);
  };

  private async load(id: string, current: () => boolean): Promise<void> {
    try {
      let saved = await this.auth.readDisplayName(id);
      if (!current()) return;
      if (!saved.readOnly) {
        const key = `devpilot-display-name:${this.auth.local ? 'local' : 'hosted'}:${encodeURIComponent(id)}`;
        let legacy: string | null = null;
        try { legacy = localStorage.getItem(key); } catch { /* Storage may be disabled. */ }
        const name = legacy?.trim() ?? '';
        if (!saved.name && validName(name)) {
          // A second browser may have set a name since the read. The server
          // returns the winner without ever replacing it during import.
          saved = await this.auth.writeDisplayName(id, name, true);
        }
        if (!current()) return;
        if (legacy !== null && saved.name) {
          try {
            if (localStorage.getItem(key) === legacy) localStorage.removeItem(key);
          } catch { /* The account copy still takes precedence. */ }
        }
      }
      this.state.set(saved);
    } catch {
      if (current()) this.state.set('error');
    }
  }
}
