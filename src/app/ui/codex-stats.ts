import { stagedPopup } from './staged-popup';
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
const sampleHostStats: CodexHostStats = { percent: 2.4, memoryBytes: 1_200_000_000, memoryPercent: 7.5 };

export function collapsedRemainingPercent(value: number): number {
  return Math.min(99, Math.max(0, Math.floor(value)));
}

@Component({
  selector: 'dp-codex-stats',
  imports: [LoadingDots, DatePipe, DecimalPipe, NgTemplateOutlet, OverlayModule],
  template: `
    @let ring = ringReading();
    @if (!compact() && hasSidebar()) {
      <div class="stats-body">
        <div class="stats-panel sidebar-panel">
          <ng-container [ngTemplateOutlet]="readings" [ngTemplateOutletContext]="{ $implicit: sidebarVisibility(), sidebar: true }" />
        </div>
      </div>
    } @else if (ring) {
      <button #trigger type="button" class="stats-trigger is-collapsed" cdkOverlayOrigin #origin="cdkOverlayOrigin"
        [attr.aria-expanded]="detailsOpen()" [attr.aria-controls]="detailsOpen() ? panelId() : null"
        [attr.aria-describedby]="tooltipOpen() ? panelId() + '-tooltip' : null"
        (pointerenter)="scheduleTooltip($event)" (pointerleave)="closeTooltip()" (pointercancel)="closeTooltip()"
        (click)="closeTooltip(); detailsPopup.set(!detailsOpen())" (keydown)="dismissOnEscape($event, trigger)">
        <span class="sr-only">Codex stats. {{ ring.label }}</span>
        <span class="stats-ring-wrap" aria-hidden="true">
          <span class="stats-ring" [style.--remaining]="ring.percent"></span>
          <span class="stats-ring-value">{{ ring.value }}</span>
        </span>
      </button>
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin"
        [cdkConnectedOverlayOpen]="tooltipOpen()" [cdkConnectedOverlayPositions]="tooltipPositions"
        [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
        [cdkConnectedOverlayDisableClose]="true" (overlayKeydown)="dismissOnEscape($event, trigger)">
        @if (ring) {
          <div class="stats-panel stats-tooltip" role="tooltip" [id]="panelId() + '-tooltip'">
            {{ ring.label }}
          </div>
        }
      </ng-template>
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin"
        [cdkConnectedOverlayOpen]="detailsPopup.mounted()" cdkConnectedOverlayTransformOriginOn=".staged-popup" [cdkConnectedOverlayPositions]="positions"
        [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="12"
        [cdkConnectedOverlayDisableClose]="true" (overlayOutsideClick)="detailsPopup.set(false)"
        (overlayKeydown)="dismissOnEscape($event, trigger)" (detach)="detailsPopup.set(false, true)">
        <div class="stats-panel staged-popup" [id]="panelId()" [attr.inert]="detailsOpen() ? null : ''"
          (transitionend)="detailsPopup.finish($event)">
          <ng-container [ngTemplateOutlet]="readings" [ngTemplateOutletContext]="{ $implicit: sidebarVisibility() }" />
        </div>
      </ng-template>
    }
    <ng-template #memoryValue let-bytes>
      @if (bytes >= 1_000_000_000) { {{ bytes / 1_000_000_000 | number:'1.0-1' }} GB }
      @else { {{ bytes / 1_000_000 | number:'1.0-1' }} MB }
    </ng-template>
    <ng-template #readings let-visible let-sidebar="sidebar">
    <section [class.popup-content]="!sidebar" [attr.aria-label]="sample() ? 'Codex statistics, sample readings' : 'Codex statistics'">
      <h2>Codex</h2>
      @if (visible.limits) {
        <div class="stats-metric" animate.enter="stats-enter" animate.leave="stats-leave">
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
                  [ngTemplateOutletContext]="{ $implicit: fiveHour, label: '5-hour limit', sidebar }" />
              }
              <ng-container [ngTemplateOutlet]="usageReading"
                [ngTemplateOutletContext]="{ $implicit: limits?.weekly, label: 'Weekly limit', sidebar }" />
            }
          </dl>
        </div>
      }
      @let host = hostStats();
      @let cpu = host?.percent;
      @let memory = host?.memoryBytes;
      @if (visible.cpu) {
        <div class="stats-metric" animate.enter="stats-enter" animate.leave="stats-leave">
          <dl>
            <div class="stat-reading">
              <dt>CPU</dt>
              <dd>
                @if (host === undefined) { <span class="muted">Loading<dp-loading-dots /></span> }
                @else if (cpu == null) { <span class="muted">Unavailable</span> }
                @else { <strong>{{ cpu | number:'1.0-1' }}%</strong>@if (!sidebar) {&nbsp;<span class="muted">of host capacity</span>} }
              </dd>
            </div>
          </dl>
        </div>
      }
      @if (visible.memory) {
        <div class="stats-metric" animate.enter="stats-enter" animate.leave="stats-leave">
          <dl>
            <div class="stat-reading">
              <dt title="Estimated RAM in use. Shared memory can be counted more than once.">RAM usage</dt>
              <dd>
                @if (host === undefined) { <span class="muted">Loading<dp-loading-dots /></span> }
                @else if (memory == null) { <span class="muted">Unavailable</span> }
                @else { <strong><ng-container [ngTemplateOutlet]="memoryValue" [ngTemplateOutletContext]="{ $implicit: memory }" /></strong> }
              </dd>
            </div>
          </dl>
        </div>
      }
    </section>
    </ng-template>
    <ng-template #usageReading let-window let-label="label" let-sidebar="sidebar">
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
                <span>{{ resetCountdown(window.resetsAt, sidebar) }}</span>
                @let resetTimestamp = window.resetsAt * 1000;
                @let formats = timestampFormats(resetTimestamp);
                <span [attr.title]="sidebar ? (resetTimestamp | date:formats.dateTime) : null">{{ resetTimestamp | date:(sidebar ? formats.shortDate : formats.dateTime) }}</span>
              }
              @else { Reset time unavailable }
            </small>
          </dd>
        }
      </div>
    </ng-template>
  `,
  styles: `
    :host { display: block; flex: none; min-width: 0; }
    @media (prefers-reduced-motion: no-preference) {
      :host(.stats-enter):has(.stats-body), :host(.stats-leave):has(.stats-body),
      :host(:not(.stats-enter):not(.stats-leave)) .sidebar-panel .stats-metric:is(.stats-enter, .stats-leave) {
        display: grid;
        overflow: clip;
        animation: stats-reveal 240ms ease-in-out both;
      }
      :host(.stats-leave):has(.stats-body),
      :host(:not(.stats-enter):not(.stats-leave)) .sidebar-panel .stats-metric.stats-leave {
        animation-direction: reverse;
        pointer-events: none;
      }
      .stats-body, .stats-metric > dl { min-height: 0; }
      @keyframes stats-reveal {
        from { grid-template-rows: 0fr; opacity: 0; transform: translateY(6px); }
        to { grid-template-rows: 1fr; opacity: 1; transform: translateY(0); }
      }
    }
    .stats-panel.sidebar-panel { width: 100%; max-height: none; }
    @media (max-height: 640px) {
      :host:has(.sidebar-panel) { max-height: 40dvh; overflow-y: auto; }
    }
    .stats-trigger {
      display: flex; flex-wrap: wrap; justify-content: center; gap: 9px;
      width: 100%; min-height: 34px; padding: 9px 8px; border: 1px solid var(--border);
      border-radius: 8px; background: var(--panel); color: var(--text);
      font-size: 12px; font-variant-numeric: tabular-nums;
    }
    button.stats-trigger:hover, button.stats-trigger[aria-expanded="true"] { background: var(--hover); }
    .stats-ring {
      --ring-fill: var(--accent);
      --ring-track: var(--border);
      display: none; width: 26px; height: 26px; border-radius: 50%;
      background: conic-gradient(var(--ring-fill) calc(var(--remaining, 0) * 3.6deg), var(--ring-track) 0);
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
      .is-collapsed { font-size: 11px; }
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
    h2 { padding-top: 6px; font-size: 14px; }
    dl { margin: 0; }
    .usage-reading, .stat-reading { display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 10px 0; }
    dd { margin: 0; text-align: end; font-variant-numeric: tabular-nums; }
    dt, dd { font-size: 12px; }
    .usage-detail { grid-column: 1 / -1; }
    .usage-reading .progress-track { margin-block: 6px 4px; }
    .reset-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 3px 6px; font-size: 11px; text-align: start; }
    .stat-reading { gap: 6px; grid-template-columns: minmax(min-content, 1fr) minmax(0, auto); }
    .stat-reading dd, .reset-meta { overflow-wrap: anywhere; }
    .stats-metric + .stats-metric .stat-reading { border-block-start: 1px solid var(--border); }
    .sidebar-panel section { padding-inline: 5px; }
    .sidebar-panel :is(.usage-reading, .stat-reading) {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 6px;
    }
    .sidebar-panel dt { white-space: nowrap; }
    .sidebar-panel dd:not(.usage-detail) {
      margin-inline-start: auto;
      white-space: nowrap;
    }
    .sidebar-panel .usage-detail { flex: 0 0 100%; min-width: 0; }
    .sidebar-panel .reset-meta {
      flex-wrap: nowrap;
      white-space: nowrap;
      column-gap: 4px;
    }
  `,
})
export class CodexStats {
  protected readonly timestampFormats = inject(SettingsPreferences).timestampFormats;
  private readonly client = inject(CODEX_RUNS, { optional: true });
  private readonly desktop = toSignal(inject(BreakpointObserver).observe('(min-width: 761px)'));
  readonly sample = input<boolean | 'weekly-only'>(false);
  readonly collapsed = input(false);
  readonly panelId = input('codex-stats-panel');
  readonly sidebarVisibility = input<CodexStatsVisibility>(defaultCodexStatsVisibility);
  protected readonly hasSidebar = computed(() => Object.values(this.sidebarVisibility()).some(Boolean));
  protected readonly compact = computed(() => this.collapsed() && this.desktop()?.matches === true);
  protected readonly detailsPopup = stagedPopup();
  protected readonly detailsOpen = this.detailsPopup.open;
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
  private readonly showUsage = computed(() => this.sidebarVisibility().limits);
  private readonly showHostStats = computed(() => {
    const visible = this.sidebarVisibility();
    return (visible.cpu || visible.memory) && (!this.compact() || !visible.limits || this.detailsOpen());
  });
  protected readonly ringReading = computed(() => {
    if (!this.compact() || !this.hasSidebar()) return null;
    const visible = this.sidebarVisibility();
    if (visible.limits) {
      const limits = this.usage();
      const percent = (limits?.fiveHour ?? limits?.weekly)?.remainingPercent;
      if (percent == null || !Number.isFinite(percent)) return this.missingRing('Limits', limits === undefined);
      const name = limits?.fiveHour ? '5-hour limit' : 'Weekly limit';
      return { percent, value: collapsedRemainingPercent(percent), label: name + ' - ' + percent + '% left' };
    }
    const host = this.hostStats();
    const percent = visible.cpu ? host?.percent : host?.memoryPercent;
    const name = visible.cpu ? 'CPU' : 'RAM';
    if (percent == null || !Number.isFinite(percent) || percent < 0) return this.missingRing(name, host === undefined);
    const precise = percent > 0 && percent < 0.1 ? '<0.1' : String(Number(percent.toFixed(1)));
    const label = visible.cpu ? 'Codex CPU - ' + precise + '% of host capacity'
      : 'Codex RAM - ' + precise + '% of physical RAM';
    return { percent: Math.min(100, percent), value: percent > 0 && percent < 1 ? '<1' : Math.round(percent), label };
  });

