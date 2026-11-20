import { Component, ElementRef, afterRenderEffect, effect, inject, viewChild } from '@angular/core';
import { CardReferences } from './card-references';
import { BoardCardContent } from './board-card-content';
import { Icon } from './icon';

@Component({
  selector: 'dp-card-reference-preview',
  imports: [BoardCardContent, Icon],
  styleUrl: './story-open.css',
  template: `
    @if (references.preview(); as item) {
      <article #panel id="card-reference-preview" popover="manual" class="item-card card-reference-preview" role="dialog" aria-label="Story preview"
        (mouseenter)="references.keepOpen()" (mouseleave)="references.scheduleClose()"
        (focusin)="references.keepOpen()" (focusout)="references.scheduleClose()">
        <div class="card-open"><dp-board-card-content [item]="item" [preview]="true" /></div>
        <div class="card-preview-actions"><button type="button" class="story-open card-preview-open"
          (pointerdown)="$event.preventDefault()" (click)="references.openPreview()">Open story <dp-icon name="arrow" /></button></div>
      </article>
    }
  `,
})
export class CardReferencePreview {
  readonly references = inject(CardReferences);
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  constructor() {
    effect(() => {
      const active = this.references.active();
      if (active && (!this.references.preview() || !active.origin.nativeElement.isConnected)) this.references.close();
    });
    afterRenderEffect(() => {
      const panel = this.panel()?.nativeElement;
      const origin = this.references.active()?.origin.nativeElement;
      if (!panel || !origin?.isConnected) return;
      // The source checklist is also a native popover. Put this tooltip above it
      // in the top layer, then clamp the small card to the viewport.
      if (!panel.matches(':popover-open')) panel.showPopover();
      const rect = this.references.active()?.rect ?? origin.getBoundingClientRect();
      const width = panel.offsetWidth, height = panel.offsetHeight;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      const below = rect.bottom + 8;
      const top = below + height <= window.innerHeight - 12 ? below : Math.max(12, rect.top - height - 8);
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
    });
  }
}
