import { BrandLoadingStatus, LoadingPhase } from './brand-loading-status';
import { CardText, MarkdownLabel } from './card-references';
import { ErrorNotice } from './error-notice';
import { Component, DestroyRef, ElementRef, Injector, OnChanges, SimpleChanges, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { CODEX_RUNS, CardRewrite, CardToolPermissions, CardWorkspaceAction, CodexAttentionAction, CodexRequest, CodexRun, CodexWorkspaceMode } from '../core/codex-runs';
import { Item } from '../core/models';
import { LocalApiError } from '../core/local';
import { message } from '../core/store';
import { DatePipe } from '@angular/common';
import { SettingsPreferences } from '../core/settings-preferences';
import { NoteContent } from './note-content';
import { BrainstormThread } from '../core/codex-runs';
import { NoteDrafts } from '../core/note-drafts';
import { CardImageUploads } from '../core/card-image-uploads';
import { ImageDrafts } from '../core/image-drafts';
import { CodexMessageField } from './codex-message-field';
import { CodexWorkspacePicker } from './codex-workspace-picker';

@Component({
  selector: 'dp-codex-run-panel',
  imports: [BrandLoadingStatus, CardText, MarkdownLabel, ErrorNotice, DatePipe, NoteContent, CodexMessageField, CodexWorkspacePicker],
  template: `
    @if (client) {
      <section class="codex-run-panel" aria-labelledby="codex-work-heading">
        <header><h3 #workHeading id="codex-work-heading" tabindex="-1">Codex work</h3><span role="status">{{statusLabel()}}@if (run()?.id && run()?.status === 'starting') { <span class="loading-dots" aria-hidden="true">…</span> }</span></header>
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
        @if (client.cardRewrite && !rewriteAvailable()) {
          <p class="muted" role="status">Restart DevPilot to enable card text proposal review. You can still respond to this story below.</p>
        }
        @if (client.cardPermissions && loaded() && !permissions()) {
          <p class="muted" role="status">Restart DevPilot to enable tool-permission settings. You can still respond to this story below.</p>
        }
        @if (client.cardPermissions && permissions()) {
          <div class="tool-permissions">
            <label><input type="checkbox" [checked]="permissions()?.effective_auto_approve ?? false"
              [disabled]="!permissions() || working() || permissions()?.project_auto_approve || !!item().archived_at"
              (change)="setToolPermissions($event)" aria-describedby="card-tool-permissions-help" /> Auto-approve tool permissions</label>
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
        @if (thread(); as discussion) {
          <section #brainstormChat class="brainstorm-chat" aria-label="Brainstorm thread" tabindex="-1">
            <header><h3>Brainstorm thread</h3><span>{{discussion.closed_at ? 'Closed · Read only' : 'Open'}}</span>
              <button type="button" class="text-button" (click)="closeThread()">Hide thread</button>
            </header>
            <div class="brainstorm-messages" tabindex="0" aria-label="Chat log">
              @for (entry of discussion.messages || []; track entry.sequence) {
                <article class="note">
                  <div class="note-meta"><strong>{{entry.author === 'codex' ? 'Codex' : 'Me'}}</strong><time [attr.datetime]="entry.created_at">{{entry.created_at | date:timestampFormats(entry.created_at).dateTime}}</time></div>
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
        <dp-brand-loading-status label="Connecting Codex to this story" [context]="item().id" [phase]="codexLoadingPhase()" />
        @if (active()) {
          <p class="codex-current-activity">
            @if (run()?.status === 'starting') {
              Connecting Codex to this story<span class="loading-dots" aria-hidden="true">…</span>
            } @else {
              <dp-card-text [compact]="true" [text]="activityLabel()" />
            }
          </p>
        }
        @if (loaded() && !configured()) { <p class="muted">Set up local Codex using the project’s <strong>Connect AI</strong> button before starting work.</p> }
        @if (error()) { <dp-error-notice context="Codex action failed." [error]="error()" /> }
        @if (drafts.storageFailed()) {
          <p class="error" role="status">Your Codex drafts are kept for this session, but browser storage is unavailable. Copy them before refreshing or leaving this page.</p>
        }
        @if (run()?.worktree; as workspace) {
          <section class="codex-request" aria-label="Card worktree and preview">
            <h4>Card workspace</h4>
            <dp-brand-loading-status [label]="workspaceLoadingLabel()" [context]="item().id" [phase]="workspaceLoadingPhase()" />
            @if (item().forked_from_number && item().status !== 'done') {
              <fieldset [disabled]="working() || active()">
                <legend>Merge destination</legend>
                <label><input type="radio" name="fork-destination" value="project" [checked]="!workspace.target_item_id" (change)="selectDestination('project', $event)" /> Project branch: {{workspace.project_target_branch}}</label>
                <label><input type="radio" name="fork-destination" value="source" [checked]="!!workspace.target_item_id" [disabled]="!item().forked_from_id" (change)="selectDestination('source', $event)" /> Original story #{{item().forked_from_number}}</label>
                <p class="muted">Changing the destination requires preparing and testing again.</p>
              </fieldset>
            }
            @if (item().status !== 'done') {
            <div class="codex-actions">
              @if (previewStarting()) {
                <button type="button" class="secondary" (click)="workspaceAction('stop-preview')" [disabled]="working()" title="Unavailable while Codex is working">Stop preview</button>
              } @else if (run()?.preview?.status === 'running') {
                <a class="text-button" [href]="run()?.preview?.url" target="_blank" rel="noopener noreferrer">Open preview</a>
                <button type="button" class="secondary" (click)="workspaceAction('stop-preview')" [disabled]="working()" title="Unavailable while Codex is working">Stop preview</button>
              } @else if (run()?.preview?.status === 'stopping') {
                <span role="status">Stopping preview<span class="loading-dots" aria-hidden="true">…</span></span>
                <button type="button" class="secondary" (click)="workspaceAction('stop-preview')" [disabled]="working()" title="Unavailable while Codex is working">Stop preview</button>
              } @else {
                <button type="button" class="secondary" (click)="workspaceAction('start-preview')" [disabled]="working()" title="Unavailable while Codex is working">Start preview</button>
              }
            </div>
            @if (run()?.preview?.url) { <p class="muted">{{run()?.preview?.url}}</p> }
            @if (run()?.preview?.error) { <dp-error-notice context="This story’s preview failed." [error]="(run()?.preview?.error) || 'No error explanation was provided.'" /> }
            }
            @if (item().status === 'done') {
              <p role="status">Story accepted. See Done Stories for its release status.</p>
            } @else if (workspace.merge_mode === 'manual') {
              <p>Branch retained for manual merging into {{workspace.target_branch}}.</p>
              <button type="button" class="secondary" (click)="workspaceAction('managed')" [disabled]="working() || active()" title="Unavailable while Codex is working or the preview is active">Use DevPilot-managed merge</button>
            } @else {
              <p>Prepare the result, test it in this card’s preview, then accept the tested version.</p>
              <div class="codex-actions">
                <button type="button" class="secondary" (click)="workspaceAction('prepare')" [disabled]="working() || active() || blocked()" title="Unavailable while Codex is working, the preview is active, or edits are blocked">Prepare for testing</button>
                @if (workspace.conflicted) {
                  <button type="button" class="secondary" (click)="start('', 'implementation', 'resolve_conflicts')" [disabled]="!canStart()" title="Configure Codex and finish any blocked edits first">Resolve conflicts with Codex</button>
                }
                <button type="button" class="secondary" (click)="workspaceAction('manual')" [disabled]="working() || active()" title="Unavailable while Codex is working or the preview is active">Leave branch for manual merge</button>
              </div>
              @if (workspace.conflicted) {
                <p>Codex will back up unfinished work, resolve compatible changes and run checks before preparing again. You will need to retest the result.</p>
              }
              @if (workspace.status === 'prepared') {
                <p>Preparation starts this card’s preview automatically. Once it is ready, open it and test this version before approving. Source or target changes require preparation and testing again.</p>
                <button type="button" class="primary" (click)="workspaceAction('merge')" [disabled]="working() || active() || blocked()" title="Unavailable while Codex is working, the preview is active, or edits are blocked">I tested this version, mark Done</button>
              }
            }
          </section>
        } @else if (run()?.workspace_mode === 'direct') {
          <section class="codex-request" aria-label="Card workspace">
            <h4>Card workspace</h4>
            <p>Project folder (direct)</p>
          </section>
        }
        @if (run()?.status === 'failed') {
          <dp-error-notice context="Codex work failed." [error]="(run()?.summary) || 'No error explanation was provided.'" />
          @if (run()?.recovery_available) {
            <p class="muted">Start a new Codex conversation using this story and its saved notes.</p>
            <button type="button" class="primary" (click)="start(undefined, undefined, 'recover_session')"
              [disabled]="!canStart()">@if (working()) { <span>Recovering<span class="loading-dots" aria-hidden="true">…</span></span> } @else { Recover Codex session }</button>
          }
        }
        @if (run()?.recovery_status === 'starting') {
          <p role="status">Recovering the Codex session<span class="loading-dots" aria-hidden="true">…</span></p>
        } @else if (run()?.recovery_status === 'recovered') {
          <p role="status">Session recovered. A new Codex conversation started successfully.</p>
        } @else if (run()?.recovery_status === 'failed') {
          <p role="status">Recovery did not complete. Check the error above before trying again.</p>
        }
        @if (showFollowup()) {
          <section class="codex-request codex-followup">
            <h4>{{attentionHeading()}}</h4>
            <dp-note-content class="codex-summary" [body]="run()?.summary || ''" />
            @if (canChooseWorkspace()) {
              <dp-codex-workspace-picker [(mode)]="workspaceMode" [disabled]="!canStart()" />
            }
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
              <button type="button" class="primary codex-approve-proposal" (click)="continueAttention('proposal')"
                [disabled]="!canStart()">{{run()?.attention?.proposal_action === 'start_brainstorm' ? 'Start brainstorming' : 'Approve proposal'}}</button>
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
              [disabled]="working()" [chooseModel]="!item().archived_at && item().status !== 'done'"
              [placeholder]="replyPlaceholder()" (confirm)="followup.trim() && start()" />
            @if (item().status === 'done' && followup.length > 0) {
              <p class="error done-story-warning" role="status">This story is Done. Move it to <a href="#item-status" (click)="$event.preventDefault(); statusRequested.emit()">another Status</a> to continue.</p>
            }
            <button type="button" [class.primary]="!!followup.trim()" [class.secondary]="!followup.trim()" (click)="start()"
              [disabled]="!followup.trim() || !canStart()">Send reply</button>
            @if (brainstorming()) {
              <button type="button" class="secondary" (click)="start(undefined, 'implementation')"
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
          @if (canChooseWorkspace()) {
            <dp-codex-workspace-picker [(mode)]="workspaceMode" [disabled]="!canStart()" />
          }
          <div class="story-work-actions">
          @if (brainstorming()) {
          <button type="button" class="secondary" (click)="start(undefined, 'implementation')" [disabled]="!loaded() || working() || blocked() || !configured() || !!item().archived_at" title="Load and configure Codex, then finish blocked edits before starting">Start working on this</button>
          }
          <button type="button" class="primary" (click)="start()" [disabled]="!loaded() || working() || blocked() || !configured() || !!item().archived_at || item().status === 'done'" title="Load and configure Codex, then finish blocked edits before starting">@if (working()) { <span>Starting<span class="loading-dots" aria-hidden="true">…</span></span> } @else { {{ brainstorming() ? 'Brainstorm' : run() ? 'Continue work on this story' : 'Work on this story' }} }</button>
          </div>
        }
        @if (!composer() && item().status === 'testing') {
            <button type="button" class="secondary" (click)="start(undefined, 'brainstorm')" [disabled]="!canStart()" title="Configure Codex and finish any blocked edits first">Brainstorm</button>
        }
      </section>
    }
  `,
  styles: `
    .rewrite-comparison { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 16px; }
    .rewrite-comparison > div { min-width: 0; }
    .rewrite-comparison pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; max-height: 24rem; overflow: auto; }
    .done-story-warning a { color: inherit; text-decoration: underline; }
  `,
})
export class CodexRunPanel implements OnChanges {
  protected readonly timestampFormats = inject(SettingsPreferences).timestampFormats;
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
  private readonly workHeading = viewChild<ElementRef<HTMLElement>>('workHeading');
  private readonly injector = inject(Injector);
  private selectedThread: string | null = null;
  private threadRequest = 0;
  readonly canShowReplies = computed(() => !this.run()?.brainstorm_thread_id ||
    this.thread()?.id === this.run()?.brainstorm_thread_id && !this.thread()?.closed_at);
  readonly showFollowup = computed(() => this.canShowReplies() && this.run()?.status === 'needs_input' &&
    !this.run()?.brainstorm_finished && !this.run()?.pending?.length);
  private readonly replyField = viewChild(CodexMessageField);
  readonly modelSaving = computed(() => this.replyField()?.modelPicker()?.saving() === true);
  threadForNote(noteId: string): string | undefined { return this.threads().find(thread => thread.note_id === noteId)?.id; }
  closeThread(): void { this.selectedThread = null; this.threadRequest++; this.thread.set(null); }
  async openThread(id: string, reveal = false): Promise<void> {
    if (!this.client?.thread) return;
    this.selectedThread = id;
    const request = ++this.threadRequest, generation = this.generation;
    this.error.set('');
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
  readonly toolPermissionsSettings = output<void>();
  readonly statusRequested = output<void>();
  readonly toolPermissionsSettingsUrl = computed(() => '?settings-project=' + encodeURIComponent(this.item().project_id) + '#settings-tool-permissions');
  readonly blocked = input(false);
  readonly composer = input(false);
  readonly client = inject(CODEX_RUNS, { optional: true });
  readonly run = signal<CodexRun | null>(null);
  readonly permissions = signal<CardToolPermissions | null>(null);
  readonly brainstorming = computed(() => ['ideas', 'brainstorm'].includes(this.item().status));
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
  readonly workspaceMode = signal<CodexWorkspaceMode>('worktree');
  readonly canChooseWorkspace = computed(() => {
    const run = this.run();
    const available = run?.worktree ? run.worktree.status === 'merged' : !run?.workspace_mode;
    return available && this.loaded() && this.configured() && !this.active() && !this.item().archived_at && this.item().status !== 'done';
  });
  readonly error = signal('');
  readonly active = computed(() => ['starting', 'running', 'waiting'].includes(this.run()?.status ?? ''));
  readonly canStart = computed(() => !!this.client && this.loaded() && this.configured() && !this.imagePending() && !this.blocked() && !this.active() && !this.working() && !this.modelSaving() && !this.item().archived_at && this.item().status !== 'done');
  readonly attentionHeading = computed(() => this.run()?.attention?.kind === 'proposal' ? 'Review the proposal'
    : this.run()?.attention?.kind === 'action_required' ? 'Your action is needed' : 'Your reply is needed');
  readonly replyPlaceholder = computed(() => this.run()?.attention?.kind === 'proposal' ? 'Describe changes or add context to your approval'
    : this.run()?.attention?.kind === 'action_required' ? 'Tell Codex what happened or ask for help'
    : this.run()?.attention?.answer_type === 'yes_no' ? 'Choose Yes or No, or write your own answer'
    : this.run()?.attention?.answer_type === 'multiple_choice' ? 'Write your answer or choose a suggestion' : 'Write your answer');
  readonly executing = computed(() => ['starting', 'running'].includes(this.run()?.status ?? ''));
  readonly activityLabel = computed(() => {
    const run = this.run();
    if (run?.status === 'waiting') return run.pending.some(request => request.kind === 'approval')
      ? 'Codex is waiting for your approval below.' : 'Codex is waiting for your reply below.';
    return 'Codex is working on this story. Follow its progress in the notes above.';
  });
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
  constructor() { inject(DestroyRef).onDestroy(() => { this.destroyed = true; this.generation++; clearTimeout(this.timer); }); }
  ngOnChanges(changes: SimpleChanges): void {
    if (!this.client || !changes['item'] || changes['item'].previousValue?.id === this.item().id) return;
    clearTimeout(this.timer);
    this.generation++;
    this.rewriteProposal.set(null); this.rewriteNotice.set(''); this.rewriteAvailable.set(true);
    this.previewStartPending.set(false);
    this.launchPending.set(false);
    this.workspaceRequestPending.set(false);
    this.workspaceWait.set(null);
    this.workspaceMode.set('worktree');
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
      this.configured.set(!!settings.cwd);
      this.loaded.set(true);
    } catch (e) {
      if (generation === this.generation && mutation === this.mutation && !this.destroyed) this.error.set(message(e));
    } finally {
      if (generation === this.generation && !this.destroyed) this.timer = setTimeout(() => void this.load(generation), 2000);
    }
  }
  private async act<T>(action: (item: Item) => Promise<T>, apply: (result: T) => void): Promise<void> {
    if (!this.client || this.working()) return;
    const generation = this.generation;
    const item = this.item();
    const current = () => !this.destroyed && generation === this.generation;
    this.mutation++;
    this.working.set(true); this.error.set('');
    try { const result = await action(item); if (current()) apply(result); }
    catch (e) { if (current()) this.error.set(message(e)); }
    finally { if (current()) this.working.set(false); }
  }
  async start(message?: string | (() => Promise<string>), mode?: 'implementation' | 'brainstorm', action?: CodexAttentionAction): Promise<boolean> {
    if (!this.canStart()) return false;
    const body = typeof message === 'function' ? '' : message ?? this.followup;
    const direct = mode !== 'brainstorm' && this.canChooseWorkspace() && this.workspaceMode() === 'direct';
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
      const run = direct
        ? await this.client!.start(item.id, preparedBody, mode, action, 'direct')
        : await this.client!.start(item.id, preparedBody, mode, action);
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
  continueAttention(kind: 'proposal' | 'action_required'): void {
    if (this.run()?.status !== 'needs_input' || this.run()?.attention?.kind !== kind) return;
    if (kind === 'action_required' && !this.run()?.attention?.external_action?.trim()) return;
    void this.start(undefined, undefined, kind === 'proposal' ? 'approve_proposal' : 'retry');
  }
  stop(): void { void this.act(item => this.client!.stop(item.id), run => this.run.set(run)); }
  openToolPermissionsSettings(event: MouseEvent): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    this.toolPermissionsSettings.emit();
  }
  setToolPermissions(event: Event): void {
    const control = event.target as HTMLInputElement;
    const enabled = control.checked;
    control.checked = this.permissions()?.effective_auto_approve ?? false;
    if (!this.client?.cardPermissions || !this.permissions() || this.permissions()?.project_auto_approve) return;
    void this.act(item => this.client!.cardPermissions!(item.id, enabled), permissions => this.permissions.set(permissions));
  }
  async workspaceAction(action: CardWorkspaceAction): Promise<void> {
    if (!this.client?.workspaceAction || this.working() || (action === 'start-preview' && this.previewStarting())) return;
    const generation = this.generation;
    const wait = action === 'prepare' || action === 'start-preview' || action === 'merge' ? action : null;
    this.workspaceWait.set(wait);
    this.workspaceRequestPending.set(wait !== null);
    if (action === 'start-preview' || action === 'prepare') this.previewStartPending.set(true);
    const workspace = this.run()?.worktree;
    const approval = action === 'merge' && workspace?.review_head && workspace.review_base
      ? { approved: true, head: workspace.review_head, base: workspace.review_base } : undefined;
    try {
      await this.act(item => this.client!.workspaceAction!(item.id, action, approval), run => this.run.set(run));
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
    await this.act(item => this.client!.workspaceAction!(item.id, 'destination', { destination }), run => this.run.set(run));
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
