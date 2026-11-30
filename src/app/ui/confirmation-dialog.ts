import { Component, input, output } from '@angular/core';
import { ModalDialog } from './modal-dialog';
import { ConfirmationOptions } from './confirmation-options';

@Component({
  selector: 'dp-confirmation-dialog',
  imports: [ModalDialog, ConfirmationOptions],
  styles: `
    footer { flex-wrap: wrap; }
  `,
  template: `
      <dialog dpModalDialog class="project-modal" [attr.closedby]="busy() ? 'none' : 'closerequest'"
        aria-labelledby="discard-dialog-title" aria-describedby="discard-dialog-message"
        (cancel)="$event.stopPropagation(); busy() && $event.preventDefault()"
        (close)="cancelled.emit(returnFocus)">
        <h2 id="discard-dialog-title">{{ title() }}</h2>
        <p id="discard-dialog-message">{{ message() }}</p>
        <footer [dpConfirmationOptions]="true">
          <button type="button" class="secondary" autofocus [disabled]="busy()" (click)="cancelled.emit(returnFocus)">{{ cancelLabel() }}</button>
          <button type="button" class="danger" [disabled]="busy()" [title]="busy() ? 'Unavailable while the request is being processed' : null" (click)="discarded.emit()">{{ confirmLabel() }}</button>
        </footer>
      </dialog>
  `,
})
export class ConfirmationDialog {
  readonly returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  readonly message = input.required<string>();
  readonly title = input('Discard changes?');
  readonly cancelLabel = input('Keep editing');
  readonly confirmLabel = input('Discard changes');
  readonly busy = input(false);
  readonly cancelled = output<HTMLElement | null>();
  readonly discarded = output<void>();

}
