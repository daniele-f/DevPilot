import { afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, input, signal, viewChild } from '@angular/core';
import { ProfilePassword } from './profile-password';

@Component({
  selector: 'dp-profile-details',
  imports: [ProfilePassword],
  template: `
    <div class="settings-options">
      <section class="settings-section">
        <h2 id="profile-personal-details">Personal details</h2>
        @if (editing()) {
          <form class="display-name-form" method="post" aria-labelledby="profile-personal-details" (submit)="save($event, nameField)">
            <label for="profile-display-name">Display name (required)</label>
            <input #nameField id="profile-display-name" name="displayName" type="text" autocomplete="nickname"
              maxlength="80" required pattern="\\s*\\S[\\s\\S]*" [value]="displayName()" [readOnly]="saving()"
              [attr.aria-invalid]="invalidName()"
              [attr.aria-describedby]="invalidName() ? 'profile-display-name-help profile-display-name-status' : 'profile-display-name-help'"
              (invalid)="$event.preventDefault(); markInvalid(nameField)" (input)="clearFeedback()" />
            <p id="profile-display-name-help" class="muted">Saved to your account.</p>
            <div class="display-name-actions">
              <button type="submit" class="primary" [disabled]="saving()">Save display name</button>
              <button type="button" class="secondary" [disabled]="saving()" (click)="finishEditing()">Cancel</button>
            </div>
          </form>
        } @else {
          <div class="display-name-summary">
            <dl>
              <dt class="muted">Display name</dt>
              <dd class="current-display-name">{{ displayNameLoading() ? 'Loading…' : displayName() }}</dd>
            </dl>
            @if (saveDisplayName()) {
              <button #editButton type="button" class="secondary" aria-label="Edit display name" (click)="startEditing()">Edit</button>
            } @else if (retryDisplayName(); as retry) {
              <button type="button" class="secondary" (click)="retry()">Retry loading display name</button>
            }
          </div>
        }
        <p id="profile-display-name-status" class="display-name-status" role="status">{{ retryDisplayName() ? 'Couldn’t load your saved display name.' : status() }}</p>
      </section>
      <section class="settings-section">
        <h2>Sign-in information</h2>
        <dl class="sign-in-details">
          <dt class="muted">{{ local() ? 'Username' : 'Email address' }}</dt>
          <dd>{{ identity() || 'Not available' }}</dd>
        </dl>
        @if (changePassword(); as change) {
          <dp-profile-password [changePassword]="change" [previewWorkspaceUrl]="passwordPreviewUrl()" />
        }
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
  readonly saveDisplayName = input<(name: string) => Promise<void>>();
  readonly displayNameLoading = input(false);
  readonly retryDisplayName = input<() => void>();
  readonly changePassword = input<(currentPassword: string, newPassword: string) => Promise<void>>();
  readonly passwordPreviewUrl = input<string | null>(null);
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);
  protected readonly invalidName = signal(false);
  protected readonly status = signal('');
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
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

  protected async save(event: Event, field: HTMLInputElement): Promise<void> {
    event.preventDefault();
    const save = this.saveDisplayName();
    if (!save || this.saving()) return;
    const name = field.value.trim();
    if (!name) {
      this.markInvalid(field);
      return;
    }
    this.saving.set(true);
    this.status.set('Saving display name…');
    try {
      await save(name);
      if (!this.destroyRef.destroyed) this.finishEditing('Display name saved.');
    } catch {
      if (!this.destroyRef.destroyed) {
        this.status.set('Couldn’t save your display name. Check your connection and try again.');
        afterNextRender(() => this.nameField()?.nativeElement.focus(), { injector: this.injector });
      }
    } finally {
      this.saving.set(false);
    }
  }
}
