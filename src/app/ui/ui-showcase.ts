import { RepositoryChoice } from './repository-choice';
import { LoadingDots } from './loading-dots';
import { DOCUMENT } from '@angular/common';
import type { GitGraphHistory, GitLogFilters } from '../core/git-graph';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { REPOSITORY } from '../core/repository';
import { PRIORITIES, STATUSES, TYPES, visibleItems } from '../core/models';
import type { Activity, Item } from '../core/models';
import { DETAILS_SEPARATOR } from '../core/error-info';
import { TimelinePreferences } from '../core/timeline-preferences';
import { ActivityTooltip } from './activity-tooltip';
import { BoardCardContent } from './board-card-content';
import { CardScrollControls } from './card-scroll-controls';
import { CardTimestamp } from './card-timestamp';
import { ProjectSummary, ReopenLastStoryButton, StorySearch, StoryViewSwitcher, type StoryDisplayMode } from './board-controls';
import { BrandLoader } from './brand-loader';
import { CodexStatusPill } from './codex-status-pill';
import { CodexModelPicker } from './codex-model-picker';
import { CodexMessageField } from './codex-message-field';
import { CODEX_RUNS, CodexClient } from '../core/codex-runs';
import { CodexStats } from './codex-stats';
import { CollapseToggle, sidebarMotion } from './collapse-toggle';
import { ConfirmationDialog } from './confirmation-dialog';
import { ContextStoryModePicker } from './context-story-mode-picker';
import { ContextStorySearch } from './context-story-search';
import { InlineNotice } from './inline-notice';
import { ErrorNotice } from './error-notice';
import { Icon } from './icon';
import { IconToggle } from './icon-toggle';
import { GitGraph } from './git-graph';
import { GitStashes } from './git-stash-dialog';
import type { StashEntry, StashWorktree } from '../core/git-stashes';
import { MarkdownField } from './markdown-field';
import { RichMarkdownEditor } from './rich-markdown-editor';
import { NoteContent, jumpToNote } from './note-content';
import { NoteMenu } from './note-menu';
import { ProfileDetails } from './profile-details';
import { StoryCardSkeleton } from './story-card-skeleton';
import { StoryListEmpty } from './story-list-empty';
import { StoryPriority, StoryTypeLabel } from './story-indicators';
import { SwitchControl } from './switch-control';
import { TimelineFilter } from './timeline-filter';
import { TimelineEmptyState } from './timeline-empty-state';
import { WorkflowSummary } from './workflow-summary';
import { StoryWorkEntryCard, type StoryWorkEntry } from './story-workspace';
import { StoryChangesView } from './story-changes-view';
import { ProjectGitHubPanel } from './project-github-panel';
import type { GitHubResult, ProjectGitHubClient } from '../core/project-github';

function createDemoTimelinePreferences() {
  const notes = signal(true);
  const activities = signal(true);
  return {
    showNotes: notes.asReadonly(),
    showActivities: activities.asReadonly(),
    setShowNotes: (value: boolean) => notes.set(value),
    setShowActivities: (value: boolean) => activities.set(value),
  } satisfies Pick<TimelinePreferences, 'showNotes' | 'showActivities' | 'setShowNotes' | 'setShowActivities'>;
}

