import { Component, input, output } from '@angular/core';
import { A11yModule } from '@angular/cdk/a11y';
import { ConfirmationOptions } from './confirmation-options';

@Component({
  selector: 'dp-confirmation-dialog',
  imports: [A11yModule, ConfirmationOptions],
  styles: `
    :host { position: fixed; inset: 0; z-index: 70; }
    footer { flex-wrap: wrap; }
  `,
  template: `
    <div class="modal-backdrop" (keydown.escape)="cancel($event)">
      <section class="project-modal" role="alertdialog" aria-modal="true"
        aria-labelledby="discard-dialog-title" aria-describedby="discard-dialog-message"
        cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <h2 id="discard-dialog-title">{{ title() }}</h2>
        <p id="discard-dialog-message">{{ message() }}</p>
        <footer [dpConfirmationOptions]="true">
          <button type="button" class="secondary" cdkFocusInitial (click)="cancelled.emit(returnFocus)">{{ cancelLabel() }}</button>
          <button type="button" class="danger" [disabled]="busy()" [title]="busy() ? 'Unavailable while the request is being processed' : null" (click)="discarded.emit()">{{ confirmLabel() }}</button>
        </footer>
      </section>
    </div>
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

  cancel(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.cancelled.emit(this.returnFocus);
  }
}
