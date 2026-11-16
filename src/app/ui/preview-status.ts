import { Component, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { PREVIEW_CONTEXT, PREVIEW_STATUS } from '../core/preview-context';
import { CodexRun } from '../core/codex-runs';
import { CodexStatusPill } from './codex-status-pill';
import { DOCUMENT } from '@angular/common';

@Component({
  selector: 'dp-preview-status',
  imports: [CodexStatusPill],
  template: `
    @if (status(); as current) {
      <div #pill popover="manual" class="preview-status" [class.at-bottom]="bottom() && !needsAttention()"
        [class.needs-attention]="needsAttention()"
        [style.left.px]="needsAttention() ? workspacePosition()?.left : null"
        [style.--workspace-top]="needsAttention() ? (workspacePosition()?.top ?? 8) + 'px' : null"
        [style.max-width.px]="needsAttention() ? workspacePosition()?.width : null"
        [style.max-height.px]="needsAttention() ? workspacePosition()?.height : null"
        (pointerenter)="moveAside()">
        @if (needsAttention()) {
          <div class="approval-notice" role="status">
            <span class="approval-icon" aria-hidden="true">!</span>
            <strong>{{needsApproval() ? 'Your approval is needed on source story' : 'Your input is needed on source story'}}</strong>
            <a class="source-story-button" [href]="sourceStoryUrl()">Open source story</a>
          </div>
        } @else {
          <dp-codex-status-pill [status]="current" />
        }
      </div>
    }
  `,
  styles: `
    .preview-status { position: fixed; inset: auto; top: max(8px, env(safe-area-inset-top)); left: 50%;
      transform: translateX(-50%); z-index: 2147483647; margin: 0; padding: 0;
      width: max-content; max-width: calc(100vw - 16px); border: 0; border-radius: 999px;
      background: var(--panel); color: var(--text); box-shadow: 0 2px 12px #0003; overflow: visible; }
    .preview-status.at-bottom { top: auto; bottom: max(8px, env(safe-area-inset-bottom)); }
    .preview-status.needs-attention { border: 2px solid var(--accent); border-radius: 14px;
      top: max(var(--workspace-top, 8px), env(safe-area-inset-top)); overflow: auto;
      background: var(--panel); color: var(--text); box-shadow: 0 4px 20px #0004; }
    .approval-notice { display: grid; grid-template-columns: 32px minmax(0, 1fr);
      align-items: center; gap: 12px; padding: 14px 20px; }
    .approval-icon { display: grid; place-items: center; flex: 0 0 32px; height: 32px;
      border-radius: 50%; background: var(--accent); color: var(--accent-ink); font-size: 22px; font-weight: 800; }
    .approval-notice strong { display: block; overflow-wrap: anywhere; font-size: 18px; line-height: 1.35; font-weight: 750; }
    .source-story-button { display: inline-flex; justify-content: center; align-items: center;
      grid-column: 1 / -1; justify-self: center;
      min-height: 44px; padding: 8px 14px; box-sizing: border-box;
      border-radius: 8px; background: var(--accent); color: var(--accent-ink);
      font-size: 14px; font-weight: 650; text-decoration: none; }
    .source-story-button:hover { text-decoration: underline; }
    .source-story-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .preview-status::backdrop { display: none; }
  `,
})
export class PreviewStatus {
  private readonly context = inject(PREVIEW_CONTEXT);
  private readonly document = inject(DOCUMENT);
  private readonly readStatus = inject(PREVIEW_STATUS);
  private readonly pill = viewChild<ElementRef<HTMLElement>>('pill');
  readonly status = signal<CodexRun['status'] | null>(null);
  readonly approval = signal(false);
  readonly needsApproval = computed(() => this.status() === 'waiting' && this.approval());
  readonly needsAttention = computed(() => this.status() === 'waiting' || this.status() === 'needs_input');
  readonly sourceStoryUrl = computed(() => {
    const preview = this.context();
    if (!preview) return null;
    const url = new URL(preview.mainUrl);
    url.searchParams.set('story', String(preview.cardNumber));
    return url.href;
  });
  readonly bottom = signal(false);
  readonly workspace = input<HTMLElement | null>(null);
  readonly workspacePosition = signal<{ left: number; top: number; width: number; height: number } | null>(null);

  moveAside(): void {
    if (!this.needsAttention()) this.bottom.update(value => !value);
  }

  constructor() {
    effect(onCleanup => {
      const workspace = this.workspace();
      const window = this.document.defaultView;
      if (!this.needsAttention() || !workspace || !window) return;
      const position = () => {
        const bounds = workspace.getBoundingClientRect();
        const viewport = this.document.documentElement;
        const left = Math.max(0, bounds.left), right = Math.min(viewport.clientWidth, bounds.right);
        const top = Math.max(0, bounds.top), bottom = Math.min(viewport.clientHeight, bounds.bottom);
        this.workspacePosition.set({ left: (left + right) / 2, top: top + 8,
          width: Math.max(1, right - left - 32), height: Math.max(1, bottom - top - 32) });
      };
      position();
      const observer = new ResizeObserver(position);
      observer.observe(workspace);
      window.addEventListener('resize', position);
      this.document.addEventListener('scroll', position, true);
      onCleanup(() => {
        observer.disconnect();
        window.removeEventListener('resize', position);
        this.document.removeEventListener('scroll', position, true);
      });
    });
    effect(onCleanup => {
      if (this.needsAttention()) { this.bottom.set(false); return; }
      if (!this.bottom()) return;
      const timer = setTimeout(() => this.bottom.set(false), 5000);
      onCleanup(() => clearTimeout(timer));
    });
    effect(onCleanup => {
      const preview = this.context();
      this.status.set(null);
      this.approval.set(false);
      this.bottom.set(false);
      if (!preview) return;
      let current = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const refresh = async () => {
        try {
          const value = await this.readStatus();
          if (current) {
            this.status.set(value?.status ?? null);
            this.approval.set(value?.approval ?? false);
          }
        } catch {
          // Never leave a stale "working" or "ready" claim after losing contact.
          if (current) {
            this.status.set(null);
            this.approval.set(false);
          }
        } finally {
          if (current) timer = setTimeout(() => void refresh(), 2000);
        }
      };
      void refresh();
      onCleanup(() => { current = false; clearTimeout(timer); });
    });
    effect(onCleanup => {
      // The manual popover uses the top layer, above sheets and modal dialogs,
      // without taking focus or blocking interaction with the preview.
      const element = this.pill()?.nativeElement;
      if (!element) return;
      if (!element.matches(':popover-open')) element.showPopover();
      // Top-layer elements stack in opening order. Keep the pill above a
      // dialog or popover opened after it, too.
      const keepAbove = (event: Event) => {
        const target = event.target;
        if (target instanceof HTMLElement && target !== element &&
            target.matches(':popover-open, dialog[open]')) {
          element.hidePopover();
          element.showPopover();
        }
      };
      this.document.addEventListener('toggle', keepAbove, true);
      onCleanup(() => this.document.removeEventListener('toggle', keepAbove, true));
    });
  }
}
