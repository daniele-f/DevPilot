import { Component, OnChanges, SimpleChanges, input, signal, viewChild } from '@angular/core';
import { BrandLoader, type BrandLoaderSize } from './brand-loader';

export type LoadingPhase = 'idle' | 'pending' | 'success';

@Component({
  selector: 'dp-brand-loading-status',
  imports: [BrandLoader],
  host: { '[class.loading-visible]': 'instances().length > 0' },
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
    <span class="sr-only" role="status">{{ instances().length && phase() === 'pending' ? label() : '' }}</span>
    @for (instance of instances(); track instance) {
      <div class="loading-status" aria-hidden="true">
        <dp-brand-loader #loader [size]="size()" />
        <span class="loading-label" [style.visibility]="phase() === 'pending' ? null : 'hidden'">{{ label() }}@if (showDots() && phase() === 'pending') { <span class="loading-dots" aria-hidden="true">…</span> }</span>
      </div>
    }
  `,
})
export class BrandLoadingStatus implements OnChanges {
  readonly phase = input.required<LoadingPhase>();
  readonly label = input.required<string>();
  readonly showDots = input(false);
  readonly size = input<BrandLoaderSize>('standard');
  readonly context = input<string | null>(null);
  protected readonly instances = signal<number[]>([]);
  private readonly loader = viewChild<BrandLoader>('loader');
  private generation = 0;

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['phase'] && !changes['context']) return;
    const generation = ++this.generation;
    if (this.phase() === 'pending') {
      this.instances.set([generation]);
      return;
    }
    const loader = this.loader();
    if (this.phase() !== 'success' || changes['context'] || !loader
      || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.instances.set([]);
      return;
    }
    const clear = () => {
      if (generation === this.generation) this.instances.set([]);
    };
    void loader.endAnimation().then(clear, clear);
  }
}
