import { LoadingDots } from './loading-dots';
import { Component, input } from '@angular/core';
import { BrandLoader, type BrandLoaderSize } from './brand-loader';

export type LoadingPhase = 'idle' | 'pending' | 'success';

@Component({
  selector: 'dp-brand-loading-status',
  imports: [LoadingDots, BrandLoader],
  host: { '[class.loading-visible]': "phase() === 'pending'" },
  styles: `
    :host { display: contents; pointer-events: none; }
    :host(.loading-visible) { display: block; }
    :host(.session-loading) .loading-status, :host(.signin-loading) .loading-status, :host(.centered-loading) .loading-status {
      flex-direction: column; text-align: center;
    }
    :host(.signin-loading) .loading-status { position: relative; }
    :host(.signin-loading) .loading-label {
      position: absolute;
      inset-block-start: calc(100% + 8px);
      inset-inline: 0;
    }
    .loading-status { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--muted); }
  `,
  template: `
    <span class="sr-only" role="status">{{ phase() === 'pending' ? label() : '' }}</span>
    @if (phase() === 'pending') {
      @for (contextId of [context()]; track contextId) {
        <div class="loading-status" aria-hidden="true">
          <dp-brand-loader [size]="size()" />
          <span class="loading-label">{{ label() }}@if (showDots()) { <dp-loading-dots /> }</span>
        </div>
      }
    }
  `,
})
export class BrandLoadingStatus {
  readonly phase = input.required<LoadingPhase>();
  readonly label = input.required<string>();
  readonly showDots = input(false);
  readonly size = input<BrandLoaderSize>('standard');
  readonly context = input<string | null>(null);
}