@Component({
  selector: 'app-root',
  imports: [
    ActivityTooltip, BoardCardContent, BrandLoader, CardScrollControls, CardTimestamp, LoadingDots,
    RepositoryChoice, CodexMessageField, CodexModelPicker, CodexStats, CodexStatusPill,
    CollapseToggle, ConfirmationDialog, ContextStoryModePicker,
    ContextStorySearch, ErrorNotice, InlineNotice,
    GitGraph, GitStashes, Icon, IconToggle, MarkdownField, NoteContent, NoteMenu, ProfileDetails, ProjectSummary, RichMarkdownEditor,
    ReopenLastStoryButton, StoryCardSkeleton, StoryListEmpty, StoryPriority, StorySearch, StoryTypeLabel,
    StoryViewSwitcher, SwitchControl, TimelineFilter, TimelineEmptyState, WorkflowSummary, StoryWorkEntryCard, StoryChangesView, ProjectGitHubPanel,
  ],
  providers: [
    { provide: REPOSITORY, useValue: {} },
    { provide: TimelinePreferences, useFactory: createDemoTimelinePreferences },
    { provide: CODEX_RUNS, useFactory: () => {
      const selected: Record<'projects' | 'items', string | null> = { projects: 'sample-model', items: null };
      const sampleTrees: StashWorktree[] = [
        { path: '/projects/devpilot', branch: 'main', head: 'a'.repeat(40) },
        { path: '/projects/devpilot/worktrees/card-42', branch: 'card-42', head: 'b'.repeat(40) },
      ];
      let sampleEntries: StashEntry[] = [{ hash: 'c'.repeat(40), subject: 'On card-42: Saved board edits', date: '2026-01-15T12:00:00Z' }];
      return {
        stashes: {
          list: async () => ({ entries: sampleEntries, worktrees: sampleTrees }),
          inspect: async () => ({ files: [
            { path: 'src/board.ts', status: 'M', patch: '@@ -1 +1 @@\n-const list = [];\n+const board = [];\n' },
            { path: 'docs/board.md', status: 'A', patch: '@@ -0,0 +1 @@\n+The board shows all active stories grouped by status.\n' },
          ] }),
          create: async (_projectId, tree, _includeUntracked, message) => {
            sampleEntries = [{ hash: String(Date.now()).padStart(40, '1'), subject: `On ${tree.branch}: ${message || 'Saved changes'}`,
              date: new Date().toISOString() }, ...sampleEntries];
          },
          apply: async () => {},
        },
        models: async () => [
          { id: 'sample-model', label: 'Example Codex model' },
          { id: 'sample-override', label: 'Another Codex model' },
        ],
        modelPreference: async (scope, _id, model) => {
          if (model !== undefined) selected[scope] = model;
          return { model: selected[scope] };
        },
      } satisfies Pick<CodexClient, 'models' | 'modelPreference' | 'stashes'>;
    } },
  ],
  templateUrl: './ui-showcase.html',
  styleUrl: './ui-showcase.css',
})
export class UiShowcase {
  private readonly sampleGitHubState = signal<GitHubResult>({
    connection: { fullName: 'example/devpilot', baseBranch: 'main' }, status: 'reconnect',
  });
  protected readonly sampleGitHubApi: ProjectGitHubClient = {
    returningProject: () => null,
    takeCallback: () => null,
    navigate: () => {},
    invoke: async (_projectId, action) => {
      switch (action.action) {
        case 'start':
          this.sampleGitHubState.update(state => ({ ...state, repositories: [
            { id: 1, fullName: 'example/devpilot', defaultBranch: 'main' },
            { id: 2, fullName: 'example/workspace', defaultBranch: 'main' },
          ] }));
          return {};
        case 'branches': return { branches: ['main', 'release/v1'] };
        case 'connect':
          this.sampleGitHubState.set({ status: 'connected', connection: {
            fullName: action.repositoryId === 1 ? 'example/devpilot' : 'example/workspace', baseBranch: action.branch,
          } });
          break;
        case 'disconnect': this.sampleGitHubState.set({ status: 'disconnected', connection: null }); break;
        case 'cancel': this.sampleGitHubState.update(({ repositories: _repositories, ...status }) => status); break;
      }
      return this.sampleGitHubState();
    },
  };
  readonly sampleChangedFiles = [
    { path: 'src/app/title.ts', status: 'M' },
    { path: 'src/styles.css', status: 'A' },
  ];
  readonly readSampleFileDiff = async (_source: string, path: string) => ({
    patch: path.endsWith('.css') ? '@@ -0,0 +1 @@\n+:root { color-scheme: light dark; }\n'
      : '@@ -1 +1 @@\n-export const title = "Workspace";\n+export const title = "Stories";\n',
  });
  readonly sampleDraftModel = signal<string | null>(null);
  readonly sampleDisplayName = signal('Alex Quinn');
  readonly samplePasswordChange = async (): Promise<void> => {};
  readonly saveSampleDisplayName = async (name: string): Promise<void> => {
    this.sampleDisplayName.set(name);
  };
  sampleCodexReply = '';
  private readonly sectionNav = viewChild.required<ElementRef<HTMLElement>>('sectionNav');
  readonly sectionLinkBase: string;
  readonly lastAction = signal('');
  readonly sampleNoteTimestamp = new Date(new Date().getFullYear(), 0, 15, 12).toISOString();
  readonly sampleWorkEntries: StoryWorkEntry[] = [
    { stage: 'brainstorm', status: 'Nothing needed from you right now.', showStageShortcuts: true },
    { stage: 'brainstorm', status: 'Codex has a proposal for you.', label: 'Review proposal', attention: true },
    { stage: 'build', status: 'Codex is working. Nothing needed from you right now.' },
    { stage: 'review', status: 'Prepare the changes so you can test them.', label: 'Prepare for testing', attention: true },
  ];
  readonly sampleTogglePressed = signal(true);
  readonly sampleIconTogglePressed = signal(true);
  readonly sampleScrollEdge = signal<'top' | 'bottom' | null>(null);
  readonly sampleStatsEnabled = signal(true);
  readonly sampleLimits = signal(true);
  readonly sampleCpu = signal(false);
  readonly sampleSwitchChecked = signal(true);
  readonly confirmationOpen = signal(false);
  protected readonly showLoaderPath = signal(false);
  readonly contextStorySearchOpen = signal(false);
  readonly sampleSidebarCollapsed = signal(false);
  protected readonly sidebarMotion = sidebarMotion(this.sampleSidebarCollapsed);
  readonly view = signal<StoryDisplayMode>('board');
  readonly sampleHistoryGraph = viewChild(GitGraph);
  readonly sampleHistoryQuery = signal('');
  readonly query = signal('');
  readonly laneOpen = signal(true);
  readonly sampleLaneCount = 128;
  readonly sampleCardNumbers = new Set([42]);
  readonly sampleFilters = signal<GitLogFilters>({});
  readonly sampleChanges = async () => ({ files: [{ status: 'M', path: 'src/app/board.ts' }] });
  readonly sampleDiff = async (_hash: string, _file: string, _signal: AbortSignal, full: boolean) => ({
    patch: (full ? '@@ -1,6 +1,6 @@\n // Board defaults\n \n' : '@@ -3,4 +3,4 @@\n')
      + ' const page = 1;\n const limit = 20;\n \n-const view = "list";\n+const view = "board";\n',
  });
  readonly sampleGitGraph: Extract<GitGraphHistory, { state: 'ready' }> = {
    state: 'ready', hasMore: false, currentBranch: 'main',
    references: [
      { name: 'main', hash: 'aa45121', kind: 'branch' },
      { name: 'devpilot/sample-project/sample-story', hash: '7452d01', kind: 'branch' },
    ],
    commits: [
      { hash: 'aa45121', shortHash: 'aa45121', committedAt: new Date().toISOString(), subject: 'Merge keyboard shortcuts', parents: ['ce020af', '7452d01'],
        labels: [{ name: 'main', base: true, cardNumber: null, title: null }] },
      { hash: '7452d01', shortHash: '7452d01', committedAt: '2026-01-16T14:30:00Z', subject: 'Add keyboard shortcuts to the board', parents: ['ce020af'],
        labels: [{ name: 'devpilot/sample-project/sample-story', base: false, cardNumber: 42, title: 'Add keyboard shortcuts to the board' }] },
      { hash: 'ce020af', shortHash: 'ce020af', committedAt: '2026-01-15T12:00:00Z', subject: 'Add the story board', parents: [], labels: [] },
    ],
  };
  readonly filteredSampleGraph = computed(() => {
    const filters = this.sampleFilters();
    const commits = this.sampleGitGraph.commits.map(commit => ({ ...commit, author: 'DevPilot', changedPaths: ['src/app/board.ts'] }));
    const tip = this.sampleGitGraph.references?.find(ref => ref.kind + '/' + ref.name === filters.ref);
    return { ...this.sampleGitGraph, commits: commits.filter((commit, index) =>
      (!tip || index >= commits.findIndex(row => row.hash === tip.hash))
      && (!filters.since || commit.committedAt.slice(0, 10) >= filters.since)
      && (!filters.author || commit.author.includes(filters.author))
      && (!filters.path || 'src/app/board.ts'.startsWith(filters.path))) };
  });
  readonly priorities = PRIORITIES;
  readonly types = TYPES;
  readonly todo = STATUSES[2];
  readonly timeline = inject(TimelinePreferences);
  readonly sampleDescription = [
    'Use the **keyboard** to move between board lanes.',
    'Tab moves to the next lane control.',
    'Enter opens the focused card.',
    'Escape returns to the board.',
    'Selecting a card opens its description.',
    'Long descriptions open with a six-line preview.',
    'The chevron expands the editor.',
    'You can scroll inside the preview.',
    'The full description stays editable.',
  ].join('\n');
  readonly sampleNote = '**Keyboard review**\n\n- Use Tab to reach the lane controls.\n- Use Enter to open a story.';
  readonly sampleQuote = '> **Me** [Original note](#story-note-showcase-original "user 2026-01-15T12:00:00Z")\n>\n> Keyboard review. Use Tab to reach the lane controls.';
  readonly sampleQuotedReply = this.sampleQuote + '\n\nI’ll check the board shortcuts next.';
  jumpToSampleQuote(event: MouseEvent, source: HTMLElement): void {
    if (!(event.target instanceof Element) || !event.target.closest('a[href="#' + source.id + '"]')) return;
    event.preventDefault();
    jumpToNote(source);
  }
  readonly sampleError = 'The sample story could not be saved. Check the title and try again.'
    + DETAILS_SEPARATOR + 'Example validation error: the title is required.';
  readonly sampleStory: Item = {
    id: 'sample-story',
    project_id: 'sample-project',
    card_number: 42,
    title: 'Add keyboard shortcuts to the board',
    description: 'Let people move between lanes and open stories from the keyboard.',
    type: 'feature',
    priority: 'medium',
    status: 'todo',
    archived_at: null,
    created_at: '2026-01-15T12:00:00Z',
    updated_at: '2026-01-15T12:00:00Z',
  };
  readonly sampleActivity: Activity = {
    id: 'sample-activity',
    sequence: 1,
    item_id: this.sampleStory.id,
    actor: 'user',
    created_at: this.sampleStory.created_at,
    kind: 'changed',
    field: 'title',
    old_value: 'Add board shortcuts',
    new_value: this.sampleStory.title,
  };
  readonly sampleDescriptionActivity: Activity = {
    ...this.sampleActivity,
    id: 'sample-description-activity',
    field: 'description',
    old_value: 'Let people move betwen lanes and open stories.',
    new_value: 'Let people move between lanes and open focused stories.',
  };
  readonly sampleChecklistActivity: Activity = {
    ...this.sampleActivity,
    id: 'sample-checklist-activity',
    actor: 'codex',
    field: 'acceptance_criteria',
    old_value: [
      { text: 'Reach the lane controls with Tab', completed: false },
      { text: 'Open a focused story with Enter', completed: true, checked_by: 'user' },
    ],
    new_value: [
      { text: 'Reach the lane controls with Tab', completed: true, checked_by: 'codex' },
      { text: 'Open a focused story with Enter', completed: false },
    ],
  };
  readonly sampleResults = computed(() => visibleItems([this.sampleStory], false, this.query()));
  readonly checklist = signal([
    { text: 'Reach the lane controls with Tab', completed: true },
    { text: 'Open a focused story with Enter', completed: false },
  ]);
  readonly handoff = computed<Item>(() => ({
    ...this.sampleStory,
    next_actor: 'user',
    acceptance_criteria: this.checklist(),
  }));

  toggleCriterion(index: number, checked: boolean): void {
    this.checklist.update(entries => entries.map((entry, i) =>
      i === index ? { ...entry, completed: checked } : entry));
  }

  constructor() {
    const document = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const nav = this.sectionNav().nativeElement;
      const updateNavHeight = () => nav.parentElement?.style.setProperty(
        '--showcase-nav-height', `${nav.offsetHeight}px`,
      );
      updateNavHeight();
      const observer = new ResizeObserver(updateNavHeight);
      observer.observe(nav, { box: 'border-box' });
      destroyRef.onDestroy(() => observer.disconnect());
    });
    // The app's root base URL would otherwise resolve fragment-only links to the board.
    const location = document.location;
    this.sectionLinkBase = location ? location.pathname + location.search : '/ui-showcase';
    inject(Title).setTitle('UI Component Showcase · DevPilot');
    inject(Meta).addTag({ name: 'robots', content: 'noindex' });
  }
}
