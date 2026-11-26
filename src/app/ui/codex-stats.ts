import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { CODEX_RUNS, type CodexHostStats, type CodexJobCounts, type CodexUsage } from '../core/codex-runs';

const minuteMs = 60_000;
const sampleStart = Math.floor(Date.now() / 1000);
const sampleUsage: CodexUsage = {
  fiveHour: { remainingPercent: 74, resetsAt: sampleStart + 2 * 3600 + 18 * 60 },
  weekly: { remainingPercent: 42, resetsAt: sampleStart + 3 * 86400 + 4 * 3600 + 12 * 60 },
};
const sampleHostStats: CodexHostStats = { percent: 2.4, memoryBytes: 1_200_000_000 };
const sampleJobs: CodexJobCounts = { running: 2, awaitingApproval: 1, needsInput: 1 };

@Component({
  selector: 'dp-codex-stats',
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet],
  template: `
    <section [attr.aria-label]="sample() ? 'Codex statistics, sample readings' : 'Codex statistics'">
      <dl>
        @let limits = usage();
        @if (limits === undefined) {
          <div class="usage-reading">
            <dt>Limit</dt>
            <dd class="muted"><span role="status" aria-label="Limit loading">Loading</span></dd>
          </div>
        } @else {
          @if (limits?.fiveHour; as fiveHour) {
            <ng-container [ngTemplateOutlet]="usageReading"
              [ngTemplateOutletContext]="{ $implicit: fiveHour, label: '5-hour limit' }" />
          }
          <ng-container [ngTemplateOutlet]="usageReading"
            [ngTemplateOutletContext]="{ $implicit: limits?.weekly, label: 'Weekly limit' }" />
        }
        @let host = hostStats();
        @let cpu = host?.percent;
        @let memory = host?.memoryBytes;
        <div class="stat-reading">
          <dt>Codex CPU</dt>
          <dd>
            @if (host === undefined) { <span class="muted">Loading…</span> }
            @else if (cpu == null) { <span class="muted">Unavailable</span> }
            @else { <strong>{{ cpu | number:'1.0-1' }}%</strong>&nbsp;<span class="muted">of host capacity</span> }
          </dd>
        </div>
        <div class="stat-reading">
          <dt title="Estimated RAM in use. Shared memory can be counted more than once.">Codex memory</dt>
          <dd>
            @if (host === undefined) { <span class="muted">Loading…</span> }
            @else if (memory == null) { <span class="muted">Unavailable</span> }
            @else if (memory >= 1_000_000_000) {
              <strong>{{ memory / 1_000_000_000 | number:'1.0-1' }} GB</strong>
            }
            @else { <strong>{{ memory / 1_000_000 | number:'1.0-1' }} MB</strong> }
          </dd>
        </div>
        <div class="stat-reading">
          <dt>DevPilot jobs</dt>
          <dd>{{ jobSummary() }}</dd>
        </div>
      </dl>
    </section>
    <ng-template #usageReading let-window let-label="label">
      <div class="usage-reading">
        <dt>{{ label }}</dt>
        <dd>
          @if (window) { <strong>{{ window.remainingPercent }}% left</strong> }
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
    .usage-reading, .stat-reading { display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 10px 0; }
    dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
    dt, dd { font-size: 12px; }
    .usage-detail { grid-column: 1 / -1; }
    .usage-reading .progress-track { margin-block: 6px 4px; }
    .reset-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 3px 6px; font-size: 11px; text-align: start; }
    .stat-reading { gap: 6px; border-block-start: 1px solid var(--border); }
    .stat-reading:last-child { grid-template-columns: auto minmax(0, 1fr); }
  `,
})
export class CodexStats {
  private readonly client = inject(CODEX_RUNS, { optional: true });
  readonly sample = input(false);
  readonly jobCounts = input<CodexJobCounts | null | undefined>();
  private readonly now = signal(Date.now());
  private readonly liveUsage = signal<CodexUsage | null | undefined>(undefined);
  private readonly liveHostStats = signal<CodexHostStats | null | undefined>(undefined);

  protected usage() { return this.sample() ? sampleUsage : this.liveUsage(); }
  protected hostStats() { return this.sample() ? sampleHostStats : this.liveHostStats(); }
  protected readonly jobSummary = computed(() => {
    const counts = this.sample() ? sampleJobs : this.jobCounts();
    if (counts === undefined) return 'Loading…';
    if (counts === null) return 'Unavailable';
    const parts = [];
    if (counts.running) parts.push(`${counts.running} running`);
    if (counts.awaitingApproval) parts.push(`${counts.awaitingApproval} awaiting approval`);
    if (counts.needsInput) parts.push(`${counts.needsInput} waiting for input`);
    return parts.join(' · ') || 'No active jobs';
  });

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
      this.liveHostStats.set(undefined);
      const controller = new AbortController();
      const stopUsage = this.poll<CodexUsage>(controller.signal, 30_000, async () =>
        (await this.client?.statsUsage?.(controller.signal)) ?? null, this.liveUsage.set);
      const stopHostStats = this.poll<CodexHostStats>(controller.signal, 3000, async () =>
        (await this.client?.statsCpu?.(controller.signal)) ?? null, this.liveHostStats.set);
      onCleanup(() => { controller.abort(); stopUsage(); stopHostStats(); });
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
