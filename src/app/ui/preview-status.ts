import { Component, ElementRef, effect, inject, signal, viewChild } from '@angular/core';
import { PREVIEW_CONTEXT, PREVIEW_STATUS } from '../core/preview-context';
import { CodexRun } from '../core/codex-runs';
import { CodexStatusPill } from './codex-status-pill';
import { DOCUMENT } from '@angular/common';

@Component({
  selector: 'dp-preview-status',
  imports: [CodexStatusPill],
  template: `
    @if (status(); as current) {
      <div #pill popover="manual" class="preview-status" [class.at-bottom]="bottom()"
        (pointerenter)="bottom.set(!bottom())">
        <dp-codex-status-pill [status]="current" />
      </div>
    }
  `,
  styles: `
    .preview-status { position: fixed; inset: auto; top: max(8px, env(safe-area-inset-top)); left: 50%;
      transform: translateX(-50%); z-index: 2147483647; margin: 0; padding: 0;
      width: max-content; max-width: calc(100vw - 16px); border: 0; border-radius: 999px;
      background: var(--panel); color: var(--text); box-shadow: 0 2px 12px #0003; overflow: visible; }
    .preview-status.at-bottom { top: auto; bottom: max(8px, env(safe-area-inset-bottom)); }
    .preview-status::backdrop { display: none; }
  `,
})
export class PreviewStatus {
  private readonly context = inject(PREVIEW_CONTEXT);
  private readonly document = inject(DOCUMENT);
  private readonly readStatus = inject(PREVIEW_STATUS);
  private readonly pill = viewChild<ElementRef<HTMLElement>>('pill');
  readonly status = signal<CodexRun['status'] | null>(null);
  readonly bottom = signal(false);

  constructor() {
    effect(onCleanup => {
      if (!this.bottom()) return;
      const timer = setTimeout(() => this.bottom.set(false), 5000);
      onCleanup(() => clearTimeout(timer));
    });
    effect(onCleanup => {
      const preview = this.context();
      this.status.set(null);
      this.bottom.set(false);
      if (!preview) return;
      let current = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const refresh = async () => {
        try {
          const value = await this.readStatus();
          if (current) this.status.set(value?.status ?? null);
        } catch {
          // Never leave a stale "working" or "ready" claim after losing contact.
          if (current) this.status.set(null);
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
