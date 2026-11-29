import { Component, input, model } from '@angular/core';
import { CodexWorkspaceMode } from '../core/codex-runs';

@Component({
  selector: 'dp-codex-workspace-picker',
  template: `
    <label>
      Implementation workspace
      <select #workspace [value]="mode()" [disabled]="disabled()" (change)="choose(workspace.value)">
        <option value="worktree">Isolated worktree</option>
        <option value="direct">Project folder (direct)</option>
      </select>
    </label>
    @if (mode() === 'direct') {
      <p class="muted">Codex will edit files in your current checkout.</p>
    }
  `,
  styles: `
    :host { display: grid; gap: .35rem; }
    label { display: grid; gap: .35rem; }
    p { margin: 0; }
  `,
})
export class CodexWorkspacePicker {
  readonly mode = model<CodexWorkspaceMode>('worktree');
  readonly disabled = input(false);

  choose(value: string): void {
    this.mode.set(value === 'direct' ? 'direct' : 'worktree');
  }
}
