import { SettingsPreferences } from '../core/settings-preferences';
import { LoadingDots } from './loading-dots';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { Component, computed, DestroyRef, effect, ElementRef, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import type { OnChanges, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { STATUSES } from '../core/models';
import { REPOSITORY } from '../core/repository';
import { message } from '../core/store';
import type { CurrentPlanningStory, Milestone, ProjectPlanningState, ProjectRelease, ReleaseCi, ReleasePreview } from '../core/project-planning';
import { ConfirmationOptions } from './confirmation-options';
import { ErrorNotice } from './error-notice';
import { Icon } from './icon';

export type PlanningView = 'milestones' | 'done' | 'releases';
type DoneFilter = 'all' | 'awaiting' | 'published';
const defaultDoneFilter: DoneFilter = 'awaiting';
const emptyState: ProjectPlanningState = { milestones: [], stories: [], releases: [], draft: null };
const confirmed = (story: CurrentPlanningStory) => story.status !== 'ideas' && story.status !== 'brainstorm';

@Component({
  selector: 'dp-project-planning',
  imports: [LoadingDots, A11yModule, ConfirmationOptions, DatePipe, ErrorNotice, FormsModule, Icon, NgTemplateOutlet],
  templateUrl: './project-planning.html',
  styleUrl: './project-planning.css',
})
export class ProjectPlanningPanel implements OnChanges {
  protected readonly timestampFormats = inject(SettingsPreferences).timestampFormats;
  private readonly api = inject(REPOSITORY).planning!;
  readonly projectId = input.required<string>();
  readonly projectName = input.required<string>();
  readonly view = input.required<PlanningView>();
  readonly boardRevision = input.required<number>();
  readonly canPublish = input(true);
  readonly showView = output<PlanningView>();
  readonly openStory = output<string>();
  readonly addIdea = output<string>();
  readonly published = output<void>();

  readonly state = signal(emptyState);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly problem = signal('');
  readonly previewProblem = signal('');
  readonly milestoneId = signal<string | null>(null);
  readonly releaseId = signal<string | null>(null);
  readonly editing = signal<'new' | 'edit' | null>(null);
  readonly linking = signal(false);
  readonly previewOpen = signal(false);
  readonly preview = signal<ReleasePreview | null>(null);
  readonly releaseVersion = signal('');
  readonly versionChanged = computed(() => {
    const draft = this.preview();
    return this.releaseVersion() !== (draft?.requested_version ?? draft?.version ?? '');
  });
  readonly reviewedConflict = signal(false);
  readonly resolvingConflict = signal(false);
  readonly cancelingRecovery = signal(false);
  readonly filter = signal<DoneFilter>(defaultDoneFilter);
  readonly commit = signal<{ subject: string; summary: string } | null>(null);
  readonly ciDetails = signal(false);
  readonly ciFixing = signal(false);
  readonly ciLabels: Record<ReleaseCi['status'], string> = {
    waiting: 'Waiting for CI', running: 'CI running', passed: 'CI passed', failed: 'CI failed',
    missing: 'No CI run found', unavailable: 'CI status unavailable',
  };
  readonly statuses = STATUSES;
  name = '';
  goal = '';
  storyToLink = '';
  notes = '';
  private readVersion = 0;
  private recoveryRequest?: AbortController;
  private readonly previewHeading = viewChild<ElementRef<HTMLElement>>('previewHeading');

  readonly milestone = computed(() => this.state().milestones.find(row => row.id === this.milestoneId()));
  readonly release = computed(() => this.state().releases.find(row => row.id === this.releaseId()));
  readonly linked = computed(() => this.state().stories.filter(story => story.milestone?.id === this.milestoneId()));
  readonly confirmed = computed(() => this.linked().filter(confirmed));
  readonly rough = computed(() => this.linked().filter(story => !confirmed(story)));
  readonly linkable = computed(() => this.state().stories.filter(story => !story.milestone && !story.archived_at));
  readonly milestoneReleases = computed(() => this.state().releases
    .map(release => ({ release, count: release.stories.filter(story => story.milestone?.id === this.milestoneId()).length }))
    .filter(row => row.count > 0));
  readonly doneStories = computed(() => this.state().stories.filter(story => story.status === 'done' &&
    (this.filter() === 'all' || (this.filter() === 'published' ? !!story.release_id : !story.release_id))));
  readonly activeMilestones = computed(() => this.milestoneRows(false));
  readonly completedMilestones = computed(() => this.milestoneRows(true));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.recoveryRequest?.abort());
    effect(() => {
      this.boardRevision();
      const id = this.projectId();
      untracked(() => void this.refresh(id));
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['view'] && this.view() === 'done') {
      this.filter.set(defaultDoneFilter);
    }
  }

  private milestoneRows(completed: boolean) {
    const { milestones, stories } = this.state();
    return milestones.filter(row => Boolean(row.completed_at) === completed).map(milestone => {
      const linked = stories.filter(story => story.milestone?.id === milestone.id);
      const scoped = linked.filter(confirmed);
      const next = ['testing', 'in_progress', 'todo', 'brainstorm', 'ideas']
        .map(status => linked.find(story => story.status === status && !story.archived_at)).find(Boolean);
      return { milestone, total: scoped.length, accepted: scoped.filter(story => story.status === 'done').length,
        published: scoped.filter(story => story.release_id).length, next };
    });
  }

  async refresh(projectId = this.projectId()): Promise<void> {
    const version = ++this.readVersion;
    try {
      const result = await this.api.read(projectId);
      if (version === this.readVersion) {
        this.state.set(result);
        if (this.loading() && result.draft && this.canPublish()) {
          this.setPreview(result.draft);
          this.notes = result.draft.notes;
        } else if (result.draft && result.draft.token === this.preview()?.token) {
          this.preview.update(draft => draft ? { ...draft, ci: result.draft?.ci, ci_required: result.draft?.ci_required } : draft);
        }
      }
    } catch (error) {
      if (version === this.readVersion) this.problem.set(message(error));
    } finally {
      if (version === this.readVersion) this.loading.set(false);
    }
  }

  label(story: CurrentPlanningStory): string {
    return this.statuses.find(status => status.id === story.status)?.label ?? story.status;
  }

  confirmedProgress(id: string): string {
    const row = [...this.activeMilestones(), ...this.completedMilestones()].find(row => row.milestone.id === id);
    return row ? `${row.accepted} of ${row.total} confirmed accepted · ${row.published} published` : '';
  }

  hasStory(id: string): boolean {
    return this.state().stories.some(story => story.id === id);
  }

  releaseName(id: string): string {
    const record = this.state().releases.find(release => release.id === id);
    return record ? this.releaseLabel(record) : 'Published release';
  }

  releaseLabel(record: ProjectRelease): string {
    return `Release ${record.version ?? record.number}`;
  }

  openRelease(id: string, showCi = false): void {
    this.releaseId.set(id);
    this.commit.set(null);
    this.ciDetails.set(showCi);
    this.showView.emit('releases');
  }

  showCi(record: ProjectRelease, detail: boolean): void {
    if (!detail) this.openRelease(record.id, true);
    else this.ciDetails.update(open => !open);
  }

  ciLabel(status: ReleaseCi['status']): string {
    return this.ciLabels[status];
  }

  async fixCi(record: ProjectRelease): Promise<void> {
    if (!this.canPublish() || this.busy()) return;
    this.ciFixing.set(true);
    try {
      await this.perform(async () => {
        const { item_id } = await this.api.fixReleaseCi(this.projectId(), record.id);
        await this.refresh();
        this.openStory.emit(item_id);
      });
    } finally { this.ciFixing.set(false); }
  }

  async recheckCi(record: ProjectRelease): Promise<void> {
    if (!this.canPublish()) return;
    await this.perform(async () => {
      await this.api.recheckReleaseCi(this.projectId(), record.id);
      await this.refresh();
    });
  }

  editMilestone(milestone?: Milestone): void {
    this.name = milestone?.name ?? '';
    this.goal = milestone?.goal ?? '';
    this.editing.set(milestone ? 'edit' : 'new');
  }

  async saveMilestone(): Promise<void> {
    await this.perform(async () => {
      const id = this.editing() === 'edit' ? this.milestoneId() ?? undefined : undefined;
      const saved = await this.api.saveMilestone(this.projectId(), { name: this.name, goal: this.goal }, id);
      this.editing.set(null);
      this.milestoneId.set(saved.id);
      await this.refresh();
    });
  }

  async completeMilestone(id: string): Promise<void> {
    await this.perform(async () => {
      await this.api.saveMilestone(this.projectId(), { complete: true }, id);
      await this.refresh();
    });
  }

  async linkStory(event: Event, milestoneId: string): Promise<void> {
    event.preventDefault();
    await this.perform(async () => {
      await this.api.link(this.projectId(), this.storyToLink, milestoneId);
      this.storyToLink = '';
      this.linking.set(false);
      await this.refresh();
    });
  }

  async prepare(refresh = false): Promise<void> {
    this.previewOpen.set(true);
    this.previewProblem.set('');
    this.reviewedConflict.set(false);
    if (!refresh) this.setPreview(null);
    await this.perform(async () => {
      const previous = this.preview();
      const version = this.versionChanged() ? this.releaseVersion() || undefined : previous?.requested_version;
      const result = await this.api.preview(this.projectId(), version);
      if (!refresh || !previous || this.notes === previous.notes) this.notes = result.notes;
      this.setPreview(result);
    }, this.previewProblem);
  }

  async cancelPreview(): Promise<void> {
    if (this.busy()) return;
    const draft = this.preview();
    await this.perform(async () => {
      if (draft) await this.api.cancel(this.projectId(), draft.token);
      this.previewOpen.set(false);
      this.setPreview(null);
    }, this.previewProblem);
  }

  async resolveConflict(): Promise<void> {
    const draft = this.preview();
    if (this.busy() || this.versionChanged() || !this.canPublish() || !draft?.conflict?.review_ref) return;
    await this.perform(async () => {
      const request = new AbortController();
      this.recoveryRequest = request;
      this.resolvingConflict.set(true);
      try {
        const result = await this.api.resolve(this.projectId(), draft.token, request.signal);
        if (this.notes === draft.notes) this.notes = result.notes;
        this.setPreview(result);
        if (!result.conflict?.review_ref) this.previewHeading()?.nativeElement.focus();
      } catch (error) {
        if (!request.signal.aborted) throw error;
      } finally {
        this.recoveryRequest = undefined;
        this.resolvingConflict.set(false);
      }
    }, this.previewProblem);
  }

  async cancelRecovery(): Promise<void> {
    const draft = this.preview();
    if (!draft || !this.resolvingConflict() || this.cancelingRecovery()) return;
    this.cancelingRecovery.set(true);
    try { await this.api.cancelRecovery(this.projectId(), draft.token); }
    catch (error) { this.previewProblem.set(message(error)); }
    finally { this.cancelingRecovery.set(false); }
  }

  reviewStory(id: string): void {
    if (this.resolvingConflict()) return;
    this.previewOpen.set(false);
    this.openStory.emit(id);
  }

  async publish(): Promise<void> {
    const draft = this.preview();
    if (!draft?.ready || !draft.commit || this.versionChanged() || (draft.ci_required && draft.ci?.status !== 'passed')) return;
    await this.perform(async () => {
      const release = await this.api.publish(this.projectId(), draft.token, this.notes);
      this.previewOpen.set(false);
      this.setPreview(null);
      await this.refresh();
      this.openRelease(release.id);
      this.published.emit();
    }, this.previewProblem);
  }

  async runCandidateCi(): Promise<void> {
    const draft = this.preview();
    if (!this.canPublish() || !draft?.ci_required || !draft.commit || this.versionChanged()) return;
    await this.perform(async () => {
      const checked = await this.api.runCandidateCi(this.projectId(), draft.token);
      if (this.preview()?.token === draft.token)
        this.preview.update(current => current ? { ...current, ci: checked.ci } : current);
      await this.refresh();
    }, this.previewProblem);
  }

  private setPreview(draft: ReleasePreview | null): void {
    this.preview.set(draft);
    this.releaseVersion.set(draft?.requested_version ?? draft?.version ?? '');
  }

  commitLink(release: ProjectRelease): string {
    return `/api/projects/${encodeURIComponent(this.projectId())}/planning/commits/${encodeURIComponent(release.id)}`;
  }

  async showCommit(event: Event, id: string): Promise<void> {
    event.preventDefault();
    await this.perform(async () => {
      const details = await this.api.commit(this.projectId(), id);
      if (this.releaseId() === id) this.commit.set(details);
    });
  }

  private async perform(action: () => Promise<void>, error = this.problem): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    error.set('');
    try { await action(); }
    catch (failure) { error.set(message(failure)); }
    finally { this.busy.set(false); }
  }
}
