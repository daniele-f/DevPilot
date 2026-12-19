import { RepositoryChoice } from './ui/repository-choice';
import { stagedPopup } from './ui/staged-popup';
import { LoadingDots } from './ui/loading-dots';
import { BrandLoadingStatus, LoadingPhase } from './ui/brand-loading-status';
import { ConnectionsPanel } from './ui/connections-panel';
import { InlineNotice } from './ui/inline-notice';
import { ErrorNotice } from './ui/error-notice';
import { version as appVersion } from '../../package.json';
import { ActivityDrawer } from './ui/activity-drawer';
import type { ActivityGroup } from './ui/activity-drawer';
import { QuickAccept } from "./ui/quick-accept";
import { ConfirmationOptions } from './ui/confirmation-options';
import { NoteDrafts } from './core/note-drafts';
import {
  globalSettingsSections, isProjectSettingsSection, projectSettingsSections, readPanelState, writePanelState,
  type GlobalSettingsSection, type ProjectSettingsSection, type SettingsSection,
} from './core/panel-state';
import { BoardKeyboard } from './ui/board-keyboard';
import { BoardStatusMotion } from './ui/board-status-motion';
import { prepareBoardCardLanding } from './ui/board-card-landing';
import { Component, HostListener, Injector, afterEveryRender, afterNextRender, computed, effect, inject, linkedSignal, signal, viewChild } from "@angular/core";
import { CODEX_RUNS, CodexOverview } from './core/codex-runs';
import { AI_CONNECTIONS } from './core/connections';
import { FormsModule } from "@angular/forms";
import { DatePipe, TitleCasePipe } from "@angular/common";
import { CdkDragDrop, CdkDragEnter, CdkDragMove, DragDropModule } from "@angular/cdk/drag-drop";
import { A11yModule } from "@angular/cdk/a11y";
import { AUTH } from "./core/auth";
import { REPOSITORY, StoryView } from "./core/repository";
import {
  Item,
  ItemDraft,
  STATUSES,
  Status,
  visibleItems,
} from "./core/models";
import { WorkspaceStore, message } from "./core/store";
import { startLiveBoard } from "./core/live-board";
import { Icon } from "./ui/icon";
import { AuthPanel } from "./ui/auth-panel";
import { ItemPanel, type ItemPanelContent, type ItemPanelPosition } from "./ui/item-panel";
import { SettingsPage } from "./ui/settings-page";
import { ProfileDetails } from './ui/profile-details';
import { AccountDisplayNames } from './core/account-display-names';
import { SettingsPreferences } from './core/settings-preferences';
import { WorkflowSummary } from "./ui/workflow-summary";
import { PreviewStatus } from './ui/preview-status';
import { PreviewChecklist } from './ui/preview-checklist';
import { CodexStatusPill } from './ui/codex-status-pill';
import { CodexStats } from './ui/codex-stats';
import { PREVIEW_CONTEXT, previewStoryUrl } from './core/preview-context';
import { DETAILS_SEPARATOR, errorInfo } from './core/error-info';
import { Title } from '@angular/platform-browser';
import { DestroyRef, ElementRef, untracked } from '@angular/core';
import { CardReferences, CardText, MarkdownLabel } from './ui/card-references';
import { CardReferencePreview } from './ui/card-reference-preview';
import { BoardCardContent } from './ui/board-card-content';
import { ProjectSummary, ReopenLastStoryButton, StorySearch, StoryViewSwitcher, type StoryDisplayMode } from './ui/board-controls';
import { CollapseToggle, sidebarMotion } from './ui/collapse-toggle';
import { StoryCardSkeleton } from './ui/story-card-skeleton';
import { StoryListEmpty } from './ui/story-list-empty';
import { StoryPriority, StoryTypeSymbol } from './ui/story-indicators';
import { CardReferenceTransition } from './ui/card-reference-transition';
import { ModalDialog } from './ui/modal-dialog';
import { BrowserNotifications } from './core/browser-notifications';
import { GitGraph, type GitGraphPanelState } from './ui/git-graph';
import { GitStashes } from './ui/git-stash-dialog';
import type { GitGraphPage, GitLogFilters } from './core/git-graph';
import { GitHistoryCache } from './core/git-history-cache';
import { ProjectPlanningPanel, type PlanningView } from './ui/project-planning';
import { PROJECT_GITHUB } from './core/project-github';

interface ReferenceVisit { item: Item; position: ItemPanelPosition; }

@Component({
  selector: "app-root",
  imports: [LoadingDots, ModalDialog, CardText, MarkdownLabel, CardReferencePreview, BoardCardContent, ErrorNotice, InlineNotice, ConnectionsPanel, ActivityDrawer, ConfirmationOptions, QuickAccept, BoardKeyboard, BoardStatusMotion, GitStashes,
    FormsModule,
    DatePipe,
    TitleCasePipe,
    DragDropModule,
    A11yModule,
    Icon,
    BrandLoadingStatus,
    AuthPanel,
    ItemPanel,
    GitGraph,
    SettingsPage, RepositoryChoice,
    ProfileDetails,
    WorkflowSummary,
    PreviewStatus,
    PreviewChecklist,
    CodexStatusPill,
    CodexStats,
    CollapseToggle,
    ProjectSummary,
    ProjectPlanningPanel,
    StoryCardSkeleton,
    StoryListEmpty,
    StoryPriority,
    ReopenLastStoryButton,
    StorySearch,
    StoryTypeSymbol,
    StoryViewSwitcher,
  ],
  templateUrl: "./app.html",
})
export class App {
  private readonly references = inject(CardReferences);
  private readonly referenceTransition = inject(CardReferenceTransition);
  private readonly referenceHost = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly title = inject(Title);
  readonly previewContext = inject(PREVIEW_CONTEXT);
  readonly previewSourceStoryUrl = computed(() => previewStoryUrl(this.previewContext()));
  readonly noteDrafts = inject(NoteDrafts);
  readonly shortcutsOpen = signal(false);
  private readonly injector = inject(Injector);
  private panelOpener: HTMLElement | null = null;
  private panelLane: string | null = null;

