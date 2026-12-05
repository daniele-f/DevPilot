import { LoadingDots } from './loading-dots';
import { BrandLoadingStatus, LoadingPhase } from './brand-loading-status';
import { CardText, MarkdownLabel } from './card-references';
import { ErrorNotice } from './error-notice';
import { Component, DestroyRef, ElementRef, Injector, OnChanges, SimpleChanges, TemplateRef, afterNextRender, afterRenderEffect, computed, inject, input, linkedSignal, output, signal, viewChild, viewChildren } from '@angular/core';
import { CODEX_RUNS, CardRewrite, CardToolPermissions, CardWorkspaceAction, CardWorktree, CodexAttentionAction, CodexRequest, CodexRun } from '../core/codex-runs';
import { Item } from '../core/models';
import { LocalApiError } from '../core/local';
import { message } from '../core/store';
import { NgTemplateOutlet } from '@angular/common';
import { CardTimestamp } from './card-timestamp';
import { NoteContent } from './note-content';
import { BrainstormThread } from '../core/codex-runs';
import { NoteDrafts } from '../core/note-drafts';
import { CardImageUploads } from '../core/card-image-uploads';
import { ImageDrafts } from '../core/image-drafts';
import { CodexMessageField } from './codex-message-field';
import { storyRunStage, type StoryWorkStage } from './story-workspace';
import { StoryDisclosure } from './story-disclosure';
import { SwitchControl } from './switch-control';
import { GitStashDialog } from './git-stash-dialog';
import type { StashWorktree } from '../core/git-stashes';
import type { Note } from '../core/models';

