import { Injectable, computed, signal } from '@angular/core';
import type { CodexOverview } from './codex-runs';

export type BrowserNotificationKind = 'question' | 'approval' | 'failure' | 'review';
export interface BrowserNotificationPreferences {
  enabled: boolean;
  question: boolean;
  approval: boolean;
  failure: boolean;
  review: boolean;
}
export interface BrowserNotificationEntry {
  kind: BrowserNotificationKind;
  itemId: string;
  projectId: string;
  title: string;
  body: string;
  version: string;
}
export type BrowserNotificationPermission = 'unsupported' | 'default' | 'granted' | 'denied';

const STORAGE_KEY = 'devpilot-browser-notifications';
const CLAIMS_KEY = 'devpilot-browser-notification-claims';
const CHANNEL_NAME = 'devpilot-browser-notifications';
const CLAIM_TTL = 60 * 60 * 1000;
type DesktopNotify = (args: { kind: BrowserNotificationKind | 'check'; body: string; token: string }) => Promise<boolean>;
declare global {
  interface Window { __devpilotNotify?: DesktopNotify }
}
function desktopFailure(error: unknown): string {
  const stages: Record<string, string> = {
    registration: 'register the app with Windows', notifier: 'create the Windows notifier',
    settings: 'read Windows notification permissions', document: 'create the notification document',
    content: 'prepare the notification text', toast: 'create the notification',
    banner: 'request a Windows banner', activation: 'connect the notification click handler',
    delivery: 'send the notification to Windows',
  };
  const match = typeof error === 'string' && /^([a-z]+):(0x[0-9A-F]{8})$/.exec(error);
  if (match && Object.hasOwn(stages, match[1])) return `DevPilot could not ${stages[match[1]]} (${match[2]}).`;
  if (error === 'origin' || error === 'identity') return 'The desktop window or app identity was not recognized. Restart DevPilot from its launcher.';
  if (error === 'kind' || error === 'input') return 'The desktop app rejected the notification content.';
  return 'The desktop notification command failed. Restart DevPilot from its launcher and try again.';
}
const notificationTitles: Record<BrowserNotificationKind, string> = {
  approval: 'Approval needed',
  question: 'Question from Codex',
  failure: 'Codex run failed',
  review: 'Ready for review',
};

export const defaultBrowserNotificationPreferences: BrowserNotificationPreferences = {
  enabled: false, question: true, approval: true, failure: true, review: true,
};

function readPreferences(): BrowserNotificationPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<BrowserNotificationPreferences> | null;
    return {
      ...defaultBrowserNotificationPreferences,
      ...(saved && typeof saved === 'object' ? saved : {}),
    };
  } catch { return defaultBrowserNotificationPreferences; }
}

