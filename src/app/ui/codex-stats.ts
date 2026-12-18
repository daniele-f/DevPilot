import { LoadingDots } from './loading-dots';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { SettingsPreferences } from '../core/settings-preferences';
import { BreakpointObserver } from '@angular/cdk/layout';
import { type ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CODEX_RUNS, type CodexHostStats, type CodexUsage } from '../core/codex-runs';
import { defaultCodexStatsVisibility, type CodexStatsVisibility } from '../core/settings-preferences';

const minuteMs = 60_000;
const sampleStart = Math.floor(Date.now() / 1000);
const sampleUsage: CodexUsage = {
  fiveHour: { remainingPercent: 74, resetsAt: sampleStart + 2 * 3600 + 18 * 60 },
  weekly: { remainingPercent: 42, resetsAt: sampleStart + 3 * 86400 + 4 * 3600 + 12 * 60 },
};
const sampleWeeklyUsage: CodexUsage = { ...sampleUsage, fiveHour: null };
const sampleHostStats: CodexHostStats = { percent: 2.4, memoryBytes: 1_200_000_000 };

export function collapsedRemainingPercent(value: number): number {
  return Math.min(99, Math.max(0, Math.floor(value)));
}

@Component({
  selector: 'dp-codex-stats',
  imports: [LoadingDots, DatePipe, DecimalPipe, NgTemplateOutlet, OverlayModule],
  template: `
      @let ring = ringReading();
      <button #trigger type="button" class="stats-trigger" [class.is-collapsed]="collapsed()" cdkOverlayOrigin #origin="cdkOverlayOrigin"
        [attr.aria-label]="buttonLabel()" [attr.aria-expanded]="detailsOpen()"
        [attr.aria-controls]="detailsOpen() ? panelId() : null"
        [attr.aria-describedby]="tooltipOpen() ? panelId() + '-tooltip' : null"
        (pointerenter)="scheduleTooltip($event)" (pointerleave)="closeTooltip()" (pointercancel)="closeTooltip()"
        (click)="closeTooltip(); detailsOpen.set(!detailsOpen())" (keydown)="dismissOnEscape($event, trigger)">
        @if (visibility().limits) {
          @let limits = usage();
          @let fiveHour = limits?.fiveHour;
          @let weekly = limits?.weekly;
          @if (fiveHour || weekly) {
            <span class="stats-summary" aria-hidden="true">
              @if (fiveHour) {
                <span class="limit-summary">
                  <span>5h {{ fiveHour.remainingPercent }}%</span>
                  <span class="progress-track progress-track--usage"><span [style.width.%]="fiveHour.remainingPercent"></span></span>
                </span>
              }
              @if (weekly) {
                <span class="limit-summary">
                  <span>Weekly - {{ weekly.remainingPercent }}%@if (weeklyReset(); as reset) { <span class="weekly-reset"> · {{ reset }}</span> }</span>
                  <span class="progress-track progress-track--usage"><span [style.width.%]="weekly.remainingPercent"></span></span>
                </span>
              }
            </span>
            @if (ring) {
              <span class="stats-ring-wrap" aria-hidden="true">
                <span class="stats-ring" [style.--remaining]="ring.window.remainingPercent"></span>
                <span class="stats-ring-value">{{ collapsedRemainingPercent(ring.window.remainingPercent) }}</span>
              </span>
            }
          } @else {
            <span>Limits @if (limits === undefined) { <dp-loading-dots /> } @else { — }</span>
          }
        } @else { <span>Stats</span> }
      </button>
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin"
        [cdkConnectedOverlayOpen]="tooltipOpen()" [cdkConnectedOverlayPositions]="tooltipPositions"
        [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
        [cdkConnectedOverlayDisableClose]="true" (overlayKeydown)="dismissOnEscape($event, trigger)">
        @if (ring) {
          <div class="stats-panel stats-tooltip" role="tooltip" [id]="panelId() + '-tooltip'">
            {{ ring.label }} - {{ ring.window.remainingPercent }}% left
          </div>
        }
      </ng-template>
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin"
        [cdkConnectedOverlayOpen]="detailsOpen()" [cdkConnectedOverlayPositions]="positions"
        [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
        [cdkConnectedOverlayDisableClose]="true" (overlayOutsideClick)="detailsOpen.set(false)"
        (overlayKeydown)="dismissOnEscape($event, trigger)" (detach)="detailsOpen.set(false)">
        <div class="stats-panel" [id]="panelId()">
          <ng-container [ngTemplateOutlet]="readings" />
        </div>
      </ng-template>
    <ng-template #readings>
    <section [attr.aria-label]="sample() ? 'Codex statistics, sample readings' : 'Codex statistics'">
      <dl>
        @let visible = visibility();
        @if (visible.limits) {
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
        }
        @let host = hostStats();
        @let cpu = host?.percent;
        @let memory = host?.memoryBytes;
        @if (visible.cpu) {
          <div class="stat-reading">
            <dt>Codex CPU</dt>
            <dd>
              @if (host === undefined) { <span class="muted">Loading<dp-loading-dots /></span> }
              @else if (cpu == null) { <span class="muted">Unavailable</span> }
              @else { <strong>{{ cpu | number:'1.0-1' }}%</strong>&nbsp;<span class="muted">of host capacity</span> }
            </dd>
          </div>
        }
        @if (visible.memory) {
          <div class="stat-reading">
            <dt title="Estimated RAM in use. Shared memory can be counted more than once.">Codex memory</dt>
            <dd>
              @if (host === undefined) { <span class="muted">Loading<dp-loading-dots /></span> }
              @else if (memory == null) { <span class="muted">Unavailable</span> }
              @else if (memory >= 1_000_000_000) {
                <strong>{{ memory / 1_000_000_000 | number:'1.0-1' }} GB</strong>
              }
              @else { <strong>{{ memory / 1_000_000 | number:'1.0-1' }} MB</strong> }
            </dd>
          </div>
        }
      </dl>
    </section>
    </ng-template>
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
                @let resetTimestamp = window.resetsAt * 1000;
                <span>{{ resetTimestamp | date:timestampFormats(resetTimestamp).dateTime }}</span>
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
    .stats-trigger {
      display: flex; flex-wrap: wrap; justify-content: center; gap: 2px 8px;
      width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--border);
      border-radius: 8px; background: var(--panel); color: var(--text);
      font-size: 11px; font-variant-numeric: tabular-nums;
    }
    .stats-trigger span { white-space: nowrap; }
    .stats-trigger:hover, .stats-trigger[aria-expanded="true"] { background: var(--hover); }
    .stats-summary { display: flex; gap: 8px; width: 100%; }
    .limit-summary { flex: 1; display: grid; gap: 4px; text-align: center; }
    .weekly-reset { color: var(--muted); }
    .stats-ring {
      --ring-fill: var(--accent);
      --ring-track: var(--border);
      display: none; width: 26px; height: 26px; border-radius: 50%;
      background: conic-gradient(var(--ring-fill) calc(var(--remaining) * 3.6deg), var(--ring-track) 0);
      mask-image: radial-gradient(farthest-side, transparent calc(100% - 2.5px), black calc(100% - 2px));
    }
    .stats-ring-wrap { position: relative; display: none; width: 26px; height: 26px; }
    .stats-ring-value {
      position: absolute; inset: 0; display: grid; place-items: center;
      color: var(--muted);
      font-size: 10px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums;
    }
    @media (min-width: 761px) {
      .stats-trigger.is-collapsed { padding-inline: 2px; }
      .is-collapsed .stats-summary { display: none; }
      .is-collapsed .stats-ring-wrap { display: block; }
      .is-collapsed .stats-ring { display: block; }
    }
    @media (forced-colors: active) {
      .stats-ring { forced-color-adjust: none; --ring-fill: ButtonText; --ring-track: GrayText; }
    }
    .stats-panel {
      box-sizing: border-box; width: min(16rem, calc(100vw - 24px)); max-height: calc(100dvh - 24px);
      overflow: auto; overscroll-behavior: contain; padding: 6px;
      border: 1px solid var(--border); border-radius: 12px;
      background: var(--panel); color: var(--text); box-shadow: var(--shadow-compact);
    }
    .stats-tooltip {
      width: max-content; padding: 6px 10px; font-size: 12px;
      white-space: nowrap; pointer-events: none;
    }
    section { padding-inline: 12px; }
    dl { margin: 0; }
    .usage-reading, .stat-reading { display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 10px 0; }
    dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
    dt, dd { font-size: 12px; }
    .usage-detail { grid-column: 1 / -1; }
    .usage-reading .progress-track { margin-block: 6px 4px; }
    .reset-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 3px 6px; font-size: 11px; text-align: start; }
    .stat-reading { gap: 6px; }
    .stat-reading:not(:first-child) { border-block-start: 1px solid var(--border); }
  `,
})
export class CodexStats {
  protected readonly timestampFormats = inject(SettingsPreferences).timestampFormats;
  private readonly client = inject(CODEX_RUNS, { optional: true });
  private readonly desktop = toSignal(inject(BreakpointObserver).observe('(min-width: 761px)'));
  readonly sample = input<boolean | 'weekly-only'>(false);
  readonly collapsed = input(false);
  readonly panelId = input('codex-stats-panel');
  readonly visibility = input<CodexStatsVisibility>(defaultCodexStatsVisibility);
  protected readonly detailsOpen = signal(false);
  protected readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
  ];
  protected readonly tooltipPositions: ConnectedPosition[] = [
    { originX: 'end', originY: 'center', overlayX: 'start', overlayY: 'center', offsetX: 6 },
    ...this.positions,
  ];
  private readonly now = signal(Date.now());
  private readonly liveUsage = signal<CodexUsage | null | undefined>(undefined);
  private readonly liveHostStats = signal<CodexHostStats | null | undefined>(undefined);
  private readonly showUsage = computed(() => this.visibility().limits);
  private readonly showHostStats = computed(() => this.visibility().cpu || this.visibility().memory);
  protected readonly ringReading = computed(() => {
    const limits = this.showUsage() ? this.usage() : null;
    if (limits?.fiveHour) return { window: limits.fiveHour, label: '5-Hours' };
    return limits?.weekly ? { window: limits.weekly, label: 'Weekly' } : null;
  });
  private readonly tooltipAvailable = computed(() =>
    this.collapsed() && this.desktop()?.matches === true && this.ringReading() !== null && !this.detailsOpen());
  private readonly tooltipVisible = signal(false);
  protected readonly tooltipOpen = computed(() => this.tooltipAvailable() && this.tooltipVisible());
  private tooltipShowTimer?: ReturnType<typeof setTimeout>;

  protected collapsedRemainingPercent(value: number): number {
    return collapsedRemainingPercent(value);
  }

  protected scheduleTooltip(event: PointerEvent): void {
    if (event.pointerType === 'touch' || !this.tooltipAvailable()) return;
    if (this.tooltipOpen()) return;
    clearTimeout(this.tooltipShowTimer);
    this.tooltipShowTimer = setTimeout(() => this.tooltipVisible.set(true), 2000);
  }

  protected closeTooltip(): void {
    clearTimeout(this.tooltipShowTimer);
    this.tooltipVisible.set(false);
  }

  protected readonly buttonLabel = computed(() => {
    const label = this.sample() ? 'Codex stats, sample readings' : 'Codex stats';
    if (!this.showUsage()) return label;
    const limits = this.usage();
    if (limits === undefined) return `${label}, limits loading`;
    const readings = [label];
    if (limits?.fiveHour) readings.push(`5-hour limit ${limits.fiveHour.remainingPercent}% left`);
    if (limits?.weekly) {
      readings.push(`weekly limit ${limits.weekly.remainingPercent}% left`);
      const reset = this.weeklyReset();
      if (reset) readings.push(`resets in ${reset}`);
    }
    if (readings.length === 1) readings.push('limits unavailable');
    return readings.join(', ');
  });

  protected dismissOnEscape(event: KeyboardEvent, trigger: HTMLButtonElement): void {
    if (event.key !== 'Escape' || (!this.detailsOpen() && !this.tooltipOpen())) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeTooltip();
    if (!this.detailsOpen()) return;
    trigger.focus();
    this.detailsOpen.set(false);
  }

  protected usage() {
    const sample = this.sample();
    if (sample === 'weekly-only') return sampleWeeklyUsage;
    return sample ? sampleUsage : this.liveUsage();
  }
  protected hostStats() { return this.sample() ? sampleHostStats : this.liveHostStats(); }

  protected readonly weeklyReset = computed(() => {
    const timestamp = this.usage()?.weekly?.resetsAt;
    if (!timestamp || !Number.isFinite(timestamp)) return '';
    const minutes = (timestamp * 1000 - this.now()) / minuteMs;
    if (minutes <= 0) return '';
    if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d`;
    if (minutes >= 60) return `${Math.floor(minutes / 60)}h`;
    return `${Math.ceil(minutes)}m`;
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
    inject(DestroyRef).onDestroy(() => this.closeTooltip());
    effect(() => {
      if (!this.tooltipAvailable()) this.closeTooltip();
    });
    effect(onCleanup => {
      if (!this.showUsage() || (!this.detailsOpen() && !this.usage()?.weekly?.resetsAt)) return;
      const update = () => this.now.set(Date.now());
      update();
      const timer = setInterval(update, 1000);
      onCleanup(() => clearInterval(timer));
    });
    effect(onCleanup => {
      if (this.sample() || !this.showUsage()) return;
      this.liveUsage.set(undefined);
      const controller = new AbortController();
      const stop = this.poll<CodexUsage>(controller.signal, 30_000, async () =>
        (await this.client?.statsUsage?.(controller.signal)) ?? null, this.liveUsage.set);
      onCleanup(() => { controller.abort(); stop(); });
    });
    effect(onCleanup => {
      if (this.sample() || !this.showHostStats() || !this.detailsOpen()) return;
      this.liveHostStats.set(undefined);
      const controller = new AbortController();
      const stop = this.poll<CodexHostStats>(controller.signal, 3000, async () =>
        (await this.client?.statsCpu?.(controller.signal)) ?? null, this.liveHostStats.set);
      onCleanup(() => { controller.abort(); stop(); });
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