@Component({
  selector: 'dp-codex-run-panel',
  imports: [LoadingDots, BrandLoadingStatus, CardText, MarkdownLabel, ErrorNotice, CardTimestamp, NgTemplateOutlet, NoteContent, CodexMessageField, StoryDisclosure, SwitchControl, GitStashDialog],
  template: `
    @if (client && !useWorkspace()) {
      <section class="codex-run-panel" aria-labelledby="codex-work-heading">
        <header><h3 #workHeading id="codex-work-heading" tabindex="-1">Codex work</h3><span role="status">{{statusLabel()}}</span></header>
        <ng-container [ngTemplateOutlet]="rewriteBlock" />
        <ng-container [ngTemplateOutlet]="permissionsBlock" />
        <ng-container [ngTemplateOutlet]="conversationBlock" />
        <ng-container [ngTemplateOutlet]="statusBlock" />
        <ng-container [ngTemplateOutlet]="worktreeBlock" />
        <ng-container [ngTemplateOutlet]="recoveryBlock" />
        <ng-container [ngTemplateOutlet]="attentionBlock" />
        <ng-container [ngTemplateOutlet]="oldActions" />
      </section>
    }

    @if (client && workspaceStage(); as stage) {
      <div class="codex-run-panel codex-stage">
        <header class="codex-stage-heading">
          <h2 #workHeading tabindex="-1">{{stage === 'brainstorm' ? 'Agree on what to build' : stage === 'build' ? 'Build' : item().status === 'done' ? 'Review complete' : 'Review the changes'}}</h2>
          <span class="muted" role="status">{{stageStatus()}}</span>
        </header>
        <ng-container [ngTemplateOutlet]="statusBlock" />
        @switch (stage) {
          @case ('brainstorm') {
            <div class="codex-stage-grid codex-stage-grid-conversation">
              <section class="codex-stage-section" aria-label="Conversation">
                <ng-container [ngTemplateOutlet]="conversationBlock" />
                @if (loaded() && !thread() && !run()?.brainstorm_thread_id) {
                  <h3>Conversation</h3>
                  <p class="muted">No brainstorm has started for this story.</p>
                }
                @if (brainstormSummary(); as summary) {
                  <h3>Brainstorm summary</h3>
                  <dp-note-content [body]="summary" />
                }
                @if (showStageComposer('brainstorm')) {
                  <ng-container [ngTemplateOutlet]="stageComposer" [ngTemplateOutletContext]="{mode: 'brainstorm'}" />
                }
              </section>
              <div class="codex-stage-stack">
                @if (liveStage() === 'brainstorm') {
                  <ng-container [ngTemplateOutlet]="attentionBlock" />
                  <ng-container [ngTemplateOutlet]="recoveryBlock" />
                  <ng-container [ngTemplateOutlet]="stopAction" />
                }
                @if (threads().length > 1 || (!thread() && threads().length)) {
                  <details class="codex-stage-section" dpStoryDisclosure="past-discussions">
                    <summary>Past discussions</summary>
                    <ul class="codex-discussion-list" role="list">
                      @for (discussion of threads(); track discussion.id) {
                        <li>
                          <button type="button" class="text-button" (click)="openThread(discussion.id, true)"
                            [attr.aria-current]="discussion.id === thread()?.id ? 'true' : null">
                            <span><dp-card-timestamp [timestamp]="discussion.created_at" />{{discussion.closed_at ? ' · Closed' : ' · Open'}}</span>
                          </button>
                        </li>
                      }
                    </ul>
                  </details>
                }
              </div>
            </div>
          }
          @case ('build') {
            <div class="codex-stage-grid codex-stage-grid-conversation codex-stage-grid-build">
              <div class="codex-stage-stack">
                @if (liveStage() === 'build') {
                  <ng-container [ngTemplateOutlet]="attentionBlock" />
                  <ng-container [ngTemplateOutlet]="recoveryBlock" />
                  <ng-container [ngTemplateOutlet]="stopAction" />
                }
              </div>
              <div class="codex-stage-stack">
                @if (showStageComposer('build')) {
                  <section class="codex-stage-section">
                    <h3>{{run()?.id && !run()?.brainstorm_finished ? 'Continue the build' : 'Start a build'}}</h3>
                    <ng-container [ngTemplateOutlet]="stageComposer" [ngTemplateOutletContext]="{mode: 'implementation'}" />
                  </section>
                }
                <section class="codex-stage-section">
                  <h3>Progress</h3>
                  @if (liveStage() === 'build' && !showFollowup() && (run()?.status === 'interrupted' || run()?.status === 'review') && !run()?.brainstorm_finished && run()?.summary) {
                    <dp-note-content [body]="run()!.summary" />
                  } @else if (progressNotes().length) {
                    @for (note of progressNotes(); track note.id) {
                      <article class="codex-stage-progress">
                        <dp-card-timestamp class="muted" [timestamp]="note.created_at" />
                        <dp-note-content [body]="note.body" />
                      </article>
                    }
                  } @else {
                    <p class="muted">Build updates will appear here.</p>
                  }
                </section>
              </div>
              @if (run()?.worktree || permissions()) {
                <details class="codex-stage-section" dpStoryDisclosure="run-details">
                  <summary>Run details</summary>
                  @if (run()?.worktree; as workspace) {
                    <dl class="codex-run-details">
                      <dt>Branch</dt><dd>{{workspace.branch}}</dd>
                      <dt>Folder</dt><dd>{{workspace.path}}</dd>
                    </dl>
                  }
                  <ng-container [ngTemplateOutlet]="permissionsBlock" />
                </details>
              }
            </div>
          }
          @case ('review') {
            @if (rewriteProposal() || rewriteNotice()) {
              <ng-container [ngTemplateOutlet]="rewriteBlock" />
            }
            <div class="codex-stage-grid">
              <div class="codex-stage-stack">
                <section class="codex-stage-section">
                  <h3>What changed and how to test</h3>
                  @if (reviewHandoff(); as handoff) {
                    <dp-note-content [body]="handoff" />
                  } @else {
                    <p class="muted">The review handoff will appear here when changes are ready.</p>
                  }
                </section>
                @if (item().status === 'testing' && !active()) {
                  <section class="codex-stage-section">
                    <h3>Request changes</h3>
                    <ng-container [ngTemplateOutlet]="stageComposer" [ngTemplateOutletContext]="{mode: 'implementation', feedback: true}" />
                  </section>
                }
              </div>
              <div class="codex-stage-stack">
                @if (run()?.worktree) {
                  <ng-container [ngTemplateOutlet]="worktreeBlock" />
                } @else if (item().acceptance_criteria?.length) {
                  <section class="codex-stage-section">
                    <ng-container [ngTemplateOutlet]="reviewChecklist()" />
                  </section>
                }
              </div>
            </div>
          }
        }
      </div>
    }

    <ng-template #stopAction>
      @if (active()) {
        <div><button type="button" class="secondary" (click)="stop()" [disabled]="working()">Stop Codex work</button></div>
      }
    </ng-template>
    <ng-template #stageComposer let-mode="mode" let-feedback="feedback">
      <div class="codex-stage-stack">
        <label for="codex-stage-message">{{feedback ? 'What needs to change?' : mode === 'brainstorm' ? 'Message for Codex' : 'Build instructions'}} @if (!feedback) { <span class="muted">optional</span> }</label>
        <dp-codex-message-field [itemId]="item().id" [projectId]="item().project_id" [context]="drafts.context(item(), followupPurpose())"
          fieldId="codex-stage-message" [label]="feedback ? 'What needs to change?' : 'Message for Codex'" [rows]="3"
          [forwardEscape]="forwardMessageEscape()"
          [(text)]="followup" [disabled]="working()" [chooseModel]="!item().archived_at && item().status !== 'done'"
          (confirm)="(!feedback || followup.trim()) && startStage(mode)" />
        <div class="codex-actions">
          <button type="button" class="primary" (click)="startStage(mode)" [disabled]="!canStart() || (feedback && !followup.trim())">
            {{feedback ? 'Send changes to Codex' : mode === 'brainstorm' ? (thread() && !thread()?.closed_at ? 'Continue brainstorming' : 'Start brainstorming') : (run()?.id && !run()?.brainstorm_finished ? 'Continue build' : 'Start build')}}
          </button>
          @if (!feedback && hasNoteDraft()) {
            <button type="button" class="secondary" (click)="sendNoteDraft.emit(mode)" [disabled]="!canStart()">Use note draft with Codex</button>
          }
        </div>
        @if (blocked()) { <p class="muted">Go back to the story and finish any edits before starting Codex.</p> }
      </div>
    </ng-template>
    <ng-template #rewriteBlock>
        @if (rewriteProposal(); as proposal) {
          <section #rewriteReview class="codex-request" aria-label="Proposed card text changes" tabindex="-1">
            <h4>Proposed card text changes</h4>
            <p>Saved text stays unchanged until you approve.</p>
            @for (field of rewriteFields; track field.key) {
              @if (proposal.before[field.key] !== proposal.after[field.key]) {
                <h5>{{field.label}}</h5>
                <div class="rewrite-comparison">
                  <div><strong>Before</strong><pre>{{proposal.before[field.key] || '(empty)'}}</pre></div>
                  <div><strong>After</strong><pre>{{proposal.after[field.key] || '(empty)'}}</pre></div>
                </div>
              }
            }
            @if (proposal.stale) { <p role="status">Card text changed. Reject this outdated proposal and ask Codex for a fresh one.</p> }
            <div class="codex-actions">
              <button type="button" class="primary" (click)="decideRewrite('approve')"
                [disabled]="working() || blocked() || proposal.stale || !!item().archived_at || item().status === 'done'">Approve</button>
              <button type="button" class="secondary" (click)="decideRewrite('reject')" [disabled]="working()" title="Unavailable while Codex is working">Reject</button>
            </div>
          </section>
        }
        @if (rewriteNotice()) { <p role="status">{{rewriteNotice()}}</p> }
        @if (client?.cardRewrite && !rewriteAvailable()) {
          <p class="muted" role="status">Restart DevPilot to enable card text proposal review. You can still respond to this story below.</p>
        }
    </ng-template>
    <ng-template #permissionsBlock>
        @if (client?.cardPermissions && loaded() && !permissions()) {
          <p class="muted" role="status">Restart DevPilot to enable tool-permission settings. You can still respond to this story below.</p>
        }
        @if (client?.cardPermissions && permissions()) {
          <div class="tool-permissions">
            <label dpSwitch [checked]="permissions()?.effective_auto_approve ?? false"
              [disabled]="!permissions() || working() || permissions()?.project_auto_approve || !!item().archived_at"
              (checkedChange)="setToolPermissions($event)" descriptionId="card-tool-permissions-help">Auto-approve tool permissions</label>
            <p id="card-tool-permissions-help" class="muted">
              @if (permissions()?.project_auto_approve) {
                Enabled for all cards in this project. To change this card, turn off project auto-approval in
                <a [href]="toolPermissionsSettingsUrl()" (click)="openToolPermissionsSettings($event)">Tool permissions settings</a>.
              } @else {
                Automatically approves command and file-change permissions for this card. Questions and merges still need your input.
              }
            </p>
          </div>
        }
    </ng-template>
    <ng-template #conversationBlock>
        @if (thread(); as discussion) {
          <section #brainstormChat class="brainstorm-chat" aria-label="Brainstorm thread" tabindex="-1">
            <header><h3>{{workspaceStage() ? 'Conversation' : 'Brainstorm thread'}}</h3><span>{{discussion.closed_at ? 'Closed · Read only' : 'Open'}}</span>
              @if (!workspaceStage()) { <button type="button" class="text-button" (click)="closeThread()">Hide thread</button> }
            </header>
            <div #brainstormMessages class="brainstorm-messages" tabindex="0" aria-label="Chat log">
              @for (entry of discussion.messages || []; track entry.sequence) {
                <article class="note">
                  <div class="note-meta"><strong>{{entry.author === 'codex' ? 'Codex' : 'Me'}}</strong><dp-card-timestamp [timestamp]="entry.created_at" /></div>
                  <dp-note-content [body]="entry.body" />
                </article>
              }
            </div>
            @if (!discussion.closed_at && discussion.id === run()?.brainstorm_thread_id && !run()?.brainstorm_finished && item().status === 'brainstorm' && !item().archived_at) {
              <div class="codex-actions">
                <button type="button" class="secondary" (click)="stopBrainstorm()" [disabled]="working()" title="Unavailable while Codex is working">Stop brainstorming</button>
                <button type="button" class="secondary" (click)="start('', undefined, 'finish_brainstorm')" [disabled]="!canStart()" title="Configure Codex and finish any blocked edits first">Finish brainstorming</button>
              </div>
            }
          </section>
        }
        @if (thread()?.id !== run()?.brainstorm_thread_id && run()?.brainstorm_thread_id && !run()?.brainstorm_finished) {
          <div class="codex-actions">
            <button type="button" class="text-button" (click)="openThread(run()!.brainstorm_thread_id!, true)">Open brainstorm thread ›</button>
            @if (item().status === 'brainstorm' && !item().archived_at) {
              <button type="button" class="secondary" (click)="stopBrainstorm()" [disabled]="working()" title="Unavailable while Codex is working">Stop brainstorming</button>
            }
          </div>
        }
    </ng-template>
    <ng-template #statusBlock>
        <dp-brand-loading-status label="Connecting Codex to this story" [context]="item().id" [phase]="codexLoadingPhase()" />
        @if (active()) {
          <p class="codex-current-activity">
            @if (run()?.status === 'starting') {
              Connecting Codex to this story<dp-loading-dots />
            } @else if (run()?.status === 'running') {
              Codex is working on this story<dp-loading-dots />@if (!useWorkspace()) {&ngsp;Follow its progress in the notes above.}
            } @else {
              <dp-card-text [compact]="true" [text]="waitingLabel()" />
            }
          </p>
        }
        @if (loaded() && !configured()) { <p class="muted">Set up local Codex using the project’s <strong>Connect AI</strong> button before starting work.</p> }
        @if (error()) { <dp-error-notice context="Codex action failed." [error]="error()" /> }
        @if (stashBlocker(); as worktree) {
          <button type="button" class="secondary" [disabled]="working()" (click)="stashDialogOpen.set(true)">Stash blocking changes</button>
          @if (stashDialogOpen()) {
            <dp-git-stash-dialog [projectId]="item().project_id" [blocking]="worktree"
              (closed)="stashDialogOpen.set(false)" (saved)="blockingStashSaved()" />
          }
        }
        @if (stashSaved()) {
          <p role="status">Stash saved in this repository.
            @if (needsPreparationAgain()) { Prepare for testing again, then retest before approving the merge. }
            @else { When the worktree is clean, retry the merge using the story’s merge action. }
          </p>
        }
        @if (drafts.storageFailed()) {
          <p class="error" role="status">Your Codex drafts are kept for this session, but browser storage is unavailable. Copy them before refreshing or leaving this page.</p>
        }
    </ng-template>
    <ng-template #worktreeBlock>
        @if (run()?.worktree; as workspace) {
          <section class="codex-request" aria-label="Card worktree and preview">
            <h3>{{workspaceStage() ? 'Testing preview' : 'Card workspace'}}</h3>
            <dp-brand-loading-status [label]="workspaceLoadingLabel()" [context]="item().id" [phase]="workspaceLoadingPhase()" />
            @if (item().forked_from_number && item().status !== 'done') {
              <fieldset [disabled]="working() || active()">
                <legend>Merge destination</legend>
                <label><input type="radio" name="fork-destination" value="project" [checked]="!workspace.target_item_id" (change)="selectDestination('project', $event)" /> Project integration</label>
                <label><input type="radio" name="fork-destination" value="source" [checked]="!!workspace.target_item_id" [disabled]="!item().forked_from_id" (change)="selectDestination('source', $event)" /> Original story #{{item().forked_from_number}}</label>
                <p class="muted">Changing the destination requires preparing and testing again.</p>
              </fieldset>
            }
            @let canStartPreview = !workspaceStage() || workspace.merge_mode === 'manual' || workspace.status === 'prepared';
            @if (item().status !== 'done' && !item().archived_at && (canStartPreview || previewCanStop())) {
              <div class="codex-actions">
                @if (previewCanStop()) {
                  @if (run()?.preview?.status === 'running') {
                    <a [class.primary]="workspaceStage() === 'review'" [class.text-button]="workspaceStage() !== 'review'" [href]="run()?.preview?.url" target="_blank" rel="noopener noreferrer">Open preview</a>
                  } @else if (run()?.preview?.status === 'stopping') {
                    <span role="status">Stopping preview<dp-loading-dots /></span>
                  }
                  <button type="button" class="secondary" (click)="workspaceAction('stop-preview')" [disabled]="working()">Stop preview</button>
                } @else {
                  <button type="button" [class.primary]="workspaceStage() === 'review'" [class.secondary]="workspaceStage() !== 'review'"
                    (click)="workspaceAction('start-preview')" [disabled]="working()">Start preview</button>
                }
              </div>
            }
            @if (item().status !== 'done' && !item().archived_at) {
            @if (!workspaceStage() && run()?.preview?.url) { <p class="muted">{{run()?.preview?.url}}</p> }
            @if (run()?.preview?.error) { <dp-error-notice context="This story’s preview failed." [error]="(run()?.preview?.error) || 'No error explanation was provided.'" /> }
            }
            @if (item().archived_at) {
              <p>Restore this story to continue testing.</p>
            } @else if (item().status === 'done') {
              <p role="status">Story accepted. See Done Stories for its release status.</p>
            } @else if (workspace.merge_mode === 'manual') {
              <p>Branch retained for manual merging into {{workspace.target_branch}}.</p>
              <button type="button" class="secondary" (click)="workspaceAction('managed')" [disabled]="working() || active()" title="Unavailable while Codex is working or the preview is active">Use DevPilot-managed merge</button>
            } @else {
              <p>Prepare the result, test it in this card’s preview, then accept the tested version.</p>
              <div class="codex-actions">
                @if (!workspaceStage() || (workspace.status !== 'prepared' && !needsPreparationAgain())) {
                  <button type="button" [class.primary]="!!workspaceStage() && !workspace.conflicted" [class.secondary]="!workspaceStage() || workspace.conflicted"
                    (click)="workspaceAction('prepare')" [disabled]="!canPrepare()" title="Unavailable while Codex is working or edits are blocked">Prepare for testing</button>
                }
                @if (workspace.conflicted) {
                  <button type="button" class="secondary" (click)="start('', 'implementation', 'resolve_conflicts')" [disabled]="!canStart()" title="Configure Codex and finish any blocked edits first">Resolve conflicts with Codex</button>
                }
                @if (!workspaceStage()) {
                  <button type="button" class="secondary" (click)="workspaceAction('manual')" [disabled]="working() || active()" title="Unavailable while Codex is working or the preview is active">Leave branch for manual merge</button>
                }
              </div>
              @if (workspace.conflicted) {
                <p>Codex will back up unfinished work, resolve compatible changes and run checks before preparing again. You will need to retest the result.</p>
              }
              @if (workspace.status === 'prepared') {
                @if (needsPreparationAgain()) {
                  <p>Prepare and test the updated version before marking this story Done.</p>
                } @else {
                  <p>Preparation starts this card’s preview automatically. Once it is ready, open it and test this version before approving. Source or target changes require preparation and testing again.</p>
                }
                @if (workspaceStage()) {
                  <label dpSwitch [checked]="testedVersion()" [disabled]="needsPreparationAgain()" (checkedChange)="confirmTestedVersion($event)">I tested the prepared version</label>
                }
                <button type="button" [class.primary]="canMarkDone()" [class.secondary]="!canMarkDone()"
                  (click)="workspaceAction('merge')" [disabled]="!canMarkDone()">I tested this version, mark Done</button>
              }
              @if (workspaceStage()) {
                <details dpStoryDisclosure="testing-and-merge-options" [expandForNextAction]="needsPreparationAgain()"><summary>Testing and merge options</summary>
                  @if (workspace.status === 'prepared' || needsPreparationAgain()) {
                    @let highlightPreparation = needsPreparationAgain() && canPrepare() && !workspace.conflicted;
                    <button type="button" [class.primary]="highlightPreparation" [class.secondary]="!highlightPreparation"
                      (click)="workspaceAction('prepare')" [disabled]="!canPrepare()">Prepare again</button>
                  }
                  <button type="button" class="secondary" (click)="workspaceAction('manual')" [disabled]="working() || active()">Leave branch for manual merge</button>
                </details>
              }
            }
            @if (workspaceStage() === 'review') {
              <ng-container [ngTemplateOutlet]="reviewChecklist()" />
            }
          </section>
        }
    </ng-template>
    <ng-template #recoveryBlock>
        @if (run()?.status === 'failed') {
          <dp-error-notice context="Codex work failed." [error]="(run()?.summary) || 'No error explanation was provided.'" />
          @if (run()?.recovery_available) {
            <p class="muted">Start a new Codex conversation using this story and its saved notes.</p>
            <button type="button" class="primary" (click)="start(undefined, undefined, 'recover_session')"
              [disabled]="!canStart()">@if (working()) { <span>Recovering<dp-loading-dots /></span> } @else { Recover Codex session }</button>
          }
        }
        @if (run()?.recovery_status === 'starting') {
          <p role="status">Recovering the Codex session<dp-loading-dots /></p>
        } @else if (run()?.recovery_status === 'recovered') {
          <p role="status">Session recovered. A new Codex conversation started successfully.</p>
        } @else if (run()?.recovery_status === 'failed') {
          <p role="status">Recovery did not complete. Check the error above before trying again.</p>
        }
    </ng-template>
    <ng-template #attentionBlock>
        @if (showFollowup()) {
          <section class="codex-request codex-followup">
            <h4>{{attentionHeading()}}</h4>
            <dp-note-content class="codex-summary" [body]="run()?.summary || ''" />
            @if (run()?.attention?.kind === 'question' && run()?.attention?.answer_type === 'multiple_choice' && run()?.attention?.options?.length) {
              <div class="codex-answer-options" role="group" aria-label="Suggested answers">
                @for (option of run()?.attention?.options || []; track option.label) {
                  <button type="button" class="secondary" (click)="followup = option.value"
                    [attr.aria-pressed]="followup === option.value" [disabled]="working()"><dp-card-text [text]="option.label" [links]="false" /></button>
                }
              </div>
              <p class="muted">Choose a suggestion or write your own answer. You can edit it before sending.</p>
            }
            @if (run()?.attention?.kind === 'proposal') {
              <div class="codex-actions">
                @if (workspaceStage() === 'brainstorm' && item().status === 'brainstorm' && run()?.brainstorm_thread_id && run()?.attention?.proposal_action !== 'start_brainstorm') {
                  <button type="button" class="primary codex-approve-proposal" (click)="approveAndBuild()" [disabled]="!canStart()">Approve &amp; start build</button>
                  <button type="button" class="secondary" (click)="continueAttention('proposal')" [disabled]="!canStart()">Approve for later</button>
                } @else {
                  <button type="button" class="primary codex-approve-proposal" (click)="continueAttention('proposal')"
                    [disabled]="!canStart()">{{run()?.attention?.proposal_action === 'start_brainstorm' ? 'Start brainstorming' : 'Approve proposal'}}</button>
                }
              </div>
            } @else if (run()?.attention?.kind === 'action_required' && run()?.attention?.external_action?.trim()) {
              <dp-note-content [body]="run()?.attention?.external_action || ''" />
              <button type="button" class="primary" (click)="continueAttention('action_required')"
                [disabled]="!canStart()">I've done this. Retry</button>
            }
            <div class="codex-reply-heading">
              <label for="codex-followup">Reply to Codex</label>
              @if (yesNoAnswers().length) {
                <div class="codex-yes-no" role="group" aria-label="Suggested yes or no answer">
                  @for (option of yesNoAnswers(); track option.label) {
                    <button type="button" (click)="followup = option.value"
                      [attr.aria-pressed]="followup === option.value" [disabled]="working()">{{option.label}}</button>
                  }
                </div>
              }
            </div>
            <dp-codex-message-field [itemId]="item().id" [projectId]="item().project_id" [context]="drafts.context(item(), followupPurpose())"
              fieldId="codex-followup" label="Reply to Codex" [rows]="3" [(text)]="followup"
              [forwardEscape]="forwardMessageEscape()"
              [disabled]="working()" [chooseModel]="!item().archived_at && item().status !== 'done'"
              [placeholder]="replyPlaceholder()" [suggestedReply]="replySuggestion()" (confirm)="followup.trim() && start()" />
            @if (item().status === 'done' && followup.length > 0) {
              <p class="error done-story-warning" role="status">This story is Done. Move it to <a href="#item-status" (click)="$event.preventDefault(); statusRequested.emit()">another Status</a> to continue.</p>
            }
            <button type="button" [class.primary]="!!followup.trim()" [class.secondary]="!followup.trim()" (click)="start()"
              [disabled]="!followup.trim() || !canStart()">Send reply</button>
            @if (brainstorming()) {
              <button type="button" class="secondary" (click)="startStage('implementation')"
                [disabled]="!canStart()">Start working on this</button>
            }
            @if (blocked()) { <p class="muted">Save your story edits and finish any note edit before replying.</p> }
          </section>
        }
        @for (request of canShowReplies() ? run()?.pending || [] : []; track request.id) {
          <section class="codex-request">
            @if (request.kind === 'approval') {
              <h4>Approval needed</h4>
              <dp-note-content [body]="request.params.reason || 'Review this action before allowing Codex to continue.'" />
              @if (request.params.command; as command) { <pre>{{command}}</pre> }
              @if (request.params.cwd; as folder) { <p class="muted">Folder: {{folder}}</p> }
              @if (request.params.grantRoot; as root) { <p>Requested write access: {{root}}</p> }
              @if (request.params.networkApprovalContext; as network) { <p>Network access: {{network.protocol}}://{{network.host}}</p> }
              @for (change of request.item?.changes || []; track change.path) {
                <details><summary>{{change.path}}</summary><pre>{{change.diff}}</pre></details>
              }
              <div class="codex-actions">
                <button type="button" class="primary" (click)="respond(request, 'accept')" [disabled]="working()" title="Unavailable while Codex is working">Approve once</button>
                @if (request.canRemember) {
                  <button type="button" class="secondary" (click)="respond(request, 'acceptRemembered')" [disabled]="working()" title="Unavailable while Codex is working">Always approve this command</button>
                }
                <button type="button" class="secondary" (click)="respond(request, 'decline')" [disabled]="working()" title="Unavailable while Codex is working">Decline</button>
              </div>
              @if (request.canRemember) {
                <p class="muted">Always approve remembers the exact command for this folder and project across runs and restarts.</p>
              }
            } @else {
              <h4>Codex needs your input</h4>
              @for (question of request.params.questions || []; track question.id) {
                <label [for]="'codex-answer-' + answerKey(request, question.id)"><dp-card-text [compact]="true" [text]="question.question" /></label>
                <dp-codex-message-field [itemId]="item().id" [projectId]="item().project_id" [context]="drafts.context(item(), answerPurpose(request, question.id))"
                  [fieldId]="'codex-answer-' + answerKey(request, question.id)" [label]="question.question | markdownLabel"
                  [forwardEscape]="forwardMessageEscape()"
                  [text]="answer(request, question.id)" (textChange)="setAnswer(request, question.id, $event)"
                  [disabled]="working()" (confirm)="!working() && canAnswer(request) && respond(request)" />
                @for (option of question.options || []; track option.label) {
                  <button type="button" class="text-button" [title]="working() ? 'Unavailable while Codex is working' : (option.description | markdownLabel)" (click)="setAnswer(request, question.id, option.label)" [disabled]="working()"><dp-card-text [text]="option.label" [links]="false" /></button>
                }
              }
              <button type="button" class="primary" (click)="respond(request)" [disabled]="working() || !canAnswer(request)" title="Finish the required answer before sending">Send reply</button>
            }
          </section>
        }
    </ng-template>
    <ng-template #oldActions>
        @if (active()) {
          <button type="button" class="secondary" (click)="stop()" [disabled]="working()" title="Unavailable while Codex is finishing the current request">Stop Codex work</button>
        } @else if (!composer() && (run()?.status !== 'needs_input' || run()?.brainstorm_finished)) {
          @if (run() && run()?.status !== 'needs_input') {
            <label for="codex-general-followup">Follow-up for Codex <span class="muted">optional</span></label>
            <dp-codex-message-field [itemId]="item().id" [projectId]="item().project_id" [context]="drafts.context(item(), followupPurpose())"
              fieldId="codex-general-followup" label="Follow-up for Codex" [(text)]="followup"
              [disabled]="working()" [chooseModel]="!item().archived_at && item().status !== 'done'"
              placeholder="Answer its question or describe the next change" (confirm)="start()" />
          }
          @if (item().status === 'done' && followup.length > 0) {
            <p class="error done-story-warning" role="status">This story is Done. Move it to <a href="#item-status" (click)="$event.preventDefault(); statusRequested.emit()">another Status</a> to continue.</p>
          }
          @if (blocked()) { <p class="muted">Save your story edits and post any unfinished note before starting Codex.</p> }
          <div class="story-work-actions">
          @if (brainstorming()) {
          <button type="button" class="secondary" (click)="start(undefined, 'implementation')" [disabled]="!loaded() || working() || blocked() || !configured() || !!item().archived_at" title="Load and configure Codex, then finish blocked edits before starting">Start working on this</button>
          }
          <button type="button" class="primary" (click)="start()" [disabled]="!loaded() || working() || blocked() || !configured() || !!item().archived_at || item().status === 'done'" title="Load and configure Codex, then finish blocked edits before starting">@if (working()) { <span>Starting<dp-loading-dots /></span> } @else { {{ brainstorming() ? 'Brainstorm' : run() ? 'Continue work on this story' : 'Work on this story' }} }</button>
          </div>
        }
        @if (!composer() && item().status === 'testing') {
            <button type="button" class="secondary" (click)="start(undefined, 'brainstorm')" [disabled]="!canStart()" title="Configure Codex and finish any blocked edits first">Brainstorm</button>
        }
    </ng-template>
  `,
  styles: `
    .rewrite-comparison { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 16px; }
    .rewrite-comparison > div { min-width: 0; }
    .rewrite-comparison pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; max-height: 24rem; overflow: auto; }
    .done-story-warning a { color: inherit; text-decoration: underline; }
  `,
})
export class CodexRunPanel implements OnChanges {
  readonly rewriteProposal = signal<CardRewrite | null>(null);
  readonly rewriteNotice = signal('');
  readonly rewriteAvailable = signal(true);
  readonly rewriteFields = [{ key: 'title', label: 'Title' }, { key: 'description', label: 'Description' }, { key: 'type', label: 'Type' }] as const;
  private readonly rewriteReview = viewChild<ElementRef<HTMLElement>>('rewriteReview');
  focusRewriteProposal(): void {
    const review = this.rewriteReview()?.nativeElement;
    if (!review) return;
    review.scrollIntoView({ block: 'start' });
    review.focus({ preventScroll: true });
  }
  async decideRewrite(decision: 'approve' | 'reject'): Promise<void> {
    const proposal = this.rewriteProposal();
    if (!proposal || !this.client?.cardRewrite) return;
    await this.act(item => this.client!.cardRewrite!(item.id, { id: proposal.id, decision }), result => {
      this.rewriteProposal.set(result);
      this.rewriteNotice.set(decision === 'approve' ? 'Card text changes approved and applied.' : 'Proposal rejected. Saved text was preserved.');
    });
  }
  readonly threads = signal<BrainstormThread[]>([]);
  readonly thread = signal<BrainstormThread | null>(null);
  private readonly chat = viewChild<ElementRef<HTMLElement>>('brainstormChat');
  private readonly chatLog = viewChild<ElementRef<HTMLElement>>('brainstormMessages');
  // Polling replaces the thread object even when no messages have arrived.
  private readonly latestChatMessage = computed(() => {
    const thread = this.thread();
    const latest = thread?.messages?.at(-1);
    return thread && latest ? `${thread.id}:${latest.sequence}` : null;
  });
  private readonly workHeading = viewChild<ElementRef<HTMLElement>>('workHeading');
  private readonly injector = inject(Injector);
  private selectedThread: string | null = null;
  private threadRequest = 0;
  readonly canShowReplies = computed(() => !this.client?.thread || !this.run()?.brainstorm_thread_id ||
    this.thread()?.id === this.run()?.brainstorm_thread_id && !this.thread()?.closed_at);
  readonly showFollowup = computed(() => this.canShowReplies() && this.run()?.status === 'needs_input' &&
    !this.run()?.brainstorm_finished && !this.run()?.pending?.length);
  private readonly replyField = viewChild(CodexMessageField);
  private readonly messageFields = viewChildren(CodexMessageField);
  readonly modelSaving = computed(() => this.replyField()?.modelPicker()?.saving() === true);

