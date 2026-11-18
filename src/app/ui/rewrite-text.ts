import { A11yModule } from '@angular/cdk/a11y';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { Component, DestroyRef, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { message } from '../core/store';
import { Icon } from './icon';

let nextBubbleId = 0;

@Component({
  selector: 'dp-rewrite-text',
  imports: [A11yModule, OverlayModule, Icon],
  template: `
    <ng-content />
    @if (client?.rewrite) {
      <button #trigger type="button" class="rewrite-trigger" cdkOverlayOrigin #origin="cdkOverlayOrigin"
        [attr.aria-label]="'Rewrite ' + label() + ' using AI'" title="Rewrite with AI"
        aria-haspopup="dialog" [attr.aria-expanded]="open()" [attr.aria-controls]="open() ? bubbleId : null"
        [disabled]="disabled() || working() || !projectId() || !text().trim()"
        (click)="rewrite()"><dp-icon name="sparkles" /></button>
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin"
        [cdkConnectedOverlayOpen]="open()" [cdkConnectedOverlayPositions]="positions"
        [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
        (detach)="cancel()" (overlayKeydown)="onOverlayKeydown($event)">
        <section class="rewrite-bubble" role="dialog" [id]="bubbleId" [attr.aria-label]="label() + ' AI rewrite'"
          cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown)="$event.stopPropagation()"
          (keydown.escape)="onOverlayKeydown($event)">
          <strong>Rewrite with AI</strong>
          <div class="rewrite-body" aria-live="polite" [attr.aria-busy]="working()">
            @if (working()) {
              <div class="rewrite-loading" role="status"><span class="rewrite-spinner" aria-hidden="true"></span>Rewriting your text...</div>
            } @else if (error()) {
              <p class="error" role="alert">{{error()}}</p>
              @if (previewContext(); as preview) { <a [href]="preview.mainUrl">Open main workspace</a> }
            } @else if (suggestion(); as preview) {
              <p class="rewrite-content">{{preview.text}}</p>
              @if (stale()) { <p class="muted" role="status">The original text changed. Cancel and rewrite your latest draft.</p> }
            }
          </div>
          <div class="rewrite-actions">
            @if (suggestion()) {
              <button type="button" class="secondary" [disabled]="disabled() || stale() || working()" (click)="accept()">Replace text</button>
            }
            <button type="button" class="text-button" cdkFocusInitial (click)="cancel()">Cancel</button>
          </div>
        </section>
      </ng-template>
    }
  `,
  styles: [`
    :host { display: block; position: relative; min-width: 0; width: 100%; }
    .rewrite-trigger { position: absolute; bottom: 6px; left: 8px; z-index: 3; display: grid; place-items: center; width: 28px; height: 28px; padding: 4px; border: 1px solid transparent; border-radius: 6px; background: var(--input); color: var(--ai-author); cursor: pointer; }
    .rewrite-trigger:hover:not(:disabled), .rewrite-trigger[aria-expanded="true"] { background: var(--hover); border-color: var(--border); }
    .rewrite-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .rewrite-bubble { display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; width: min(420px, calc(100vw - 24px)); max-height: min(480px, calc(100dvh - 24px)); padding: 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--raised); color: var(--text); box-shadow: var(--shadow); font-size: 14px; line-height: 1.6; font-weight: 400; }
    .rewrite-body { min-height: 0; overflow-y: auto; overscroll-behavior: contain; overflow-wrap: anywhere; }
    .rewrite-body p { margin: 0; }
    .rewrite-body p + p { margin-top: 10px; }
    .rewrite-content { white-space: pre-wrap; user-select: text; }
    .rewrite-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; flex-shrink: 0; }
    .rewrite-loading { display: flex; align-items: center; gap: 10px; padding: 6px 0; }
    .rewrite-spinner { width: 18px; height: 18px; flex-shrink: 0; border: 2px solid var(--border); border-top-color: var(--ai-author); border-radius: 50%; animation: rewrite-spin 800ms linear infinite; }
    @keyframes rewrite-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .rewrite-spinner { animation: none; } }
  `],
})
export class RewriteText {
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly previewContext = inject(PREVIEW_CONTEXT);
  readonly projectId = input('');
  readonly context = input('');
  readonly field = input.required<'title' | 'description' | 'criterion' | 'note'>();
  readonly label = input.required<string>();
  readonly text = input.required<string>();
  readonly disabled = input(false);
  readonly accepted = output<string>();
  readonly open = signal(false);
  readonly working = signal(false);
  readonly error = signal('');
  readonly suggestion = signal<{ text: string; original: string; context: string; project: string } | null>(null);
  readonly bubbleId = `rewrite-bubble-${++nextBubbleId}`;
  readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -8 },
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 8 },
  ];
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private requestId = 0;
  private destroyed = false;
  constructor() { inject(DestroyRef).onDestroy(() => { this.destroyed = true; this.requestId++; }); }
  stale(): boolean {
    const preview = this.suggestion();
    return !!preview && (preview.original !== this.text() || preview.context !== this.context() || preview.project !== this.projectId());
  }
  async rewrite(): Promise<void> {
    if (!this.client?.rewrite || this.disabled() || this.working() || !this.text().trim() || !this.projectId()) return;
    const original = this.text(), context = this.context(), project = this.projectId();
    const requestId = ++this.requestId;
    this.error.set(''); this.suggestion.set(null); this.open.set(true);
    if (this.previewContext()) {
      this.error.set('Live AI rewriting is unavailable in card previews. Use the main workspace to generate a rewrite.');
      return;
    }
    this.working.set(true);
    try {
      const result = await this.client.rewrite(project, this.field(), original);
      if (!this.destroyed && requestId === this.requestId) this.suggestion.set({ text: result.text, original, context, project });
    } catch (error) { if (!this.destroyed && requestId === this.requestId) this.error.set(message(error)); }
    finally { if (!this.destroyed) this.working.set(false); }
  }
  cancel(): void {
    this.requestId++;
    this.open.set(false); this.suggestion.set(null); this.error.set('');
    const trigger = this.trigger()?.nativeElement;
    const target = trigger && !trigger.disabled ? trigger : this.host.nativeElement.querySelector('textarea');
    target?.focus({ preventScroll: true });
  }
  onOverlayKeydown(event: Event): void {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') return;
    event.preventDefault(); event.stopPropagation(); this.cancel();
  }
  accept(): void {
    const preview = this.suggestion();
    if (!preview || this.disabled() || this.stale() || this.working()) return;
    this.cancel();
    this.accepted.emit(preview.text);
  }
}
