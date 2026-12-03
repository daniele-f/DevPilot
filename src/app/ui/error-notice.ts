import { Component, computed, input, signal } from '@angular/core';
import { errorInfo } from '../core/error-info';
import { CardText } from './card-references';

@Component({
  selector: 'dp-error-notice',
  imports: [CardText],
  template: `
    <div class="error-notice" role="alert">
      <p class="error-explanation"><dp-card-text [compact]="true" [text]="info().summary" /></p>
      @if (info().recovery) { <p><strong>What to do:</strong> <dp-card-text [compact]="true" [text]="info().recovery || ''" /></p> }
      @if (info().details) {
        <details (toggle)="copied.set(false); copyFailed.set(false)">
          <summary>Technical details</summary>
          <pre tabindex="0">{{info().details}}</pre>
          <button type="button" class="secondary" (click)="copy()">Copy error details</button>
          @if (copied()) { <span role="status">Copied.</span> }
          @if (copyFailed()) { <span role="status">Couldn’t copy automatically. Select the details above and copy them manually.</span> }
        </details>
      }
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .error-notice { padding: 12px; border: 1px solid color-mix(in srgb, var(--error, #ef8888) 40%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--error, #ef8888) 7%, var(--panel, #151719)); color: var(--text, inherit); overflow-wrap: anywhere; font-size: 13px; line-height: 1.5; }
    p { margin: 0; white-space: pre-wrap; } p + p, details { margin-top: 10px; }
    .error-explanation { color: var(--error, #ef8888); }
    summary { cursor: pointer; width: fit-content; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 16rem; overflow: auto; font-size: 12px; user-select: text; }
    button { margin-right: 8px; } span { font-size: 12px; }
  `],
})
export class ErrorNotice {
  readonly error = input.required<string>();
  readonly context = input('');
  readonly info = computed(() => errorInfo(this.error(), this.context()));
  readonly copied = signal(false);
  readonly copyFailed = signal(false);
  private copyFallback(text: string): boolean {
    const focused = document.activeElement;
    const selection = document.getSelection();
    const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i).cloneRange()) : [];
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(field);
    try {
      field.focus({ preventScroll: true });
      field.select();
      return document.execCommand('copy');
    } catch { return false; }
    finally {
      field.remove();
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
      if (selection) { selection.removeAllRanges(); ranges.forEach(range => selection.addRange(range)); }
    }
  }
  async copy(): Promise<void> {
    this.copied.set(false); this.copyFailed.set(false);
    const info = this.info();
    const text = [info.summary, info.recovery, 'Technical details:', info.details].filter(Boolean).join('\n\n');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
    } catch {
      const copied = this.copyFallback(text);
      this.copied.set(copied); this.copyFailed.set(!copied);
    }
  }
}
