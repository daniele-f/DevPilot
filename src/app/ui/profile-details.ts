import { afterNextRender, Component, ElementRef, inject, Injector, input, signal, viewChild } from '@angular/core';

@Component({
  selector: 'dp-profile-details',
  template: `
    <div class="settings-options">
      <section class="settings-section">
        <h2>Personal details</h2>
        @if (editing()) {
          <form class="display-name-form" method="post" (submit)="save($event, nameField)">
            <label for="profile-display-name">Display name (required)</label>
            <input #nameField id="profile-display-name" name="displayName" type="text" autocomplete="nickname"
              maxlength="80" required pattern="\\s*\\S[\\s\\S]*" [value]="displayName()"
              [attr.aria-invalid]="invalidName()"
              [attr.aria-describedby]="invalidName() ? 'profile-display-name-help profile-display-name-status' : 'profile-display-name-help'"
              (invalid)="$event.preventDefault(); markInvalid(nameField)" (input)="clearFeedback()" />
            <p id="profile-display-name-help" class="muted">Saved in this browser.</p>
            <div class="display-name-actions">
              <button type="submit" class="primary">Save display name</button>
              <button type="button" class="secondary" (click)="finishEditing()">Cancel</button>
            </div>
          </form>
        } @else {
          <div class="display-name-summary">
            <dl>
              <dt class="muted">Display name</dt>
              <dd class="current-display-name">{{ displayName() }}</dd>
            </dl>
            <button #editButton type="button" class="secondary" aria-label="Edit display name" (click)="startEditing()">Edit</button>
          </div>
        }
        <p id="profile-display-name-status" class="display-name-status" role="status">{{ status() }}</p>
      </section>
      <section class="settings-section">
        <h2>Sign-in information</h2>
        <dl class="sign-in-details">
          <dt class="muted">{{ local() ? 'Username' : 'Email address' }}</dt>
          <dd>{{ identity() || 'Not available' }}</dd>
        </dl>
      </section>
    </div>
  `,
  styleUrl: './settings-layout.css',
  styles: `
    .display-name-form { display: grid; justify-items: start; gap: 8px; max-inline-size: 30rem; }
    .display-name-form input { min-inline-size: 0; font-size: max(1rem, 1em); }
    .display-name-form input[aria-invalid="true"] { border-color: var(--error); }
    .display-name-form p { margin: 0; overflow-wrap: anywhere; }
    .display-name-summary, .display-name-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
    .display-name-summary dl { min-inline-size: 0; }
    .display-name-actions { margin-block-start: 4px; }
    .display-name-actions button { white-space: normal; }
    .display-name-status { margin-block: 0; }
    .display-name-status:not(:empty) { margin-block-start: 8px; }
    dl { margin: 0; }
    dd { margin: 4px 0 0; overflow-wrap: anywhere; }
  `,
})
export class ProfileDetails {
  readonly local = input.required<boolean>();
  readonly identity = input.required<string | undefined>();
  readonly displayName = input.required<string>();
  readonly saveDisplayName = input.required<(name: string) => boolean>();
  protected readonly editing = signal(false);
  protected readonly invalidName = signal(false);
  protected readonly status = signal('');
  private readonly injector = inject(Injector);
  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
  private readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');

  protected startEditing(): void {
    this.clearFeedback();
    this.editing.set(true);
    afterNextRender(() => this.nameField()?.nativeElement.focus(), { injector: this.injector });
  }

  protected finishEditing(message = ''): void {
    this.editing.set(false);
    this.clearFeedback();
    this.status.set(message);
    afterNextRender(() => this.editButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected clearFeedback(): void {
    this.invalidName.set(false);
    this.status.set('');
  }

  protected markInvalid(field: HTMLInputElement): void {
    this.invalidName.set(true);
    this.status.set('Enter a display name.');
    afterNextRender(() => field.focus(), { injector: this.injector });
  }

  protected save(event: Event, field: HTMLInputElement): void {
    event.preventDefault();
    const name = field.value.trim();
    if (!name) {
      this.markInvalid(field);
      return;
    }
    if (!this.saveDisplayName()(name)) {
      this.status.set('Couldn’t save your display name in this browser.');
      return;
    }
    this.finishEditing('Display name saved.');
  }
}
