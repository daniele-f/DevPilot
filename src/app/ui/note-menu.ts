import { CdkMenu, CdkMenuItem, CdkMenuTrigger } from '@angular/cdk/menu';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { Component, input, output } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'dp-note-menu',
  imports: [CdkMenu, CdkMenuItem, CdkMenuTrigger, Icon],
  template: `
    <span class="muted note-copy-status" role="status">{{ copyStatus() }}</span>
    <button class="icon-button note-menu-trigger" type="button" aria-label="Note actions" title="Note actions"
      [cdkMenuTriggerFor]="menu" [cdkMenuPosition]="positions">
      <dp-icon name="more" />
    </button>
    <ng-template #menu>
      <div cdkMenu class="note-menu" aria-label="Note actions">
        <button type="button" cdkMenuItem (cdkMenuItemTriggered)="copy.emit()">Copy note text</button>
<button type="button" cdkMenuItem [cdkMenuItemDisabled]="replyDisabled()" [title]="replyDisabled() ? 'The original note is unavailable' : null" (cdkMenuItemTriggered)="reply.emit()">Reply with quote</button>
        @if (hasThread()) {
          <button type="button" cdkMenuItem (cdkMenuItemTriggered)="openThread.emit()">Open brainstorm thread</button>
        }
        @if (showEditActions()) {
<button type="button" cdkMenuItem [cdkMenuItemDisabled]="editDisabled()" [title]="editDisabled() ? 'Unavailable while this note is busy or removed' : null" (cdkMenuItemTriggered)="edit.emit()">Edit note</button>
<button type="button" cdkMenuItem [cdkMenuItemDisabled]="editDisabled()" [title]="editDisabled() ? 'Unavailable while this note is busy or removed' : null" (cdkMenuItemTriggered)="remove.emit()">Remove note</button>
        }
      </div>
    </ng-template>
  `,
  styles: `
    :host { display: inline-flex; align-items: center; align-self: center; gap: 6px; }
    .note-copy-status {
      min-inline-size: min(7em, 30vw);
      max-inline-size: min(15rem, 30vw);
      overflow-wrap: anywhere;
      text-align: end;
      font-size: 12px;
    }
    .note-menu-trigger.icon-button { width: 28px; height: 28px; color: #fff; }
    .note-menu-trigger[aria-expanded="true"] { background: var(--hover); }
    :host-context([data-theme="light"]) .note-menu-trigger { background: var(--muted); }
    :host-context([data-theme="light"]) .note-menu-trigger:is(:hover, [aria-expanded="true"]) { background: var(--text); }
    .note-menu {
      display: grid;
      padding: 5px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--panel);
      color: var(--text);
      box-shadow: var(--shadow-compact);
    }
    .note-menu button {
      min-height: 36px;
      padding: 6px 10px;
      border-radius: 5px;
      font-size: 13px;
      text-align: start;
    }
    .note-menu button:not([aria-disabled="true"]):is(:hover, :focus-visible) { background: var(--hover); }
    .note-menu button:focus-visible { outline-offset: -2px; }
    .note-menu button[aria-disabled="true"] { color: var(--dim); cursor: default; }
  `,
})
export class NoteMenu {
  readonly copyStatus = input('');
  readonly showEditActions = input(false);
  readonly editDisabled = input(false);
  readonly replyDisabled = input(false);
  readonly hasThread = input(false);
  readonly copy = output<void>();
  readonly reply = output<void>();
  readonly edit = output<void>();
  readonly remove = output<void>();
  readonly openThread = output<void>();

  protected readonly positions: ConnectedPosition[] = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
  ];
}
