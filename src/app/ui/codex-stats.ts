import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, effect, inject, input, signal, viewChild } from '@angular/core';
import { CODEX_RUNS, type CodexUsage } from '../core/codex-runs';
import { Icon } from './icon';

const minuteMs = 60_000;
const sampleStart = Math.floor(Date.now() / 1000);
const sampleUsage: CodexUsage = {
  fiveHour: { remainingPercent: 74, resetsAt: sampleStart + 2 * 3600 + 18 * 60 },
  weekly: { remainingPercent: 42, resetsAt: sampleStart + 3 * 86400 + 4 * 3600 + 12 * 60 },
};

@Component({
  selector: 'dp-codex-stats',
  imports: [DatePipe, DecimalPipe, Icon, NgTemplateOutlet],
  host: { '(document:click)': 'dismissOutside($event)' },
  template: `
    <details #disclosure (toggle)="open.set(disclosure.open)"
      (keydown.escape)="dismissWithEscape($event, disclosure, trigger)">
      <summary #trigger class="secondary"><dp-icon name="sparkles" /> Codex stats</summary>
      <section aria-label="Codex statistics">
        @if (sample()) { <p class="sample-note muted">Sample data</p> }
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
          @if (window.resetsAt) {
            {{ resetCountdown(window.resetsAt) }}
            <span class="reset-date">{{ window.resetsAt * 1000 | date:'MMM d, HH:mm' }}</span>
          }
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
    .sample-note { margin: 8px 0 0; font-size: 12px; }
    dl { margin: 0; }
    dl > div { display: flex; gap: 8px; justify-content: space-between; padding: 10px 0; }
    dl > div + div { border-top: 1px solid var(--border); }
    dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
    dt, dd { font-size: 13px; }
    small { display: block; margin-top: 2px; }
    .reset-date { display: block; }
  `,
})
export class CodexStats {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly disclosure = viewChild.required<ElementRef<HTMLDetailsElement>>('disclosure');
  private readonly client = inject(CODEX_RUNS, { optional: true });
  readonly sample = input(false);
  protected readonly open = signal(false);
  private readonly now = signal(Date.now());
  private readonly liveUsage = signal<CodexUsage | null | undefined>(undefined);
  private readonly liveCpu = signal<number | null | undefined>(undefined);

  protected usage() { return this.sample() ? sampleUsage : this.liveUsage(); }
  protected cpu() { return this.sample() ? 2.4 : this.liveCpu(); }

  protected resetCountdown(resetsAt: number): string {
    const remainingMs = resetsAt * 1000 - this.now();
    if (remainingMs <= 0) return 'Reset time reached';
    if (remainingMs < minuteMs) return 'Resets in less than 1 min';
    const totalMinutes = Math.floor(remainingMs / minuteMs);
    const days = Math.floor(totalMinutes / (24 * 60));
    const hours = Math.floor(totalMinutes / 60) % 24;
    const minutes = totalMinutes % 60;
    const parts = [];
    if (days) parts.push(`${days}d`);
    if (hours) parts.push(`${hours}h`);
    if (minutes) parts.push(`${minutes}m`);
    return `Resets in ${parts.join(' ')}`;
  }

  constructor() {
    effect(onCleanup => {
      if (!this.open()) return;
      const update = () => this.now.set(Date.now());
      update();
      const timer = setInterval(update, 1000);
      onCleanup(() => clearInterval(timer));
    });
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
