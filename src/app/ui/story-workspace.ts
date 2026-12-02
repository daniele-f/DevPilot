import { Component, input, output } from '@angular/core';
import type { CodexRun } from '../core/codex-runs';
import type { Item } from '../core/models';

export type StoryWorkStage = 'brainstorm' | 'build' | 'review';

export const STORY_WORK_STAGES = [
  { id: 'brainstorm', label: 'Brainstorm' },
  { id: 'build', label: 'Build' },
  { id: 'review', label: 'Review' },
] as const;

const STORY_WORK_SHORTCUTS = STORY_WORK_STAGES.filter(stage => stage.id !== 'review');

export interface StoryWorkEntry {
  stage: StoryWorkStage;
  status: string;
  label?: string;
  attention?: boolean;
  showStageShortcuts?: boolean;
}

export function storyRunStage(item: Item, run: CodexRun | null | undefined): 'brainstorm' | 'build' {
  if (run?.mode === 'implementation' || run?.brainstorm_finished) return 'build';
  return run?.mode === 'brainstorm' || run?.brainstorm_thread_id || item.status === 'ideas' || item.status === 'brainstorm' ? 'brainstorm' : 'build';
}

export function storyWorkEntry(item: Item, run: CodexRun | null | undefined, rewritePending: boolean): StoryWorkEntry {
  const stage = storyRunStage(item, run);
  if (item.archived_at) return { stage, status: 'Archived story' };
  if (item.status === 'done') return { stage: 'review', status: 'Review complete' };
  if (run?.pending.length) {
    const approval = run.pending.some(request => request.kind === 'approval');
    return { stage, status: approval ? 'Codex needs your approval.' : 'Codex needs an answer.', label: approval ? 'Review request' : 'Answer Codex', attention: true };
  }
  if (run?.status === 'needs_input' && !run.brainstorm_finished) {
    if (run.attention?.kind === 'proposal')
      return { stage, status: 'Codex has a proposal for you.', label: 'Review proposal', attention: true };
    if (run.attention?.kind === 'action_required')
      return { stage, status: 'Codex needs you to take an action.', label: 'See what to do', attention: true };
    return { stage, status: 'Codex is waiting for your reply.', label: 'Answer Codex', attention: true };
  }
  if (rewritePending) return { stage: 'review', status: 'Codex proposed changes to the story text.', label: 'Review text changes', attention: true };
  if (run?.status === 'starting' || run?.status === 'running' || run?.status === 'waiting')
    return { stage, status: 'Codex is working. Nothing needed from you right now.' };
  if (item.status === 'testing' || (run?.status === 'review' && run.id)) {
    const ready = run?.worktree?.status === 'prepared' || !run?.worktree;
    return { stage: 'review', status: ready ? 'Changes are ready for you to review.' : 'Prepare the changes so you can test them.', label: ready ? 'Review changes' : 'Prepare for testing', attention: true };
  }
  if (run?.status === 'failed' || (run?.status === 'interrupted' && !run.brainstorm_finished))
    return { stage, status: 'Codex stopped before finishing.', label: 'See what happened', attention: true };
  if (run?.brainstorm_finished && item.status !== 'ideas')
    return { stage: 'build', status: 'The brainstorm is finished. Start the build when you’re ready.', label: 'Open Build', attention: item.next_actor === 'user' };
  if (item.next_actor === 'user')
    return { stage, status: item.next_action?.trim() || 'This story is assigned to you.', label: stage === 'brainstorm' ? 'Open Brainstorm' : 'Open Build', attention: true };
  return { stage, status: 'Nothing needed from you right now.', showStageShortcuts: item.status === 'ideas' && !run };
}

@Component({
  selector: 'dp-story-work-entry',
  template: `
    @if (entry(); as work) {
      <div class="story-work-entry" [class.story-work-attention]="work.attention">
        <p>{{work.status}}</p>
        @if (canOpen() && work.showStageShortcuts) {
          <div class="story-work-shortcuts">
            @for (shortcut of shortcuts; track shortcut.id; let first = $first) {
              <button type="button" class="secondary" [attr.cdkFocusInitial]="first && focusOnOpen() ? '' : null"
                (click)="openWorkspace.emit(shortcut.id)">{{shortcut.label}}</button>
            }
          </div>
        } @else if (canOpen()) {
          <button type="button" [attr.cdkFocusInitial]="focusOnOpen() ? '' : null" [class.primary]="!!(work.attention && work.label)"
            [class.secondary]="!work.attention || !work.label" (click)="openWorkspace.emit(work.stage)">
            {{work.label || 'Open Codex workspace'}}
          </button>
        }
      </div>
    }
  `,
  styles: `
    .story-work-entry { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--panel); }
    .story-work-attention { border-inline-start-color: var(--accent); }
    .story-work-shortcuts { display: flex; flex-wrap: wrap; gap: 8px; }
    p { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  `,
})
export class StoryWorkEntryCard {
  protected readonly shortcuts = STORY_WORK_SHORTCUTS;
  readonly entry = input.required<StoryWorkEntry>();
  readonly canOpen = input(true);
  readonly focusOnOpen = input(false);
  readonly openWorkspace = output<StoryWorkStage>();
}