  focusWorkspaceMessage(): boolean {
    return !!this.workspaceStage() && this.messageFields().some(field => field.focusEditor());
  }

  workspaceMessageLoading(): boolean {
    if (this.error()) return false;
    if (!this.loaded()) return true;
    const threadId = this.run()?.brainstorm_thread_id;
    return this.workspaceStage() === 'brainstorm' && this.liveStage() === 'brainstorm' &&
      !!threadId && !!this.client?.thread && this.selectedThread === threadId && this.thread()?.id !== threadId;
  }

  threadForNote(noteId: string): string | undefined { return this.threads().find(thread => thread.note_id === noteId)?.id; }
  closeThread(): void { this.selectedThread = null; this.threadRequest++; this.thread.set(null); }
  async openThread(id: string, reveal = false): Promise<void> {
    if (!this.client?.thread) return;
    if (id !== this.selectedThread || reveal) this.error.set('');
    this.selectedThread = id;
    const request = ++this.threadRequest, generation = this.generation;
    try {
      const thread = await this.client.thread(this.item().id, id);
      if (request === this.threadRequest && generation === this.generation && !this.destroyed) {
        this.thread.set(thread);
        if (reveal) afterNextRender(() => {
          this.chat()?.nativeElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          this.chat()?.nativeElement.focus({ preventScroll: true });
        }, { injector: this.injector });
      }
    } catch (e) { if (request === this.threadRequest && generation === this.generation && !this.destroyed) this.error.set(message(e)); }
  }
  readonly item = input.required<Item>();
  readonly useWorkspace = input(false);
  readonly workspaceStage = input<StoryWorkStage | null>(null);
  protected readonly forwardMessageEscape = computed(() => this.workspaceStage() === 'brainstorm' || this.workspaceStage() === 'review');
  readonly reviewChecklist = input<TemplateRef<unknown> | null>(null);
  readonly workspaceVisit = input(0);
  readonly progressNotes = input<Note[]>([]);
  readonly hasNoteDraft = input(false);
  readonly sendNoteDraft = output<'brainstorm' | 'implementation'>();
  readonly stageStarted = output<{ visit: number; stage: StoryWorkStage }>();
  readonly toolPermissionsSettings = output<void>();
  readonly statusRequested = output<void>();
  readonly toolPermissionsSettingsUrl = computed(() => '?settings-project=' + encodeURIComponent(this.item().project_id) + '#settings-tool-permissions');
  readonly blocked = input(false);
  readonly composer = input(false);
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly run = signal<CodexRun | null>(null);
  readonly permissions = signal<CardToolPermissions | null>(null);
  readonly brainstorming = computed(() => ['ideas', 'brainstorm'].includes(this.item().status));
  readonly liveStage = computed(() => storyRunStage(this.item(), this.run()));
  readonly stageStatus = computed(() => {
    if (!this.loaded()) return 'Connecting to Codex';
    const stage = this.workspaceStage();
    if (stage === 'review') {
      if (this.item().status === 'done') return 'Accepted';
      if (this.rewriteProposal()) return 'Text changes need your approval';
      return this.item().status === 'testing' ? 'Ready for your review' : 'Review';
    }
    return stage === this.liveStage() ? this.statusLabel() : '';
  });
  readonly brainstormSummary = computed(() => {
    const run = this.run();
    return run?.brainstorm_finished && run.brainstorm_thread_id === this.thread()?.id ? run.summary : '';
  });
  readonly reviewHandoff = computed(() => {
    const run = this.run();
    return (run?.status === 'review' && run.summary.trim()) ||
      this.progressNotes().find(note => note.body.startsWith('Ready for your review'))?.body ||
      (this.item().status === 'testing' ? this.item().next_action?.trim() || this.progressNotes()[0]?.body : '') || '';
  });
  private readonly preparedVersion = computed(() => {
    const worktree = this.run()?.worktree;
    return worktree?.status === 'prepared' && worktree.review_head && worktree.review_base
      ? JSON.stringify([this.item().id, worktree.review_head, worktree.review_base])
      : '';
  });
  private readonly tested = linkedSignal<string, string>({ source: this.preparedVersion, computation: () => '' });
  readonly testedVersion = computed(() => !!this.preparedVersion() && this.tested() === this.preparedVersion());
  protected readonly needsPreparationAgain = linkedSignal<{
    itemId: string; status: CardWorktree['status'] | undefined; version: string;
  }, boolean>({
    source: () => ({ itemId: this.item().id, status: this.run()?.worktree?.status, version: this.preparedVersion() }),
    computation: (current, previous) => {
      if (!previous || current.itemId !== previous.source.itemId) return false;
      if (current.status === 'working') return !!previous.source.version || previous.value;
      return current.status === 'prepared' && current.version === previous.source.version && previous.value;
    },
  });
  protected readonly canPrepare = computed(() => !this.working() && !this.active() && !this.blocked());
  protected readonly canMarkDone = computed(() =>
    this.canPrepare() && !this.needsPreparationAgain() && (!this.workspaceStage() || this.testedVersion()));

