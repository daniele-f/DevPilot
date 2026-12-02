import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, HostListener, computed, inject, input, viewChild } from '@angular/core';
import { PREVIEW_CONTEXT, previewStoryUrl } from '../core/preview-context';
import { CardText, MarkdownLabel } from './card-references';

@Component({
  selector: 'dp-preview-badge',
  imports: [CardText, MarkdownLabel, NgTemplateOutlet],
  template: `
    @if (context(); as preview) {
      <ng-template #label>
        <span class="preview-id">Preview #{{preview.cardNumber}}</span>
        <span class="preview-title"><dp-card-text [text]="preview.cardTitle" [links]="false" /></span>
      </ng-template>
      @if (labelOnly()) {
        <div class="preview-label" [attr.title]="preview.cardTitle | markdownLabel">
          <ng-container [ngTemplateOutlet]="label" />
        </div>
      } @else {
        <details #disclosure>
          <summary class="preview-label" [attr.aria-label]="'Preview #' + preview.cardNumber + ': ' + (preview.cardTitle | markdownLabel) + ' details'" [attr.title]="'Preview #' + preview.cardNumber + ': ' + (preview.cardTitle | markdownLabel)">
            <ng-container [ngTemplateOutlet]="label" />
          </summary>
          <div class="preview-details">
            <p><dp-card-text [text]="preview.cardTitle" /></p>
            <a [href]="sourceStoryUrl()">Back to main <span aria-hidden="true">↗</span></a>
          </div>
        </details>
      }
    }
  `,
  styles: `
    :host { display: block; flex-shrink: 0; max-width: 100%; }
    :host:empty { display: none; }
    details { position: relative; }
    .preview-label { display: flex; align-items: center; gap: 6px;
      padding: 5px 9px; border: 1px solid var(--preview-border); border-radius: 999px;
      background: color-mix(in srgb, #fbbf24 13%, var(--panel)); box-shadow: var(--shadow-compact);
      color: var(--text); font-size: 12px; font-weight: 600; white-space: nowrap; }
    .preview-label::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: #d99a16; }
    .preview-label::before, .preview-id { flex-shrink: 0; }
    .preview-title { min-width: 0; max-width: 360px; overflow: hidden; text-overflow: ellipsis; }
    summary { cursor: pointer; list-style: none; }
    summary::-webkit-details-marker { display: none; }
    summary:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .preview-details { position: absolute; left: 50%; top: calc(100% + 10px); transform: translateX(-50%); z-index: 12;
      width: 280px; max-width: calc(100vw - 32px); padding: 16px; border: 1px solid var(--border);
      border-radius: 8px; background: var(--panel); color: var(--text); box-shadow: var(--shadow-compact);
      box-sizing: border-box; }
    :host(.at-bottom) .preview-details { top: auto; bottom: calc(100% + 10px); }
    p { margin: 0 0 12px; font-size: 14px; font-weight: 500; line-height: 1.5; overflow-wrap: anywhere; }
    a { color: var(--text); font-size: 13px; text-decoration: underline; text-underline-offset: 3px; }
  `,
})
export class PreviewBadge {
  readonly labelOnly = input(false);
  readonly context = inject(PREVIEW_CONTEXT);
  readonly sourceStoryUrl = computed(() => previewStoryUrl(this.context()));
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly disclosure = viewChild<ElementRef<HTMLDetailsElement>>('disclosure');

  @HostListener('document:click', ['$event'])
  outside(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  @HostListener('keydown.escape', ['$event'])
  escape(event: Event): void {
    const details = this.disclosure()?.nativeElement;
    if (!details?.open) return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
    details.querySelector('summary')?.focus();
  }

  private close(): void {
    const details = this.disclosure()?.nativeElement;
    if (details) details.open = false;
  }
}
