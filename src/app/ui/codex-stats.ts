import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, effect, inject, input, signal } from '@angular/core';
import { CODEX_RUNS, type CodexUsage } from '../core/codex-runs';

const minuteMs = 60_000;
const sampleStart = Math.floor(Date.now() / 1000);
const sampleUsage: CodexUsage = {
  fiveHour: { remainingPercent: 74, resetsAt: sampleStart + 2 * 3600 + 18 * 60 },
  weekly: { remainingPercent: 42, resetsAt: sampleStart + 3 * 86400 + 4 * 3600 + 12 * 60 },
};

@Component({
  selector: 'dp-codex-stats',
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet],
  template: `
    <section [attr.aria-label]="sample() ? 'Codex statistics, sample readings' : 'Codex statistics'">
      <dl>
        <ng-container [ngTemplateOutlet]="usageReading"
          [ngTemplateOutletContext]="{ $implicit: usage()?.fiveHour, label: '5-hour limit' }" />
        <ng-container [ngTemplateOutlet]="usageReading"
          [ngTemplateOutletContext]="{ $implicit: usage()?.weekly, label: 'Weekly limit' }" />
        <div class="cpu-reading">
          <dt>Codex CPU</dt>
          <dd>
            @if (cpu() === undefined) { <span class="muted">Loading…</span> }
            @else if (cpu() === null) { <span class="muted">Unavailable</span> }
            @else { <strong>{{ cpu() | number:'1.0-1' }}%</strong>&nbsp;<span class="muted">of host capacity</span> }
          </dd>
        </div>
      </dl>
    </section>
    <ng-template #usageReading let-window let-label="label">
      <div class="usage-reading">
        <dt>{{ label }}</dt>
        <dd>
          @if (usage() === undefined) { <span class="muted">Loading…</span> }
          @else if (window) { <strong>{{ window.remainingPercent }}% left</strong> }
          @else { <span class="muted">Unavailable</span> }
        </dd>
        @if (window) {
          <dd class="usage-detail">
            <div class="progress-track progress-track--usage" role="meter" [attr.aria-label]="label + ' remaining'"
              aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="window.remainingPercent">
              <span [style.width.%]="window.remainingPercent"></span>
            </div>
            <small class="reset-meta muted">
              @if (window.resetsAt) {
                <span>{{ resetCountdown(window.resetsAt) }}</span>
                <span>{{ window.resetsAt * 1000 | date:'MMM d, HH:mm' }}</span>
              }
              @else { Reset time unavailable }
            </small>
          </dd>
        }
      </div>
    </ng-template>
  `,
  styles: `
    :host { display: block; flex: none; }
    section { padding-inline: 12px; }
    dl { margin: 0; }
    .usage-reading, .cpu-reading { display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 10px 0; }
    dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
    dt, dd { font-size: 12px; }
    .usage-detail { grid-column: 1 / -1; }
    .usage-reading .progress-track { margin-block: 6px 4px; }
    .reset-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 3px 6px; font-size: 11px; text-align: start; }
    .cpu-reading { gap: 6px; border-block-start: 1px solid var(--border); }
  `,
})
export class CodexStats {
  private readonly client = inject(CODEX_RUNS, { optional: true });
  readonly sample = input(false);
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
      const update = () => this.now.set(Date.now());
      update();
      const timer = setInterval(update, 1000);
      onCleanup(() => clearInterval(timer));
    });
    effect(onCleanup => {
      if (this.sample()) return;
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
}