  confirmTestedVersion(checked: boolean): void {
    this.tested.set(checked ? this.preparedVersion() : '');
  }

  showBrainstorm(threadId?: string): void {
    const id = threadId ?? this.run()?.brainstorm_thread_id ?? this.threads().at(-1)?.id;
    if (id && id !== this.selectedThread) void this.openThread(id, !!threadId);
  }

  showStageComposer(stage: 'brainstorm' | 'build'): boolean {
    if (!this.loaded() || this.item().archived_at || this.item().status === 'done' || this.active()) return false;
    if (stage === 'build' && this.item().status === 'testing') return false;
    if (stage === 'brainstorm' && this.liveStage() === 'build' && this.showFollowup()) return false;
    return stage !== this.liveStage() || this.run()?.status !== 'needs_input' || !!this.run()?.brainstorm_finished;
  }

  async startStage(mode: 'brainstorm' | 'implementation'): Promise<void> {
    const visit = this.workspaceVisit();
    if (await this.start(undefined, mode) && this.useWorkspace())
      this.stageStarted.emit({ visit, stage: mode === 'brainstorm' ? 'brainstorm' : 'build' });
  }

  async approveAndBuild(): Promise<void> {
    const visit = this.workspaceVisit();
    if (!await this.start(undefined, undefined, 'approve_proposal')) return;
    this.stageStarted.emit({ visit, stage: 'build' });
    await this.start('', 'implementation');
  }
  readonly yesNoAnswers = computed(() => {
    const run = this.run();
    if (run?.status !== 'needs_input' || run.attention?.kind !== 'question' || run.attention.answer_type !== 'yes_no') return [];
    return [{ label: 'Yes', value: 'Yes' }, { label: 'No', value: 'No' }];
  });
  readonly working = signal(false);
  private readonly launchPending = signal(false);
  private readonly workspaceRequestPending = signal(false);
  private readonly workspaceWait = signal<'prepare' | 'start-preview' | 'merge' | 'resolve_conflicts' | null>(null);
  readonly previewStartPending = signal(false);
  readonly previewStarting = computed(() => this.previewStartPending() || this.run()?.preview?.status === 'starting');
  readonly conflictRecoveryPending = computed(() => !!this.run()?.conflict_recovery_pending);
  readonly previewCanStop = computed(() => this.previewStarting() || this.run()?.preview?.status === 'running' || this.run()?.preview?.status === 'stopping');
  readonly workspaceLoadingLabel = computed(() => {
    const wait = this.workspaceWait();
    if (wait === 'prepare') return this.run()?.preview?.status === 'starting' ? 'Starting the testing preview' : 'Preparing for testing';
    if (wait === 'merge') return 'Accepting the tested story';
    if (wait === 'resolve_conflicts' || this.run()?.conflict_recovery_pending) return 'Recovering conflicts and preparing for testing';
    return 'Starting preview';
  });
  readonly workspaceLoadingPhase = computed<LoadingPhase>(() => {
    const run = this.run();
    const wait = this.workspaceWait();
    if (this.error()) return 'idle';
    if (run?.conflict_recovery_pending || this.workspaceRequestPending()) return 'pending';
    if (wait === 'merge') return ['accepted', 'merged'].includes(run?.worktree?.status ?? '') ? 'success' : 'idle';
    if (this.previewStarting()) return 'pending';
    return run?.preview?.status === 'running' && (wait !== 'resolve_conflicts' || (run.status === 'review' && run.worktree?.status === 'prepared'))
      ? 'success' : 'idle';
  });
  readonly codexLoadingPhase = computed<LoadingPhase>(() => {
    if ((this.workspaceWait() === 'resolve_conflicts' && this.workspaceRequestPending())
      || this.run()?.conflict_recovery_pending || this.error()) return 'idle';
    const status = this.run()?.status;
    if (this.launchPending() || status === 'starting') return 'pending';
    return this.run()?.id && status !== 'failed' && status !== 'interrupted' ? 'success' : 'idle';
  });
  readonly loaded = signal(false);
  readonly configured = signal(false);
  readonly error = signal('');
  protected readonly stashBlocker = signal<StashWorktree | undefined>(undefined);
  protected readonly stashDialogOpen = signal(false);
  protected readonly stashSaved = signal(false);

