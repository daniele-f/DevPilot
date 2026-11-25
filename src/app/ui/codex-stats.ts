import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, effect, inject, input, signal, viewChild } from '@angular/core';
import { CODEX_RUNS, type CodexUsage } from '../core/codex-runs';
import { Icon } from './icon';

@Component({
  selector: 'dp-codex-stats',
  imports: [DatePipe, DecimalPipe, Icon, NgTemplateOutlet],
  host: { '(document:click)': 'dismissOutside($event)' },
  template: `
    <details #disclosure (toggle)="open.set(disclosure.open)"
      (keydown.escape)="dismissWithEscape($event, disclosure, trigger)">
      <summary #trigger class="secondary"><dp-icon name="sparkles" /> Codex stats</summary>
      <section aria-label="Codex statistics">
        <dl>
          <div>
            <dt>5-hour usage</dt>
            <dd><ng-container [ngTemplateOutlet]="usageReading"
              [ngTemplateOutletContext]="{ $implicit: usage()?.fiveHour }" /></dd>
          </div>
          <div>
            <dt>Weekly usage</dt>
            <dd><ng-container [ngTemplateOutlet]="usageReading"
              [ngTemplateOutletContext]="{ $implicit: usage()?.weekly }" /></dd>
          </div>
          <div>
            <dt>Codex CPU</dt>
            <dd>
              @if (cpu() === undefined) { <span class="muted">Loading…</span> }
              @else if (cpu() === null) { <span class="muted">Unavailable</span> }
              @else { <strong>{{ cpu() | number:'1.0-1' }}%</strong> <span class="muted">of host capacity</span> }
            </dd>
          </div>
        </dl>
      </section>
    </details>
    <ng-template #usageReading let-window>
      @if (usage() === undefined) { <span class="muted">Loading…</span> }
      @else if (window) {
        <strong>{{ window.remainingPercent }}% remaining</strong>
        <small class="muted">
          @if (window.resetsAt) { Resets {{ window.resetsAt * 1000 | date:'MMM d, HH:mm' }} }
          @else { Reset time unavailable }
        </small>
      } @else { <span class="muted">Unavailable</span> }
    </ng-template>
  `,
  styles: `
    :host { display: block; flex: none; }
    details { position: relative; }
    summary {
      display: flex; align-items: center; gap: 6px; padding: 6px 9px; min-height: 32px;
      border-radius: 7px; font-size: 13px; font-weight: 600;
      list-style: none; white-space: nowrap; cursor: pointer;
    }
    summary::-webkit-details-marker { display: none; }
    summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    summary dp-icon { width: 15px; height: 15px; }
    section {
      position: absolute; inset-block-start: calc(100% + 8px); inset-inline-end: 0; z-index: 1;
      box-sizing: border-box; width: min(17rem, calc(100vw - 2rem)); padding: 4px 12px;
      border: 1px solid var(--border); border-radius: 12px; background: var(--panel);
      box-shadow: var(--shadow-compact);
    }
    dl { margin: 0; }
    dl > div { display: flex; gap: 8px; justify-content: space-between; padding: 10px 0; }
    dl > div + div { border-top: 1px solid var(--border); }
    dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
    dt, dd { font-size: 13px; }
    small { display: block; margin-top: 2px; }
  `,
})
export class CodexStats {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly disclosure = viewChild.required<ElementRef<HTMLDetailsElement>>('disclosure');
  private readonly client = inject(CODEX_RUNS, { optional: true });
  readonly sample = input<{ usage: CodexUsage; cpu: number }>();
  protected readonly open = signal(false);
  private readonly liveUsage = signal<CodexUsage | null | undefined>(undefined);
  private readonly liveCpu = signal<number | null | undefined>(undefined);

  protected usage() { return this.sample()?.usage ?? this.liveUsage(); }
  protected cpu() { return this.sample()?.cpu ?? this.liveCpu(); }

  constructor() {
    effect(onCleanup => {
      if (!this.open() || this.sample()) return;
      this.liveUsage.set(undefined);
      this.liveCpu.set(undefined);
      const controller = new AbortController();
      const stopUsage = this.poll<CodexUsage>(controller.signal, 30_000, async () =>
        (await this.client?.statsUsage?.(controller.signal)) ?? null, this.liveUsage.set);
      const stopCpu = this.poll<number>(controller.signal, 3000, async () =>
        (await this.client?.statsCpu?.(controller.signal))?.percent ?? null, this.liveCpu.set);
      onCleanup(() => { controller.abort(); stopUsage(); stopCpu(); });
    });
  }

  private poll<T>(signal: AbortSignal, interval: number, read: () => Promise<T | null>, update: (value: T | null) => void) {
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const value = await read().catch(() => null);
      if (signal.aborted) return;
      update(value);
      timer = setTimeout(tick, interval);
    };
    void tick();
    return () => clearTimeout(timer);
  }

  protected dismissWithEscape(event: Event, disclosure: HTMLDetailsElement, trigger: HTMLElement): void {
    if (!disclosure.open) return;
    event.preventDefault();
    event.stopPropagation();
    disclosure.open = false;
    trigger.focus();
  }

  protected dismissOutside(event: MouseEvent): void {
    if (this.open() && !event.composedPath().includes(this.host.nativeElement)) {
      this.disclosure().nativeElement.open = false;
    }
  }
}
