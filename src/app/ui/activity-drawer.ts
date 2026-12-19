import { LoadingDots } from './loading-dots';
import { BrandLoadingStatus, LoadingPhase } from './brand-loading-status';
import { CardText, MarkdownLabel } from './card-references';
import { NoteContent } from './note-content';
import { ErrorNotice } from './error-notice';
import { A11yModule, CdkTrapFocus } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, afterNextRender, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { CODEX_RUNS, CodexOverview, CodexRun } from '../core/codex-runs';
import { Project, STATUSES } from '../core/models';
import { Icon } from './icon';
import { message } from '../core/store';

export interface ActivityGroup {
  key: 'action' | 'working' | 'preview' | 'review';
  title: string;
  entries: CodexOverview[];
}

@Component({
  selector: 'dp-activity-drawer',
  imports: [LoadingDots, BrandLoadingStatus, CardText, MarkdownLabel, NoteContent, ErrorNotice, A11yModule, Icon],
  templateUrl: './activity-drawer.html',
  styleUrls: ['./activity-drawer.css', './story-open.css'],
  host: { '(keydown.escape)': 'escape($event)' },
})
export class ActivityDrawer {
  private readonly document = inject(DOCUMENT);
  private readonly focusTrap = viewChild(CdkTrapFocus);
  private readonly client = inject(CODEX_RUNS, { optional: true });
  readonly groups = input.required<ActivityGroup[]>();
  readonly projects = input<Project[]>([]);
  readonly count = input(0);
  readonly busy = input(false);
  readonly approving = input('');
  readonly mergePhase = input<LoadingPhase>('idle');
  readonly error = input('');
  readonly canApprove = input.required<(run: CodexOverview) => boolean>();
  readonly close = output<void>();
  readonly openStory = output<CodexOverview>();
  readonly approve = output<CodexOverview>();
  readonly visibleGroups = computed(() => this.groups().filter(group => group.entries.length));
  readonly selected = signal<{ id: string; group: string; top: number } | null>(null);
  readonly detail = signal<CodexRun | null>(null);
  readonly loading = signal(false);
  readonly detailError = signal('');
  readonly selectedEntry = computed(() => {
    const selected = this.selected();
    return this.groups().find(group => group.key === selected?.group)?.entries.find(entry => entry.item.id === selected?.id) ?? null;
  });
  private hideTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    const opener = this.document.activeElement;
    // CDK auto-capture restores focus without preventScroll, pulling the page to the header.
    afterNextRender(() => this.focusTrap()?.focusTrap.focusInitialElement({ preventScroll: true }));
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.hideTimer);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    });
    effect(onCleanup => {
      const entry = this.selectedEntry();
      if (!entry || !this.client) { this.detail.set(null); this.loading.set(false); return; }
      let cancelled = false;
      this.loading.set(true);
      this.detailError.set('');
      void this.client.state(entry.item.id).then(run => {
        if (!cancelled) this.detail.set(run);
      }).catch(error => {
        if (!cancelled) this.detailError.set(message(error));
      }).finally(() => { if (!cancelled) this.loading.set(false); });
      onCleanup(() => { cancelled = true; });
    });
  }

  projectName(run: CodexOverview): string {
    return run.project_name ?? this.projects().find(project => project.id === run.item.project_id)?.name ?? 'Project';
  }
  status(run: CodexOverview): string { return STATUSES.find(status => status.id === run.item.status)?.label ?? run.item.status; }
  icon(key: string): string { return key === 'working' ? 'activity' : key === 'preview' ? 'expand' : key === 'review' ? 'check' : 'note'; }
  label(run: CodexOverview, key: string): string {
    return key === 'working' ? (run.status === 'starting' ? 'Starting agent' : 'Agent working')
      : key === 'preview' ? 'Preview live' : key === 'review' ? 'Ready for review'
      : run.approval ? 'Approval needed' : 'Your input is needed';
  }
  reviewHint(run: CodexOverview): string {
    if (!run.worktree) return 'Open the story to review and test the changes.';
    return this.canApprove()(run) ? 'Mark the tested story Done.' : 'Open the story to prepare and test this version.';
  }
  showDetails(entry: CodexOverview, group: string, element: HTMLElement): void {
    this.keepDetails();
    if (this.selected()?.id !== entry.item.id) { this.detail.set(null); this.detailError.set(''); }
    this.selected.set({ id: entry.item.id, group, top: Math.max(16, Math.min(element.getBoundingClientRect().top, window.innerHeight - 340)) });
  }
  keepDetails(): void { clearTimeout(this.hideTimer); }
  hideDetailsLater(): void { this.keepDetails(); this.hideTimer = setTimeout(() => this.selected.set(null), 180); }
  hideDetails(): void { this.keepDetails(); this.selected.set(null); }
  onFocusOut(event: FocusEvent): void {
    const target = event.relatedTarget;
    if (!(target instanceof HTMLElement) || !target.closest('.activity-entry, .activity-detail')) this.hideDetailsLater();
  }
  escape(event: Event): void {
    event.preventDefault(); event.stopPropagation();
    this.close.emit();
  }
}