  private missingRing(metric: string, loading: boolean) {
    return { percent: null, value: loading ? '…' : '—', label: metric + (loading ? ' loading' : ' unavailable') };
  }

  private readonly tooltipAvailable = computed(() =>
    this.collapsed() && this.desktop()?.matches === true && this.ringReading() !== null && !this.detailsOpen());
  private readonly tooltipVisible = signal(false);
  protected readonly tooltipOpen = computed(() => this.tooltipAvailable() && this.tooltipVisible());
  private tooltipShowTimer?: ReturnType<typeof setTimeout>;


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

  protected dismissOnEscape(event: KeyboardEvent, trigger: HTMLButtonElement): void {
    if (event.key !== 'Escape' || (!this.detailsOpen() && !this.tooltipOpen())) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeTooltip();
    if (!this.detailsOpen()) return;
    trigger.focus();
    this.detailsPopup.set(false);
  }

  protected usage() {
    const sample = this.sample();
    if (sample === 'weekly-only') return sampleWeeklyUsage;
    return sample ? sampleUsage : this.liveUsage();
  }
  protected hostStats() { return this.sample() ? sampleHostStats : this.liveHostStats(); }

  protected resetCountdown(resetsAt: number, sidebar = false): string {
    const remainingMs = resetsAt * 1000 - this.now();
    if (remainingMs <= 0) return 'Reset time reached';
    if (remainingMs < minuteMs) return sidebar ? 'Resets in <1m' : 'Resets in less than 1 min';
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
      if (!this.compact() || !this.hasSidebar()) this.detailsPopup.set(false, true);
      if (!this.tooltipAvailable()) this.closeTooltip();
    });
    effect(onCleanup => {
      if (!this.showUsage() || (this.compact() && !this.detailsOpen())) return;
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
      if (this.sample() || !this.showHostStats()) return;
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
