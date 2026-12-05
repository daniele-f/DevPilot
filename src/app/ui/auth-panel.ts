import { LoadingDots } from './loading-dots';
import type { LoadingPhase } from './brand-loading-status';
import { ErrorNotice } from './error-notice';
import { QuickAccept } from "./quick-accept";
import { Component, inject, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { AUTH } from "../core/auth";
import { message } from "../core/store";
import { Icon } from "./icon";
@Component({
  selector: "dp-auth",
  imports: [LoadingDots, ErrorNotice, QuickAccept, FormsModule, Icon],
  template: `
    <div class="auth-layout">
      <section class="auth-story">
        <div class="brand">
          <span class="brand-mark"><svg viewBox="0 0 22 22" width="22" height="22" fill="currentColor" aria-hidden="true" focusable="false"><path d="M5.081 11 1.611 3.298 20.389 11 1.611 18.702Z" /></svg></span> DevPilot<span class="version"
            >v0.1</span
          >
        </div>
        <div class="story-content">
          <span class="eyebrow">LESS OVERHEAD. MORE BUILDING.</span>
          <h1>Your next idea,<br /><em>in motion.</em></h1>
          <p>
            A clear place for the ideas, bugs, and small steps that move your
            software forward.
          </p>
          <div class="flow-preview" aria-hidden="true">
            <span>01 / CAPTURE</span>
            <div class="preview-card">
              <i class="status-dot"></i> The next great idea
              <dp-icon name="arrow" />
            </div>
            <span>02 / BUILD</span>
            <div class="preview-card offset">
              <i class="status-dot amber"></i> Make it happen
              <span class="mini-tag">In progress</span>
            </div>
            <span>03 / SHIP</span>
            <div class="preview-card">
              <i class="status-dot green"></i> Something worth shipping
              <dp-icon name="check" />
            </div>
          </div>
        </div>
        <footer>A little structure. A lot of possibility.</footer>
      </section>
      <section class="auth-form-wrap">
        <form dpQuickAccept
          class="auth-form"
          #authForm="ngForm"
          (ngSubmit)="authForm.valid && submit()"
        >
          <span class="eyebrow">YOUR DEVELOPMENT WORKSPACE</span>
          <h2>
            {{
              auth.recovery()
                ? "Choose a new password"
                : mode() === "signup"
                  ? "Start building."
                  : mode() === "reset"
                    ? "Reset your password"
                    : "Welcome back."
            }}
          </h2>
          <p>
            {{
              mode() === "signup"
                ? "Make room for your next project."
                : mode() === "reset"
                  ? "We’ll send you a link to get back in."
                  : "Pick up where your ideas left off."
            }}
          </p>
          @if (!auth.recovery()) {
            <label
              >{{ auth.local ? "Username" : "Email"
              }}<span class="quick-accept-field"><input
                [type]="auth.local ? 'text' : 'email'"
                name="email"
                [autocomplete]="auth.local ? 'username' : 'email'"
                [(ngModel)]="email"
                required
                [placeholder]="auth.local ? 'Username' : 'Email address'"
                [disabled]="busy()"
            /><span class="quick-accept-hint">Ctrl + Enter to confirm</span></span></label>
          }
          @if (mode() !== "reset" || auth.recovery()) {
            <label
              >Password<span class="quick-accept-field"><input
                type="password"
                name="password"
                [autocomplete]="
                  mode() === 'signup' || auth.recovery()
                    ? 'new-password'
                    : 'current-password'
                "
                [(ngModel)]="password"
                required
                [minlength]="mode() === 'signup' || auth.recovery() ? 8 : 1"
                placeholder="Password"
                [disabled]="busy()"
            /><span class="quick-accept-hint">Ctrl + Enter to confirm</span></span></label>
          }
          @if (mode() === "signin" && !auth.recovery()) {
            <label class="remember-login">
              <input
                type="checkbox"
                name="remember"
                [(ngModel)]="remember"
                [disabled]="busy()"
              />
              Remember me
            </label>
          }
          @if (error()) {
            <dp-error-notice context="Sign-in or account action failed." [error]="error()" />
          }
          @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
          }
          <button class="primary auth-submit" [disabled]="busy()" title="Unavailable while the account request is processing">
            @if (busy()) {
              <span>Please wait<dp-loading-dots /></span>
            } @else {
              {{
                auth.recovery()
                  ? "Update password"
                  : mode() === "signup"
                    ? "Create account"
                    : mode() === "reset"
                      ? "Send reset link"
                      : "Sign in"
              }}
            }
            <dp-icon name="arrow" />
          </button>
          @if (!auth.recovery() && !auth.local) {
            <div class="auth-links">
              <button
                type="button"
                class="text-button"
                (click)="switchMode(mode() === 'signup' ? 'signin' : 'signup')"
              >
                {{
                  mode() === "signup"
                    ? "Already have an account? Sign in"
                    : "New here? Create an account"
                }}</button
              ><button
                type="button"
                class="text-button muted"
                (click)="switchMode(mode() === 'reset' ? 'signin' : 'reset')"
              >
                {{
                  mode() === "reset" ? "Back to sign in" : "Forgot password?"
                }}
              </button>
            </div>
          }
          <p class="auth-footnote">
            {{
              auth.local
                ? "Local development · data stays on this computer."
                : "Your projects are private to your account."
            }}
          </p>
        </form>
      </section>
    </div>
  `,
})
export class AuthPanel {
  readonly auth = inject(AUTH);
  readonly mode = signal<"signin" | "signup" | "reset">("signin");
  readonly busy = signal(false);
  readonly signInPhase = output<LoadingPhase>();
  readonly error = signal("");
  readonly notice = signal("");
  email = "";
  password = "";
  remember = false;
  switchMode(mode: "signin" | "signup" | "reset"): void {
    this.signInPhase.emit('idle');
    this.mode.set(mode);
    this.error.set("");
    this.notice.set("");
    this.password = "";
  }
  async submit(): Promise<void> {
    if (this.busy()) return;
    const signingIn = this.mode() === 'signin' && !this.auth.recovery();
    if (signingIn) this.signInPhase.emit('pending');
    this.busy.set(true);
    this.error.set("");
    this.notice.set("");
    try {
      if (this.auth.recovery()) await this.auth.updatePassword(this.password);
      else if (this.mode() === "signup") {
        const active = await this.auth.signUp(this.email.trim(), this.password);
        if (!active)
          this.notice.set(
            "Check your email to confirm your account, then sign in.",
          );
      } else if (this.mode() === "reset") {
        await this.auth.resetPassword(this.email.trim());
        this.notice.set("If an account exists, you’ll receive a reset link.");
      } else await this.auth.signIn(this.email.trim(), this.password, this.remember);
      this.password = "";
      if (signingIn) this.signInPhase.emit('success');
    } catch (error) {
      if (signingIn) this.signInPhase.emit('idle');
      this.error.set(message(error));
    } finally {
      this.busy.set(false);
    }
  }
}
