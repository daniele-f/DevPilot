import { CardText } from './card-references';
import { ErrorNotice } from './error-notice';
import { RewriteText } from './rewrite-text';
import { CodexModelPicker } from './codex-model-picker';
import { CodexStatusPill } from './codex-status-pill';
import { QuickAccept } from "./quick-accept";
import { ConfirmationDialog } from './confirmation-dialog';
import { MissingTitleDialog } from './missing-title-dialog';
import { ConfirmationOptions } from './confirmation-options';
import { NoteDrafts } from '../core/note-drafts';
import { TimelinePreferences } from '../core/timeline-preferences';
import { TimelineFilter } from './timeline-filter';
import { TimelineEmptyState } from './timeline-empty-state';
import { ActivityTooltip } from './activity-tooltip';
import {
  Component,
  ChangeDetectorRef,
  OnInit,
  OnChanges,
  SimpleChanges,
  DestroyRef,
  input,
  output,
  signal,
  computed,
  inject,
  afterNextRender,
  afterEveryRender,
  afterRenderEffect,
  Injector,
  viewChild,
  viewChildren,
  effect,
  untracked,
  ElementRef,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { DatePipe, TitleCasePipe, NgTemplateOutlet } from "@angular/common";
import { SettingsPreferences } from '../core/settings-preferences';
import { CardTimestamp } from './card-timestamp';
import { copyTextToClipboard } from '../core/clipboard';
import { A11yModule } from "@angular/cdk/a11y";
import { CdkScrollable } from '@angular/cdk/scrolling';
import { TextareaFit } from "./textarea-fit";
import { CardScrollState } from './card-scroll-state';
import { CardScrollControls } from './card-scroll-controls';
import { NoteContent, jumpToNote } from "./note-content";
import { NoteMenu } from './note-menu';
import { brainstormStartedLabel, createNoteQuote, noteAnchorId, noteAuthorName, noteQuoteFragment } from './note-markdown';
import { NoteAttachments, ImagePreview } from './note-attachments';
import { CardImageField } from './card-image-field';
import { CardImageUploads } from '../core/card-image-uploads';
import { ImageDrafts } from '../core/image-drafts';
import { MarkdownField } from './markdown-field';
import { RichMarkdownEditor } from './rich-markdown-editor';
import {
  Item,
  AcceptanceCriterion,
  Activity,
  ItemDraft,
  Note,
  PRIORITIES,
  STATUSES,
  Status,
  TYPES,
  validateItem,
  validateCardTitle,
} from "../core/models";
import { REPOSITORY } from "../core/repository";
import { NoteEvent, applyNoteEvent } from "../core/note-events";
import { message } from "../core/store";
import { Icon } from "./icon";
import { storyTimeline, activityAuthor, activityAction, previewActivityUrl } from "../core/activity";
import { CodexRunPanel } from './codex-run-panel';
import { STORY_WORK_STAGES, StoryWorkEntryCard, storyWorkEntry, type StoryWorkStage } from './story-workspace';
import { StoryDisclosure } from './story-disclosure';
import { StoryChangedFiles } from './story-changed-files';
import { CODEX_RUNS } from '../core/codex-runs';
import { ForkStoryDialog } from './fork-story-dialog';
import { ContextStories, type ContextStoriesView } from './context-stories';
export interface ItemPanelPosition {
  scrollTop: number;
  workspaceView: StoryWorkspaceView | null;
  rightAligned?: boolean;
  narrowReference?: boolean;
  sideScrollTop?: number;
  workspaceStoryScrollTop?: number;
  follow: 'top' | 'bottom' | null;
  contextStories?: ContextStoriesView;
}
type StoryWorkspaceView = 'story' | 'changes' | StoryWorkStage;
export interface ItemPanelContent { itemId: string; notes: Note[]; activity: Activity[]; afterDelivery: number; }
@Component({
  selector: "dp-item-panel",
  imports: [ContextStories, ForkStoryDialog, CardText, CardTimestamp, CdkScrollable, RewriteText, CodexModelPicker, CodexStatusPill, ActivityTooltip, TimelineFilter, TimelineEmptyState, ErrorNotice, ConfirmationOptions, ConfirmationDialog, MissingTitleDialog, QuickAccept, FormsModule, DatePipe, TitleCasePipe, NgTemplateOutlet, A11yModule, TextareaFit, Icon, NoteContent, NoteMenu, NoteAttachments, CardImageField, MarkdownField, RichMarkdownEditor, CodexRunPanel, StoryWorkEntryCard, StoryDisclosure, StoryChangedFiles, CardScrollControls],
  template: `
    @if (forkOpen() && item(); as source) {
      <dp-fork-story-dialog [source]="source" (cancelled)="forkOpen.set(false)" (created)="forkCreated($event)" />
    }
    @if (missingTitle()) {
      <dp-missing-title-dialog [projectId]="item()?.project_id || projectId()" [description]="draft.description" [creating]="!item()"
        (accepted)="useMissingTitle($event)" (cancelled)="closeMissingTitle()" />
    }
    @if (confirmation(); as pending) {
      <dp-confirmation-dialog [message]="pending.message" [busy]="confirmationBusy()"
        [title]="pending.action === 'delete' ? 'Permanently delete story?' : 'Discard changes?'"
        [cancelLabel]="pending.action === 'delete' ? 'Cancel' : 'Keep editing'"
        [confirmLabel]="pending.action === 'delete' ? 'Permanently delete story' : 'Discard changes'"
        (cancelled)="cancelConfirmation($event)" (discarded)="discardConfirmed()" />
    }
    <div class="sheet-backdrop" [inert]="!!confirmation() || missingTitle() || navigationBusy()" (click)="requestPanelDismiss()" (wheel)="onScrollWheel($event)"></div>
    <section
      class="item-sheet story-sheet"
      [class.item-sheet-reference-child]="canGoBack()"
      [class.item-sheet-workspace]="workspaceView()"
      [class.item-sheet-workspace-right]="workspaceView() && initialPosition()?.rightAligned"
      [class.item-sheet-reference-narrow]="workspaceView() && initialPosition()?.narrowReference"
      role="dialog"
      tabindex="-1"
      aria-modal="true"
      [attr.aria-label]="workspaceView() ? 'Codex workspace: ' + draft.title : item() ? draft.title : 'New story'"
      [inert]="!!confirmation() || missingTitle() || navigationBusy()"
      [cdkTrapFocus]="!confirmation() && !missingTitle()"
      [cdkTrapFocusAutoCapture]="true"
      (keydown)="onScrollKeyDown($event)"
      (wheel)="onScrollWheel($event)"
    >
      <header class="sheet-header" [hidden]="!!workspaceView()">
        <div class="card-header-content"><div class="card-heading">
        @if (!item()) { <span class="eyebrow">NEW STORY</span> }
        @if (item()?.card_number; as number) {
          <ng-container [ngTemplateOutlet]="cardNumber" [ngTemplateOutletContext]="{number}" />
        }
        <ng-container [ngTemplateOutlet]="codexHeaderControls" />
        @if (item()?.forked_from_number; as number) {
          <span class="muted">Forked from <dp-card-text [text]="'#' + number" /></span>
        }
        </div>
        <div #headerTitle class="card-header-title" [class.card-header-title-visible]="headerTitleVisible()" aria-hidden="true">
          <div><span><dp-card-text [text]="draft.title" /></span></div>
        </div></div><div class="sheet-header-actions">
        <button
          type="button"
          class="icon-button"
          aria-label="Expand story to fullscreen"
          title="Expand to fullscreen"
          [disabled]="!item()"
          (click)="openWorkspace('story')"
        >
          <dp-icon name="expand" />
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label="Close story"
          [title]="canGoBack() ? 'Return to previous story' : 'Close story'"
          (click)="requestPanelDismiss()"
          [disabled]="panelDismissBlocked()"
        >
          <dp-icon name="close" />
        </button>
        </div>
      </header>
      @if (workspaceView() && item(); as current) {
        <header class="story-workspace-header">
          <div class="story-workspace-heading">
            <button #backToStory type="button" class="secondary" [disabled]="panelDismissBlocked()" (click)="requestPanelDismiss()">
              <dp-icon name="arrow-left" /> {{canGoBack() ? 'Back to previous story' : 'Back to story'}}
            </button>
            <div class="story-workspace-title card-heading">
              @if (current.card_number; as number) {
                <ng-container [ngTemplateOutlet]="cardNumber" [ngTemplateOutletContext]="{number}" />
              }
              <ng-container [ngTemplateOutlet]="codexHeaderControls" />
              <dp-card-text [text]="current.title" />
              @if (workspaceView() === 'story' && current.forked_from_number; as number) {
                <span class="muted">Forked from <dp-card-text [text]="'#' + number" /></span>
              }
            </div>
            @if (copyError() && workspaceStage()) { <dp-error-notice context="Story action failed." [error]="copyError()" /> }
          </div>
          <div class="sheet-header-actions">
            <button type="button" class="icon-button" aria-label="Minimise story to side panel" title="Minimise to side panel"
              [disabled]="panelDismissBlocked()" (click)="returnToStory()">
              <dp-icon name="panel-right" />
            </button>
            <button type="button" class="icon-button" aria-label="Close story" title="Close story"
              [disabled]="panelDismissBlocked()" (click)="requestClose()">
              <dp-icon name="close" />
            </button>
          </div>
        </header>
        <nav class="story-workspace-nav" aria-label="Workspace views">
          @let work = workEntry();
          @for (view of workspaceViews; track view.id) {
            <button type="button" class="text-button" [attr.aria-current]="workspaceView() === view.id ? 'page' : null"
              [class.story-changes-tab]="view.id === 'changes'"
              (click)="selectWorkspaceView(view.id)">
              {{view.label}}
              @if (work && work.attention && work.stage === view.id) {
                <span class="status-dot amber" aria-hidden="true"></span>
                <span class="sr-only">Needs your attention</span>
              }
            </button>
          }
        </nav>
      }
      <div class="sheet-scroll" [hidden]="!!workspaceStage() || workspaceView() === 'changes'" cdkScrollable #scrollArea (scroll)="updateScrollPosition()"
        (touchstart)="onScrollTouchStart($event)"
        (touchmove)="onScrollTouchMove($event)" (touchend)="scrollTouchY = null" (touchcancel)="scrollTouchY = null"
        (pointerdown)="onScrollPointerDown($event)">
        <div #scrollContent>
        @if (copyError()) { <dp-error-notice context="Story action failed." [error]="copyError()" /> }
        @if (removed()) {
          <p class="error" role="status">This story was removed elsewhere. Your unfinished edits are kept here so you can copy them.</p>
        }
        @if (conflicts().length) {
          <p class="muted" role="status">This story changed elsewhere. Your unfinished edits to {{conflicts().join(', ')}} are kept.</p>
        }
        <form dpQuickAccept id="item-form" (ngSubmit)="save()" class="item-form">
          <div class="item-title-row" #titleRow>
          @if (!item() || editingTitle()) {
          <div class="quick-accept-title-editor"><label class="sr-only" for="item-title">Title</label>
          <dp-rewrite-text [projectId]="item()?.project_id || projectId()" [context]="item()?.id || 'new'" field="title" label="title" [text]="draft.title" [confirmedText]="confirmedAiTitle()"
            [disabled]="rewriteBlocked()" (panelWheel)="onScrollWheel($event, true)" (accepted)="acceptTitleRewrite($event)"><span class="quick-accept-field"><textarea dpTextareaFit
            id="item-title"
            name="title"
            class="title-input"
            placeholder="What are we building?"
            rows="2"
            maxlength="200"
            required
            [(ngModel)]="draft.title"
            [disabled]="busy() || saving() || !!codexPanel()?.working()"
            (keydown.enter)="onTitleEnter($event)"
            dpQuickAccept (quickAccept)="item() ? finishTitleEditing() : save()"
          ></textarea><span class="quick-accept-hint">Ctrl + Enter to confirm</span></span></dp-rewrite-text></div>
          @if (item()) {
            <button type="button" class="icon-button" aria-label="Finish editing title" title="Finish editing title" (click)="finishTitleEditing()" [disabled]="busy() || saving() || !!codexPanel()?.working()"><dp-icon name="check" /></button>
          }
          } @else {
            <h2 class="item-title-text"><dp-card-text [text]="draft.title" /></h2>
            <button id="edit-item-title" type="button" class="icon-button" aria-label="Edit title" title="Edit title" (click)="beginTitleEditing()" [disabled]="busy() || saving() || !!codexPanel()?.working()" [attr.cdkFocusInitial]="!codexClient || removed() ? '' : null"><dp-icon name="pencil" /></button>
          }
          </div>
          @if (item()) {
            <dp-story-work-entry [entry]="workEntry()!" [canOpen]="!!codexClient && !removed()" [focusOnOpen]="true"
              [buildConnecting]="!codexPanel()?.loaded() && !codexPanel()?.error()"
              (openWorkspace)="openWorkspace($event)" (startBuild)="startNewBuild()" />
            @if (!editingDescription()) {
              <div class="story-description">
                @if (draft.description.trim()) { <dp-note-content [body]="draft.description" /> }
                @else { <p class="muted">No description yet.</p> }
                <button id="edit-item-description" type="button" class="text-button" (click)="editDescription()" [disabled]="removed() || rewriteBlocked()">Edit description</button>
              </div>
            }
          }
          <div class="item-fields">
            <label
              >Status<select
                #statusSelect id="item-status" name="status"
                [(ngModel)]="draft.status" (ngModelChange)="saveFields(['status'])"
                [disabled]="busy() || saving() || !!codexPanel()?.working()"
              >
                @for (s of statuses; track s.id) {
                  <option [value]="s.id">{{ s.label }}</option>
                }
              </select></label
            ><label
              >Type<select
                name="type"
                [(ngModel)]="draft.type" (ngModelChange)="saveFields(['type'])"
                [disabled]="busy() || saving() || !!codexPanel()?.working()"
              >
                @for (t of types; track t) {
                  <option [value]="t">{{ t | titlecase }}</option>
                }
              </select></label
            ><label
              >Priority<select
                name="priority"
                [(ngModel)]="draft.priority" (ngModelChange)="saveFields(['priority'])"
                [disabled]="busy() || saving() || !!codexPanel()?.working()"
              >
                @for (p of priorities; track p) {
                  <option [value]="p">{{ p | titlecase }}</option>
                }
              </select></label
            >
          </div>
          @if (!item() && milestoneOptions().length) {
            <label>Milestone
              <select name="milestone" [(ngModel)]="draft.milestone_id" [disabled]="busy()">
                <option [ngValue]="null">No milestone</option>
                @for (milestone of milestoneOptions(); track milestone.id) {
                  <option [ngValue]="milestone.id">{{ milestone.name }}</option>
                }
              </select>
            </label>
          }
          @if (!item() && milestoneError()) { <dp-error-notice [error]="milestoneError()" /> }
          @if (!item() && codexClient?.models) {
            <dp-codex-model-picker [projectId]="projectId()" [(draftModel)]="draftCodexModel" [disabled]="busy()" />
          }
          @if (!item() || editingDescription()) {
          <div class="description-editor">
          <label class="description-label" for="item-description">Description <span class="muted">optional</span></label>
          <dp-markdown-field label="Description">
          <dp-rewrite-text [projectId]="item()?.project_id || projectId()" [context]="item()?.id || 'new'" field="description" label="description" [text]="draft.description" [confirmedText]="confirmedAiDescription()"
            [generateTitle]="!draft.title.trim()" (acceptedTitle)="acceptGeneratedTitle($event)"
            [disabled]="rewriteBlocked()" (panelWheel)="onScrollWheel($event, true)" (accepted)="acceptDescriptionRewrite($event)"><span class="quick-accept-field"><textarea dpRichMarkdown
              [richMarkdownKey]="item()?.id ?? 'new'" [richMarkdownCollapsible]="!!item()"
              [richMarkdownForwardEscape]="true"
              [attr.cdkFocusInitial]="!item() ? '' : null"
              id="item-description"
              name="description" dpQuickAccept (quickAccept)="item() ? finishDescription() : save()"
              rows="7"
              maxlength="20000"
              placeholder="Describe the problem, the intended result, and any details or links needed to start work…"
              [(ngModel)]="draft.description"
              [disabled]="busy() || saving() || !!codexPanel()?.working()"
            ></textarea><span class="quick-accept-hint">Ctrl + Enter to confirm</span></span>
          </dp-rewrite-text>
          </dp-markdown-field>
          @if (item()) {
              <div class="editor-actions description-actions">
                <button type="button" class="secondary" (click)="cancelDescription()" [disabled]="saving()">Cancel</button>
                <button type="button" class="primary editor-save" (click)="finishDescription()" [disabled]="busy() || saving() || fieldImagesPending()" title="Unavailable while the story is busy, saving, or images are pending">@if (saving()) { <span>Saving<span class="loading-dots" aria-hidden="true">…</span></span> } @else { Save }</button>
              </div>
          }
          </div>
          }
          @if (item()) {
            @if (saveError()) { <dp-error-notice context="Story action failed." [error]="saveError()" /><button type="button" class="text-button" (click)="retrySave()">Retry saving</button> }
          }
          <section class="workflow-fields" aria-labelledby="handoff-heading">
            <h3 id="handoff-heading">Assigned to</h3>
            <label><span class="sr-only">Assigned to</span><select name="nextActor" [(ngModel)]="draft.next_actor" (ngModelChange)="saveFields(['next_actor'])" [disabled]="busy() || saving() || !!codexPanel()?.working()">
              <option [ngValue]="null">Unassigned</option>
              <option value="user">Me</option><option value="codex">Codex</option>
            </select></label>
          </section>
          <details class="acceptance-section" dpStoryDisclosure="acceptance-checklist">
            <summary>Acceptance checklist <span class="muted">{{completedCriteria()}} / {{draft.acceptance_criteria?.length || 0}}</span></summary>
            @if (criteriaDraftError()) { <p class="error" role="status">{{ criteriaDraftError() }}</p> }
            @if (criteriaDraftConflict()) {
              <p class="muted">A saved checklist image draft differs from the current checklist.</p>
              <button type="button" class="text-button" (click)="restoreChecklistDraft()">Restore checklist draft</button>
              <button type="button" class="text-button" (click)="discardChecklistDraft()">Discard checklist draft</button>
            }
            <p class="muted acceptance-help">Shared checks for this story: Codex checks verified results and records evidence in Notes and activities. Check frontend and visual results after testing them. Completing this checklist does not move the story to Done; final acceptance is yours.</p>
            @for (entry of draft.acceptance_criteria; track $index; let i = $index) {
              @if (editingCriteria()) {
              <div class="acceptance-row">
                <ng-container [ngTemplateOutlet]="criterionCheckbox" [ngTemplateOutletContext]="{entry, index: i}" />
                <div class="criterion-editor">
                  <dp-markdown-field [label]="'Acceptance criterion ' + (i+1)">
                  <textarea dpRichMarkdown [richMarkdownKey]="entry" [richMarkdownForwardEscape]="true"
                    dpTextareaFit="0" dpQuickAccept (quickAccept)="saveCriteria()" [name]="'criterionText'+i" [(ngModel)]="entry.text" maxlength="500" [attr.aria-label]="'Acceptance criterion '+(i+1)" aria-keyshortcuts="Control+Enter" placeholder="An observable result to verify" [disabled]="busy() || saving() || !!codexPanel()?.working()"></textarea>
                  </dp-markdown-field>
                </div>
<button type="button" class="icon-button" [attr.aria-label]="'Remove acceptance criterion '+(i+1)" (click)="removeCriterion(i)" [disabled]="rewriteBlocked() || criteriaUploading()" title="Finish the current rewrite or image upload first"><dp-icon name="close" /></button>
              </div>
              } @else {
                <ng-container [ngTemplateOutlet]="criterionRow" [ngTemplateOutletContext]="{entry, index: i}" />
              }
            }
            @if (editingCriteria()) {
<button type="button" class="text-button add-criterion" (click)="addCriterion()" [disabled]="rewriteBlocked() || (draft.acceptance_criteria?.length || 0)>=50" title="Finish the current rewrite or remove an existing criterion first"><dp-icon name="plus" /> Add criterion</button>
            }
            <div class="editor-actions">
              @if (editingCriteria()) {
<button type="button" class="text-button" (click)="cancelCriteriaEditing()" [disabled]="rewriteBlocked()" title="Finish the current rewrite first">Cancel</button>
<button type="button" class="primary editor-save" (click)="saveCriteria()" [disabled]="rewriteBlocked() || criteriaUploading()" title="Finish the current rewrite or image upload first">@if (saving()) { <span>Saving<span class="loading-dots" aria-hidden="true">…</span></span> } @else { Save }</button>
              } @else {
<button type="button" class="secondary editor-save" (click)="editingCriteria.set(true)" [disabled]="rewriteBlocked()" title="Finish the current rewrite first">Edit</button>
              }
            </div>
          </details>
          @if (error() || validationError()) {
            <dp-error-notice context="Story action failed." [error]="error() || validationError()" />
          }
        </form>
        @if (!removed() && repo.setContextStory && setContextStory()) {
            <dp-context-stories [projectId]="item()?.project_id ?? projectId()" [itemId]="item()?.id ?? null"
              [currentNumber]="item()?.card_number ?? undefined"
              [title]="draft.title" [description]="draft.description" [linkedStoryIds]="item() ? item()?.context_story_ids ?? [] : draftContextStoryIds()"
              [initialView]="initialContextStoriesView" [busy]="busy()" [update]="updateContextStory" />
        }
        @if (item(); as current) {
          <details class="story-notes-disclosure" dpStoryDisclosure="notes-and-activity">
          <summary>Notes and activities <span class="muted">{{notes().length}}</span></summary>
          <section class="notes" #notesSection>
            @if (notesLoading()) {
              <p class="muted" role="status">Loading notes<span class="loading-dots" aria-hidden="true">…</span></p>
            }
            @if (notesError()) {
              <dp-error-notice context="Story action failed." [error]="notesError()" />
              <button class="text-button" type="button" (click)="loadNotes()">
                Retry loading notes
              </button>
            }
            @if (activityError()) {
              <dp-error-notice context="Story action failed." [error]="activityError()" />
              <button type="button" class="text-button" (click)="loadActivity()">Retry loading activity</button>
            }
            @if (newestFirst()) {
              <ng-container [ngTemplateOutlet]="noteComposer" />
            }
            @for (entry of timeline(); track entry.id) {
              @if (entry.kind === 'activity') {
                <div class="story-activity">
                  <dp-icon name="activity" />
                  <div class="story-activity-content">
                    <span><span [class.note-author-me]="entry.activity.actor === 'user'" [class.note-author-codex]="entry.activity.actor === 'codex'">{{ activityAuthor(entry.activity) }}</span> {{ activityAction(entry.activity) }}<dp-activity-tooltip [activity]="entry.activity"
                      [tooltipId]="'activity-tooltip-' + entry.activity.id" /></span>
                    <dp-card-timestamp [timestamp]="entry.created_at" />
                    @if (entry.activity.kind === 'note_deleted') {
                      <span class="story-activity-private">Only visible to me</span>
                    }
                    @if (previewActivityUrl(entry.activity); as url) {
                      <a [href]="url" target="_blank" rel="noopener noreferrer">Open preview</a>
                    }
                    @if (entry.activity.kind === 'brainstorm_started' && typeof entry.activity.new_value === 'string') {
                      <button type="button" class="text-button" (click)="openWorkspace('brainstorm', entry.activity.new_value)">Open brainstorm thread</button>
                    }
                  </div>
                  @if (entry.activity.kind === 'note_deleted' && entry.activity.actor === 'user') {
                    <button class="icon-button story-activity-remove" type="button"
                      aria-label="Remove history entry" title="Remove history entry"
                      (click)="removeActivity(entry.activity)" [disabled]="activityRemoving() !== null || busy() || noteBusy()">
                      <dp-icon name="close" />
                    </button>
                  }
                </div>
              } @else {
              @let note = entry.note;
              @let threadId = note.brainstorm_thread_id || codexPanel()?.threadForNote(note.id);
              <article class="note" [id]="noteAnchorId(note.id)" tabindex="-1">
                <div class="note-meta">
                  <span class="note-author" [class.note-author-me]="note.author === 'user'" [class.note-author-codex]="note.author === 'codex'">{{ noteAuthor(note) }}</span>
                  <dp-card-timestamp [timestamp]="note.created_at" />
                  @if (note.edited_at) { <span [attr.title]="'Edited on ' + (note.edited_at | date:timestampFormats(note.edited_at).dateTimeZone)">Edited</span> }
                  <dp-note-menu [showEditActions]="note.author === 'user' && editingNote() !== note.id"
                    [editDisabled]="noteBusy() || busy() || editingNote() !== null"
                    [replyDisabled]="replyDisabled()" [hasThread]="!!threadId"
                    [copyStatus]="noteCopyStatus()?.id === note.id ? noteCopyStatus()?.message ?? '' : ''"
                    (copy)="copyNote(note)" (reply)="replyWithQuote(note)" (edit)="editNote(note)"
                    (remove)="removingNote.set(note.id)" (openThread)="threadId && openWorkspace('brainstorm', threadId)" />
                </div>
                @if (editingNote() === note.id) {
                  <form class="note-edit-form" dpQuickAccept (ngSubmit)="saveNote(note)">
                    <label class="sr-only" [for]="'edit-note-' + note.id">Edit your note</label>
                    <dp-card-image-field [projectId]="current.project_id" [itemId]="current.id" [context]="note.id"
                      [draftKey]="'note-edit:'+note.id" [(body)]="editNoteBody" [disabled]="rewriteBlocked() || noteBusy() || editedNoteRemoved()">
                    <dp-markdown-field label="Edit note">
                    <dp-rewrite-text [projectId]="current.project_id" [context]="note.id" field="note" label="note" [text]="editNoteBody"
                      [disabled]="rewriteBlocked() || noteBusy() || editedNoteRemoved()" (panelWheel)="onScrollWheel($event, true)" (accepted)="editNoteBody = $event">
                      <span class="quick-accept-field"><textarea dpRichMarkdown [richMarkdownKey]="note.id" [richMarkdownForwardEscape]="true"
                        [richMarkdownImageAttachments]="!!repo.uploadCardImages" [richMarkdownSeparateImages]="!!repo.uploadCardImages"
                        dpTextareaFit [id]="'edit-note-' + note.id" name="editNote" rows="3" maxlength="10000" [(ngModel)]="editNoteBody" [disabled]="noteBusy() || !!codexPanel()?.working()"></textarea><span class="quick-accept-hint">Ctrl + Enter to confirm</span></span>
                    </dp-rewrite-text>
                    </dp-markdown-field>
                    </dp-card-image-field>
                    <div class="editor-actions">
<button class="secondary editor-save" [disabled]="noteBusy() || busy() || removed() || editedNoteRemoved() || fieldImagesPending() || !editNoteBody.trim()" title="Finish the note, resolve its removal state, and wait for images to finish">@if (noteBusy()) { <span>Saving<span class="loading-dots" aria-hidden="true">…</span></span> } @else { Save }</button>
<button class="text-button" type="button" (click)="cancelNoteEdit()" [disabled]="noteBusy() || !!codexPanel()?.working()" title="Unavailable while the note or Codex is busy">Cancel</button>
                    </div>
                  </form>
                  @if (editedNoteRemoved()) {
                    <p class="error" role="status">This note was removed elsewhere. Copy your unfinished edit or cancel it.</p>
                  }
                } @else {
                  @if (threadId) {
                    <p>{{ brainstormStartedLabel }}</p>
                  } @else {
                    <dp-note-content [body]="note.body" [quoteSources]="quoteSources()" (click)="jumpToQuotedNote($event, note.id)" />
                    @if (unavailableQuoteReply() === note.id) {
                      <p class="muted" role="status">The original note is unavailable.</p>
                    }
                  }

                }
                @if (removingNote() === note.id) {
                  <div class="note-confirmation" role="group" aria-label="Confirm note removal">
                    <span>Remove this note? This cannot be undone.</span>
                    <div class="note-actions" [dpConfirmationOptions]="true">
<button class="secondary" type="button" (click)="removeNote(note)" [disabled]="noteBusy() || busy()" title="Unavailable while the note or story is busy">@if (noteBusy()) { <span>Removing<span class="loading-dots" aria-hidden="true">…</span></span> } @else { Remove note }</button>
<button class="text-button" type="button" (click)="removingNote.set(null)" [disabled]="noteBusy() || !!codexPanel()?.working()" title="Unavailable while the note or Codex is busy">Cancel</button>
                    </div>
                  </div>
                }
              </article>
              }
            }
            <p [dpTimelineEmptyState]="!notesLoading() && !notesError() && timeline().length === 0"></p>
            @if (!newestFirst()) {
              <ng-container [ngTemplateOutlet]="noteComposer" />
            }
            <ng-template #noteComposer>
            <form [class.note-composer-top]="newestFirst()" dpQuickAccept (ngSubmit)="addNote()" (paste)="noteImages()?.paste($event)">
              @if (noteDrafts.storageFailed()) {
                <p class="error" role="status">Your note draft is kept for this session, but browser storage is unavailable. Copy it before refreshing or leaving this page.</p>
              }
              @if (noteImageDraftError()) { <p class="error" role="status">{{ noteImageDraftError() }}</p> }
              @if (quoteTooLong()) { <p class="error" role="status">The quote and draft exceed the 10,000-character note limit.</p> }
              <div class="notes-controls">
                <button id="notes-sort" type="button" class="icon-button" (click)="toggleTimelineOrder()"
                  [attr.title]="newestFirst() ? 'Newest first' : 'Oldest first'"
                  [attr.aria-label]="newestFirst() ? 'Order: newest first. Switch to oldest first' : 'Order: oldest first. Switch to newest first'">
                  <dp-icon [name]="newestFirst() ? 'sort-descending' : 'sort-ascending'" />
                </button>
                <dp-timeline-filter (interacted)="stopAutoScroll()" />
              </div>
              <label class="sr-only" for="note-body">Add a note</label>
              <dp-markdown-field label="New note" [class.note-composer-with-quote]="!!draftQuote()">
              <dp-rewrite-text [projectId]="current.project_id" [context]="current.id" field="note" label="new note" [text]="noteBody"
                [disabled]="rewriteBlocked() || noteBusy() || notesLoading()" (panelWheel)="onScrollWheel($event, true)" (accepted)="noteBody = $event">
              <div class="note-composer">
                @if (draftQuote(); as quote) {
                  <div class="note-composer-quote">
                    <dp-note-content [body]="quote" [quotePreview]="true" />
<button type="button" class="text-button" [disabled]="replyDisabled()" title="The original note is unavailable" (click)="removeDraftQuote()">Remove quote</button>
                  </div>
                }
              <textarea dpTextareaFit
                aria-describedby="note-shortcut"
                id="note-body" #noteEditor
                dpRichMarkdown [richMarkdownKey]="current.id" [richMarkdownImageAttachments]="!!repo.addNoteWithImages"
                [richMarkdownForwardEscape]="true"
                (richMarkdownImageDrop)="noteImages()?.drop($event)"
                (dragover)="noteImages()?.dragOver($event)" (drop)="noteImages()?.drop($event)"
                name="note"
                rows="3"
                placeholder="Add a note…"
                maxlength="10000"
                [(ngModel)]="noteBody"
                [disabled]="noteBusy() || !!codexPanel()?.working()"
              ></textarea>
              <span id="note-shortcut" class="note-shortcut">Ctrl + Enter to add a note</span>
              </div>
              </dp-rewrite-text>
              </dp-markdown-field>
              @if (repo.addNoteWithImages) {
                <dp-note-attachments [contextKey]="current.id"
                  [persistImages]="persistNoteImages"
                  [(images)]="noteImagePreviews" [(reading)]="noteImageReading"
                  [disabled]="noteBusy() || !!codexPanel()?.working() || notesLoading() || busy() || removed() || !noteImageDraftReady()" />
              }
              <button
                class="primary note-add"
                [disabled]="
                  noteBusy() || !!codexPanel()?.working() || notesLoading() || busy() || !noteImageDraftReady() || noteImageReading()
                    || quoteTooLong() || (!noteBody.trim() && !draftQuote() && !noteImagePreviews().length)
                "
              >
                @if (noteBusy()) { <span>Adding<span class="loading-dots" aria-hidden="true">…</span></span> } @else { Add note }
              </button>
            </form>
            </ng-template>
          </section>
          </details>
        }
        </div>
      </div>
      @if (item(); as current) {
          @if (workspaceView() === 'changes') {
            <div class="story-workspace-scroll" cdkScrollable #changesScroll (scroll)="updateScrollPosition()"
              (touchstart)="onScrollTouchStart($event)" (touchmove)="onScrollTouchMove($event)"
              (touchend)="scrollTouchY = null" (touchcancel)="scrollTouchY = null" (pointerdown)="onScrollPointerDown($event)">
              <dp-story-changed-files [itemId]="current.id"
                [version]="current.status + ':' + (codexPanel()?.run()?.worktree?.review_head ?? '') + ':' + (codexPanel()?.run()?.status ?? '')" />
            </div>
          }
          <div class="story-workspace-scroll" [hidden]="!workspaceStage()" cdkScrollable #workspaceScroll
            (scroll)="updateScrollPosition()" (touchstart)="onScrollTouchStart($event)"
            (touchmove)="onScrollTouchMove($event)" (touchend)="scrollTouchY = null" (touchcancel)="scrollTouchY = null"
            (pointerdown)="onScrollPointerDown($event)">
            <dp-codex-run-panel [item]="current" [blocked]="codexBlocked()" [useWorkspace]="true" [workspaceStage]="workspaceStage()"
              [workspaceVisit]="workspaceVisit()" [reviewChecklist]="reviewChecklist"
              [progressNotes]="workNotes()" [hasNoteDraft]="!!noteBody.trim() || !!draftQuote() || !!noteImagePreviews().length"
              (sendNoteDraft)="requestWork($event)" (stageStarted)="onWorkspaceStageStarted($event)"
              (statusRequested)="openStatusSelector()" (toolPermissionsSettings)="requestClose('tool-permissions')" />
          </div>
      }
      @if (workspaceStage() && (error() || validationError()); as footerError) {
        <dp-error-notice context="Story action failed." [error]="footerError" />
      }
      <footer class="sheet-footer">
        <div class="story-footer-start">
          @if (canGoBack()) {
            <div class="card-side-controls">
              <button type="button" class="icon-button card-reference-back" aria-label="Back to previous story"
                title="Back to previous story" [disabled]="panelDismissBlocked()" (click)="requestPanelDismiss()">
                <dp-icon name="arrow-left" />
              </button>
            </div>
          }
          @if (item(); as current) {
            @if (codexClient?.fork && codexPanel()?.run()?.worktree && !removed()) {
              <button type="button" class="secondary" (click)="forkOpen.set(true)"
                [disabled]="codexBlocked() || codexPanel()?.active() || codexPanel()?.working()">Fork story</button>
            }
            @if (current.archived_at && !removed()) {
              <button type="button" class="text-button danger" style="padding: 0 15px;" (click)="requestDelete()"
                [disabled]="confirmationBusy()">
                Permanently delete story
              </button>
            }
          } @else {
            <button
              type="button"
              class="secondary"
              (click)="requestClose()"
              [disabled]="busy() || saving() || !!codexPanel()?.working()"
            >
              Cancel
            </button>
          }
        </div>
        @if (canScroll()) {
          <div class="card-scroll-footer">
            <dp-card-scroll-controls [following]="autoScroll()"
              (followingChange)="$event === null ? stopAutoScroll() : startAutoScroll($event)" />
          </div>
        }
        @if (item(); as current) {
          <button
            type="button"
            class="text-button muted story-archive-action"
            [class.danger-hover]="!current.archived_at"
            (click)="archive()"
            [disabled]="busy() || noteBusy() || fieldImagesPending()"
          >
            <dp-icon name="archive" />
            {{ current.archived_at ? "Restore story" : "Archive story" }}
          </button>
        } @else {
          <button
            class="primary"
            type="submit"
            form="item-form"
            [disabled]="busy() || noteBusy()"
          >
            @if (busy()) { <span>Saving<span class="loading-dots" aria-hidden="true">…</span></span> } @else { Create story }
          </button>
        }
      </footer>
      <!-- Floating preview tools belong to the story's modal and focus boundary. -->
      <ng-content select="dp-preview-checklist" />
    </section>
    <ng-template #cardNumber let-number="number">
      <button type="button" class="card-number-copy" (click)="copyCardNumber()"
        [attr.aria-label]="'Copy #'+number+' and title to clipboard'" title="Copy story ID and title">#{{number}}</button>
      <span class="muted card-copy-status" role="status">{{numberCopied() ? 'Copied' : ''}}</span>
    </ng-template>
    <ng-template #codexHeaderControls>
      @if (codexPanel(); as panel) {
        @if (panel.run(); as run) {
          @if (run.id) {
            <dp-codex-status-pill [status]="run.status" />
          }
        }
        @if (panel.rewriteProposal(); as proposal) {
          <button type="button" class="secondary" [disabled]="removed()" (click)="openRewriteReview()">
            {{proposal.stale ? 'Review outdated changes' : 'Changes need approval'}}
          </button>
        }
      }
    </ng-template>
    <ng-template #criterionCheckbox let-entry="entry" let-index="index" let-review="review">
      <input type="checkbox" [ngModelOptions]="{standalone: true}" [ngModel]="entry.completed" (ngModelChange)="checkCriterion(index, $event)"
        [class.checked-by-codex]="entry.completed && entry.checked_by === 'codex'"
        [attr.aria-label]="'Accept: '+(entry.text || 'criterion '+(index+1))"
        [disabled]="busy() || saving() || editingCriteria() || rewriteBlocked() || fieldImagesPending() || (review && (item()?.status !== 'testing' || !!item()?.archived_at))" />
    </ng-template>
    <ng-template #criterionRow let-entry="entry" let-index="index" let-review="review">
      <label class="acceptance-row">
        <ng-container [ngTemplateOutlet]="criterionCheckbox" [ngTemplateOutletContext]="{entry, index, review}" />
        <dp-note-content class="criterion-editor" [body]="entry.text" />
      </label>
    </ng-template>
    <ng-template #reviewChecklist>
      @if (draft.acceptance_criteria?.length) {
        <details dpStoryDisclosure="acceptance-checklist">
          <summary>Acceptance checklist <span class="muted">{{completedCriteria()}} / {{draft.acceptance_criteria?.length}}</span></summary>
          @if (saveError()) {
            <dp-error-notice context="Story action failed." [error]="saveError()" />
            <button type="button" class="text-button" (click)="retrySave()">Retry saving</button>
          }
          @for (entry of draft.acceptance_criteria; track $index; let i = $index) {
            <ng-container [ngTemplateOutlet]="criterionRow" [ngTemplateOutletContext]="{entry, index: i, review: true}" />
          }
        </details>
      }
    </ng-template>
  `,
})
export class ItemPanel implements OnInit, OnChanges {
  private readonly preferences = inject(SettingsPreferences);
  protected readonly timestampFormats = this.preferences.timestampFormats;
  readonly confirmedAiTitle = signal<string | null>(null);
  readonly confirmedAiDescription = signal<string | null>(null);
  readonly missingTitle = signal(false);
  private offerMissingTitle(): boolean {
    if (this.draft.title.trim()) return false;
    this.validationError.set('');
    this.missingTitle.set(true);
    return true;
  }
  useMissingTitle(suggestion: { title: string; description?: string }): void {
    if (!this.removed()) {
      this.acceptGeneratedTitle(suggestion.title);
      if (suggestion.description !== undefined) this.acceptDescriptionRewrite(suggestion.description);
    }
    this.closeMissingTitle();
    if (!this.item() && !this.removed()) this.save();
  }
  closeMissingTitle(): void {
    this.missingTitle.set(false);
    afterNextRender(() => {
      const target = !this.draft.title.trim() && !this.draft.description.trim()
        ? '#item-description' : '#item-title';
      this.element.nativeElement.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }
  private referenceNavigation?: () => void;
  readonly canGoBack = input(false);
  readonly navigationBusy = input(false);
  readonly referenceEntry = input(false);
  readonly initialPosition = input<ItemPanelPosition | null>(null);
  readonly initialContent = input<ItemPanelContent | null>(null);
  readonly backRequested = output<void>();
  private restoringPosition = false;
  readonly confirmation = signal<{ message: string; action: 'note' | 'close' | 'archive' | 'delete' | 'tool-permissions' | 'reference'; note?: Element | null } | null>(null);
  confirmationBusy(action = this.confirmation()?.action): boolean {
    const codex = this.codexPanel();
    // A preview can keep starting after dismissal. Keep archive and delete guarded.
    return this.navigationBusy() || this.busy() || this.saving() || this.noteBusy()
      || !!codex?.working() || !!codex?.conflictRecoveryPending()
      || ((!action || action === 'archive' || action === 'delete') && !!codex?.previewStarting());
  }
  panelDismissBlocked(): boolean {
    return !!this.confirmation() || this.missingTitle() || this.confirmationBusy('close');
  }
  cancelConfirmation(target: HTMLElement | null): void {
    this.referenceNavigation = undefined;
    this.confirmation.set(null);
    // Restore after the underlying sheet is no longer inert.
    afterNextRender(() => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    }, { injector: this.injector });
  }
  discardConfirmed(): void {
    const pending = this.confirmation();
    if (!pending || this.confirmationBusy()) return;
    if (pending.action === 'archive' && !this.canFinish()) return;
    if (pending.action === 'delete' && (!this.item()?.archived_at || !this.canFinish())) return;
    this.confirmation.set(null);
    if (pending.action === 'reference') {
      const navigate = this.referenceNavigation;
      this.referenceNavigation = undefined;
      this.discardAllImageDrafts();
      navigate?.();
    }
    else if (pending.action === 'close') { this.discardAllImageDrafts(); this.closed.emit(); }
    else if (pending.action === 'tool-permissions') { this.discardAllImageDrafts(); this.toolPermissionsSettings.emit(this.item()!.project_id); }
    else if (pending.action === 'archive') this.archived.emit();
    else if (pending.action === 'delete') this.deleted.emit();
    else {
      this.cancelNoteEdit();
      afterNextRender(() => pending.note?.querySelector<HTMLElement>('.note-menu-trigger')?.focus(), { injector: this.injector });
    }
  }
  readonly attentionRequest = input<{ itemId: string } | null>(null);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private focusedAttention: { itemId: string } | null = null;
  readonly codexPanel = viewChild(CodexRunPanel);
  readonly workspaceViews = [{ id: 'story', label: 'Story' } as const, ...STORY_WORK_STAGES, { id: 'changes', label: 'Changed files' } as const];
  readonly workspaceView = signal<StoryWorkspaceView | null>(null);
  readonly workspaceStage = computed(() => {
    const view = this.workspaceView();
    return view === 'story' || view === 'changes' ? null : view;
  });
  readonly workspaceVisit = signal(0);
  readonly editingDescription = signal(false);
  private readonly workspaceScroll = viewChild<ElementRef<HTMLElement>>('workspaceScroll');
  private readonly changesScroll = viewChild<ElementRef<HTMLElement>>('changesScroll');
  private readonly backToStory = viewChild<ElementRef<HTMLButtonElement>>('backToStory');
  private readonly pendingWorkspaceFocus = signal<{ visit: number; fallback: HTMLElement } | null>(null);
  private storyScrollTop = 0;
  private workspaceStoryScrollTop = 0;
  private storyFocus: HTMLElement | null = null;
  readonly workEntry = computed(() => {
    const item = this.item(), panel = this.codexPanel();
    return item ? storyWorkEntry(item, panel?.run(), !!panel?.rewriteProposal()) : null;
  });
  readonly workNotes = computed(() => this.notes()
    .filter(note => note.author === 'codex' && !note.brainstorm_thread_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3));

  openWorkspace(stage: 'story' | StoryWorkStage, threadId?: string, focusMessage = !threadId): void {
    const panel = this.codexPanel();
    if (!this.item() || this.removed() || (stage !== 'story' && !panel?.client)) return;
    if (!this.workspaceView()) {
      this.storyScrollTop = this.scrollArea()?.nativeElement.scrollTop ?? 0;
      this.workspaceStoryScrollTop = stage === 'story' ? this.storyScrollTop : 0;
      this.storyFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    this.selectWorkspaceView(stage, threadId, focusMessage);
  }

  startNewBuild(): void {
    const panel = this.codexPanel();
    if (!panel?.client || this.removed() || !this.workEntry()?.showStageShortcuts) return;
    this.openWorkspace('build');
    if (!this.codexBlocked()) void panel.start('', 'implementation');
  }

  openRewriteReview(): void {
    if (this.workspaceView() === 'review') {
      this.codexPanel()?.focusRewriteProposal();
      return;
    }
    this.openWorkspace('review', undefined, false);
    afterNextRender(() => {
      if (this.workspaceView() === 'review') this.codexPanel()?.focusRewriteProposal();
    }, { injector: this.injector });
  }

  selectWorkspaceView(view: StoryWorkspaceView, threadId?: string, focusMessage = !threadId): void {
    const previous = this.workspaceView();
    if (view === 'brainstorm') this.codexPanel()?.showBrainstorm(threadId);
    if (previous === view) return;
    if (previous === 'story') {
      this.workspaceStoryScrollTop = this.scrollArea()?.nativeElement.scrollTop ?? 0;
    }
    this.stopAutoScroll();
    this.workspaceView.set(view);
    this.workspaceVisit.update(value => value + 1);
    const visit = this.workspaceVisit();
    afterNextRender(() => {
      if (this.workspaceVisit() !== visit || this.workspaceView() !== view) return;
      if (view === 'story') this.restoreScrollPosition(this.workspaceStoryScrollTop);
      else this.visibleScrollArea()?.scrollTo({ top: 0 });
      this.updateScrollPosition();
      const panel = this.workspaceStage() && focusMessage ? this.codexPanel() : undefined;
      if (panel?.focusWorkspaceMessage()) return;
      const fallback = (!previous ? this.backToStory()?.nativeElement : undefined) ??
        this.element.nativeElement.querySelector<HTMLElement>('.story-workspace-nav [aria-current="page"]');
      fallback?.focus();
      if (fallback && panel?.workspaceMessageLoading()) this.pendingWorkspaceFocus.set({ visit, fallback });
    }, { injector: this.injector });
  }

  onWorkspaceStageStarted(request: { visit: number; stage: StoryWorkStage }): void {
    if (this.workspaceStage() && this.workspaceVisit() === request.visit) this.selectWorkspaceView(request.stage);
  }

  returnToStory(restoreFocus = true): void {
    this.stopAutoScroll();
    this.workspaceView.set(null);
    this.workspaceVisit.update(value => value + 1);
    const focus = this.storyFocus;
    this.storyFocus = null;
    afterNextRender(() => {
      this.updateScrollPosition();
      if (restoreFocus) {
        this.restoreScrollPosition(this.storyScrollTop);
        const target = focus?.isConnected && this.element.nativeElement.contains(focus) ? focus
          : this.element.nativeElement.querySelector<HTMLElement>('dp-story-work-entry button, .sheet-header-actions button');
        target?.focus({ preventScroll: true });
      }
    }, { injector: this.injector });
  }

  editDescription(): void {
    this.editingDescription.set(true);
    afterNextRender(() => document.getElementById('item-description')?.focus(), { injector: this.injector });
  }

  async finishDescription(): Promise<void> {
    if (this.draft.description === this.item()?.description || await this.saveFields(['description'])) this.closeDescription();
  }

  cancelDescription(): void {
    const item = this.item();
    if (!item || this.saving()) return;
    this.draft.description = item.description;
    this.confirmedAiDescription.set(null);
    this.clearFieldRetry('description');
    void this.imageDrafts.save(this.imageDrafts.key(item.project_id, item.id, 'description'), undefined).catch(() => {});
    this.closeDescription();
  }

  private closeDescription(): void {
    this.editingDescription.set(false);
    afterNextRender(() => document.getElementById('edit-item-description')?.focus(), { injector: this.injector });
  }
  private readonly contextStories = viewChild(ContextStories);
  protected initialContextStoriesView?: ContextStoriesView;
  readonly noteImages = viewChild(NoteAttachments);
  private readonly noteEditor = viewChild('noteEditor', { read: RichMarkdownEditor });
  readonly noteImagePreviews = signal<ImagePreview[]>([]);
  readonly noteImageReading = signal(false);
  readonly noteImageDraftReady = signal(false);
  readonly noteImageDraftError = signal('');
  private readonly imageDrafts = inject(ImageDrafts);
  private readonly noteImageStorageKey = computed(() => {
    const item = this.item();
    return item ? this.imageDrafts.key(item.project_id, item.id, 'new-note') : '';
  });
  private noteImageDraftGeneration = 0;
  private noteImageDraftWrite = 0;
  private hadNoteImageDraft = false;
  private readonly imageFields = viewChildren(CardImageField);
  readonly criteriaDraftError = signal('');
  readonly criteriaDraftConflict = signal<AcceptanceCriterion[] | undefined>(undefined);
  private readonly criteriaStorageKey = computed(() => this.imageDrafts.key(this.item()?.project_id || this.projectId(), this.item()?.id || '', 'criterion-list'));
  private criteriaDraftGeneration = 0;
  private criteriaDraftReady = false;
  private criteriaDraftActive = false;
  private criteriaBaseline = '';
  private lastCriteriaSnapshot = '';
  private previousCriteriaProject = '';
  private previousCriteriaItem: string | undefined;
  private previousCriteriaKey = '';
  private previousCriteriaFields: string[] = [];
  readonly persistNoteImages = async (images: ImagePreview[]): Promise<void> => {
    const key = this.noteImageStorageKey();
    if (!key) return;
    const pending = images.map(image => ({ upload: image.upload, size: image.size }));
    this.hadNoteImageDraft = pending.length > 0;
    try {
      await this.imageDrafts.save(key, pending.length ? { body: this.noteBody, baseline: '', pending } : undefined);
      if (key === this.noteImageStorageKey()) this.noteImageDraftError.set('');
    } catch {
      if (key === this.noteImageStorageKey()) this.noteImageDraftError.set('Image drafts could not be saved on this device. Keep this page open until you post or send your images.');
    }
  };
  readonly item = input<Item | null>(null);
  readonly projectId = input('');
  rewriteBlocked(): boolean {
    return this.busy() || this.saving() || this.removed() || !!this.codexPanel()?.working();
  }
  acceptGeneratedTitle(title: string): void {
    if (!this.draft.title.trim()) this.acceptTitleRewrite(title);
  }
  acceptTitleRewrite(text: string): void {
    if (this.item() && !this.editingTitle()) this.beginTitleEditing();
    this.draft.title = text;
    this.confirmedAiTitle.set(text);
  }
  acceptDescriptionRewrite(text: string): void {
    this.draft.description = text;
    this.confirmedAiDescription.set(text);
  }
  readonly removed = input(false);
  readonly refreshVersion = input(0);
  readonly noteEvents = input<NoteEvent[]>([]);
  readonly conflicts = signal<string[]>([]);
  readonly editedNoteRemoved = signal(false);
  readonly initialStatus = input<Status>("ideas");
  readonly initialMilestoneId = input<string | null>(null);
  readonly milestoneOptions = signal<import('../core/project-planning').Milestone[]>([]);
  readonly milestoneError = signal('');
  readonly busy = input(false);
  readonly error = input("");
  readonly closed = output<void>();
  readonly toolPermissionsSettings = output<string>();
  readonly saved = output<ItemDraft>();
  readonly forked = output<Item>();
  readonly codexClient = inject(CODEX_RUNS, { optional: true });
  readonly forkOpen = signal(false);
  forkCreated(item: Item): void { this.forkOpen.set(false); this.forked.emit(item); }
  readonly persist = input<((draft: ItemDraft) => Promise<unknown>) | null>(null);
  readonly setContextStory = input<((itemId: string, contextItemId: string, linked: boolean) => Promise<void>) | null>(null);
  readonly draftContextStoryIds = signal<string[]>([]);
  readonly draftCodexModel = signal<string | null>(null);
  readonly updateContextStory = async (contextItemId: string, linked: boolean): Promise<void> => {
    const item = this.item();
    if (item) {
      await this.setContextStory()!(item.id, contextItemId, linked);
    } else {
      this.draftContextStoryIds.update(ids => linked
        ? [...new Set([...ids, contextItemId])]
        : ids.filter(id => id !== contextItemId));
    }
  };
  readonly saving = signal(false);
  readonly saveError = signal('');
  private retryFields: Array<keyof ItemDraft> = [];
  async saveFields(fields: Array<keyof ItemDraft>): Promise<boolean> {
    const item = this.item();
    const persist = this.persist();
    if (!item || !persist || this.removed() || this.busy() || this.saving() || this.fieldImagesPending()) return false;
    // Text edits require explicit Save; read-only checkbox changes can retry normally.
    if (this.saveError()) fields = [...new Set([...this.retryFields.filter(key => !this.editingCriteria() || key !== 'acceptance_criteria'), ...fields])];
    const value: ItemDraft = { ...item };
    for (const key of fields) Object.assign(value, { [key]: this.draft[key] });
    this.retryFields = fields;
    this.saveError.set('');
    this.saving.set(true);
    const imageDraftKeys: string[] = [];
    if (fields.includes('description')) imageDraftKeys.push(this.imageDrafts.key(item.project_id, item.id, 'description'));
    if (fields.includes('acceptance_criteria')) (value.acceptance_criteria ?? []).forEach((_entry, index) => imageDraftKeys.push(this.imageDrafts.key(item.project_id, item.id, `criterion:${index}`)));
    const criteriaManifestKey = this.criteriaStorageKey();
    try {
      await persist(validateItem(value));
      for (const key of imageDraftKeys) void this.imageDrafts.save(key, undefined).catch(() => {});
      if (fields.includes('acceptance_criteria')) {
        if (this.criteriaStorageKey() === criteriaManifestKey) {
          this.criteriaDraftActive = false;
          this.lastCriteriaSnapshot = '';
        }
        void this.imageDrafts.save(criteriaManifestKey, undefined).catch(() => {});
      }
      return true;
    }
    catch (error) { this.saveError.set(message(error)); return false; }
    finally { this.saving.set(false); }
  }
  retrySave(): void {
    if (this.editingCriteria() && this.retryFields.includes('acceptance_criteria')) void this.saveCriteria();
    else void this.saveFields(this.retryFields);
  }
  private clearFieldRetry(field: 'title' | 'description'): void {
    if (!this.retryFields.includes(field)) return;
    this.retryFields = this.retryFields.filter(key => key !== field);
    if (!this.retryFields.length) this.saveError.set('');
  }
  readonly editingCriteria = signal(false);
  readonly statusSelect = viewChild<ElementRef<HTMLSelectElement>>('statusSelect');
  private readonly headerTitle = viewChild<ElementRef<HTMLElement>>('headerTitle');
  private readonly changeDetector = inject(ChangeDetectorRef);
  openStatusSelector(): void {
    if (this.workspaceStage()) this.returnToStory(false);
    this.changeDetector.detectChanges();
    const select = this.statusSelect()?.nativeElement;
    if (!select || select.disabled) return;
    this.stopAutoScroll();
    const root = this.scrollArea()?.nativeElement;
    // Settle the expanding header before the native popup snapshots its anchor.
    // Keep this synchronous: showPicker requires the link's user activation.
    root?.scrollTo({ top: 0, behavior: 'instant' });
    this.headerTitleVisible.set(false);
    this.changeDetector.detectChanges();
    const header = this.headerTitle()?.nativeElement;
    if (header) {
      void header.offsetHeight;
      for (const animation of header.getAnimations()) animation.finish();
    }
    select.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const title = this.titleRow()?.nativeElement;
    if (root && title) {
      this.headerTitleVisible.set(title.getBoundingClientRect().bottom <= root.getBoundingClientRect().top);
      this.changeDetector.detectChanges();
      if (header) {
        void header.offsetHeight;
        for (const animation of header.getAnimations()) animation.finish();
      }
    }
    select.focus({ preventScroll: true });
    // Native picker support varies; focus leaves the selector usable everywhere.
    try { select.showPicker?.(); } catch { /* The browser may restrict native pickers. */ }
  }
  async requestWork(mode?: 'implementation' | 'brainstorm'): Promise<void> {
    const panel = this.codexPanel();
    const item = this.item();
    const imageDraftKey = this.noteImageStorageKey();
    if (!panel || !item || this.codexBlocked() || this.noteImageReading() || !this.noteImageDraftReady() || this.quoteTooLong()) return;
    const clearQuote = this.noteDrafts.clearOnSuccess(item, this.draftQuote(), 'note-quote');
    const prepareMessage = async (): Promise<string> => {
      if (this.item()?.id !== item.id) throw new Error('The selected story changed. Retry from the original story.');
      if (this.noteImagePreviews().length) {
        if (!this.repo.uploadCardImages) throw new Error('Image uploads are unavailable.');
        const body = this.noteBody;
        this.noteBusy.set(true);
        this.notesError.set('');
        try {
          const images = await this.repo.uploadCardImages(item.project_id, item.id, this.noteImagePreviews().map(image => image.upload));
          const value = [body.trimEnd(), ...images.map(image => `![${image.name.replace(/[\\\[\]\r\n]/g, ' ')}](${image.url})`)].filter(Boolean).join('\n\n');
          if (this.item()?.id !== item.id) throw new Error('The selected story changed. Retry from the original story.');
          if (this.composeNote(value).length > 10000) throw new Error('The message and image references must fit within 10,000 characters. Shorten it and retry.');
          this.noteBody = value;
          if (imageDraftKey) void this.imageDrafts.save(imageDraftKey, undefined).catch(() => {});
          this.noteImagePreviews.set([]);
          this.noteImages()?.clear();
        } catch (error) {
          this.notesError.set(message(error));
          throw error;
        } finally { this.noteBusy.set(false); }
      }
      return this.composeNote();
    };
    // Reserve the run before uploading; preparation and sending share one lock.
    if (await panel.start(prepareMessage, mode)) {
      this.noteDrafts.set(item, '');
      clearQuote();
      if (this.item()?.id === item.id) void this.loadNotes(true);
    }
  }

  readonly archived = output<void>();
  readonly deleted = output<void>();
  readonly statuses = STATUSES;
  readonly types = TYPES;
  readonly priorities = PRIORITIES;
  readonly repo = inject(REPOSITORY);
  readonly fieldUploads = inject(CardImageUploads);
  fieldImagesPending(): boolean { return !this.criteriaDraftReady || !!this.criteriaDraftConflict() || this.fieldUploads.busy(this.item()?.project_id || this.projectId(), this.item()?.id || ''); }
  private readonly injector = inject(Injector);
  readonly editingTitle = signal(false);
  readonly headerTitleVisible = signal(false);
  readonly scrollArea = viewChild<ElementRef<HTMLElement>>('scrollArea');
  readonly scrollContent = viewChild<ElementRef<HTMLElement>>('scrollContent');
  private readonly notesSection = viewChild<ElementRef<HTMLElement>>('notesSection');
  readonly canScroll = signal(false);
  readonly autoScroll = inject(CardScrollState).direction;
  private scrollAnimation: number | null = null;
  scrollTouchY: number | null = null;
  readonly titleRow = viewChild<ElementRef<HTMLElement>>('titleRow');
  readonly numberCopied = signal(false);
  readonly copyError = signal("");
  readonly noteCopyStatus = signal<{ id: string; message: string } | null>(null);
  readonly unavailableQuoteReply = signal<string | null>(null);
  readonly noteAnchorId = noteAnchorId;
  readonly brainstormStartedLabel = brainstormStartedLabel;
  private noteCopyTimer: ReturnType<typeof setTimeout> | undefined;
  private copyTimer: ReturnType<typeof setTimeout> | undefined;
  readonly notes = signal<Note[]>([]);
  readonly quoteSources = computed(() => new Map(this.notes().map(note => [note.id, note] as const)));
  readonly activity = signal<Activity[]>([]);
  readonly activityError = signal("");
  readonly activityRemoving = signal<string | null>(null);
  readonly timelinePreferences = inject(TimelinePreferences);
  readonly newestFirst = this.timelinePreferences.newestFirst;
  readonly showActivities = this.timelinePreferences.showActivities;
  readonly showNotes = this.timelinePreferences.showNotes;
  readonly timeline = computed(() => {
    const entries = storyTimeline(this.showNotes() ? this.notes() : [], this.showActivities() ? this.activity() : []);
    return this.newestFirst() ? entries.reverse() : entries;
  });
  readonly activityAuthor = activityAuthor;
  readonly activityAction = activityAction;
  readonly previewActivityUrl = previewActivityUrl;
  private activityRequest = 0;
  readonly notesLoading = signal(false);
  private notesLoadedWhileFollowingBottom = false;
  readonly notesError = signal("");
  readonly validationError = signal("");
  readonly noteBusy = signal(false);
  readonly editingNote = signal<string | null>(null);
  readonly removingNote = signal<string | null>(null);
  editNoteBody = "";
  draft: ItemDraft = {
    title: "",
    description: "",
    type: "idea",
    priority: "low",
    status: "ideas",
    next_actor: null,
    next_action: "",
    acceptance_criteria: [],
  };
  readonly noteDrafts = inject(NoteDrafts);
  get noteBody(): string {
    const item = this.item();
    return item ? this.noteDrafts.get(item) : '';
  }
  set noteBody(body: string) {
    const item = this.item();
    if (item) this.noteDrafts.set(item, body);
  }
  draftQuote(): string {
    const item = this.item();
    return item ? this.noteDrafts.get(item, 'note-quote') : '';
  }
  quoteTooLong(): boolean {
    return !!this.draftQuote() && this.composeNote().length > 10000;
  }
  private composeNote(body = this.noteBody): string {
    const quote = this.draftQuote();
    if (!quote) return body;
    return body.trim() ? `${quote}\n\n${body}` : quote;
  }
  private initial = "";
  private initialized = false;
  private destroyed = false;
  private noteRequest = 0;
  private noteMutation = 0;
  private pendingNotesRefresh = false;
  private seenNoteEvents = new Set<string>();
  private notesFetchActive = false;
  private bufferedNoteEvents: NoteEvent[] = [];
  private noteEventSerial = 0;
  private noteVersions = new Map<string, number>();
  private lastNoteDelivery = 0;
  private readonly modelPicker = viewChild(CodexModelPicker);
  codexBlocked(): boolean {
    return this.fieldImagesPending() || this.busy() || this.saving() || this.modelPicker()?.saving() === true
      || this.codexPanel()?.modelSaving() === true || this.noteBusy() || this.removed()
      || this.editingNote() !== null || this.initial !== JSON.stringify(this.draft);
  }
  constructor() {
    const destroyRef = inject(DestroyRef);
    afterRenderEffect(() => {
      const pending = this.pendingWorkspaceFocus();
      if (!pending) return;
      // Only transfer focus from the navigation fallback for this visit.
      if (pending.visit !== this.workspaceVisit() || pending.fallback.ownerDocument.activeElement !== pending.fallback) {
        this.pendingWorkspaceFocus.set(null);
        return;
      }
      const panel = this.codexPanel();
      if (!panel || panel.workspaceMessageLoading()) return;
      this.pendingWorkspaceFocus.set(null);
      panel.focusWorkspaceMessage();
    });
    effect(() => {
      const key = this.criteriaStorageKey();
      untracked(() => {
        const project = this.item()?.project_id || this.projectId();
        const item = this.item()?.id || '';
        if (this.previousCriteriaKey && this.previousCriteriaItem === '' && item && this.previousCriteriaProject === project) {
          for (const oldKey of [this.previousCriteriaKey, ...this.previousCriteriaFields]) void this.imageDrafts.save(oldKey, undefined).catch(() => {});
        }
        this.previousCriteriaProject = project;
        this.previousCriteriaItem = item;
        this.previousCriteriaKey = key;
        this.previousCriteriaFields = Array.from({ length: 50 }, (_, index) => this.imageDrafts.key(project, item, `criterion:${index}`));
        const generation = ++this.criteriaDraftGeneration;
        this.criteriaDraftReady = false;
        this.criteriaDraftActive = false;
        this.criteriaDraftConflict.set(undefined);
        this.criteriaDraftError.set('');
        this.criteriaBaseline = this.criteriaBody(this.item()?.acceptance_criteria ?? []);
        this.lastCriteriaSnapshot = '';
        void this.imageDrafts.load(key).then(saved => {
          if (generation !== this.criteriaDraftGeneration || this.destroyed || !saved) return;
          const entries = this.parseCriteria(saved.body);
          if (!entries) return;
          if (this.criteriaBody(this.draft.acceptance_criteria ?? []) === this.criteriaBaseline &&
              (saved.baseline === this.criteriaBaseline || saved.body === this.criteriaBaseline)) {
            this.draft.acceptance_criteria = entries;
    this.editingCriteria.set(true);
            this.criteriaDraftActive = true;
            this.lastCriteriaSnapshot = saved.body;
          } else this.criteriaDraftConflict.set(entries);
        }).catch(() => {
          if (generation === this.criteriaDraftGeneration && !this.destroyed) this.criteriaDraftError.set('Checklist image draft storage is unavailable. Keep this page open until you save your images.');
        }).finally(() => {
          if (generation === this.criteriaDraftGeneration && !this.destroyed) { this.criteriaDraftReady = true; this.changeDetector.markForCheck(); }
        });
      });
    });
    afterEveryRender(() => this.persistCriteriaDraft());
    effect(() => {
      const key = this.noteImageStorageKey();
      untracked(() => {
        const generation = ++this.noteImageDraftGeneration;
        this.noteImageDraftReady.set(false);
        this.noteImageDraftError.set('');
        this.noteImagePreviews.set([]);
        this.hadNoteImageDraft = false;
        if (!key) { this.noteImageDraftReady.set(true); return; }
        void this.imageDrafts.load(key).then(draft => {
          if (generation !== this.noteImageDraftGeneration || this.destroyed) return;
          this.hadNoteImageDraft = !!draft;
          this.noteImagePreviews.set((draft?.pending ?? []).map(image => ({ ...image,
            url: `data:${image.upload.mime_type};base64,${image.upload.data_base64}` })));
        }).catch(() => {
          if (generation === this.noteImageDraftGeneration && !this.destroyed) this.noteImageDraftError.set('Image draft storage is unavailable. Keep this page open until you post or send your images.');
        }).finally(() => {
          if (generation === this.noteImageDraftGeneration && !this.destroyed) this.noteImageDraftReady.set(true);
        });
      });
    });
    effect(() => {
      const key = this.noteImageStorageKey();
      const ready = this.noteImageDraftReady();
      const reading = this.noteImageReading();
      const body = this.noteBody;
      const pending = this.noteImagePreviews().map(image => ({ upload: image.upload, size: image.size }));
      if (!key || !ready || reading) return;
      untracked(() => {
        if (!pending.length && !this.hadNoteImageDraft) return;
        this.hadNoteImageDraft = pending.length > 0;
        const write = ++this.noteImageDraftWrite;
        void this.imageDrafts.save(key, pending.length ? { body, baseline: '', pending } : undefined).then(() => {
          if (!this.destroyed && key === this.noteImageStorageKey() && write === this.noteImageDraftWrite) this.noteImageDraftError.set('');
        }).catch(() => {
          if (!this.destroyed && key === this.noteImageStorageKey() && write === this.noteImageDraftWrite) this.noteImageDraftError.set('Image drafts could not be saved on this device. Keep this page open until you post or send your images.');
        });
      });
    });
    afterNextRender(() => {
      this.updateScrollPosition();
      const root = this.scrollArea()?.nativeElement;
      const content = this.scrollContent()?.nativeElement;
      if (!root || !content || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        this.followScrollEdge();
        this.updateScrollPosition();
      });
      observer.observe(root);
      observer.observe(content);
      const workspace = this.workspaceScroll()?.nativeElement;
      if (workspace) {
        observer.observe(workspace);
        if (workspace.firstElementChild) observer.observe(workspace.firstElementChild);
      }
      destroyRef.onDestroy(() => observer.disconnect());
    });
    // Run after textarea fitting and other render writes have changed content height.
    afterEveryRender({ read: () => {
      if (this.notesLoadedWhileFollowingBottom) {
        this.notesLoadedWhileFollowingBottom = false;
        if (this.autoScroll() === 'bottom') {
          this.stopAutoScroll();
          const root = this.scrollArea()?.nativeElement;
          const notes = this.notesSection()?.nativeElement;
          if (root && notes) {
            root.scrollTop += notes.getBoundingClientRect().top - root.getBoundingClientRect().top - root.clientTop;
          }
        }
      }
      if (this.restoringPosition) {
        this.restoreScrollPosition(this.initialPosition()?.scrollTop ?? 0);
        if (!this.notesLoading()) this.restoringPosition = false;
      }
      this.followScrollEdge();
    } });
    afterNextRender(() => {
      const root = this.scrollArea()?.nativeElement;
      const title = this.titleRow()?.nativeElement;
      if (!root || !title || typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver(([entry]) => {
        // Reveal only once the complete title has passed above the scroll area.
        this.headerTitleVisible.set(!entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0));
      }, { root, threshold: 0 });
      observer.observe(title);
      destroyRef.onDestroy(() => observer.disconnect());
    });
    effect(() => {
      const request = this.attentionRequest();
      const itemId = this.item()?.id;
      const panel = this.codexPanel();
      const entry = this.workEntry();
      if (!request || request.itemId !== itemId || !panel?.loaded() || !entry || request === this.focusedAttention) return;
      this.focusedAttention = request;
      afterNextRender(() => {
        if (this.destroyed || this.item()?.id !== itemId || this.attentionRequest() !== request) return;
        this.openWorkspace(entry.stage);
      }, { injector: this.injector });
    });
    inject(DestroyRef).onDestroy(() => {
      this.cancelScrollAnimation();
      this.destroyed = true;
      this.noteRequest++;
      clearTimeout(this.copyTimer);
      clearTimeout(this.noteCopyTimer);
    });
  }
  visitPosition(): ItemPanelPosition {
    return {
      scrollTop: this.visibleScrollArea()?.scrollTop ?? 0,
      workspaceView: this.workspaceView(),
      rightAligned: this.initialPosition()?.rightAligned,
      narrowReference: this.initialPosition()?.narrowReference,
      sideScrollTop: this.storyScrollTop,
      workspaceStoryScrollTop: this.workspaceStoryScrollTop,
      follow: this.autoScroll(),
      contextStories: this.contextStories()?.visitView(),
    };
  }
  referenceSheet(): HTMLElement | null { return this.element.nativeElement.querySelector('.item-sheet'); }
  private visibleScrollArea(): HTMLElement | undefined {
    if (this.workspaceView() === 'changes') return this.changesScroll()?.nativeElement;
    return this.workspaceStage() ? this.workspaceScroll()?.nativeElement : this.scrollArea()?.nativeElement;
  }
  restoreScrollPosition(scrollTop: number): void {
    const root = this.visibleScrollArea();
    if (root) root.scrollTop = scrollTop;
  }
  focusReference(): void {
    const root = this.element.nativeElement;
    const target = this.backToStory()?.nativeElement ?? root.querySelector<HTMLElement>('dp-story-work-entry button')
      ?? root.querySelector<HTMLElement>('.card-reference-back, #edit-item-title, #item-title');
    target?.focus({ preventScroll: true });
  }
  updateScrollPosition(): void {
    const root = this.visibleScrollArea();
    this.canScroll.set(!!root && root.scrollHeight > root.clientHeight + 2);
  }
  startAutoScroll(direction: 'top' | 'bottom'): void {
    this.cancelScrollAnimation();
    this.autoScroll.set(direction);
    const root = this.visibleScrollArea();
    if (!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.followScrollEdge();
      this.updateScrollPosition();
      return;
    }
    const startTop = root.scrollTop;
    const started = performance.now();
    const animate = (now: number) => {
      if (this.destroyed || this.autoScroll() !== direction || this.visibleScrollArea() !== root) {
        this.scrollAnimation = null;
        return;
      }
      const progress = Math.min(1, (now - started) / 220);
      const eased = 1 - Math.pow(1 - progress, 3);
      const target = direction === 'top' ? 0 : Math.max(0, root.scrollHeight - root.clientHeight);
      root.scrollTop = startTop + (target - startTop) * eased;
      if (progress < 1) {
        this.scrollAnimation = requestAnimationFrame(animate);
      } else {
        this.scrollAnimation = null;
        this.followScrollEdge();
        this.updateScrollPosition();
      }
    };
    this.scrollAnimation = requestAnimationFrame(animate);
    this.updateScrollPosition();
  }
  stopAutoScroll(): void {
    this.cancelScrollAnimation();
    this.restoringPosition = false;
    this.notesLoadedWhileFollowingBottom = false;
    this.autoScroll.set(null);
  }
  toggleTimelineOrder(): void {
    const root = this.scrollArea()?.nativeElement;
    const top = root?.scrollTop ?? 0;
    const sortButton = this.element.nativeElement.querySelector<HTMLButtonElement>('#notes-sort');
    const sortFocused = sortButton === this.element.nativeElement.ownerDocument.activeElement;
    this.stopAutoScroll();
    this.timelinePreferences.toggleOrder();
    // Reordering moves tracked entries and recreates the composer. Restore after
    // render writes (including textarea fitting) rather than following an entry.
    afterNextRender({ read: () => {
      if (this.destroyed || !root || this.scrollArea()?.nativeElement !== root) return;
      root.scrollTop = top;
      if (sortFocused) this.element.nativeElement.querySelector<HTMLButtonElement>('#notes-sort')?.focus();
      this.updateScrollPosition();
    } }, { injector: this.injector });
  }
  private cancelScrollAnimation(): void {
    if (this.scrollAnimation !== null) cancelAnimationFrame(this.scrollAnimation);
    this.scrollAnimation = null;
  }
  private unlockForScrollDelta(delta: number): void {
    const direction = this.autoScroll();
    if ((direction === 'top' && delta > 0) || (direction === 'bottom' && delta < 0)) {
      this.stopAutoScroll();
    }
  }
  private lockForScrollDelta(delta: number, target: EventTarget | null): void {
    const root = this.visibleScrollArea();
    if (!root || !delta || root.scrollHeight <= root.clientHeight + 2) return;
    // A nested scroller gets first use of the gesture until it reaches its edge.
    let element = target instanceof HTMLElement ? target : null;
    while (element && element !== root) {
      if (element.scrollHeight > element.clientHeight + 2
        && /^(auto|scroll)$/.test(getComputedStyle(element).overflowY)) {
        const canConsume = delta < 0 ? element.scrollTop > 1
          : element.scrollTop + element.clientHeight < element.scrollHeight - 1;
        if (canConsume) return;
      }
      element = element.parentElement;
    }
    const direction = delta < 0 && root.scrollTop <= 1 ? 'top'
      : delta > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 1 ? 'bottom' : null;
    if (direction && this.autoScroll() !== direction) {
      this.cancelScrollAnimation();
      this.autoScroll.set(direction);
      this.followScrollEdge();
    }
  }
  onScrollWheel(event: WheelEvent, fromRewritePopup = false): void {
    if (this.confirmation() || event.ctrlKey || event.defaultPrevented || !event.deltaY
      || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const root = this.visibleScrollArea();
    if (!root) return;
    const target = event.target;
    const outsideContent = fromRewritePopup || !(target instanceof Node) || !root.contains(target);
    this.unlockForScrollDelta(event.deltaY);
    this.lockForScrollDelta(event.deltaY, outsideContent ? root : target);
    if (!event.cancelable) return;

    if (!outsideContent) {
      const description = target instanceof Element
        ? target.closest<HTMLElement>('.rich-markdown-container.description-collapsed') : null;
      if (!description) return;
      const atBoundary = event.deltaY > 0
        ? description.scrollTop + description.clientHeight >= description.scrollHeight - 1
        : description.scrollTop <= 1;
      if (!atBoundary) return;
    }

    // Header, footer and backdrop gestures have no native path to the story.
    // Also release gestures latched to a collapsed description at its boundary.
    event.preventDefault();
    const lineHeight = Number.parseFloat(getComputedStyle(
      target instanceof Element ? target : root,
    ).lineHeight) || 20;
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? lineHeight
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? root.clientHeight : 1;
    root.scrollTop += event.deltaY * unit;
  }
  onScrollTouchStart(event: TouchEvent): void {
    this.scrollTouchY = event.touches[0]?.clientY ?? null;
  }
  onScrollTouchMove(event: TouchEvent): void {
    const y = event.touches[0]?.clientY ?? null;
    if (y !== null && this.scrollTouchY !== null && !event.defaultPrevented) {
      const delta = this.scrollTouchY - y;
      this.unlockForScrollDelta(delta);
      this.lockForScrollDelta(delta, event.target);
    }
    this.scrollTouchY = y;
  }
  onScrollPointerDown(event: PointerEvent): void {
    const root = this.visibleScrollArea();
    if (!root || event.pointerType !== 'mouse' || event.target !== root) return;
    // Padding also targets the scroll area. Only a click in the native scrollbar
    // gutter should unlock it; clientLeft includes a left-side scrollbar in RTL.
    const bounds = root.getBoundingClientRect();
    const style = getComputedStyle(root);
    const innerLeft = bounds.left + (Number.parseFloat(style.borderLeftWidth) || 0);
    const innerRight = bounds.right - (Number.parseFloat(style.borderRightWidth) || 0);
    const viewportLeft = bounds.left + root.clientLeft;
    const viewportRight = viewportLeft + root.clientWidth;
    const inScrollbar = event.clientX >= innerLeft && event.clientX < innerRight
      && (event.clientX < viewportLeft || event.clientX >= viewportRight);
    if (inScrollbar) this.stopAutoScroll();
  }
  onScrollKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]')) return;
    if (['PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) {
      const root = this.visibleScrollArea();
      const outsideScrollArea = root && target instanceof Node && !root.contains(target);
      const delta = event.key === 'PageUp' || event.key === 'Home' ? -1 : 1;
      this.unlockForScrollDelta(delta);
      // Check the edge before navigation, just as wheel and touch gestures do.
      // Header/footer controls do not belong to a nested content scroller.
      this.lockForScrollDelta(delta, outsideScrollArea ? root : target);
      // Header/footer controls are outside the scroll area, so native scrolling
      // cannot reach the story content while one of these controls has focus.
      if (root && outsideScrollArea) {
        event.preventDefault();
        const bottom = Math.max(0, root.scrollHeight - root.clientHeight);
        root.scrollTop = event.key === 'Home' ? 0 : event.key === 'End' ? bottom
          : Math.max(0, Math.min(bottom, root.scrollTop + (event.key === 'PageUp' ? -root.clientHeight : root.clientHeight)));
      }
      return;
    }
    const root = this.visibleScrollArea();
    if (!root || !(target instanceof Node) || !root.contains(target)) return;
    if (target instanceof HTMLElement && target.closest('input, textarea, select, button, [contenteditable]')) return;
    const upward = ['ArrowUp', 'PageUp', 'Home'].includes(event.key) || (event.key === ' ' && event.shiftKey);
    this.unlockForScrollDelta(upward ? -1 : 1);
    this.lockForScrollDelta(upward ? -1 : 1, event.target);
  }
  private followScrollEdge(): void {
    const root = this.visibleScrollArea();
    const direction = this.autoScroll();
    if (!root || !direction || this.destroyed || this.scrollAnimation !== null) return;
    const top = direction === 'top' ? 0 : Math.max(0, root.scrollHeight - root.clientHeight);
    if (Math.abs(root.scrollTop - top) > 0.5) root.scrollTop = top;
  }
  async copyCardNumber(): Promise<void> {
    const item = this.item();
    const number = item?.card_number;
    if (!item || number == null) return;
    const value = `#${number} - ${item.title}`;
    this.copyError.set("");
    this.numberCopied.set(false);
    const copied = await copyTextToClipboard(value);
    if (this.destroyed) return;
    if (copied) {
      this.numberCopied.set(true);
      clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => this.numberCopied.set(false), 2000);
    } else {
      this.copyError.set("Could not copy the story number. Select the number and copy it manually.");
    }
  }
  async copyNote(note: Note): Promise<void> {
    clearTimeout(this.noteCopyTimer);
    this.noteCopyStatus.set(null);
    const copied = await copyTextToClipboard(note.body);
    if (this.destroyed) return;
    this.noteCopyStatus.set({ id: note.id, message: copied ? 'Copied' : 'Copy failed. Select the note text and copy it manually.' });
    this.noteCopyTimer = setTimeout(() => this.noteCopyStatus.set(null), copied ? 2000 : 6000);
  }
  replyDisabled(): boolean {
    return this.removed() || this.noteBusy() || this.busy() || !!this.codexPanel()?.working();
  }
  noteAuthor(note: Note): string {
    return noteAuthorName(note.author);
  }
  replyWithQuote(note: Note): void {
    const item = this.item();
    if (this.replyDisabled() || !item || note.item_id !== item.id) return;
    this.stopAutoScroll();
    this.noteDrafts.set(item, createNoteQuote(note, this.element.nativeElement.ownerDocument), 'note-quote');
    this.focusNoteComposer(item.id);
  }
  removeDraftQuote(): void {
    const item = this.item();
    if (!item || this.replyDisabled()) return;
    this.noteDrafts.set(item, '', 'note-quote');
    this.focusNoteComposer(item.id);
  }
  private focusNoteComposer(itemId: string): void {
    this.preferences.setStorySectionExpanded('notes-and-activity', true);
    afterNextRender(() => queueMicrotask(() => {
      if (this.item()?.id === itemId) this.noteEditor()?.focusEnd();
    }), { injector: this.injector });
  }
  jumpToQuotedNote(event: MouseEvent, replyId: string): void {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    const anchor = noteQuoteFragment.exec(link?.getAttribute('href') ?? '')?.[1];
    if (!anchor) return;
    event.preventDefault();
    const target = this.scrollArea()?.nativeElement.querySelector<HTMLElement>('#' + CSS.escape(anchor));
    this.unavailableQuoteReply.set(target ? null : replyId);
    if (!target) return;
    this.stopAutoScroll();
    jumpToNote(target);
  }
  ngOnInit(): void {
    const position = this.initialPosition();
    if (position) {
      this.initialContextStoriesView = position.contextStories;
      this.workspaceView.set(position.workspaceView);
      this.storyScrollTop = position.sideScrollTop ?? 0;
      this.workspaceStoryScrollTop = position.workspaceStoryScrollTop ?? 0;
      this.autoScroll.set(position.follow);
      this.restoringPosition = true;
    }
    this.editingCriteria.set(false);
    const item = this.item();
    this.draft = item
      ? {
          title: item.title,
          description: item.description,
          type: item.type,
          priority: item.priority,
          status: item.status,
          next_actor: item.next_actor ?? null,
          next_action: item.next_action ?? "",
          acceptance_criteria: (item.acceptance_criteria ?? []).map(entry => ({ ...entry })),
        }
      : { ...this.draft, status: this.initialStatus(), milestone_id: this.initialMilestoneId() };
    this.initial = JSON.stringify(this.draft);
    this.initialized = true;
    this.seenNoteEvents = new Set(this.noteEvents().map(event => event.id));
    this.lastNoteDelivery = this.noteEvents().at(-1)?.delivery ?? 0;
    const content = this.initialContent();
    if (item && content?.itemId === item.id) {
      let notes = content.notes;
      for (const event of this.noteEvents()) {
        if ((event.delivery ?? 0) > content.afterDelivery) notes = applyNoteEvent(notes, event, item.id);
      }
      this.acceptNotes(notes);
      this.activity.set(content.activity);
    } else if (item) { void this.loadNotes(); void this.loadActivity(); }
    if (!item && this.repo.planning) {
      const projectId = this.projectId();
      void this.repo.planning.milestones(projectId).then(result => {
        if (!this.item() && this.projectId() === projectId) this.milestoneOptions.set(result);
      }).catch(error => {
        if (!this.item() && this.projectId() === projectId) this.milestoneError.set(message(error));
      });
    }
  }
  ngOnChanges(changes: SimpleChanges): void {
    const item = this.item();
    if ((changes['item'] && changes['item'].previousValue?.id !== item?.id) || changes['projectId'])
      this.draftCodexModel.set(null);
    if (changes['item'] && changes['item'].previousValue?.id !== item?.id) {
      this.workspaceView.set(null);
      this.workspaceVisit.update(value => value + 1);
      this.editingDescription.set(false);
      this.unavailableQuoteReply.set(null);
      this.noteImagePreviews.set([]);
      this.noteImageReading.set(false);
      this.draftContextStoryIds.set([]);
    }
    if ((changes['item']?.previousValue && changes['item'].previousValue.id !== item?.id)
      || (changes['projectId'] && !changes['projectId'].firstChange)) {
      this.confirmedAiTitle.set(null);
      this.confirmedAiDescription.set(null);
      this.draftContextStoryIds.set([]);
    }
    if (this.removed() || (changes['item'] && changes['item'].previousValue?.id !== item?.id)) this.missingTitle.set(false);
    if (!this.initialized || !item || this.removed()) return;
    // Creation turns this same panel into the persisted story editor.
    if (changes["item"] && !changes["item"].previousValue) {
      this.ngOnInit();
      // Saving replaces the focused new-story textarea with the title display.
      // Keep focus in the panel so its Escape handler remains reachable.
      this.endTitleEditing();
      return;
    }
    if (changes["item"] || changes["refreshVersion"] || changes["noteEvents"]) void this.loadActivity();
    if (changes["noteEvents"]) {
      const firstDelivery = this.noteEvents()[0]?.delivery ?? 0;
      if (firstDelivery > this.lastNoteDelivery + 1) void this.loadNotes(true);
      for (const event of this.noteEvents()) {
        if (this.seenNoteEvents.has(event.id)) continue;
        this.seenNoteEvents.add(event.id);
        if (event.item_id && event.item_id !== item.id) continue;
        this.noteVersions.set(event.note_id, ++this.noteEventSerial);
        if (this.notesFetchActive) this.bufferedNoteEvents.push(event);
        this.acceptNotes(applyNoteEvent(this.savedNotes(), event, item.id));
      }
      this.lastNoteDelivery = this.noteEvents().at(-1)?.delivery ?? this.lastNoteDelivery;
      this.seenNoteEvents = new Set(this.noteEvents().map(event => event.id));
    }
    if (!changes["item"]) {
      if (changes["refreshVersion"]) void this.loadNotes(true);
      return;
    }
    const previous = JSON.parse(this.initial) as ItemDraft;
    const incoming: ItemDraft = {
      title: item.title, description: item.description, type: item.type,
      priority: item.priority, status: item.status, next_actor: item.next_actor ?? null,
      next_action: item.next_action ?? "",
      acceptance_criteria: (item.acceptance_criteria ?? []).map(entry => ({ ...entry })),
    };
    const merged = { ...incoming };
    const conflicts: string[] = [];
    for (const key of Object.keys(incoming) as Array<keyof ItemDraft>) {
      const label = key.replaceAll("_", " ");
      const dirty = JSON.stringify(this.draft[key]) !== JSON.stringify(previous[key]) || (key === "title" && this.editingTitle());
      if (dirty) {
        Object.assign(merged, { [key]: this.draft[key] });
        if (JSON.stringify(this.draft[key]) !== JSON.stringify(incoming[key]) &&
            (JSON.stringify(previous[key]) !== JSON.stringify(incoming[key]) || this.conflicts().includes(label))) conflicts.push(label);
      }
    }
    this.draft = merged;
    this.initial = JSON.stringify(incoming);
    this.conflicts.set(conflicts);
    if (changes["refreshVersion"]) void this.loadNotes(true);
  }
  private acceptNotes(notes: Note[]): void {
    const editing = this.notes().find(note => note.id === this.editingNote());
    const deleted = Boolean(editing && !notes.some(note => note.id === editing.id));
    this.editedNoteRemoved.set(deleted);
    this.notes.set(deleted ? [...notes, editing!] : notes);
  }
  private savedNotes(): Note[] {
    return this.editedNoteRemoved() ? this.notes().filter(note => note.id !== this.editingNote()) : this.notes();
  }
  private acknowledgeNote(note: Note, startedAt: number): void {
    if ((this.noteVersions.get(note.id) ?? 0) > startedAt) return;
    this.acceptNotes(applyNoteEvent(this.savedNotes(), {id: "ack", operation: "update", note_id: note.id, item_id: note.item_id, note}, note.item_id));
  }
  beginTitleEditing(): void {
    if (this.busy()) return;
    this.editingTitle.set(true);
    afterNextRender(() => {
      const editor = document.getElementById("item-title") as HTMLTextAreaElement | null;
      editor?.focus();
      editor?.select();
    }, { injector: this.injector });
  }
  onTitleEnter(event: Event): void {
    if (event instanceof KeyboardEvent && event.ctrlKey) return;
    this.finishTitleEditing(event);
  }
  finishTitleEditing(event?: Event): void {
    if (!this.item()) return;
    if (event instanceof KeyboardEvent && (event.isComposing || event.repeat)) { event.preventDefault(); return; }
    event?.preventDefault();
    if (this.busy()) return;
    if (this.offerMissingTitle()) return;
    try {
      this.draft.title = validateCardTitle(this.draft.title);
      this.validationError.set("");
      this.endTitleEditing();
      void this.saveFields(["title"]);
    } catch (e) { this.validationError.set(message(e)); }
  }
  private endTitleEditing(restoreFocus = true): void {
    this.editingTitle.set(false);
    if (restoreFocus) afterNextRender(() => document.getElementById("edit-item-title")?.focus(), { injector: this.injector });
  }
  private cancelTitleEditing(item: Item): void {
    this.draft.title = item.title;
    this.confirmedAiTitle.set(null);
    this.validationError.set('');
    this.clearFieldRetry('title');
    this.endTitleEditing(false);
  }
  onEscape(event: Event): void {
    if (event.defaultPrevented) return;
    event.stopPropagation();
    event.preventDefault();
    if (this.confirmation() || this.missingTitle() || this.navigationBusy()) return;
    const item = this.item();
    const sheet = this.referenceSheet();
    const target = event.target instanceof Element && sheet?.contains(event.target) ? event.target : null;
    const field = target?.closest('input:not([type="hidden"]), textarea, select, [contenteditable]:not([contenteditable="false"])');
    if (target && sheet) {
      if (target.closest('.note-edit-form, .note-composer') ||
        (this.editingCriteria() && target.closest('.criterion-editor, .acceptance-section .editor-actions'))) {
        sheet.focus({ preventScroll: true });
        return;
      }
      let editing = true;
      if (item && this.editingTitle() && target.closest('.item-title-row')) {
        if (!this.saving()) this.cancelTitleEditing(item);
      } else if (this.editingDescription() && !this.workspaceStage()) {
        this.cancelDescription();
        return;
      } else {
        editing = false;
      }
      if (field || editing) {
        sheet.focus({ preventScroll: true });
        return;
      }
    }
    if (this.panelDismissBlocked()) return;
    if (this.canGoBack()) this.backRequested.emit();
    else this.requestClose();
  }
  requestReferenceNavigation(navigate: () => void, message = 'Discard your unsaved changes and open the referenced story?'): void {
    if (this.panelDismissBlocked()) return;
    if (this.hasUnsavedChanges()) {
      this.referenceNavigation = navigate;
      this.confirmation.set({ message, action: 'reference' });
      return;
    }
    navigate();
  }
  requestPanelDismiss(): void {
    if (this.panelDismissBlocked()) return;
    if (this.canGoBack()) this.backRequested.emit();
    else if (this.workspaceView()) this.returnToStory();
    else this.requestClose();
  }
  private hasUnsavedChanges(): boolean {
    return this.initial !== JSON.stringify(this.draft) || this.draftContextStoryIds().length > 0
      || this.draftCodexModel() !== null
      || this.editingNote() !== null || this.noteImageReading() || this.noteImagePreviews().length > 0
      || this.fieldImagesPending();
  }
  requestClose(action: 'close' | 'tool-permissions' = 'close'): void {
    if (this.panelDismissBlocked()) return;
    if (this.hasUnsavedChanges()) {
      this.confirmation.set({ message: 'Discard your unsaved changes?', action });
      return;
    }
    if (action === 'tool-permissions') this.toolPermissionsSettings.emit(this.item()!.project_id);
    else this.closed.emit();
  }
  addCriterion(): void {
    if (!this.editingCriteria() || this.rewriteBlocked() || (this.draft.acceptance_criteria?.length ?? 0) >= 50) return;
    this.draft.acceptance_criteria = [...(this.draft.acceptance_criteria ?? []), { text: "", completed: false }];
  }

  private criteriaBody(entries: AcceptanceCriterion[]): string {
    return JSON.stringify(entries.map(entry => ({ text: entry.text, completed: entry.completed,
      ...(entry.checked_by ? { checked_by: entry.checked_by } : {}) })));
  }

  private parseCriteria(body: string): AcceptanceCriterion[] | undefined {
    try {
      const value: unknown = JSON.parse(body);
      if (!Array.isArray(value) || value.length > 50 || !value.every(entry => entry && typeof entry.text === 'string' && entry.text.length <= 500 && typeof entry.completed === 'boolean')) return undefined;
      return value.map(entry => ({ text: entry.text, completed: entry.completed,
        ...(['user', 'codex'].includes(entry.checked_by) ? { checked_by: entry.checked_by } : {}) }));
    } catch { return undefined; }
  }

  rememberCriteriaDraft(active: boolean): void {
    if (!active) return;
    this.criteriaDraftActive = true;
    this.persistCriteriaDraft();
  }

  private persistCriteriaDraft(): void {
    if (!this.criteriaDraftReady || !this.criteriaDraftActive || this.criteriaDraftConflict() || this.destroyed) return;
    const body = this.criteriaBody(this.draft.acceptance_criteria ?? []);
    if (body === this.lastCriteriaSnapshot) return;
    const key = this.criteriaStorageKey();
    this.lastCriteriaSnapshot = body;
    void this.imageDrafts.save(key, { body, baseline: this.criteriaBaseline, pending: [] }).then(() => {
      if (!this.destroyed && key === this.criteriaStorageKey() && this.lastCriteriaSnapshot === body) this.criteriaDraftError.set('');
    }).catch(() => {
      if (!this.destroyed && key === this.criteriaStorageKey() && this.lastCriteriaSnapshot === body) {
        this.lastCriteriaSnapshot = '';
        this.criteriaDraftError.set('Checklist image drafts could not be saved. Keep this page open until you save the checklist.');
      }
    });
  }

  restoreChecklistDraft(): void {
    if (this.rewriteBlocked()) return;
    const entries = this.criteriaDraftConflict();
    if (!entries) return;
    this.draft.acceptance_criteria = entries;
    this.criteriaDraftConflict.set(undefined);
    this.criteriaDraftActive = true;
    this.lastCriteriaSnapshot = '';
    this.persistCriteriaDraft();
  }

  private clearCriteriaSnapshots(): void {
    this.criteriaDraftActive = false;
    this.lastCriteriaSnapshot = '';
    this.criteriaDraftConflict.set(undefined);
    const project = this.item()?.project_id || this.projectId();
    const item = this.item()?.id || '';
    for (const key of [this.criteriaStorageKey(), ...Array.from({ length: 50 }, (_, index) => this.imageDrafts.key(project, item, `criterion:${index}`))]) {
      void this.imageDrafts.save(key, undefined).catch(() => {});
    }
  }

  discardChecklistDraft(): void {
    if (this.rewriteBlocked()) return;
    for (const field of this.imageFields()) if (field.draftKey().startsWith('criterion:')) field.discardDraft();
    this.clearCriteriaSnapshots();
    this.draft.acceptance_criteria = (this.item()?.acceptance_criteria ?? []).map(entry => ({ ...entry }));
  }

  private discardAllImageDrafts(): void {
    for (const field of this.imageFields()) field.discardDraft();
    this.clearCriteriaSnapshots();
    this.hadNoteImageDraft = false;
    this.noteImagePreviews.set([]);
    this.noteImages()?.clear();
    const key = this.noteImageStorageKey();
    if (key) void this.imageDrafts.save(key, undefined).catch(() => {});
  }

  criteriaUploading(): boolean {
    return !this.criteriaDraftReady || !!this.criteriaDraftConflict() || this.imageFields().some(field => field.draftKey().startsWith('criterion:') && (!field.draftReady() || !!field.pendingRestore() || field.reading() || field.uploading()));
  }
  async checkCriterion(index: number, completed: boolean): Promise<void> {
    if (this.busy() || this.saving() || this.editingCriteria() || this.rewriteBlocked() || this.fieldImagesPending()) return;
    const entry = this.draft.acceptance_criteria?.[index];
    if (!entry) return;
    entry.completed = completed;
    if (entry.completed) entry.checked_by = "user";
    else delete entry.checked_by;
    await this.saveFields(['acceptance_criteria']);
  }
  removeCriterion(index: number): void {
    if (!this.editingCriteria() || this.rewriteBlocked() || this.criteriaUploading()) return;
    const entries = this.draft.acceptance_criteria ?? [];
    const project = this.item()?.project_id || this.projectId();
    const item = this.item()?.id || '';
    const keys = entries.map((_entry, i) => this.imageDrafts.key(project, item, `criterion:${i}`));
    const snapshots = keys.map(key => this.imageDrafts.peek(key));
    this.imageFields().find(field => field.draftKey() === `criterion:${index}`)?.discardDraft();
    const nextEntries = entries.filter((_, i) => i !== index);
    const nextSnapshots = snapshots.filter((_, i) => i !== index);
    keys.forEach((key, i) => {
      const saved = nextSnapshots[i];
      void this.imageDrafts.save(key, saved ? { ...saved, body: nextEntries[i].text } : undefined).catch(() => {});
    });
    this.draft.acceptance_criteria = nextEntries;
    this.lastCriteriaSnapshot = '';
    this.persistCriteriaDraft();
  }
  cancelCriteriaEditing(): void {
    if (this.rewriteBlocked()) return;
    this.discardChecklistDraft();
    const saved = JSON.parse(this.initial) as ItemDraft;
    this.draft.acceptance_criteria = (saved.acceptance_criteria ?? []).map(entry => ({ ...entry }));
    this.retryFields = this.retryFields.filter(key => key !== 'acceptance_criteria');
    if (!this.retryFields.length) this.saveError.set('');
    this.conflicts.update(fields => fields.filter(field => field !== 'acceptance criteria'));
    this.editingCriteria.set(false);
  }
  async saveCriteria(): Promise<void> {
    if (!this.editingCriteria() || this.rewriteBlocked() || this.criteriaUploading()) return;
    if (!this.item()) {
      this.editingCriteria.set(false);
      return;
    }
    if (await this.saveFields(['acceptance_criteria'])) this.editingCriteria.set(false);
  }
  completedCriteria(): number {
    return this.draft.acceptance_criteria?.filter(entry => entry.completed).length ?? 0;
  }
  save(): void {
    if (this.item()) return;
    this.validationError.set("");
    if (!this.canFinish()) return;
    if (this.offerMissingTitle()) return;
    try {
      const value = validateItem({ ...this.draft, title: validateCardTitle(this.draft.title) });
      const contextStoryIds = this.draftContextStoryIds();
      const model = this.draftCodexModel();
      this.saved.emit({ ...value, ...(contextStoryIds.length ? { context_story_ids: contextStoryIds } : {}),
        ...(this.draft.milestone_id ? { milestone_id: this.draft.milestone_id } : {}),
        ...(model ? { codex_model: model } : {}) });
    } catch (e) {
      this.validationError.set(message(e));
      document.getElementById("item-title")?.focus();
    }
  }
  archive(): void {
    if (this.confirmation()) return;
    if (this.codexPanel()?.working() || this.saving()) return;
    this.validationError.set("");
    if (!this.canFinish()) return;
    if (this.initial !== JSON.stringify(this.draft)) {
      this.confirmation.set({ message: 'Discard your unsaved edits and change archive status?', action: 'archive' });
      return;
    }
    this.archived.emit();
  }
  requestDelete(): void {
    if (this.confirmation() || this.confirmationBusy() || !this.item()?.archived_at) return;
    this.validationError.set("");
    if (!this.canFinish()) return;
    this.confirmation.set({
      action: 'delete',
      message: `Permanently delete “${this.item()!.title}”? This removes the story and its related notes, attachments, activity and Codex records. Unsaved story edits will be discarded. This cannot be undone.`,
    });
  }
  private canFinish(): boolean {
    if (this.removed()) return false;
    if (this.busy() || this.noteBusy() || this.fieldImagesPending() || (this.item() && !this.noteImageDraftReady())) return false;
    if (this.editingNote() !== null) {
      this.validationError.set("Save or cancel your note edit before saving, archiving or deleting this story.");
      return false;
    }
    if (this.draftQuote() || this.noteBody.trim() || this.noteImageReading() || this.noteImagePreviews().length) {
      this.validationError.set(
        "Add your note or clear it before saving, archiving or deleting this story.",
      );
      return false;
    }
    return true;
  }
  async removeActivity(event: Activity): Promise<void> {
    const item = this.item();
    if (!item || this.removed() || event.kind !== 'note_deleted' || event.actor !== 'user' ||
        this.activityRemoving() || this.busy() || this.noteBusy() || !this.repo.deleteActivity) return;
    this.activityRemoving.set(event.id);
    this.activityRequest++;
    this.activityError.set("");
    let removed = false;
    try {
      await this.repo.deleteActivity(item.id, event.id);
      if (this.destroyed) return;
      this.activity.update(events => events.filter(entry => entry.id !== event.id));
      removed = true;
    } catch (error) {
      if (!this.destroyed) this.activityError.set(message(error));
    } finally {
      this.activityRemoving.set(null);
      if (removed) void this.loadActivity();
    }
  }
  async loadActivity(): Promise<void> {
    const item = this.item();
    if (!item || this.removed() || this.destroyed || this.activityRemoving() || !this.repo.activity) return;
    const request = ++this.activityRequest;
    try {
      const activity = await this.repo.activity(item.id);
      if (this.destroyed || request !== this.activityRequest) return;
      this.activity.set(activity);
      this.activityError.set("");
    } catch (error) {
      if (!this.destroyed && request === this.activityRequest) this.activityError.set(message(error));
    }
  }
  async loadNotes(background = false): Promise<void> {
    const item = this.item();
    if (!item || this.removed() || this.destroyed) return;
    if (background && this.noteBusy()) { this.pendingNotesRefresh = true; return; }
    this.pendingNotesRefresh = false;
    const request = ++this.noteRequest;
    const mutation = this.noteMutation;
    this.notesFetchActive = true;
    this.bufferedNoteEvents = [];
    if (!background) { this.notesLoading.set(true); this.notesError.set(""); }
    try {
      let notes = await this.repo.notes(item.id);
      if (this.destroyed || request !== this.noteRequest) return;
      if (mutation !== this.noteMutation) { this.pendingNotesRefresh = true; return; }
      for (const event of this.bufferedNoteEvents) notes = applyNoteEvent(notes, event, item.id);
      if (!this.workspaceStage() && this.notesLoading() && this.autoScroll() === 'bottom') this.notesLoadedWhileFollowingBottom = true;
      this.acceptNotes(notes);
    } catch (e) {
      if (!this.destroyed && request === this.noteRequest && mutation === this.noteMutation) this.notesError.set(message(e));
    } finally {
      if (!this.destroyed && request === this.noteRequest) {
        this.notesFetchActive = false;
        this.bufferedNoteEvents = [];
        this.notesLoading.set(false);
        if (this.pendingNotesRefresh && !this.noteBusy()) void this.loadNotes(true);
      }
    }
  }
  async addNote(): Promise<void> {
    const item = this.item();
    const imageDraftKey = this.noteImageStorageKey();
    const body = this.composeNote();
    if (
      !item || this.removed() ||
      this.noteBusy() || this.codexPanel()?.working() ||
      this.notesLoading() ||
      this.busy() ||
      !this.noteImageDraftReady() ||
      this.noteImageReading() ||
      body.length > 10000 ||
      (!body.trim() && !this.noteImagePreviews().length)
    )
      return;
    const clearQuote = this.noteDrafts.clearOnSuccess(item, this.draftQuote(), 'note-quote');
    this.noteBusy.set(true);
    this.noteMutation++;
    const startedAt = this.noteEventSerial;
    this.notesError.set("");
    try {
      const images = this.noteImagePreviews().map(image => image.upload);
      const note = images.length && this.repo.addNoteWithImages
        ? await this.repo.addNoteWithImages(item.id, body, images)
        : await this.repo.addNote(item.id, body);
      this.acknowledgeNote(note, startedAt);
      if (imageDraftKey) void this.imageDrafts.save(imageDraftKey, undefined).catch(() => {});
      // A late response must not clear another story's composer.
      this.noteDrafts.set(item, '');
      clearQuote();
      if (this.item()?.id === item.id) {
        this.noteImagePreviews.set([]);
        this.noteImages()?.clear();
      }
    } catch (e) {
      this.notesError.set(message(e));
    } finally {
      this.noteBusy.set(false);
      if (this.pendingNotesRefresh) void this.loadNotes(true);
    }
  }
  editNote(note: Note): void {
    if (note.author !== "user" || this.noteBusy() || this.busy() || this.editingNote()) return;
    this.removingNote.set(null);
    this.editNoteBody = note.body;
    this.editingNote.set(note.id);
    this.editedNoteRemoved.set(false);
  }
  cancelNoteEdit(): void {
    for (const field of this.imageFields()) if (field.draftKey().startsWith('note-edit:')) field.discardDraft();
    if (this.editedNoteRemoved()) this.notes.update(notes => notes.filter(note => note.id !== this.editingNote()));
    this.editingNote.set(null);
    this.editedNoteRemoved.set(false);
  }
  async saveNote(note: Note): Promise<void> {
    if (this.removed() || this.editedNoteRemoved() || note.author !== "user" || this.editingNote() !== note.id || this.noteBusy() || this.busy() || this.fieldImagesPending() || !this.editNoteBody.trim()) return;
    this.noteBusy.set(true);
    const item = this.item()!;
    const imageDraftKey = this.imageDrafts.key(item.project_id, item.id, `note-edit:${note.id}`);
    this.noteMutation++;
    const startedAt = this.noteEventSerial;
    this.notesError.set("");
    try {
      const saved = await this.repo.editNote(note.id, this.editNoteBody);
      void this.imageDrafts.save(imageDraftKey, undefined).catch(() => {});
      this.acknowledgeNote(saved, startedAt);
      if (!this.editedNoteRemoved()) this.editingNote.set(null);
    } catch (e) {
      this.notesError.set(message(e));
    } finally { this.noteBusy.set(false); void this.loadActivity(); if (this.pendingNotesRefresh) void this.loadNotes(true); }
  }
  async removeNote(note: Note): Promise<void> {
    if (this.removed() || note.author !== "user" || this.noteBusy() || this.busy() || this.editingNote() || this.removingNote() !== note.id) return;
    this.noteBusy.set(true);
    this.noteMutation++;
    this.notesError.set("");
    try {
      await this.repo.deleteNote(note.id);
      this.notes.update(all => all.filter(entry => entry.id !== note.id));
      this.removingNote.set(null);
    } catch (e) {
      this.notesError.set(message(e));
    } finally { this.noteBusy.set(false); void this.loadActivity(); if (this.pendingNotesRefresh) void this.loadNotes(true); }
  }
}