  protected blockingStashSaved(): void {
    this.stashDialogOpen.set(false);
    this.stashBlocker.set(undefined);
    this.error.set('');
    this.stashSaved.set(true);
    afterNextRender(() => this.workHeading()?.nativeElement.focus(), { injector: this.injector });
  }
  readonly active = computed(() => ['starting', 'running', 'waiting'].includes(this.run()?.status ?? ''));
  readonly canStart = computed(() => !!this.client && this.loaded() && this.configured() && !this.imagePending() && !this.blocked() && !this.active() && !this.working() && !this.modelSaving() && !this.item().archived_at && this.item().status !== 'done');
  readonly attentionHeading = computed(() => this.run()?.attention?.kind === 'proposal' ? 'Review the proposal'
    : this.run()?.attention?.kind === 'action_required' ? 'Your action is needed' : 'Your reply is needed');
  readonly replySuggestion = computed(() => {
    const attention = this.run()?.attention;
    return attention?.kind === 'question' ? attention.suggested_answer ?? '' : '';
  });
  readonly replyPlaceholder = computed(() => this.run()?.attention?.kind === 'proposal' ? 'Describe changes or add context to your approval'
    : this.run()?.attention?.kind === 'action_required' ? 'Tell Codex what happened or ask for help'
    : this.run()?.attention?.answer_type === 'yes_no' ? 'Choose Yes or No, or write your own answer'
    : this.run()?.attention?.answer_type === 'multiple_choice' ? 'Write your answer or choose a suggestion' : 'Write your answer');
  readonly executing = computed(() => ['starting', 'running'].includes(this.run()?.status ?? ''));
  readonly waitingLabel = computed(() => this.run()?.pending.some(request => request.kind === 'approval')
    ? 'Codex is waiting for your approval below.' : 'Codex is waiting for your reply below.');
  readonly statusLabel = computed(() => {
    const run = this.run();
    if (run && !run.id) return 'Not started';
    if (run?.status === 'interrupted' && run.brainstorm_finished) return 'Brainstorm stopped';
    return run ? { starting: 'Codex starting', running: 'Codex working', waiting: 'Waiting for you', review: 'Ready for Review', needs_input: 'Waiting for you', failed: 'Codex failed', interrupted: 'Codex stopped' }[run.status] : '';
  });
  readonly drafts = inject(NoteDrafts);
  readonly fieldUploads = inject(CardImageUploads);
  private readonly imageDrafts = inject(ImageDrafts);
  imagePending(): boolean { return this.fieldUploads.busy(this.item().project_id, this.item().id); }
  readonly followupPurpose = computed(() => this.run()?.status === 'needs_input' && !this.run()?.brainstorm_finished
    ? 'codex:reply' : 'codex:followup');
  get followup(): string { return this.drafts.get(this.item(), this.followupPurpose()); }
  set followup(body: string) { this.drafts.set(this.item(), body, this.followupPurpose()); }
  private timer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private mutation = 0;
  private destroyed = false;
  constructor() {
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; this.generation++; clearTimeout(this.timer); });
    afterRenderEffect(() => {
      const log = this.chatLog()?.nativeElement;
      if (log && this.latestChatMessage() !== null) log.scrollTop = log.scrollHeight;
    });
  }
  ngOnChanges(changes: SimpleChanges): void {
    if (!this.client || !changes['item'] || changes['item'].previousValue?.id === this.item().id) return;
    clearTimeout(this.timer);
    this.generation++;
    this.resetStashRecovery();
    this.rewriteProposal.set(null); this.rewriteNotice.set(''); this.rewriteAvailable.set(true);
    this.previewStartPending.set(false);
    this.launchPending.set(false);
    this.workspaceRequestPending.set(false);
    this.workspaceWait.set(null);
    this.tested.set('');
    this.closeThread(); this.threads.set([]);
    this.run.set(null); this.permissions.set(null); this.loaded.set(false); this.configured.set(false); this.working.set(false); this.error.set('');
    void this.load(this.generation);
  }
  private async load(generation: number): Promise<void> {
    if (!this.client || this.destroyed) return;
    if (this.working()) {
      this.timer = setTimeout(() => void this.load(generation), 2000);
      return;
    }
    const mutation = this.mutation;
    try {
      const item = this.item();
      const permissionsRequest = this.client.cardPermissions?.(item.id).catch(error => {
        // The API deliberately stays alive through backend edits. An older
        // process may lack this optional route, but can still serve run input.
        if (error instanceof LocalApiError && error.status === 404) return null;
        throw error;
      }) ?? Promise.resolve(null);
      const proposalRequest = this.client.cardRewrite?.(item.id)
        .then(proposal => ({ available: true, proposal }))
        .catch(error => {
          // Existing backend processes may predate this optional review route.
          if (error instanceof LocalApiError && error.status === 404) return { available: false, proposal: null };
          throw error;
        }) ?? Promise.resolve({ available: true, proposal: null });
      const [run, settings, threads, permissions, review] = await Promise.all([this.client.state(item.id), this.client.config(item.project_id), this.client.threads?.(item.id) ?? Promise.resolve([]), permissionsRequest, proposalRequest]);
      if (generation !== this.generation || mutation !== this.mutation || this.destroyed) return;
      if (!this.working()) this.run.set(run);
      this.permissions.set(permissions);
      this.rewriteProposal.set(review.proposal); this.rewriteAvailable.set(review.available);
      this.threads.set(threads);
      if (this.selectedThread) void this.openThread(this.selectedThread);
      else if (this.workspaceStage() === 'brainstorm') this.showBrainstorm();
      this.configured.set(!!settings.cwd);
      this.loaded.set(true);
    } catch (e) {
      if (generation === this.generation && mutation === this.mutation && !this.destroyed) this.error.set(message(e));
    } finally {
      if (generation === this.generation && !this.destroyed) this.timer = setTimeout(() => void this.load(generation), 2000);
    }
  }
  private async act<T>(action: (item: Item) => Promise<T>, apply: (result: T) => void, onError?: (error: unknown) => void): Promise<void> {
    if (!this.client || this.working()) return;
    const generation = this.generation;
    const item = this.item();
    const current = () => !this.destroyed && generation === this.generation;
    this.mutation++;
    this.working.set(true); this.error.set('');
    try { const result = await action(item); if (current()) apply(result); }
    catch (e) {
      if (current()) {
        this.error.set(message(e));
        onError?.(e);
      }
    }
    finally { if (current()) this.working.set(false); }
  }
  async start(message?: string | (() => Promise<string>), mode?: 'implementation' | 'brainstorm', action?: CodexAttentionAction): Promise<boolean> {
    if (!this.canStart()) return false;
    const body = typeof message === 'function' ? '' : message ?? this.followup;
    const draftItem = this.item();
    const purpose = this.followupPurpose();
    const imageDraftKey = this.imageDrafts.key(draftItem.project_id, draftItem.id, `codex:${this.drafts.context(draftItem, purpose)}`);
    // Explicit messages belong to another composer (for example, the notes field).
    const clearDraft = message === undefined
      ? this.drafts.clearOnSuccess(this.item(), body, this.followupPurpose()) : () => {};
    const generation = this.generation;
    const recoveringConflicts = action === 'resolve_conflicts';
    this.workspaceWait.set(recoveringConflicts ? 'resolve_conflicts' : null);
    this.launchPending.set(!recoveringConflicts);
    if (recoveringConflicts) this.workspaceRequestPending.set(true);
    let started = false;
    await this.act(async item => {
      const preparedBody = typeof message === 'function' ? await message() : body;
      if (this.destroyed || this.item().id !== item.id) throw new Error('The selected story changed. Retry from the original story.');
      const run = await this.client!.start(item.id, preparedBody, mode, action);
      clearDraft();
      if (message === undefined && !this.drafts.get(draftItem, purpose)) void this.imageDrafts.save(imageDraftKey, undefined).catch(() => {});
      return run;
    }, run => {
      this.run.set(run); started = true;
      if (run.brainstorm_thread_id) void this.openThread(run.brainstorm_thread_id);
    });
    if (generation === this.generation && !this.destroyed) {
      this.launchPending.set(false);
      this.workspaceRequestPending.set(false);
    }
    return started;
  }
  stopBrainstorm(): void {
    if (!this.client || this.working() || this.item().archived_at || this.item().status !== 'brainstorm') return;
    void this.act(item => this.client!.start(item.id, '', undefined, 'stop_brainstorm'), run => {
      this.run.set(run);
      this.closeThread();
      afterNextRender(() => this.workHeading()?.nativeElement.focus(), { injector: this.injector });
    });
  }
  async continueAttention(kind: 'proposal' | 'action_required'): Promise<void> {
    if (this.run()?.status !== 'needs_input' || this.run()?.attention?.kind !== kind) return;
    if (kind === 'action_required' && !this.run()?.attention?.external_action?.trim()) return;
    const visit = this.workspaceVisit();
    const startsBrainstorm = this.run()?.attention?.proposal_action === 'start_brainstorm';
    const started = await this.start(undefined, undefined, kind === 'proposal' ? 'approve_proposal' : 'retry');
    if (started && startsBrainstorm && this.useWorkspace()) this.stageStarted.emit({ visit, stage: 'brainstorm' });
  }
  stop(): void { void this.act(item => this.client!.stop(item.id), run => this.run.set(run)); }
  openToolPermissionsSettings(event: MouseEvent): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    this.toolPermissionsSettings.emit();
  }
  setToolPermissions(enabled: boolean): void {
    const permissions = this.permissions();
    if (!this.client?.cardPermissions || !permissions || permissions.project_auto_approve || this.working() || this.item().archived_at) return;
    void this.act(item => this.client!.cardPermissions!(item.id, enabled), permissions => this.permissions.set(permissions));
  }
  async workspaceAction(action: CardWorkspaceAction): Promise<void> {
    if (!this.client?.workspaceAction || this.working() || (action === 'start-preview' && this.previewStarting())) return;
    if (action === 'merge' || action === 'prepare' || action === 'destination') this.resetStashRecovery();
    if (action === 'prepare' || action === 'destination') this.tested.set('');
    const generation = this.generation;
    const wait = action === 'prepare' || action === 'start-preview' || action === 'merge' ? action : null;
    this.workspaceWait.set(wait);
    this.workspaceRequestPending.set(wait !== null);
    if (action === 'start-preview' || action === 'prepare') this.previewStartPending.set(true);
    const workspace = this.run()?.worktree;
    const approval = action === 'merge' && workspace?.review_head && workspace.review_base
      ? { approved: true, head: workspace.review_head, base: workspace.review_base } : undefined;
    try {
      await this.act(item => this.client!.workspaceAction!(item.id, action, approval), run => {
        this.run.set(run);
        if (action === 'prepare' && run.worktree?.status === 'prepared') this.needsPreparationAgain.set(false);
      }, error => {
        if (action === 'merge' && this.client?.stashes && error instanceof LocalApiError && error.status === 409)
          this.stashBlocker.set(error.stashWorktree);
        if (action === 'merge' && error instanceof LocalApiError && error.status === 409 &&
          /tested source or target changed|prepared version changed|previously accepted work changed/i.test(error.message)) {
          this.tested.set('');
          this.needsPreparationAgain.set(true);
        }
      });
    } finally {
      if (generation === this.generation && !this.destroyed) {
        this.workspaceRequestPending.set(false);
        if (action === 'start-preview' || action === 'prepare') this.previewStartPending.set(false);
      }
    }
  }
  async selectDestination(destination: 'source' | 'project', event: Event): Promise<void> {
    const group = (event.target as HTMLInputElement).closest('fieldset');
    group?.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach(control => {
      control.checked = (control.value === 'source') === !!this.run()?.worktree?.target_item_id;
    });
    if (this.working() || this.active() || !this.client?.workspaceAction) return;
    this.resetStashRecovery();
    await this.act(item => this.client!.workspaceAction!(item.id, 'destination', { destination }), run => this.run.set(run));
  }
  private resetStashRecovery(): void {
    this.stashDialogOpen.set(false);
    this.stashBlocker.set(undefined);
    this.stashSaved.set(false);
  }
  answerKey(request: CodexRequest, id: string): string { return JSON.stringify([this.run()?.id, request.id, id]); }
  answerPurpose(request: CodexRequest, id: string): string { return `codex:answer:${this.answerKey(request, id)}`; }
  answer(request: CodexRequest, id: string): string { return this.drafts.get(this.item(), this.answerPurpose(request, id)); }
  setAnswer(request: CodexRequest, id: string, body: string): void { this.drafts.set(this.item(), body, this.answerPurpose(request, id)); }
  canAnswer(request: CodexRequest): boolean { return !this.imagePending() && (request.params.questions ?? []).every(q => !!this.answer(request, q.id).trim()); }
  async respond(request: CodexRequest, decision?: 'accept' | 'acceptRemembered' | 'decline'): Promise<void> {
    if (!decision && this.imagePending()) return;
    const answers = Object.fromEntries((request.params.questions ?? []).map(q => [q.id, this.answer(request, q.id)]));
    const draftItem = this.item();
    const purposes = (request.params.questions ?? []).map(q => this.answerPurpose(request, q.id));
    const imageDraftKeys = purposes.map(purpose => this.imageDrafts.key(draftItem.project_id, draftItem.id, `codex:${this.drafts.context(draftItem, purpose)}`));
    const clearDrafts = decision ? [] : (request.params.questions ?? []).map(q =>
      this.drafts.clearOnSuccess(this.item(), answers[q.id], this.answerPurpose(request, q.id)));
    await this.act(async item => {
      const run = await this.client!.reply(item.id, { request_id: request.id, ...(decision ? { decision } : { answers }) });
      for (const clear of clearDrafts) clear();
      if (!decision) purposes.forEach((purpose, index) => {
        if (!this.drafts.get(draftItem, purpose)) void this.imageDrafts.save(imageDraftKeys[index], undefined).catch(() => {});
      });
      return run;
    }, run => this.run.set(run));
  }
}
