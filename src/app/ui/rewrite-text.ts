import { A11yModule } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, ConnectedPosition, Overlay, OverlayModule } from '@angular/cdk/overlay';
import { DOCUMENT } from '@angular/common';
import { afterEveryRender, Component, computed, DestroyRef, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { CODEX_RUNS } from '../core/codex-runs';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { message } from '../core/store';
import { Icon } from './icon';
import { BrandLoadingStatus } from './brand-loading-status';
import { RewriteHighlight } from './rewrite-highlight';
import { appendAttachmentMarkdown, splitAttachmentMarkdown } from './attachment-markdown';

let nextBubbleId = 0;
const popupGap = 8;
const anchoredPositions: ConnectedPosition[] = [
  { originX: 'start', originY: 'top', overlayX: 'end', overlayY: 'top', offsetX: -popupGap },
  { originX: 'start', originY: 'center', overlayX: 'end', overlayY: 'center', offsetX: -popupGap },
  { originX: 'start', originY: 'bottom', overlayX: 'end', overlayY: 'bottom', offsetX: -popupGap },
  { originX: 'end', originY: 'top', overlayX: 'start', overlayY: 'top', offsetX: popupGap },
  { originX: 'end', originY: 'center', overlayX: 'start', overlayY: 'center', offsetX: popupGap },
  { originX: 'end', originY: 'bottom', overlayX: 'start', overlayY: 'bottom', offsetX: popupGap },
  { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: popupGap },
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: popupGap },
  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: popupGap },
  { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom', offsetY: -popupGap },
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -popupGap },
  { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -popupGap },
];

