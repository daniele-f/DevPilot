import { afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, input, signal, viewChild } from '@angular/core';
import { errorText } from '../core/error-info';
import { ErrorNotice } from './error-notice';

@Component({
  selector: 'dp-profile-password',
  imports: [ErrorNotice],
  template: `
    @if (previewWorkspaceUrl(); as url) {
      <p class="muted">To change your password, <a [href]="url">open the main workspace</a>.</p>
    } @else if (editing()) {
      <form method="post" (submit)="save($event, current, replacement)">
        <label for="profile-current-password">Current password</label>
        <input #current id="profile-current-password" name="current-password" type="password"
          autocomplete="current-password" required maxlength="2000" [readOnly]="busy()" />
        <label for="profile-new-password">New password</label>
        <input #replacement id="profile-new-password" name="new-password" [type]="showPassword() ? 'text' : 'password'"
          autocomplete="new-password" spellcheck="false" autocapitalize="none" autocorrect="off"
          required minlength="8" maxlength="2000" aria-describedby="profile-password-help" [readOnly]="busy()" />
        <p id="profile-password-help" class="muted">Use at least 8 characters and choose a different password.</p>
        <button type="button" class="text-button" [attr.aria-pressed]="showPassword()" (click)="showPassword.set(!showPassword())">
          Show new password
        </button>
        @if (error()) { <dp-error-notice context="Password change failed." [error]="error()" /> }
        <div class="actions">
          <button type="submit" class="primary" [disabled]="busy()">{{ busy() ? 'Changing password…' : 'Save new password' }}</button>
          <button type="button" class="secondary" [disabled]="busy()" (click)="close()">Cancel</button>
        </div>
      </form>
    } @else {
      <button #trigger type="button" class="secondary" (click)="open()">Change password</button>
    }
    <p class="status" role="status">{{ status() }}</p>
  `,
  styles: `
    :host { display: block; margin-block-start: 16px; }
    form { display: grid; justify-items: start; gap: 8px; max-inline-size: 30rem; }
    input { min-inline-size: 0; font-size: max(1rem, 1em); }
    label:not(:first-child) { margin-block-start: 4px; }
    p { margin: 0; overflow-wrap: anywhere; }
    .status:not(:empty) { margin-block-start: 8px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button { white-space: normal; }
  `,
})
export class ProfilePassword {
  readonly changePassword = input.required<(currentPassword: string, newPassword: string) => Promise<void>>();
  readonly previewWorkspaceUrl = input<string | null>(null);
  protected readonly editing = signal(false);
  protected readonly showPassword = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly currentField = viewChild<ElementRef<HTMLInputElement>>('current');
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  protected open(): void {
    this.status.set('');
    this.editing.set(true);
    afterNextRender(() => this.currentField()?.nativeElement.focus(), { injector: this.injector });
  }

  protected close(status = ''): void {
    this.error.set('');
    this.showPassword.set(false);
    this.editing.set(false);
    this.status.set(status);
    afterNextRender(() => this.trigger()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async save(event: Event, current: HTMLInputElement, replacement: HTMLInputElement): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    if (!replacement.value.trim() || replacement.value.length < 8 || replacement.value === current.value) {
      this.error.set('Enter at least 8 characters and choose a password different from your current password.');
      replacement.focus();
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.changePassword()(current.value, replacement.value);
      if (!this.destroyRef.destroyed) this.close('Password changed.');
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      current.value = '';
      replacement.value = '';
      this.showPassword.set(false);
      this.error.set(errorText(error));
      current.focus();
    } finally {
      this.busy.set(false);
    }
  }
}