@Injectable({ providedIn: 'root' })
export class BrowserNotifications {
  private readonly native = globalThis.window?.__devpilotNotify;
  readonly desktop = !!this.native;
  private readonly clicks = new Map<string, () => void>();
  private readonly saved = signal<BrowserNotificationPreferences>(readPreferences());
  readonly preferences = this.saved.asReadonly();
  readonly permission = signal<BrowserNotificationPermission>(this.readPermission());
  private readonly nativeError = signal('');
  readonly permissionWarning = computed(() => {
    const permission = this.permission();
    if (this.desktop) {
      if (permission === 'denied') return 'Windows notifications are blocked. Check Settings → System → Notifications for DevPilot or DevPilot Dev.';
      if (permission === 'unsupported') return this.nativeError();
      return '';
    }
    if (permission === 'unsupported' && globalThis.isSecureContext === false) {
      return 'Browser notifications require HTTPS or a localhost address.';
    }
    if (permission === 'unsupported') return 'Browser notifications are not supported in this browser.';
    if (permission === 'denied') return 'Browser notifications are blocked. Allow them in your browser settings, then try again.';
    return '';
  });
  private readonly active = new Set<string>();
  private initialized = false;
  private readonly tabId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  private readonly channel: BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME);
  private openCard: ((itemId: string, projectId: string) => void | Promise<void>) | null = null;

  constructor() {
    if (this.native) {
      window.addEventListener('devpilot-toast', event => {
        const token = (event as CustomEvent<string>).detail;
        const open = this.clicks.get(token);
        this.clicks.delete(token);
        open?.();
      });
      if (this.saved().enabled) void this.sendNative('check');
    }
    this.channel?.addEventListener('message', event => {
      const key = event.data?.key;
      if (typeof key === 'string') this.active.add(key);
    });
  }

  private readPermission(): BrowserNotificationPermission {
    if (this.desktop) return 'default';
    if (globalThis.isSecureContext === false || typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission;
  }

  async setEnabled(enabled: boolean): Promise<boolean> {
    if (!enabled) { this.save({ enabled: false }); return true; }
    if (this.native) {
      const allowed = await this.sendNative('check');
      this.save({ enabled: allowed });
      return allowed;
    }
    const permission = this.readPermission();
    this.permission.set(permission);
    if (permission === 'unsupported') { this.save({ enabled: false }); return false; }
    if (permission === 'default') {
      try { this.permission.set(await Notification.requestPermission()); }
      catch { this.permission.set('denied'); }
    }
    const allowed = this.permission() === 'granted';
    this.save({ enabled: allowed });
    return allowed;
  }

  setKindEnabled(kind: BrowserNotificationKind, enabled: boolean): void { this.save({ [kind]: enabled }); }

  onCardOpen(callback: (itemId: string, projectId: string) => void | Promise<void>): () => void {
    this.openCard = callback;
    return () => { if (this.openCard === callback) this.openCard = null; };
  }

  reset(): void {
    this.clicks.clear();
    this.active.clear();
    this.initialized = false;
  }

  observe(entries: BrowserNotificationEntry[]): void {
    const current = new Set(entries.map(entry => `${entry.kind}:${entry.itemId}:${entry.version}`));
    if (!this.initialized) { this.initialized = true; this.active.clear(); current.forEach(key => this.active.add(key)); return; }
    const previous = new Set(this.active);
    this.active.clear();
    current.forEach(key => this.active.add(key));
    if (!this.saved().enabled || (!this.native && this.readPermission() !== 'granted')) return;
    for (const entry of entries) {
      const key = `${entry.kind}:${entry.itemId}:${entry.version}`;
      const previouslyActive = previous.has(key);
      if (previouslyActive || !this.saved()[entry.kind] || !this.claim(key)) continue;
      if (this.native) {
        void this.sendNative(entry.kind, entry.body, () => this.openCard?.(entry.itemId, entry.projectId));
        continue;
      }
      this.show(entry.title, { body: entry.body, tag: key, data: { itemId: entry.itemId, projectId: entry.projectId } },
        () => this.openCard?.(entry.itemId, entry.projectId));
    }
  }

  private async sendNative(kind: Parameters<DesktopNotify>[0]['kind'], body = '', open?: () => void): Promise<boolean> {
    const token = crypto.randomUUID().replaceAll('-', '');
    if (open) {
      if (this.clicks.size >= 128) this.clicks.delete(this.clicks.keys().next().value!);
      this.clicks.set(token, open);
    }
    try {
      const allowed = await this.native!({ kind, body: body.slice(0, 1000), token });
      this.permission.set(allowed ? 'granted' : 'denied');
      if (allowed) return true;
    } catch (error) {
      this.nativeError.set(desktopFailure(error));
      this.permission.set('unsupported');
    }
    this.clicks.delete(token);
    return false;
  }

  private save(change: Partial<BrowserNotificationPreferences>): void {
    const next = { ...this.saved(), ...change };
    this.saved.set(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* memory remains usable */ }
  }

  private claim(key: string): boolean {
    try {
      const now = Date.now();
      const saved = JSON.parse(localStorage.getItem(CLAIMS_KEY) ?? '{}') as Record<string, { tabId: string; at: number }>;
      for (const [entry, claim] of Object.entries(saved)) if (now - claim.at > CLAIM_TTL) delete saved[entry];
      if (saved[key] && now - saved[key].at <= CLAIM_TTL) return false;
      saved[key] = { tabId: this.tabId, at: now };
      localStorage.setItem(CLAIMS_KEY, JSON.stringify(saved));
      this.channel?.postMessage({ key });
      return true;
    } catch { return true; }
  }

  private show(title: string, options: NotificationOptions, openCard?: () => void): Notification {
    const notification = new Notification(title, options);
    notification.onclick = () => {
      window.focus();
      openCard?.();
      notification.close();
    };
    return notification;
  }

  static entries(runs: CodexOverview[]): BrowserNotificationEntry[] {
    return runs.flatMap<BrowserNotificationEntry>(run => {
      const item = run.item;
      const base = { itemId: item.id, projectId: item.project_id, version: `${item.updated_at}:${run.status}:${run.approval}` };
      if (run.approval) return [{ ...base, kind: 'approval', title: notificationTitles.approval, body: `${item.title} is waiting for approval.` }];
      if (run.status === 'waiting' || run.status === 'needs_input') return [{ ...base, kind: 'question', title: notificationTitles.question, body: `${item.title} needs your answer.` }];
      if (run.status === 'failed') return [{ ...base, kind: 'failure', title: notificationTitles.failure, body: `${item.title} needs your attention.` }];
      if (item.status === 'testing') return [{ ...base, kind: 'review', title: notificationTitles.review, body: `${item.title} is ready for your review.` }];
      return [];
    });
  }
}
