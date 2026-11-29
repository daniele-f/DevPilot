import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { PRIORITIES, STATUSES, TYPES, visibleItems } from '../core/models';
import type { Activity, Item } from '../core/models';
import { DETAILS_SEPARATOR } from '../core/error-info';
import { TimelinePreferences } from '../core/timeline-preferences';
import { ActivityTooltip } from './activity-tooltip';
import { BoardCardContent } from './board-card-content';
import { ProjectSummary, StorySearch, StoryViewSwitcher, type StoryDisplayMode } from './board-controls';
import { BrandLoader } from './brand-loader';
import { CodexStatusPill } from './codex-status-pill';
import { CodexModelPicker } from './codex-model-picker';
import { CodexWorkspacePicker } from './codex-workspace-picker';
import { CODEX_RUNS, CodexClient } from '../core/codex-runs';
import { CodexStats } from './codex-stats';
import { CollapseToggle } from './collapse-toggle';
import { ConfirmationDialog } from './confirmation-dialog';
import { ContextStoryModePicker, type ContextStoryMode } from './context-story-mode-picker';
import { ContextStorySearch } from './context-story-search';
import { ErrorNotice } from './error-notice';
import { Icon } from './icon';
import { GitGraph, GitGraphToggle, type GitGraphPanelState } from './git-graph';
import { NoteContent, jumpToNote } from './note-content';
import { NoteMenu } from './note-menu';
import { StoryCardSkeleton } from './story-card-skeleton';
import { StoryListEmpty } from './story-list-empty';
import { StoryPriority, StoryTypeLabel } from './story-indicators';
import { TimelineFilter } from './timeline-filter';
import { WorkflowSummary } from './workflow-summary';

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
    ActivityTooltip, BoardCardContent, BrandLoader, CodexModelPicker, CodexWorkspacePicker, CodexStats, CodexStatusPill,
    CollapseToggle, ConfirmationDialog, ContextStoryModePicker,
    ContextStorySearch, ErrorNotice,
    GitGraph, GitGraphToggle, Icon, NoteContent, NoteMenu, ProjectSummary, StoryCardSkeleton, StoryListEmpty, StoryPriority, StorySearch, StoryTypeLabel,
    StoryViewSwitcher, TimelineFilter, WorkflowSummary,
  ],
  providers: [
    { provide: TimelinePreferences, useFactory: createDemoTimelinePreferences },
    { provide: CODEX_RUNS, useFactory: () => {
      let selected: string | null = null;
      return {
        models: async () => [{ id: 'sample-model', label: 'Example Codex model' }],
        modelPreference: async (_scope, _id, model) => {
          if (model !== undefined) selected = model;
          return { model: selected };
        },
      } satisfies Pick<CodexClient, 'models' | 'modelPreference'>;
    } },
  ],
  templateUrl: './ui-showcase.html',
  styleUrl: './ui-showcase.css',
})
export class UiShowcase {
  readonly sampleDraftModel = signal<string | null>(null);
  private readonly sectionNav = viewChild.required<ElementRef<HTMLElement>>('sectionNav');
  readonly sectionLinkBase: string;
  readonly lastAction = signal('');
  readonly confirmationOpen = signal(false);
  protected readonly showLoaderPath = signal(false);
  readonly contextStoryMode = signal<ContextStoryMode | null>(null);
  readonly sampleSidebarCollapsed = signal(false);
  readonly view = signal<StoryDisplayMode>('board');
  readonly query = signal('');
  readonly laneOpen = signal(true);
  readonly gitGraphOpen = signal(false);
  readonly sampleGitGraph: GitGraphPanelState = {
    state: 'ready', hasMore: false,
    commits: [
      { hash: 'aa45121', shortHash: 'aa45121', subject: 'Merge keyboard shortcuts', parents: ['ce020af', '7452d01'],
        labels: [{ name: 'main', base: true, cardNumber: null, title: null }] },
      { hash: '7452d01', shortHash: '7452d01', subject: 'Add keyboard shortcuts to the board', parents: ['ce020af'],
        labels: [{ name: 'devpilot/sample-project/sample-story', base: false, cardNumber: 42, title: 'Add keyboard shortcuts to the board' }] },
      { hash: 'ce020af', shortHash: 'ce020af', subject: 'Add the story board', parents: [], labels: [] },
    ],
  };
  readonly priorities = PRIORITIES;
  readonly types = TYPES;
  readonly todo = STATUSES[2];
  readonly timeline = inject(TimelinePreferences);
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
    try {
      if (document.defaultView?.localStorage.getItem('devpilot-theme') === 'light') {
        document.documentElement.dataset['theme'] = 'light';
      }
    } catch {
      // Use the default theme if storage is unavailable.
    }
  }
}