// getRandomValues also works on the local network's plain HTTP origin.
function generationId(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

@Component({
  selector: 'dp-rewrite-text',
  imports: [BrandLoadingStatus, A11yModule, OverlayModule, Icon, RewriteHighlight],
  host: { '[class.composer]': 'composer()' },
  template: `
    <div class="rewrite-field">
    <div cdkOverlayOrigin #origin="cdkOverlayOrigin"><ng-content /></div>
    <div [class.codex-composer-actions]="composer()">
    @if (client?.rewrite) {
      <button #trigger type="button" class="rewrite-trigger"
        [attr.aria-label]="'Rewrite ' + label() + ' using AI'"
        [title]="unchangedSinceConfirmation() ? 'Edit this text to use AI again.' : 'Rewrite with AI'"
        aria-haspopup="dialog" [attr.aria-expanded]="open()" [attr.aria-controls]="open() ? bubbleId : null"
        [disabled]="disabled() || working() || !projectId() || !rewriteDraft().text.trim() || unchangedSinceConfirmation()"
        (click)="rewrite()"><dp-icon name="sparkles" /></button>
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin"
        [cdkConnectedOverlayOpen]="open()" [cdkConnectedOverlayPositions]="positions"
        cdkConnectedOverlayUsePopover="inline" [cdkConnectedOverlayDisableClose]="true"
        [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
        [cdkConnectedOverlayFlexibleDimensions]="true" [cdkConnectedOverlayGrowAfterOpen]="true"
        [cdkConnectedOverlayMinHeight]="144"
        [cdkConnectedOverlayScrollStrategy]="scrollStrategy"
        (overlayKeydown)="onOverlayKeydown($event)">
        <section class="rewrite-bubble" role="dialog" [id]="bubbleId" [attr.aria-label]="label() + ' AI rewrite'"
          (wheel)="onPanelWheel($event)"
          cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown)="$event.stopPropagation()"
          (keydown.escape)="onOverlayKeydown($event)">
          <strong>Rewrite with AI</strong>
          <dp-brand-loading-status size="compact" [label]="'Rewriting ' + label()" [context]="context()"
            [phase]="working() ? 'pending' : suggestion() && !stale() ? 'success' : 'idle'" />
          <div class="rewrite-body" aria-live="polite" [attr.aria-busy]="working()" (wheel)="$event.stopPropagation()">
            @if (error()) {
              <p class="error" role="alert">{{error()}}</p>
              @if (previewContext(); as preview) { <a [href]="preview.mainUrl">Open main workspace</a> }
            } @else if (suggestion(); as preview) {
              @if (preview.title) { <strong>Suggested title</strong><p class="rewrite-content"><dp-rewrite-highlight original="" [text]="preview.title" [highlightAll]="true" /></p> }
              <p class="rewrite-content"><dp-rewrite-highlight [original]="preview.original" [text]="preview.text" /></p>
              @if (stale()) { <p class="muted" role="status">The original text changed. Cancel and rewrite your latest draft.</p> }
            }
          </div>
          <div class="rewrite-actions">
            @if (suggestion()) {
<button type="button" class="secondary" [disabled]="disabled() || stale() || working()" [title]="disabled() ? 'Unavailable because rewriting is disabled' : stale() ? 'This rewrite is no longer current' : working() ? 'Unavailable while the rewrite is being generated' : null" (click)="accept()">Replace text</button>
            }
            <button type="button" class="text-button" cdkFocusInitial (click)="cancel()">Cancel</button>
          </div>
        </section>
      </ng-template>
    }
    <ng-content select="[composer-control]" />
    </div>
    </div>
  `,
  styles: [`
    :host { display: block; position: relative; min-width: 0; width: 100%; }
    .rewrite-field { position: relative; }
    .rewrite-trigger { position: absolute; bottom: 6px; left: 8px; z-index: 3; display: grid; place-items: center; width: 28px; height: 28px; padding: 4px; border: 1px solid transparent; border-radius: 6px; background: var(--input); color: var(--ai-author); cursor: pointer; }
    .rewrite-trigger:hover:not(:disabled), .rewrite-trigger[aria-expanded="true"] { background: var(--hover); border-color: var(--border); }
    .rewrite-trigger:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    :host(.composer) .rewrite-trigger { position: static; flex: none; background: transparent; }
    .rewrite-bubble { display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; width: min(420px, calc(100vw - 24px)); max-height: min(480px, calc(100dvh - 24px), 100%); overflow: auto; padding: 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--raised); color: var(--text); box-shadow: var(--shadow); font-size: 14px; line-height: 1.6; font-weight: 400; }
    .rewrite-body { min-height: 0; overflow-y: auto; overscroll-behavior: contain; overflow-wrap: anywhere; }
    .rewrite-body p { margin: 0; }
    .rewrite-body p + p { margin-top: 10px; }
    .rewrite-content { white-space: pre-wrap; user-select: text; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--input); }
    .rewrite-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; flex-shrink: 0; }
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
  protected readonly rewriteDraft = computed(() => this.field() === 'title'
    ? { text: this.text(), images: [] } : splitAttachmentMarkdown(this.text()));
  readonly confirmedText = input<string | null>(null);
  private readonly lastConfirmation = signal<{ text: string; context: string; project: string; field: string } | null>(null);
  readonly disabled = input(false);
  readonly composer = input(false);
  readonly generateTitle = input(false);
  readonly acceptedTitle = output<string>();
  readonly accepted = output<string>();
  readonly panelWheel = output<WheelEvent>();
  readonly open = signal(false);
  readonly working = signal(false);
  readonly error = signal('');
  readonly suggestion = signal<{ text: string; title?: string; original: string; source: string; replacement: string; context: string; project: string } | null>(null);
  readonly bubbleId = `rewrite-bubble-${++nextBubbleId}`;
  readonly positions = anchoredPositions;
  readonly scrollStrategy = inject(Overlay).scrollStrategies.reposition({ scrollThrottle: 0 });
  private readonly connected = viewChild(CdkConnectedOverlay);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private dismissingPointer = false;
  private requestId = 0;
  private controller: AbortController | null = null;
  private generation: { project: string; id: string } | null = null;
  private destroyed = false;
  constructor() {
    // Capture before the sheet backdrop and underlying controls see a gesture.
    // Keep swallowing its mouse/click events after pointerdown removes the popup.
    const events = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'] as const;
    const outside = (event: Event) => {
      if (event.type === 'pointerdown') this.dismissingPointer = false;
      const inside = event.composedPath().some(node => node instanceof Element && node.id === this.bubbleId);
      const dismiss = this.open() && !inside;
      const finishingGesture = this.dismissingPointer
        && (event.type !== 'click' || (event as MouseEvent).detail > 0);
      if (!dismiss && !finishingGesture) return;
      if (event.type === 'pointerdown' || event.type === 'mousedown') this.dismissingPointer = true;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (dismiss) this.cancel();
      if (event.type === 'click') this.dismissingPointer = false;
    };
    for (const name of events) this.document.addEventListener(name, outside, true);
    inject(DestroyRef).onDestroy(() => {
      for (const name of events) this.document.removeEventListener(name, outside, true);
      this.destroyed = true; this.requestId++; void this.stopGeneration().catch(() => {});
    });
    afterEveryRender(() => {
      if (this.open()) this.connected()?.overlayRef?.updatePosition();
    });
  }
  stale(): boolean {
    const preview = this.suggestion();
    return !!preview && (preview.source !== this.text() || preview.context !== this.context() || preview.project !== this.projectId());
  }
  unchangedSinceConfirmation(): boolean {
    const local = this.lastConfirmation();
    const confirmed = this.confirmedText() ?? (local?.context === this.context()
      && local.project === this.projectId() && local.field === this.field() ? local.text : null);
    const normalize = (text: string) => text.trim().replace(/\s+/gu, ' ');
    return confirmed !== null && normalize(this.text()) === normalize(confirmed);
  }
  onPanelWheel(event: WheelEvent): void {
    // The top-layer popover is still a descendant of the story sheet in the DOM.
    event.stopPropagation();
    this.panelWheel.emit(event);
  }
  async rewrite(): Promise<void> {
    const { text: original, images } = this.rewriteDraft();
    if (!this.client?.rewrite || this.disabled() || this.working() || !original.trim() || !this.projectId() || this.unchangedSinceConfirmation()) return;
    const source = this.text(), field = this.field(), context = this.context(), project = this.projectId();
    const requestId = ++this.requestId;
    this.error.set(''); this.suggestion.set(null); this.open.set(true);
    this.working.set(true);
    const controller = this.controller = new AbortController();
    const generation = this.generation = { project, id: generationId() };
    try {
      const result = await this.client.rewrite(project, field, original, controller.signal, generation.id, this.generateTitle());
      if (this.destroyed || requestId !== this.requestId) return;
      const text = field === 'title' ? result.text : splitAttachmentMarkdown(result.text).text;
      if (!text.trim()) throw new Error('The rewrite did not return any text. Try again.');
      // Reuse the upload layout and restore the original references, never the model's.
      const replacement = appendAttachmentMarkdown(text, images);
      const maxLength = this.host.nativeElement.querySelector('textarea')?.maxLength ?? -1;
      if (images.length && maxLength >= 0 && replacement.length > maxLength) {
        throw new Error('The rewritten text and attached images exceed this field’s character limit. Try shortening the text first.');
      }
      this.suggestion.set({ text, title: result.title, original, source, replacement, context, project });
    } catch (error) { if (!this.destroyed && requestId === this.requestId) this.error.set(message(error)); }
    finally {
      if (!this.destroyed && requestId === this.requestId) { this.working.set(false); this.controller = null; this.generation = null; }
    }
  }
  cancel(): void {
    const requestId = ++this.requestId;
    const stopping = this.stopGeneration();
    this.open.set(false); this.suggestion.set(null); this.error.set('');
    void stopping.catch(error => {
      if (!this.destroyed && requestId === this.requestId) this.error.set(message(error));
    }).finally(() => {
      if (!this.destroyed && requestId === this.requestId) { this.working.set(false); this.restoreFocus(); }
    });
  }
  private stopGeneration(): Promise<void> {
    const generation = this.generation;
    this.generation = null;
    const stopping = generation && this.client?.cancelRewrite
      ? this.client.cancelRewrite(generation.project, generation.id) : Promise.resolve();
    this.controller?.abort(); this.controller = null;
    return stopping;
  }
  private restoreFocus(): void {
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
    this.lastConfirmation.set({ text: preview.replacement, context: this.context(), project: this.projectId(), field: this.field() });
    this.cancel();
    this.accepted.emit(preview.replacement);
    if (preview.title) this.acceptedTitle.emit(preview.title);
  }
}
