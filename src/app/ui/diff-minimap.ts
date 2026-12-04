import { afterRenderEffect, Component, ElementRef, inject, input, signal } from '@angular/core';

@Component({
  selector: 'dp-diff-minimap',
  host: {
    role: 'slider', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'File diff minimap',
    'aria-valuemin': '0', 'aria-valuemax': '100', '[attr.aria-valuenow]': 'percent()',
    '(keydown)': 'onKey($event)', '(pointerdown)': 'startDrag($event)', '(pointermove)': 'drag($event)',
    '(pointerup)': 'endDrag($event)',
  },
  template: `
    <svg viewBox="0 0 100 1000" preserveAspectRatio="none" aria-hidden="true">
      <path [attr.d]="paths()[0]" class="context" /><path [attr.d]="paths()[1]" class="added" />
      <path [attr.d]="paths()[2]" class="removed" />
    </svg>
    <div class="viewport" [style.top.%]="top()" [style.height.%]="height()"></div>
  `,
  styles: `
    :host { display: block; position: relative; flex: 0 0 clamp(28px, 5vw, 76px); border-inline-start: 1px solid var(--border); background: var(--bg); cursor: pointer; touch-action: none; overflow: hidden; }
    :host(:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; }
    svg { width: 100%; height: 100%; display: block; }
    path { stroke-width: 1px; vector-effect: non-scaling-stroke; }
    .context { stroke: var(--dim); opacity: .6; }
    .added { stroke: light-dark(#247443, #b2ec8c); }
    .removed { stroke: var(--error); }
    .viewport { position: absolute; inset-inline: 0; min-height: 2px; border: 1px solid var(--muted); background: color-mix(in srgb, var(--muted) 14%, transparent); pointer-events: none; }
  `,
})
export class DiffMinimap {
  readonly pane = input.required<HTMLElement>();
  readonly side = input<'unified' | 'left' | 'right'>('unified');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly paths = signal(['', '', '']);
  protected readonly top = signal(0);
  protected readonly height = signal(100);
  protected readonly percent = signal(0);
  private dragOffset = 0;

  constructor() {
    afterRenderEffect(cleanup => {
      const pane = this.pane();
      const side = this.side();
      const syncViewport = () => {
        const total = Math.max(1, pane.scrollHeight);
        this.top.set(100 * pane.scrollTop / total);
        this.height.set(100 * pane.clientHeight / total);
        this.percent.set(Math.round(100 * pane.scrollTop / Math.max(1, total - pane.clientHeight)));
      };
      const redraw = () => {
        const origin = pane.getBoundingClientRect().top - pane.scrollTop;
        const scale = 1000 / Math.max(1, pane.scrollHeight);
        const paths = ['', '', ''];
        const selector = side === 'unified' ? '.diff-line' : `.split-${side}[data-change]`;
        pane.querySelectorAll<HTMLElement>(selector).forEach(row => {
          const rect = row.getBoundingClientRect();
          const code = row.querySelector('code');
          const text = code?.textContent ?? '';
          const start = Math.min(75, text.length - text.trimStart().length);
          const end = Math.min(98, Math.max(start + 2, start + text.trim().length));
          const kind = row.dataset['change'];
          paths[kind === 'Added' ? 1 : kind === 'Removed' ? 2 : 0] +=
            `M${start + 1} ${((rect.top + rect.height / 2 - origin) * scale).toFixed(2)}H${end + 1}`;
        });
        this.paths.set(paths);
        syncViewport();
      };
      const resize = new ResizeObserver(redraw);
      const changes = new MutationObserver(redraw);
      resize.observe(pane);
      changes.observe(pane, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-change', 'data-wrap'] });
      pane.addEventListener('scroll', syncViewport, { passive: true });
      redraw();
      cleanup(() => {
        resize.disconnect();
        changes.disconnect();
        pane.removeEventListener('scroll', syncViewport);
      });
    });
  }

  private position(event: PointerEvent): number {
    const rect = this.host.getBoundingClientRect();
    return (event.clientY - rect.top) / Math.max(1, rect.height) * this.pane().scrollHeight;
  }

  protected startDrag(event: PointerEvent): void {
    if (event.button !== 0 || !event.isPrimary) return;
    const pane = this.pane();
    const offset = this.position(event) - pane.scrollTop;
    this.dragOffset = offset >= 0 && offset <= pane.clientHeight ? offset : pane.clientHeight / 2;
    this.host.setPointerCapture(event.pointerId);
    this.drag(event);
  }

  protected drag(event: PointerEvent): void {
    if (this.host.hasPointerCapture(event.pointerId)) this.pane().scrollTop = this.position(event) - this.dragOffset;
  }

  protected endDrag(event: PointerEvent): void {
    if (this.host.hasPointerCapture(event.pointerId)) this.host.releasePointerCapture(event.pointerId);
  }

  protected onKey(event: KeyboardEvent): void {
    const pane = this.pane();
    const steps: Record<string, number> = {
      PageDown: pane.clientHeight, PageUp: -pane.clientHeight,
      Home: -pane.scrollHeight, End: pane.scrollHeight,
    };
    if (!Object.hasOwn(steps, event.key)) return;
    event.preventDefault();
    pane.scrollTop += steps[event.key];
  }
}