  @HostListener('document:keydown', ['$event'])
  onGlobalKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || event.repeat) return;
    if (event.key === 'Escape') {
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return;
      if (this.accountMenuOpen()) { event.preventDefault(); this.closeAccountMenu(); return; }
      if (this.shortcutsOpen()) { event.preventDefault(); this.shortcutsOpen.set(false); }
      else if (this.projectForm()) { event.preventDefault(); if (!this.store.busy()) this.cancelProjectForm(); }
      else if (this.activityOpen()) { event.preventDefault(); this.activityOpen.set(false); }
      else if (this.panel()) { this.itemPanel()?.onEscape(event); }
      else if (this.mobileNav() && !this.accountPageOpen()) {
        event.preventDefault(); this.mobileNav.set(false);
      } else this.historyGraph()?.dismissSelection(event);
      return;
    }
    if (event.key !== '?' || event.ctrlKey || event.altKey || event.metaKey || !this.auth?.user()) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    event.preventDefault();
    if (this.accountMenuOpen()) this.closeAccountMenu();
    this.shortcutsOpen.set(true);
  }

  closeItem(): void {
    this.clearReferenceNavigation();
    this.panel.set(null);
    afterNextRender(() => {
      if (this.panel()) return;
      const fallback = Array.from(document.querySelectorAll<HTMLElement>('.lane-toggle'))
        .find(toggle => toggle.getAttribute('aria-controls') === this.panelLane);
      const target = this.panelOpener?.isConnected ? this.panelOpener : fallback;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, { injector: this.injector });
  }
  private readonly codex = inject(CODEX_RUNS, { optional: true });
  private readonly browserNotifications = inject(BrowserNotifications);
  private readonly itemPanel = viewChild<ItemPanel>('itemPanel');
  readonly previewChecklistSidePanelOpen = computed(() =>
    this.activityOpen() || (!!this.panel() && !this.itemPanel()?.workspaceView()));
  private readonly settingsPage = viewChild<SettingsPage>('settingsPage');
  readonly codexRuns = signal<CodexOverview[]>([]);
  readonly codexSyncError = signal('');
  readonly activityOpen = signal(false);
  readonly activityApproval = signal('');
  readonly activityError = signal('');
  readonly activityGroups = computed<ActivityGroup[]>(() => [
    { key: 'action', title: 'Needs your action', entries: this.codexRuns().filter(run => run.status === 'waiting' || run.status === 'needs_input'
      || (run.item.next_actor === 'user' && run.item.status !== 'testing' && run.item.status !== 'done' && (!run.brainstorm_finished || run.item.next_action))) },
    { key: 'working', title: 'Working agents', entries: this.codexRuns().filter(run => run.status === 'starting' || run.status === 'running') },
    { key: 'preview', title: 'Running previews', entries: this.codexRuns().filter(run => run.preview?.status === 'running') },
    { key: 'review', title: 'Awaiting review', entries: this.codexRuns().filter(run => run.item.status === 'testing') },
  ]);
  readonly attentionCount = computed(() => new Set(this.activityGroups()
    .filter(group => group.key !== 'working')
    .flatMap(group => group.entries.map(run => run.item.id))).size);
  readonly activityMergePhase = signal<LoadingPhase>('idle');
  readonly activityCanApprove = (run: CodexOverview): boolean => this.canApproveActivity(run);
  canApproveActivity(run: CodexOverview): boolean {
    return !!this.codex?.workspaceAction && run.worktree?.status === 'prepared' && run.worktree.merge_mode === 'managed'
      && !!run.worktree.review_head && !!run.worktree.review_base && !['starting', 'running', 'waiting'].includes(run.status ?? '');
  }
  async approveActivity(run: CodexOverview): Promise<void> {
    if (this.activityApproval() || !this.canApproveActivity(run)) return;
    this.activityApproval.set(run.item.id); this.activityError.set('');
    this.activityMergePhase.set('pending');
    try {
      const result = await this.codex!.workspaceAction!(run.item.id, 'merge', { approved: true, head: run.worktree!.review_head!, base: run.worktree!.review_base! });
      this.activityMergePhase.set(['accepted', 'merged'].includes(result.worktree?.status ?? '') ? 'success' : 'idle');
      this.updateCodexRuns(await this.codex!.overview!());
      await this.store.refreshItems(true);
    } catch (error) {
      if (this.activityMergePhase() === 'pending') this.activityMergePhase.set('idle');
      this.activityError.set(message(error));
    } finally { this.activityApproval.set(''); }
  }
  private updateCodexRuns(runs: CodexOverview[]): void {
    this.codexRuns.set(runs);
    this.browserNotifications.observe(BrowserNotifications.entries(runs));
  }
  readonly attentionRequest = signal<{ itemId: string } | null>(null);
  readonly attentionOpening = signal(false);
  readonly codexByItem = computed(() => new Map(this.codexRuns().map(run => [run.item.id, run])));
  codexWorking(id: string): boolean { return ['starting', 'running'].includes(this.codexByItem().get(id)?.status ?? ''); }
  codexWaiting(id: string): boolean { return ['waiting', 'needs_input'].includes(this.codexByItem().get(id)?.status ?? ''); }
  previewReady(id: string): boolean { return this.codexByItem().get(id)?.preview?.status === 'running'; }
  previewStarting(id: string): boolean { return this.codexByItem().get(id)?.preview?.status === 'starting'; }
  async openCodexAttention(run: CodexOverview): Promise<void> {
    if (this.attentionOpening() || this.store.busy()) return;
    this.attentionOpening.set(true);
    try {
      if (this.panel() && this.panel()?.item?.id !== run.item.id) {
        this.itemPanel()?.requestClose();
        if (this.panel()) return;
      }
      if (this.store.projectId() !== run.item.project_id) await this.selectProject(run.item.project_id);
      if (!this.panel()) this.openItem(this.store.items().find(item => item.id === run.item.id) ?? run.item);
      this.attentionRequest.set({ itemId: run.item.id });
      this.activityOpen.set(false);
    } finally { this.attentionOpening.set(false); }
  }
  readonly auth = inject(AUTH);
  private readonly preferences = inject(SettingsPreferences);
  protected readonly sidebarStatsVisibility = this.preferences.sidebarStatsVisibility;
  protected readonly timestampFormats = this.preferences.timestampFormats;
  protected readonly showCodexStats = computed(() =>
    this.auth.local && this.preferences.showStats() &&
    Object.values(this.sidebarStatsVisibility()).some(Boolean));
  private readonly repo = inject(REPOSITORY);
  readonly planningAvailable = !!this.repo?.planning;
  readonly store = new WorkspaceStore(this.repo);
  readonly projectViews = [
    { id: 'stories', label: 'Stories' },
    { id: 'milestones', label: 'Milestones' },
    { id: 'done', label: 'Done Stories' },
    { id: 'releases', label: 'Releases' },
  ] as const;
  readonly projectView = linkedSignal<string | null, 'stories' | PlanningView>({
    source: () => this.store.projectId(),
    computation: () => 'stories',
  });
  private readonly accountId = computed(() => this.auth?.user()?.id ?? null);
  protected readonly displayNames = inject(AccountDisplayNames);
  protected readonly changeAccountPassword = (currentPassword: string, newPassword: string): Promise<void> =>
    this.auth.changePassword(currentPassword, newPassword);
  protected readonly connections = inject(AI_CONNECTIONS, { optional: true });
  private readonly hasAiConnection = linkedSignal({
    source: () => ({ accountId: this.accountId(), projectId: this.store.projectId() }),
    computation: (): boolean | null => null,
  });
  protected readonly showAiSetupShortcut = computed(() =>
    !!this.connections && (this.store.project()?.onboarding === 'locked' || this.previewContext() !== null || this.hasAiConnection() === false));
  readonly signInPhase = signal<LoadingPhase>('idle');
  protected readonly gitGraphAvailable = computed(() => !!this.codex?.gitGraph && this.store.project()?.repository_mode !== 'direct');
  protected readonly historyView = linkedSignal({
    source: () => ({ projectId: this.store.projectId(), userId: this.accountId() }),
    computation: (): 'history' | undefined => undefined,
  });
  protected readonly historyOpen = computed(() => this.gitGraphAvailable() && !!this.historyView());
  protected readonly historyBranchesOpen = signal(false);
  protected readonly gitGraphHistory = signal<GitGraphPanelState>({ state: 'loading' });
  protected readonly historyGraph = viewChild<GitGraph>('projectHistory');
  protected readonly historyQuery = signal('');
  protected readonly logFilters = linkedSignal((): GitLogFilters => {
    this.store.projectId();
    return {};
  });
  protected setLogFilters(filters: GitLogFilters): void {
    this.logFilters.set(filters);
    this.reloadGitGraph();
  }

  private reloadGitGraph(): void {
    if (this.gitGraphHistory().state !== 'ready') {
      this.resetGitGraph();
      return;
    }
    this.gitGraphMoreError.set('');
    this.gitGraphLoadingMore.set(true);
    this.gitGraphRequest.set({ reload: true });
  }
  private readonly historyCache = computed(() => new GitHistoryCache(this.accountId(), this.store.projectId()));
  protected readonly readGitChanges = (hash: string, signal: AbortSignal) => {
    const project = this.store.projectId()!;
    return this.historyCache().changes(hash, signal, () => this.codex!.gitChanges!(project, hash, signal));
  };
  protected readonly readGitDiff = (hash: string, file: string, signal: AbortSignal, full: boolean) => {
    const project = this.store.projectId()!;
    return this.historyCache().diff(hash, file, full, signal, () => this.codex!.gitFileDiff!(project, hash, file, signal, full));
  };
  private readonly gitGraphRequest = signal<{ page?: GitGraphPage; reload?: boolean }>({});
  protected readonly gitGraphLoadingMore = signal(false);
  protected readonly gitGraphMoreError = signal('');
  protected readonly historyCards = computed(() =>
    new Set(this.store.items().map(item => item.card_number).filter(number => number != null)),
  );

  protected refreshGitGraph(): void {
    if (this.gitGraphHistory().state === 'loading' || this.gitGraphLoadingMore()) return;
    this.reloadGitGraph();
  }

  private resetGitGraph(): void {
    this.gitGraphHistory.set({ state: 'loading' });
    this.gitGraphLoadingMore.set(false);
    this.gitGraphMoreError.set('');
    this.gitGraphRequest.set({});
  }

  protected loadMoreGitGraph(): void {
    const history = this.gitGraphHistory();
    if (history.state !== 'ready' || !history.nextPage || this.gitGraphLoadingMore()) return;
    this.gitGraphMoreError.set('');
    this.gitGraphLoadingMore.set(true);
    this.gitGraphRequest.set({ page: history.nextPage });
  }

  protected openHistoryCard(cardNumber: number): void {
    const item = this.store.items().find(candidate => candidate.card_number === cardNumber);
    if (item) this.openItem(item);
  }
  readonly storyViews = signal<{ userId: string; projectId: string; events: StoryView[] } | null>(null);
  readonly reopening = signal(false);
  private historyVersion = 0;
  private historyWrites: Promise<void> = Promise.resolve();
  readonly lastStory = computed(() => {
    const history = this.storyViews();
    if (history?.userId !== this.accountId() || history?.projectId !== this.store.projectId()) return null;
    const items = new Map(this.store.items().map(item => [item.id, item]));
    return history.events.map(event => items.get(event.item_id)).find(item => !!item) ?? null;
  });
  private async refreshStoryViews(userId: string, projectId: string): Promise<StoryView[]> {
    const version = ++this.historyVersion;
    await this.historyWrites;
    const events = this.store.project()?.onboarding ? [] : await this.repo.storyViews?.(projectId) ?? [];
    if (version === this.historyVersion && this.accountId() === userId && this.store.projectId() === projectId)
      this.storyViews.set({ userId, projectId, events });
    return events;
  }
  async reopenLastStory(): Promise<void> {
    const userId = this.accountId(), projectId = this.store.projectId();
    if (this.store.project()?.onboarding || !userId || !projectId || this.reopening() || this.store.busy()) return;
    this.reopening.set(true);
    try {
      const events = await this.refreshStoryViews(userId, projectId);
      const version = this.historyVersion;
      const items = await this.repo.items(projectId);
      if (this.accountId() !== userId || this.store.projectId() !== projectId || version !== this.historyVersion) return;
      const accessible = events.filter(event => items.some(item => item.id === event.item_id));
      this.storyViews.set({ userId, projectId, events: accessible });
      const item = items.find(item => item.id === accessible[0]?.item_id);
      if (item) {
        // Bring a story opened on another device into the normal editor snapshot.
        await this.store.refreshItems(true);
        if (this.accountId() === userId && this.store.projectId() === projectId && version === this.historyVersion) this.openItem(item);
      }
    } catch (error) { this.error.set(message(error)); }
    finally { this.reopening.set(false); }
  }
  readonly statuses = STATUSES;
  readonly view = signal<"board" | "list">("board");
  readonly archived = signal(false);
  readonly search = signal("");

  selectStoryView(view: StoryDisplayMode): void {
    if (view === 'history') {
      if (!this.gitGraphAvailable() || view === this.historyView()) return;
      this.historyQuery.set('');
      this.resetGitGraph();
      this.historyView.set(view);
      this.archived.set(false);
      return;
    }
    this.historyView.set(undefined);
    if (view !== 'archive') this.view.set(view);
    this.archived.set(view === 'archive');
  }
  readonly mobileNav = signal(false);
  readonly sidebarCollapsed = signal(false);
  protected readonly sidebarMotion = sidebarMotion(this.sidebarCollapsed, () => this.canCollapseSidebar());
  protected readonly canCollapseSidebar = computed(() => !this.accountPageOpen());
  protected readonly sidebarIsCollapsed = computed(() => this.canCollapseSidebar() && this.sidebarCollapsed());
  readonly collapsedLanes = signal<Readonly<Record<string, readonly Status[]>>>({});
  protected readonly expandedLaneCount = computed(() => this.statuses.filter(status => !this.laneCollapsed(status.id)).length);
  readonly boardColumns = computed(() => this.statuses.map(status =>
    this.laneCollapsed(status.id) ? 'var(--collapsed-lane-track)' : 'var(--expanded-lane-track)',
  ).join(' '));
  readonly appVersion = appVersion;
  protected readonly accountPopup = stagedPopup();
  readonly accountMenuOpen = this.accountPopup.open;
  readonly profileOpen = signal(false);
  readonly settingsOpen = signal(false);
  readonly accountPageOpen = computed(() => this.profileOpen() || this.settingsOpen());
  // Keep the outgoing sidebar content mounted while its shared transition finishes.
  protected readonly sidebarShowsProfile = signal(false);
  protected readonly settingsBackExit = signal(false);
  readonly settingsSection = signal<SettingsSection>('appearance');
  readonly settingsInitialSection = signal<SettingsSection>('appearance');
  readonly settingsProjectId = signal<string | null>(null);
  readonly settingsProject = computed(() => this.store.projects().find(project => project.id === this.settingsProjectId()) ?? null);
  private readonly projectGitHub = inject(PROJECT_GITHUB, { optional: true });
  readonly settingsSections = computed(() => this.settingsProjectId()
    ? projectSettingsSections.filter(section => section.id === 'repository'
      ? this.auth.local && !this.previewContext()
      : section.id !== 'github' || this.projectGitHub && !this.previewContext())
    : globalSettingsSections);
  readonly settingsTitle = computed(() => this.settingsProjectId() ? 'Project Settings' : 'Settings');
  private readonly panelsReadyFor = signal<string | null>(null);
  private workspaceLoadVersion = 0;
  private projectScroll = { x: 0, y: 0, content: 0 };
  private wasSidebarCollapsed = false;
  private projectScrollElements: { element: HTMLElement; top: number; left: number }[] = [];
  toggleAccountMenu(force?: boolean, last = false): void {
    const open = force ?? !this.accountMenuOpen();
    this.accountPopup.set(open);
    if (open) afterNextRender(() => {
      if (!this.accountMenuOpen()) return;
      const items = this.accountMenuItems();
      items[last ? items.length - 1 : 0]?.focus();
    }, { injector: this.injector });
  }
  private accountMenuItems(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>('#account-menu [role="menuitem"]:not(:disabled):not([aria-disabled="true"])'));
  }
  closeAccountMenu(returnFocus = true): void {
    this.accountPopup.set(false);
    if (returnFocus) document.getElementById('account-trigger')?.focus({ preventScroll: true });
  }
  accountMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Tab') { this.closeAccountMenu(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    if (event.key === 'Escape') { this.closeAccountMenu(); return; }
    const items = this.accountMenuItems();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }
  @HostListener('document:pointerdown', ['$event'])
  dismissAccountMenu(event: PointerEvent): void {
    if (this.accountMenuOpen() && event.target instanceof Element && !event.target.closest('.account-menu-anchor')) this.closeAccountMenu();
  }
  openAccountShortcuts(): void {
    this.closeAccountMenu();
    this.shortcutsOpen.set(true);
  }

  openProfile(): void {
    if (!this.auth?.user() || this.auth.recovery()) return;
    this.closeAccountMenu(false);
    if (!this.accountPageOpen()) this.captureProjectScroll();
    if (this.settingsOpen()) this.clearSettingsLink();
    this.settingsOpen.set(false);
    this.sidebarShowsProfile.set(true);
    this.profileOpen.set(true);
    this.focusAccountPageBack(true);
  }

  closeAccountPage(): void {
    if (this.settingsOpen()) {
      this.settingsBackExit.set(true);
      this.closeSettings();
    } else if (this.profileOpen()) {
      this.profileOpen.set(false);
      this.restoreProjectView(null);
    }
  }

  async openToolPermissionsSettings(projectId: string, current: () => boolean = () => true): Promise<void> {
    if (!this.store.projects().some(project => project.id === projectId)) return;
    const userId = this.accountId();
    this.panel.set(null);
    this.activityOpen.set(false);
    if (!current() || userId !== this.accountId()) return;
    this.openProjectSettings(projectId, 'tool-permissions');
  }

  openSettings(section: GlobalSettingsSection = 'appearance'): void {
    this.showSettings(section, null);
  }

  openProjectSettings(projectId: string, section: ProjectSettingsSection = 'general'): void {
    if (this.store.projects().some(project => project.id === projectId)) this.showSettings(section, projectId);
  }

  protected openAiSetup(projectId: string): void {
    this.openProjectSettings(projectId, 'ai');
  }

  private showSettings(section: SettingsSection, projectId: string | null): void {
    this.closeAccountMenu(false);
    this.clearSettingsLink(section === 'tool-permissions' ? projectId : null, true);
    if (this.settingsOpen() && this.settingsProjectId() === projectId) {
      this.scrollSettings(section);
      return;
    }
    if (!this.accountPageOpen()) this.captureProjectScroll();
    if (this.sidebarIsCollapsed()) this.sidebarMotion.resize();
    this.profileOpen.set(false);
    this.sidebarShowsProfile.set(false);
    this.settingsBackExit.set(false);
    this.settingsProjectId.set(projectId);
    this.settingsInitialSection.set(section);
    this.settingsSection.set(section);
    this.settingsOpen.set(true);
    this.focusAccountPageBack();
  }

  private captureProjectScroll(): void {
    this.projectScroll = { x: window.scrollX, y: window.scrollY, content: document.querySelector('.workspace-content')?.scrollTop ?? 0 };
    this.projectScrollElements = Array.from(document.querySelectorAll<HTMLElement>('.project-view, .project-view *'))
      .filter(element => element.scrollTop !== 0 || element.scrollLeft !== 0)
      .map(element => ({ element, top: element.scrollTop, left: element.scrollLeft }));
    this.wasSidebarCollapsed = this.sidebarCollapsed();
  }

  private focusAccountPageBack(resetScroll = false): void {
    // Keep the sidebar available on mobile so Go back and section links remain reachable.
    afterNextRender(() => {
      if (resetScroll && this.profileOpen()) {
        document.querySelector('.workspace-content')?.scrollTo({ top: 0, behavior: 'instant' });
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      document.getElementById('settings-back')?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }
  scrollSettings(section: SettingsSection): void {
    if (section !== 'tool-permissions') this.clearSettingsLink();
    this.settingsSection.set(section);
    // Preserve the latest request while the deferred component is loading.
    this.settingsInitialSection.set(section);
    this.settingsPage()?.scrollToSection(section);
  }
  private clearSettingsLink(keepProjectId: string | null = null, clearStory = false): void {
    const location = new URL(window.location.href);
    const before = location.href;
    if (clearStory) location.searchParams.delete('story');
    if (location.hash === '#settings-tool-permissions' && (!keepProjectId || location.searchParams.get('settings-project') !== keepProjectId)) {
      location.hash = '';
      location.searchParams.delete('settings-project');
    }
    if (location.href !== before) window.history.replaceState(window.history.state, '', location);
  }

  closeSettings(): void {
    const projectId = this.settingsProjectId();
    if (this.settingsOpen() && this.wasSidebarCollapsed) this.sidebarMotion.resize();
    this.settingsOpen.set(false);
    this.clearSettingsLink();
    this.restoreProjectView(projectId);
  }

  private restoreProjectView(projectId: string | null): void {
    this.mobileNav.set(false);
    this.sidebarCollapsed.set(this.wasSidebarCollapsed);
    afterNextRender(() => {
      for (const { element, top, left } of this.projectScrollElements) element.scrollTo({ top, left, behavior: 'instant' });
      this.projectScrollElements = [];
      document.querySelector('.workspace-content')?.scrollTo({ top: this.projectScroll.content, behavior: 'instant' });
      window.scrollTo({ left: this.projectScroll.x, top: this.projectScroll.y, behavior: 'instant' });
      const mobileTrigger = document.querySelector<HTMLElement>('.topbar .mobile-only');
      const projectTrigger = projectId ? document.getElementById('project-settings-trigger-' + projectId) : null;
      const target = mobileTrigger?.getClientRects().length ? mobileTrigger : projectTrigger ?? document.getElementById('account-trigger');
      target?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }
  readonly theme = signal<"dark" | "light">("dark");
  readonly panel = signal<{ item: Item | null; status: Status; milestoneId?: string } | null>(null);
  readonly referenceHistory = signal<ReferenceVisit[]>([]);
  readonly referenceNavigating = signal(false);
  readonly referencePanelKey = signal(0);
  readonly referenceEntry = signal(false);
  readonly referencePosition = signal<ItemPanelPosition | null>(null);
  readonly referenceContent = signal<ItemPanelContent | null>(null);
  private referenceNavigationVersion = 0;
  readonly openPanelItem = computed(() => {
    const selected = this.panel()?.item;
    return selected ? this.store.items().find(card => card.id === selected.id) ?? selected : null;
  });
  readonly openPanelRemoved = computed(() => {
    const selected = this.panel()?.item;
    return Boolean(selected && !this.store.loading() && !this.store.items().some(card => card.id === selected.id));
  });
  private readonly setupRepository = viewChild<RepositoryChoice>('setupRepository');
  private readonly setupConnections = viewChild<ConnectionsPanel>('setupConnections');
  protected readonly setupBusy = computed(() => this.store.busy() || !!this.setupRepository()?.busy() || !!this.setupConnections()?.busy());
  protected readonly installingConnection = computed(() => this.setupConnections()?.installing() ?? false);
  readonly setupDismissed = linkedSignal({ source: this.store.projectId, computation: (): boolean => false });
  readonly setupError = linkedSignal({ source: this.store.projectId, computation: () => '' });
  async continueSetup(id: string, direction: 'repository' | 'next' = 'next'): Promise<void> {
    this.setupError.set('');
    try { await this.store.continueOnboarding(id, direction === 'repository' ? { direction } : { direction: 'next' }); }
    catch (error) { this.setupError.set(message(error)); }
  }
  protected async backSetup(): Promise<void> {
    if (this.setupBusy()) return;
    this.setupError.set('');
    if (this.installingConnection()) return this.setupConnections()?.backToAccess();
    const project = this.store.project();
    const from = project?.onboarding;
    if (!project || (from !== 'repository' && from !== 'codex' && from !== 'connect')) return;
    try { await this.store.continueOnboarding(project.id, { direction: 'back', from }); }
    catch (error) { this.setupError.set(message(error)); }
  }
  protected cancelProjectForm(): void {
    if (this.projectForm() === 'details') this.setupDismissed.set(true);
    this.projectForm.set(null);
    this.projectName = '';
    this.projectFolder = '';
    this.error.set('');
  }
  private savedDetails?: { id: string; previousName: string; previousFolder: string | null };
  readonly projectForm = signal<"create" | "details" | "rename" | "delete" | null>(null);
  private readonly projectFormId = signal<string | null>(null);
  readonly projectFormTarget = computed(() => this.store.projects().find(project => project.id === this.projectFormId()) ?? null);
  readonly error = signal("");
  readonly panelError = signal("");
  readonly toast = signal("");
  // Keep this through CDK's release and cleanup. Only a new press starts a new pointer gesture.
  protected boardDragStarted = false;
  protected readonly hoveredCollapsedDropLane = signal<HTMLElement | null>(null);
  protected readonly prepareBoardCardLanding = prepareBoardCardLanding;
  readonly filtered = computed(() =>
    visibleItems(this.store.items(), this.archived(), this.search()),
  );
  private readonly lanes = computed(() => {
    const lanes = new Map<Status, Item[]>(this.statuses.map(status => [status.id, []]));
    for (const item of this.filtered()) lanes.get(item.status)?.push(item);
    return lanes;
  });
  readonly active = computed(() =>
    this.store.items().filter((i) => !i.archived_at),
  );
  readonly done = computed(
    () => this.active().filter((i) => i.status === "done").length,
  );
  readonly progress = computed(() =>
    this.active().length
      ? Math.round((this.done() / this.active().length) * 100)
      : 0,
  );
  projectName = "";
  projectFolder = "";
  readonly pickingFolder = signal(false);
  readonly useProjectFolder = computed(() => this.auth.local && !this.previewContext());
  protected readonly cleanupStatus = signal('');
  protected readonly cleanupHeaders = linkedSignal((): string[] => {
    const id = this.accountId();
    if (!id) return [];
    try {
      const saved = JSON.parse(localStorage.getItem('devpilot-config-cleanup:' + id) ?? '[]');
      return Array.isArray(saved) ? saved.filter(h => typeof h === 'string' && /^\[mcp_servers\.devpilot_[a-f0-9_]+\]$/.test(h)) : [];
    } catch { return []; }
  });
  protected saveCleanup(headers: string[]): void {
    this.cleanupStatus.set('');
    this.cleanupHeaders.set(headers);
    try {
      const key = 'devpilot-config-cleanup:' + this.accountId();
      if (headers.length) localStorage.setItem(key, JSON.stringify(headers));
      else localStorage.removeItem(key);
    } catch { /* The reminder remains visible for this session. */ }
  }
  protected async openCleanupConfig(): Promise<void> {
    this.cleanupStatus.set('');
    try { await this.connections?.openPersonalConfig?.(); }
    catch { this.cleanupStatus.set('Open %USERPROFILE%\\.codex\\config.toml in your text editor.'); }
  }
  readonly canBrowseFolder = ['http://127.0.0.1:14243', 'http://127.0.0.1:14244'].includes(window.location.origin);

  async browseProjectFolder(): Promise<void> {
    if (!this.repo.pickProjectFolder || this.pickingFolder()) return;
    this.error.set('');
    this.pickingFolder.set(true);
    try {
      const path = await this.repo.pickProjectFolder();
      if (path && (this.projectForm() === 'create' || this.projectForm() === 'details')) {
        this.projectFolder = path;
        if (!this.projectName.trim())
          this.projectName = path.split(/[\\/]/).pop() ?? '';
      }
    } catch (error) { this.error.set(message(error)); }
    finally { this.pickingFolder.set(false); }
  }
  deleteName = "";
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  constructor() {
    effect(() => {
      const project = this.store.project();
      const editing = this.projectForm() === 'details';
      if (project?.onboarding !== 'details' || this.setupDismissed() || this.accountPageOpen() || this.previewContext()) {
        if (editing) this.projectForm.set(null);
        return;
      }
      if (this.store.loading() || (this.projectForm() && !editing) || (editing && this.savedDetails?.id === project.id)) return;
      this.savedDetails = { id: project.id, previousName: project.name, previousFolder: project.setup_folder ?? null };
      this.projectFormId.set(project.id);
      this.projectName = project.name;
      this.projectFolder = project.setup_folder ?? '';
      this.error.set('');
      this.projectForm.set('details');
    });
    effect(onCleanup => {
      const step = this.store.project()?.onboarding;
      if ((step !== 'connect' && step !== 'locked') || this.previewContext()) return;
      const timer = setInterval(() => void this.store.refreshWorkspace(), 3000);
      onCleanup(() => clearInterval(timer));
    });
    effect(onCleanup => {
      const projectId = this.store.projectId();
      if (this.store.project()?.onboarding || !this.historyOpen() || !projectId || !this.codex?.gitGraph) return;
      const { page, reload } = this.gitGraphRequest();
      const previous = page ? untracked(this.gitGraphHistory) : null;
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      const filters = this.logFilters();
      const fetchPage = (cursor?: GitGraphPage) => this.codex!.gitGraph!(projectId, controller.signal, cursor, filters);
      const load = async () => {
        let result = await fetchPage(page);
        if (!reload || result.state !== 'ready' || !result.nextPage) return result;
        // Swap all rows together so a selected commit on a later page stays visible.
        const commits = [...result.commits];
        while (result.nextPage) {
          controller.signal.throwIfAborted();
          result = await fetchPage(result.nextPage);
          if (result.state !== 'ready') return result;
          commits.push(...result.commits);
        }
        return { ...result, commits };
      };
      void load().then(
        result => {
          if (controller.signal.aborted) return;
          this.gitGraphLoadingMore.set(false);
          if (previous?.state !== 'ready') this.gitGraphHistory.set(result);
          else if (result.state === 'ready') {
            this.gitGraphHistory.set({ ...result, commits: [...previous.commits, ...result.commits] });
          } else this.gitGraphMoreError.set('The local checkout is unavailable. Use Refresh to load history again.');
        },
        error => {
          if (controller.signal.aborted) return;
          this.gitGraphLoadingMore.set(false);
          if (page || reload) this.gitGraphMoreError.set(message(error));
          else this.gitGraphHistory.set({ state: 'error', error: message(error) });
        },
      );
    });
    effect(() => {
      if (this.historyView() === 'history' && !this.gitGraphMoreError()) this.loadMoreGitGraph();
    });
    this.destroyRef.onDestroy(this.browserNotifications.onCardOpen((itemId, projectId) => void this.openNotificationCard(itemId, projectId)));
    this.destroyRef.onDestroy(this.references.attach(this.referenceHost.nativeElement));
    this.destroyRef.onDestroy(() => this.referenceTransition.clear());
    const subscription = this.references.requested.subscribe(item => void this.openReference(item));
    this.destroyRef.onDestroy(() => subscription.unsubscribe());
    effect(onCleanup => {
      const userId = this.accountId();
      const projects = this.store.projects();
      const currentProject = this.store.projectId();
      const currentItems = this.store.items();
      this.store.refreshVersion();
      const allowed = new Set(projects.map(project => project.id));
      const otherItems = untracked(() => this.references.items()).filter(item => item.project_id !== currentProject && allowed.has(item.project_id));
      this.references.items.set(userId ? [...currentItems, ...otherItems] : []);
      if (!userId) return;
      let stopped = false;
      onCleanup(() => { stopped = true; });
      void Promise.allSettled(projects.filter(project => project.id !== currentProject).map(project => this.repo.items(project.id)))
        .then(results => {
          if (stopped) return;
          this.references.items.set([...currentItems, ...results.flatMap(result => result.status === 'fulfilled' ? result.value : [])]);
        });
    });
    effect(() => {
      const userId = this.accountId();
      if (!userId || this.panelsReadyFor() !== userId || this.store.loading() || this.store.error()) return;
      this.savePanelState(userId);
    });
    effect(() => {
      if (this.settingsOpen() && this.settingsProjectId() && !this.settingsProject() && !this.store.busy() && !this.store.loading()) {
        untracked(() => this.closeSettings());
      }
    });
    effect(onCleanup => {
      const userId = this.accountId();
      const projectId = this.store.projectId();
      const connections = this.connections;
      if (!userId || !projectId || !connections || this.settingsOpen() || this.previewContext()) return;
      this.store.refreshVersion();
      let current = true;
      onCleanup(() => { current = false; });
      void connections.list(projectId).then(entries => {
        if (current && this.accountId() === userId && this.store.projectId() === projectId) {
          this.hasAiConnection.set(entries.some(entry => entry.revoked_at === null));
        }
      }).catch(() => {
        // A failed lookup does not establish that the project has no connection.
      });
    });
    effect(() => {
      const project = this.store.project();
      const preview = this.previewContext();
      const prefix = preview ? `[Preview #${preview.cardNumber}] ` : '';
      const settingsProject = this.settingsProject();
      const title = this.settingsOpen()
        ? settingsProject ? `${settingsProject.name} - ${this.settingsTitle()}` : this.settingsTitle()
        : this.profileOpen() ? 'My profile' : project?.name;
      this.title.setTitle(`${prefix}DevPilot${title ? ` - ${title}` : ''}`);
    });
    effect(onCleanup => {
      const userId = this.accountId(), projectId = this.store.projectId();
      if (!userId || !projectId) return;
      const refresh = () => this.refreshStoryViews(userId, projectId);
      void refresh().catch(error => this.error.set(message(error)));
      onCleanup(startLiveBoard(async () => { await refresh(); }));
    });
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('devpilot-collapsed-lanes') ?? '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        this.collapsedLanes.set(Object.fromEntries(Object.entries(saved).filter(([, lanes]) => Array.isArray(lanes)).map(
          ([projectId, lanes]) => [projectId, lanes.filter((lane: unknown) => STATUSES.some(status => status.id === lane))],
        )));
      }
    } catch {}
    effect(onCleanup => {
      const userId = this.accountId();
      const preview = this.previewContext();
      this.activityOpen.set(false);
      this.codexRuns.set([]);
      this.browserNotifications.reset();
      this.codexSyncError.set('');
      if (!userId || !this.codex?.overview) return;
      let stopped = false;
      let pending = false;
      let failures = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const available = () => !stopped && (
        (this.browserNotifications.desktop && untracked(this.browserNotifications.preferences).enabled) ||
        (document.visibilityState !== 'hidden' && navigator.onLine !== false));
      const refresh = async () => {
        clearTimeout(timer);
        if (!available() || pending) return;
        pending = true;
        try {
          const runs = await this.codex!.overview!();
          failures = 0;
          if (!stopped) {
            this.updateCodexRuns(runs);
            this.codexSyncError.set('');
          }
        } catch (error) {
          failures = Math.min(failures + 1, 5);
          if (!stopped) this.codexSyncError.set((preview
            ? 'This preview is no longer available. It may have been stopped or closed after approval. Open the source story in the main workspace to check the result or start a new preview.'
            : 'Codex status could not be refreshed. Check the local API connection; restart DevPilot after active work finishes if needed.')
            + DETAILS_SEPARATOR + errorInfo(message(error)).details);
        }
        finally {
          pending = false;
          if (available()) timer = setTimeout(() => void refresh(), Math.min(30000, 2000 * 2 ** failures));
        }
      };
      const resume = () => { clearTimeout(timer); if (available()) void refresh(); };
      document.addEventListener('visibilitychange', resume);
      window.addEventListener('online', resume);
      window.addEventListener('offline', resume);
      void refresh();
      onCleanup(() => {
        stopped = true;
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', resume);
        window.removeEventListener('online', resume);
        window.removeEventListener('offline', resume);
      });
    });
    try {
      const saved = localStorage.getItem("devpilot-theme");
      this.theme.set(saved === "light" ? "light" : "dark");
      this.sidebarCollapsed.set(localStorage.getItem("devpilot-sidebar-collapsed") === "true");
    } catch {}
    effect(() => {
      document.documentElement.dataset["theme"] = this.theme();
      try {
        localStorage.setItem("devpilot-theme", this.theme());
      } catch {}
    });
    effect(() => {
      try {
        localStorage.setItem("devpilot-sidebar-collapsed", String(this.sidebarCollapsed()));
      } catch {}
    });
    effect(onCleanup => {
      const id = this.accountId();
      this.panelsReadyFor.set(null);
      this.accountPopup.set(false, true);
      this.activityOpen.set(false);
      this.historyBranchesOpen.set(false);
      this.shortcutsOpen.set(false);
      this.view.set('board');
      this.archived.set(false);
      this.profileOpen.set(false);
      this.settingsOpen.set(false);
      this.settingsProjectId.set(null);
      this.clearReferenceNavigation();
      this.panel.set(null);
      this.projectForm.set(null);
      this.search.set("");
      this.error.set("");
      if (id) {
        onCleanup(() => { this.workspaceLoadVersion++; });
        void this.loadWorkspace();
      }
      else this.store.reset();
    });
    effect((onCleanup) => {
      const userId = this.accountId();
      if (userId && this.repo.watchWorkspace) {
        onCleanup(startLiveBoard(
          reconcile => this.store.refreshWorkspace(reconcile),
          (changed, connected) => this.repo.watchWorkspace!(userId, changed, connected, event => {
            if (this.accountId() === userId) this.store.receiveNoteEvent(event);
          }),
        ));
      } else if (userId && this.store.projectId()) {
        const projectId = this.store.projectId()!;
        onCleanup(startLiveBoard(
          async () => { await this.store.refreshItems(true); this.store.noteSyncVersion.update(version => version + 1); },
          this.repo.watchItems ? (changed, connected) => this.repo.watchItems!(projectId, changed, connected) : undefined,
        ));
      }
    });
  }
  private async openNotificationCard(itemId: string, projectId: string): Promise<void> {
    if (!this.auth.user() || !this.store.projects().some(project => project.id === projectId)) return;
    if (this.store.projectId() !== projectId) await this.selectProject(projectId);
    const item = this.store.items().find(candidate => candidate.id === itemId);
    if (item) {
      this.openItem(item);
      this.activityOpen.set(false);
    }
  }
  column(status: Status): Item[] {
    return this.lanes().get(status) ?? [];
  }
  laneCollapsed(status: Status): boolean {
    const projectId = this.store.projectId();
    return !!projectId && (this.collapsedLanes()[projectId] ?? []).includes(status);
  }
  toggleLane(status: Status): void {
    const projectId = this.store.projectId();
    if (!projectId) return;
    const lanes = this.collapsedLanes()[projectId] ?? [];
    this.collapsedLanes.update(saved => ({
      ...saved,
      [projectId]: lanes.includes(status) ? lanes.filter(lane => lane !== status) : [...lanes, status],
    }));
    try {
      localStorage.setItem('devpilot-collapsed-lanes', JSON.stringify(this.collapsedLanes()));
    } catch {}
  }
  statusLabel(status: Status): string {
    return STATUSES.find((s) => s.id === status)?.label ?? status;
  }
  statusColor(status: Status): string {
    return STATUSES.find((s) => s.id === status)?.color ?? "";
  }
  private savePanelState(userId: string): void {
    writePanelState(userId, {
      version: 1, projectId: this.store.projectId(),
      settingsProjectId: this.settingsOpen() ? this.settingsProjectId() : null,
      storyId: this.openPanelRemoved() ? null : this.panel()?.item?.id ?? null,
      settingsSection: this.settingsOpen() ? this.settingsSection() : null,
      connectionProjectId: null,
      activityOpen: this.activityOpen(), shortcutsOpen: this.shortcutsOpen(),
      view: this.view(), archived: this.archived(),
      historyView: this.historyView(),
      historyBranchesOpen: this.historyBranchesOpen(),
    });
  }

  async selectProject(id: string, fromReference = false): Promise<void> {
    if (!this.store.projects().some(project => project.id === id)) return;
    if (id !== this.store.projectId()) {
      this.historyBranchesOpen.set(false);
    }
    if (!fromReference) this.clearReferenceNavigation();
    this.profileOpen.set(false);
    if (this.settingsOpen()) this.clearSettingsLink();
    this.settingsOpen.set(false);
    this.settingsProjectId.set(null);
    this.mobileNav.set(false);
    if (!fromReference) this.panel.set(null);
    this.archived.set(false);
    this.search.set("");
    this.error.set("");
    // Save the user's choice before loading cards, including an immediate reload.
    const userId = this.accountId();
    if (userId && this.panelsReadyFor() === userId) {
      writePanelState(userId, {
        version: 1, projectId: id, storyId: null,
        settingsSection: null,
        connectionProjectId: null, activityOpen: this.activityOpen(), shortcutsOpen: this.shortcutsOpen(),
        view: this.view(), archived: false,
        historyView: id === this.store.projectId() ? this.historyView() : undefined,
        historyBranchesOpen: this.historyBranchesOpen(),
      });
    }
    await this.store.selectProject(id);
  }
  async loadWorkspace(): Promise<void> {
    const userId = this.accountId();
    const version = ++this.workspaceLoadVersion;
    this.panelsReadyFor.set(null);
    if (!userId) return;
    await this.store.load(userId);
    await this.restorePanels(userId, () => this.accountId() === userId && version === this.workspaceLoadVersion);
  }
  private async restorePanels(userId: string, current: () => boolean): Promise<void> {
    if (!current() || this.store.error()) return;
    try {
      const location = new URL(window.location.href);
      // Explicit destinations always win over saved device-local navigation.
      const githubProject = this.projectGitHub?.returningProject(userId);
      if (githubProject && !this.previewContext() && this.store.projects().some(project => project.id === githubProject)) {
        this.openProjectSettings(githubProject, 'github');
        return;
      }
      if (location.hash === '#settings-tool-permissions') {
        const saved = readPanelState(userId);
        if (saved?.projectId && this.store.projects().some(project => project.id === saved.projectId)) {
          await this.selectProject(saved.projectId);
          if (!current() || this.store.error()) return;
        }
        const projectId = location.searchParams.get('settings-project');
        if (projectId && this.store.projects().some(project => project.id === projectId)) {
          await this.openToolPermissionsSettings(projectId, current);
        } else {
          this.clearSettingsLink();
        }
        return;
      }
      if (location.searchParams.has('story')) {
        await this.openLinkedStory(current);
        return;
      }
      const saved = readPanelState(userId);
      if (!saved) return;
      if (saved.projectId && !this.store.projects().some(project => project.id === saved.projectId)) return;
      if (saved.projectId && saved.projectId !== this.store.projectId()) await this.selectProject(saved.projectId);
      if (!current() || this.store.error()) return;
      const story = saved.storyId ? this.store.items().find(item => item.id === saved.storyId) : null;
      if (saved.storyId && !story) return;
      this.view.set(saved.view);
      this.archived.set(saved.archived);
      this.historyBranchesOpen.set(saved.historyBranchesOpen === true);
      if (saved.historyView && saved.projectId) this.selectStoryView(saved.historyView);
      if (story) this.openItem(story);
      if (saved.settingsSection && isProjectSettingsSection(saved.settingsSection)) {
        const projectId = saved.settingsProjectId ?? saved.projectId;
        if (projectId) this.openProjectSettings(projectId, (saved.settingsSection === 'github' && !this.projectGitHub) || (saved.settingsSection === 'repository' && (!this.auth.local || this.previewContext())) ? 'general' : saved.settingsSection);
      } else if (saved.settingsSection) {
        this.openSettings(saved.settingsSection);
      } else if (saved.connectionProjectId) {
        this.openProjectSettings(saved.connectionProjectId, 'ai');
      }
      this.activityOpen.set(saved.activityOpen);
      this.shortcutsOpen.set(saved.shortcutsOpen);
    } finally {
      // Keep startup resets and stale account loads from overwriting saved state.
      if (current() && !this.store.error()) this.panelsReadyFor.set(userId);
    }
  }
  private async openLinkedStory(current: () => boolean): Promise<void> {
    const number = new URL(document.location.href).searchParams.get('story');
    if (!number || !/^\d{8}$/.test(number) || !current()) return;
    try {
      for (const project of this.store.projects()) {
        const items = project.id === this.store.projectId() ? this.store.items() : await this.repo.items(project.id);
        if (!current()) return;
        const item = items.find(candidate => candidate.card_number === Number(number));
        if (!item) continue;
        if (this.store.projectId() !== project.id) await this.selectProject(project.id);
        if (!current()) return;
        if (this.store.error()) throw new Error(this.store.error());
        const story = this.store.items().find(candidate => candidate.id === item.id);
        if (!story) break;
        this.openItem(story);
        return;
      }
      if (current()) this.error.set(`Source story #${number} is unavailable or you do not have access to it.`);
    } catch (error) {
      if (current()) this.error.set(`The source story could not be opened: ${message(error)}`);
    }
  }
  async openPlanningStory(id: string): Promise<void> {
    const projectId = this.store.projectId();
    let item = this.store.items().find(story => story.id === id);
    if (!item) {
      await this.store.refreshItems(true);
      if (this.store.projectId() !== projectId) return;
      item = this.store.items().find(story => story.id === id);
    }
    if (item) this.openItem(item);
    else this.error.set('This story is unavailable. Refresh the project and try again.');
  }

  openItem(item: Item | null = null, status: Status = "ideas", milestoneId?: string): void {
    if (this.store.project()?.onboarding) return;
    if (this.referenceNavigating()) return;
    if (this.panel()) {
      if (this.panel()?.item?.id === item?.id) return;
      this.itemPanel()?.requestClose();
      if (this.panel()) return;
    }
    if (this.settingsOpen()) this.clearSettingsLink();
    this.settingsOpen.set(false);
    this.profileOpen.set(false);
    this.clearReferenceNavigation();
    this.panelOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.panelLane = this.panelOpener?.closest('.board-column')?.querySelector('.lane-toggle')?.getAttribute('aria-controls') ?? null;
    this.panelError.set("");
    this.attentionRequest.set(null);
    this.panel.set({ item, status, milestoneId });
    if (item) this.recordStoryOpening(item);
  }
  clickCard(event: MouseEvent, item: Item): void {
    if (event.target instanceof Element && event.target.closest('a')) return;
    this.openItem(item);
  }

  clickBoardCard(event: MouseEvent, item: Item): void {
    if (this.boardDragStarted && event.detail > 0) {
      event.preventDefault();
      return;
    }
    this.clickCard(event, item);
  }

  resetBoardDragClickGuard(): void {
    // A template listener returning false would cancel the press before CDK sees mousedown.
    this.boardDragStarted = false;
  }

  activateCard(event: KeyboardEvent, item: Item): void {
    if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    this.openItem(item);
  }
  private async openReference(item: Item): Promise<void> {
    if (this.store.projects().some(p => p.id === item.project_id && p.onboarding)) return;
    if (this.referenceNavigating() || this.panel()?.item?.id === item.id) return;
    if (this.panel()) {
      this.itemPanel()?.requestReferenceNavigation(() => void this.navigateReference(item));
      return;
    }
    await this.navigateReference(item);
  }
  backToReference(): void {
    const previous = this.referenceHistory().at(-1);
    if (!previous || this.referenceNavigating()) return;
    this.itemPanel()?.requestReferenceNavigation(() => void this.navigateReference(previous.item, previous),
      'Discard your unsaved changes and return to the previous story?');
  }
  private clearReferenceNavigation(): void {
    this.referenceNavigationVersion++;
    this.referenceHistory.set([]);
    this.referenceNavigating.set(false);
    this.referenceEntry.set(false);
    this.referencePosition.set(null);
    this.referenceContent.set(null);
    this.referenceTransition.clear();
  }
  private showReference(item: Item, position: ItemPanelPosition | null, entering: boolean, content: ItemPanelContent | null = null): void {
    if (this.settingsOpen()) this.clearSettingsLink();
    this.settingsOpen.set(false);
    this.profileOpen.set(false);
    this.activityOpen.set(false);
    this.panelError.set('');
    this.referenceEntry.set(entering);
    this.referencePosition.set(position);
    this.referenceContent.set(content);
    // A new view prevents editor drafts and undo history crossing card identities.
    this.referencePanelKey.update(key => key + 1);
    this.panel.set({ item, status: item.status });
    this.recordStoryOpening(item);
  }
  private referenceRendered(itemId: string, current: () => boolean): Promise<HTMLElement | null> {
    return new Promise(resolve => {
      const finish = (sheet: HTMLElement | null) => { clearTimeout(timeout); rendered.destroy(); resolve(sheet); };
      const rendered = afterEveryRender(() => {
        if (!current()) { finish(null); return; }
        const panel = this.itemPanel();
        if (panel?.item()?.id === itemId) finish(panel.referenceSheet());
      }, { injector: this.injector });
      // A failed deferred editor import must not leave navigation locked.
      const timeout = setTimeout(() => finish(null), 10000);
    });
  }
  private async navigateReference(target: Item, previous?: ReferenceVisit): Promise<void> {
    if (this.referenceNavigating()) return;
    const account = this.accountId();
    const source = this.openPanelItem();
    const sourcePanel = this.itemPanel();
    const sourcePosition = sourcePanel?.visitPosition() ?? { scrollTop: 0, workspaceView: null, follow: null };
    const version = ++this.referenceNavigationVersion;
    const current = () => version === this.referenceNavigationVersion && account === this.accountId();
    this.referenceNavigating.set(true);
    this.references.close();
    try {
      if (!this.store.projects().some(project => project.id === target.project_id)) throw new Error('The target project is no longer available.');
      const candidates = target.project_id === this.store.projectId() ? this.store.items() : await this.repo.items(target.project_id);
      if (!current()) return;
      if (!candidates.some(item => item.id === target.id)) throw new Error('This story is no longer available.');
      const afterDelivery = this.store.noteEvents().at(-1)?.delivery ?? 0;
      const [notes, activity] = await Promise.allSettled([
        this.repo.notes(target.id), this.repo.activity?.(target.id) ?? Promise.resolve([]),
      ]);
      if (!current()) return;
      const content: ItemPanelContent | null = notes.status === 'fulfilled' && activity.status === 'fulfilled'
        ? { itemId: target.id, notes: notes.value, activity: activity.value, afterDelivery } : null;
      await this.referenceTransition.run(previous ? 'back' : 'forward', sourcePanel?.referenceSheet() ?? null, async () => {
        if (target.project_id !== this.store.projectId()) await this.selectProject(target.project_id, true);
        if (!current()) return null;
        const item = this.store.items().find(item => item.id === target.id);
        if (!item) throw new Error(this.store.error() || 'This story is no longer available.');
        if (previous) this.referenceHistory.update(history => history.slice(0, -1));
        else if (source) this.referenceHistory.update(history => [...history.slice(-49), { item: source, position: sourcePosition }]);
        else this.panelOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const position = previous?.position ?? {
          scrollTop: 0,
          workspaceView: 'story',
          rightAligned: !!source && (!sourcePosition.workspaceView || !!sourcePosition.rightAligned),
          narrowReference: !!sourcePosition.workspaceView,
          follow: null,
        };
        this.showReference(item, position, !previous, content);
        return this.referenceRendered(item.id, current);
      });
    } catch (error) {
      if (!current()) return;
      this.referenceTransition.cancel();
      // A failed cross-project load must leave the original card recoverable.
      if (source && this.store.projectId() !== source.project_id) {
        await this.selectProject(source.project_id, true);
        if (!current()) return;
        this.showReference(this.store.items().find(item => item.id === source.id) ?? source, sourcePosition, false);
      }
      this.panelError.set(`Could not open the story: ${message(error)}`);
      if (!this.panel()) this.notify(this.panelError());
    } finally {
      if (current()) {
        this.referenceNavigating.set(false);
        afterNextRender(() => {
          if (!current()) return;
          const panel = this.itemPanel();
          // The return animation can change the scroll range as the panel resizes.
          if (previous && panel?.item()?.id === target.id) {
            panel.restoreScrollPosition(previous.position.scrollTop);
          }
          panel?.focusReference();
        }, { injector: this.injector });
      }
    }
  }
  private recordStoryOpening(item: Item): void {
    const userId = this.accountId();
    if (item && userId && this.repo.recordStoryView) {
      const projectId = item.project_id;
      ++this.historyVersion;
      const previous = this.storyViews();
      const events = previous?.userId === userId && previous.projectId === projectId ? previous.events : [];
      this.storyViews.set({ userId, projectId, events: [{ item_id: item.id, opened_at: new Date().toISOString() }, ...events].slice(0, 10) });
      this.historyWrites = this.historyWrites.then(async () => {
        if (this.accountId() === userId) await this.repo.recordStoryView!(projectId, item.id);
      }).catch(error => { if (this.accountId() === userId) this.error.set(`Story viewing history could not be saved: ${message(error)}`); });
    }
  }
  showProjectForm(mode: "create" | "rename" | "delete", projectId: string | null = null): void {
    const project = this.store.projects().find(entry => entry.id === projectId);
    if (mode !== "create" && !project) return;
    this.error.set("");
    this.projectFolder = '';
    this.projectFormId.set(project?.id ?? null);
    this.projectName = mode === "rename" ? project?.name ?? "" : "";
    this.deleteName = "";
    this.projectForm.set(mode);
  }
  async saveProject(): Promise<void> {
    if (this.store.busy()) return;
    this.error.set("");
    try {
      const mode = this.projectForm();
      const project = this.projectFormTarget();
      if (mode === 'details') {
        const saved = this.savedDetails;
        if (!saved || saved.id !== project?.id || project.onboarding !== 'details' ||
            this.pickingFolder() || !this.projectFolder.trim() || !this.projectName.trim()) return;
        await this.store.continueOnboarding(saved.id, {
          direction: 'save', name: this.projectName.trim(), path: this.projectFolder.trim(),
          previousName: saved.previousName, previousFolder: saved.previousFolder,
        });
        this.projectForm.set(null);
        return;
      }
      if (mode === "create") {
        if (this.pickingFolder() || (this.useProjectFolder() && !this.projectFolder.trim())) return;
        await this.store.createProject(this.projectName, this.useProjectFolder()
          ? { mode: 'existing', path: this.projectFolder.trim() } : undefined);
      }
      else if (mode === "rename" && project)
        await this.store.renameProject(project.id, this.projectName);
      else if (mode === "delete" && project && this.deleteName === project.name) {
        const headers = await this.store.deleteProject(project.id);
        if (headers.length) this.saveCleanup([...new Set([...this.cleanupHeaders(), ...headers])]);
        if (this.settingsOpen() && this.settingsProjectId() === project.id) this.closeSettings();
      }
      else return;
      this.projectForm.set(null);
      if (mode === "create" && this.store.project()?.onboarding) {
        this.panel.set(null);
        this.mobileNav.set(false);
        if (this.settingsOpen()) this.closeSettings();
        this.profileOpen.set(false);
        return;
      }
      if (mode !== "delete") this.notify("Project saved");
    } catch (e) {
      this.error.set(message(e));
    }
  }
  readonly setContextStory = (itemId: string, contextItemId: string, linked: boolean): Promise<void> =>
    this.store.setContextStory(itemId, contextItemId, linked);
  readonly persistCard = async (draft: ItemDraft): Promise<void> => {
    const item = this.openPanelItem();
    if (!item || this.openPanelRemoved()) throw new Error('This story is no longer available.');
    await this.store.saveItem(draft, item.id);
  };
  async saveItem(draft: ItemDraft): Promise<void> {
    this.panelError.set("");
    try {
      const item = await this.store.saveItem(draft, this.panel()?.item?.id);
      const created = !this.panel()?.item;
      this.panel.set({ item, status: item.status });
      if (created) this.recordStoryOpening(item);
      this.notify("Story saved");
    } catch (e) {
      this.panelError.set(message(e));
    }
  }
  async openFork(item: Item): Promise<void> {
    const account = this.accountId();
    await this.store.refreshItems(true);
    if (account !== this.accountId() || item.project_id !== this.store.projectId()) return;
    this.store.items.update(items => items.some(candidate => candidate.id === item.id) ? items : [...items, item]);
    this.clearReferenceNavigation();
    this.showReference(item, null, false);
    this.notify('Story forked');
  }
  async archiveItem(): Promise<void> {
    const item = this.openPanelItem();
    if (!item) return;
    this.panelError.set("");
    try {
      await this.store.archiveItem(item.id, !item.archived_at);
      this.closeItem();
      this.notify(item.archived_at ? "Story restored" : "Story archived");
    } catch (e) {
      this.panelError.set(message(e));
    }
  }
  async deleteItem(): Promise<void> {
    const item = this.openPanelItem();
    if (!item?.archived_at || this.openPanelRemoved()) return;
    this.panelError.set("");
    try {
      await this.store.deleteItem(item.id);
      this.closeItem();
      this.notify("Story permanently deleted");
    } catch (e) {
      this.panelError.set(message(e));
    }
  }
  async changeStatus(item: Item, status: Status): Promise<void> {
    if (item.status === status || this.store.busy()) return;
    this.error.set("");
    try {
      await this.store.saveItem({ ...item, status }, item.id);
      this.notify(`Moved to ${this.statusLabel(status)}`);
    } catch (e) {
      this.error.set(message(e));
    }
  }
  appendLanePlaceholder(event: CdkDragEnter<Status, unknown>): void {
    const cards = event.container.element.nativeElement.querySelector(
      ':scope > .column-items:not([inert]) > .lane-cards:not(.lane-cards-leave)',
    );
    const placeholder = event.item.getPlaceholderElement();
    // Keep the original position when returning to the source lane, if CDK found it.
    if (event.item.dropContainer !== event.container || placeholder.parentElement !== cards) {
      cards?.insertBefore(placeholder, cards.querySelector(':scope > .add-idea-box'));
    }
  }
  protected updateCollapsedDropLane(event: CdkDragMove<Item>): void {
    if (this.expandedLaneCount() === this.statuses.length) return;
    // CDK keeps the last container active between lanes. Hit-test the actual pointer
    // so the collapsed-lane indicator clears over a gap as well as over another lane.
    const { x, y } = event.pointerPosition;
    const hit = event.source.element.nativeElement.ownerDocument.elementFromPoint(x, y);
    this.hoveredCollapsedDropLane.set(hit?.closest<HTMLElement>('.workspace-board > .lane-collapsed') ?? null);
  }
  drop(event: CdkDragDrop<Status, Status, Item>): void {
    if (event.isPointerOverContainer && event.previousContainer !== event.container)
      void this.changeStatus(event.item.data, event.container.data);
  }
  async changeListStatus(item: Item, event: Event): Promise<void> {
    const control = event.target as HTMLSelectElement;
    const next = control.value as Status;
    control.value = item.status;
    await this.changeStatus(item, next);
    control.value =
      this.store.items().find((i) => i.id === item.id)?.status ?? item.status;
  }
  async signOut(): Promise<void> {
    try {
      await this.auth.signOut();
      this.signInPhase.set('idle');
    } catch (e) {
      this.error.set(message(e));
    }
  }
  notify(text: string): void {
    clearTimeout(this.toastTimer);
    this.toast.set(text);
    this.toastTimer = setTimeout(() => this.toast.set(""), 3500);
  }
}
