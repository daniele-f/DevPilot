import { InlineNotice } from './inline-notice';
import { LoadingDots } from './loading-dots';
import { ErrorNotice } from './error-notice';
import { CardText } from './card-references';
import {
  Component,
  HostListener,
  computed,
  ElementRef,
  viewChild,
  afterRenderEffect,
  OnInit,
  OnChanges,
  SimpleChanges,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { DatePipe } from "@angular/common";
import { SettingsPreferences } from '../core/settings-preferences';
import { A11yModule } from "@angular/cdk/a11y";
import {
  AI_CONNECTIONS,
  AiConnection,
} from "../core/connections";
import { Project } from "../core/models";
import { message } from "../core/store";
import { Icon } from "./icon";
import { CodexConnectionSetup } from './codex-connection-setup';

@Component({
  selector: "dp-connections",
  imports: [InlineNotice, LoadingDots, CardText, ErrorNotice, DatePipe, A11yModule, Icon, CodexConnectionSetup],
  template: `
    @if (!inline()) {
    <div class="sheet-backdrop" (click)="!busy() && closed.emit()"></div>
    }
    <section
      [class.item-sheet]="!inline()"
      [class.connections-sheet]="!inline()"
      [class.connections-inline]="inline()"
      [attr.role]="inline() ? null : 'dialog'"
      [attr.aria-modal]="inline() ? null : 'true'"
      [attr.aria-labelledby]="inline() ? null : 'connections-heading'"
      [cdkTrapFocus]="!inline()"
      [cdkTrapFocusAutoCapture]="!inline()"
      (keydown.escape)="dismiss($event)"
    >
      @if (!inline()) {
      <header class="sheet-header">
        <span class="eyebrow" id="connections-heading">CONNECT AI</span
        ><button
          type="button"
          class="icon-button"
          aria-label="Close connections"
          (click)="closed.emit()"
          [disabled]="busy()"
        >
          <dp-icon name="close" />
        </button>
      </header>
      }
      <div [class.sheet-scroll]="!inline()">
        @if (installing()) {
          <section class="connection-setup install-connection" aria-labelledby="installation-heading">
            @let automatic = desktop && !!client.installMcp && !!wizardToken;
            <div class="install-summary">
              <h3 id="installation-heading" #installationHeading tabindex="-1">
                @if (installed()) { <dp-icon name="check" /> Configuration installed for {{project().name}} }
                @else { Add {{project().name}} to Codex }
              </h3>
              @if (automatic && !installed()) {
                <p>DevPilot will add this project to your personal <code>~/.codex/config.toml</code> and keep your existing settings.</p>
              }
            </div>
            @if (error()) { <dp-error-notice [error]="error()" /> }
            @if (automatic && !installed()) {
              <button type="button" class="primary install-action" [disabled]="busy()" (click)="installConfiguration()">Install in Codex</button>
              <div class="manual-disclosure">
                <button type="button" class="text-button manual-toggle" [disabled]="busy()" [attr.aria-expanded]="manual()"
                  [attr.aria-controls]="manual() ? 'manual-setup' : null" (click)="manual.set(!manual())">
                  Set up manually
                  <dp-icon [name]="manual() ? 'chevron-up' : 'chevron-down'" />
                </button>
              </div>
            }
            @if (!automatic || (manual() && !installed())) {
              <div id="manual-setup" class="manual-setup">
                <dp-inline-notice type="warning">This configuration contains a private token. Save it in your personal config.toml before leaving. Uninstalled connections are discarded. Never paste it into chat or save it in a repository.</dp-inline-notice>
                @if (!onboarding()) {
                  <p>Check for an existing connection to this project before pasting. Adding another entry can give Codex access through both connections.</p>
                }
                <label for="private-mcp-config">Private MCP configuration</label>
                <textarea id="private-mcp-config" #config readonly rows="5" autocomplete="off" spellcheck="false"
                  [value]="configuration()" (focus)="config.select()"></textarea>
                <div class="configuration-copy">
                  <button type="button" class="primary" [disabled]="busy()" (click)="copyConfiguration(config)">Copy configuration</button>
                  <span role="status" aria-atomic="true" class="muted card-copy-status">
                    @if (configurationCopied()) {
                      <span animate.enter="copy-enter" animate.leave="copy-leave">Configuration copied</span>
                    }
                  </span>
                </div>
                @if (copyStatus()) { <p role="status">{{copyStatus()}}</p> }
                <ol>
                  <li>Copy the entire configuration. If needed, select the text with <kbd>Ctrl+A</kbd>, then <kbd>Ctrl+C</kbd>.</li>
                  <li>
                    Open your personal
                    @if (desktop && windows && client.openPersonalConfig) {
                      <button type="button" class="text-button config-link" [disabled]="openingConfig()"
                        aria-label="Open personal config.toml with the default Windows app" (click)="openConfig()">config.toml</button>
                    } @else {
                      <code>config.toml</code>
                    }
                    {{desktop && windows ? 'with your default Windows app for .toml files. If none is set, DevPilot uses Notepad.' : 'in a text editor.'}}
                    <span role="status">{{editorStatus()}}</span>
                    To open it manually, use <code>~/.codex/config.toml</code>. On Windows, paste
                    <code>%USERPROFILE%\\.codex\\config.toml</code> into the Open dialog. Create the file there if it does not exist.
                  </li>
                  <li>Keep all existing settings. Start a new line at the end of the file, paste the complete configuration once, then save.</li>
                </ol>
                <p class="muted">If you lose the configuration, check your personal Codex settings first. If it’s missing, open Project Settings → AI connections to generate a replacement.</p>
                <p class="muted">If you abandon setup or revoke this connection, check <code>config.toml</code>. If the section you pasted is still there, remove only that section and save the file to avoid connection errors. Leave all other settings intact.</p>
              </div>
            }
            <div class="install-next" role="status">
              <strong>{{ installed() ? 'Restart Codex' : 'After installation' }}</strong>
              <p>Keep DevPilot running until Codex connects. Fully quit Codex, reopen it and start a new chat.</p>
              @if (onboarding()) {
                <p class="muted">Your board opens automatically when Codex connects to this project.</p>
              }
            </div>
            <p class="muted back-hint">If DevPilot restarts before the first connection, remove only <code>{{setupHeader()}}</code> and its settings from config.toml, then start setup again.</p>
            <p class="muted back-hint">Back discards this configuration if Codex hasn’t used it yet.</p>
            @if (!onboarding()) {
              <div class="access-actions">
                <button type="button" class="secondary" [disabled]="busy()" (click)="backToAccess()"><dp-icon name="arrow-left" /> Back</button>
                @if (installed() || manual() || !automatic) {
                  <button type="button" class="primary" [disabled]="busy()" (click)="finishSetup()">Done</button>
                }
              </div>
            }
          </section>
        } @else {
        <div class="connection-intro">
          @if (!inline()) {
          <span class="connection-logo"><dp-icon name="link" /></span>
          <h2>Bring Codex into the loop.</h2>
          }
          <p>
            Give Codex access to <strong><dp-card-text [text]="project().name" [links]="false" /></strong
            >.
          </p>
          <span class="connection-local-label"
            >Local development · Codex on this computer</span
          >
        </div>
        @if (error()) {
          <dp-error-notice context="Connection action failed." [error]="error()" />
        }
        @if (!onboarding()) {
          <dp-codex-connection-setup [desktop]="desktop" [project]="project()" heading="Run Codex from DevPilot" />
        }
        @if (!onboarding()) {
        <section class="connection-list">
          <h3>Project connections</h3>
          @if (listError()) {
            <dp-error-notice context="Couldn’t refresh project connections." [error]="listError()" />
            <button type="button" class="secondary" (click)="load()" [disabled]="loading() || busy()">Retry</button>
          }
          @if (loading()) {
            <p class="muted" role="status">Loading connections<dp-loading-dots /></p>
          }
          @if (usedConnections().length) {
            <p class="muted">Choose a different board access level to review the change. File permissions stay the same.</p>
          }
          @for (connection of usedConnections(); track connection.id) {
            <article class="connection-row">
              <div class="connection-details">
                <div class="connection-title">
                  <strong><dp-card-text [text]="connection.name" [links]="false" /></strong>
                  <button type="button" class="text-button revoke-button"
                    (click)="revoke(connection.id)" [disabled]="busy() || !!changing()">Revoke</button>
                </div>
                <span>Current access: {{connection.permission === 'edit' ? 'Read and edit' : 'Read only'}}</span>
                @if (connection.last_used_at) {
                  <small
                    >Last request
                    {{ connection.last_used_at | date:timestampFormats(connection.last_used_at).dateTimeSeconds }}</small
                  >
                }
              </div>
              @if (!connection.revoked_at && client.changeAccess) {
                @let pending = changing()?.id === connection.id;
                <div class="access-options" role="group" [attr.aria-label]="'Board access for ' + connection.name">
                  @for (choice of accessChoices; track choice.permission) {
                    @let saved = connection.permission === choice.permission;
                    <button type="button" class="secondary toggle-button" [class.pending-access]="pending && !saved"
                      [attr.aria-pressed]="saved" [disabled]="busy() || loading() || adding() || (!saved && connection.oauth_consent === 'read') || (!!changing() && !pending)"
                      (click)="chooseAccess(saved ? null : connection)">
                      {{choice.label}}
                    </button>
                  }
                </div>
                @if (connection.oauth_consent === 'read') {
                  <small>Codex authorized read-only access. Authorize editing in Codex before switching.</small>
                } @else if (pending) {
                  <div class="access-confirm">
                    @let next = accessChoices[connection.permission === 'read' ? 1 : 0];
                    <p role="status">Change {{connection.name}} to <b>{{next.label}}</b>? {{next.description}} File access stays the same.</p>
                    <div class="access-actions">
                      <button type="button" class="secondary" [disabled]="busy()" (click)="chooseAccess(null)">Cancel</button>
                      <button type="button" class="primary" [disabled]="busy()" (click)="saveAccess()">Save access</button>
                    </div>
                  </div>
                }
                @if (feedback(); as result) {
                  @if (result.id === connection.id) {
                    @if (result.error) { <dp-error-notice [error]="result.error" /> }
                    @else if (result.permission === connection.permission) { <p role="status">Access saved. {{connection.name}} now has {{connection.permission === 'edit' ? 'read and edit' : 'read-only'}} access.</p> }
                  }
                }
              }
            </article>
          }
          @if (!loading() && !error() && !listError() && usedConnections().length === 0) {
            <p class="muted">Connections appear here after their first request.</p>
          }
          <button type="button" class="secondary add-connection" [disabled]="busy() || loading() || !!changing()"
            [attr.aria-expanded]="adding()" (click)="toggleAdd()">{{adding() ? 'Close setup' : 'Add connection'}}</button>
        </section>
        }
        @if (onboarding() || adding()) {
          <section class="connection-setup">
            @if (desktop && !onboarding()) {
              <h3>New Codex connection</h3>
              <p>This creates a separate credential. Existing connections keep their access.</p>
              <div class="access-options" role="group" aria-label="New connection board access">
                @for (choice of accessChoices; track choice.permission) {
                  <button type="button" class="secondary toggle-button" [disabled]="busy()"
                    [attr.aria-pressed]="newPermission() === choice.permission" (click)="newPermission.set(choice.permission)">{{choice.label}}</button>
                }
              </div>
              <p>{{accessChoices[newPermission() === 'read' ? 0 : 1].description}} File access stays the same.</p>
              <div class="access-actions">
                <button type="button" class="secondary" [disabled]="busy()" (click)="adding.set(false)">Cancel</button>
                <button type="button" class="primary" [disabled]="busy()" (click)="generate(newPermission())">Create connection</button>
              </div>
            } @else if (desktop) {
              <h3>Connect Codex to this project</h3>
              <p #accessSummary tabindex="-1">Choose how Codex can use this board. Next, add the private configuration to your personal Codex settings.</p>
              <p class="muted">Restarted DevPilot before Codex connected? Start again and remove only the expired server section reported by Codex from config.toml.</p>
              <div class="choice-buttons">
                @for (choice of accessChoices; track choice.permission) {
                  <button type="button" class="secondary choice-button" [disabled]="busy()"
                    [attr.aria-label]="choice.label" [attr.aria-describedby]="'access-help-' + choice.permission"
                    (click)="generate(choice.permission)">
                    <strong>{{choice.label}}</strong>
                    <span [id]="'access-help-' + choice.permission">{{choice.description}}</span>
                  </button>
                }
              </div>
              <p class="muted">These choices control the DevPilot board only. Codex manages file access separately.</p>
            } @else {
            <h3>Connect with browser authentication</h3>
            <p>Add DevPilot once in Codex, then sign in and authorize access.</p>
            <ol>
              <li>Keep DevPilot running with <code>start-dev.bat</code>.</li>
              <li>
                In Codex, open <strong>Settings → MCP servers → Add server</strong>.
                Choose Streamable HTTP, name it DevPilot, and paste the URL below.
                Leave token and header fields empty.
              </li>
              <li>
                Save the server and click <strong>Authenticate</strong>.
                In the browser, sign in, select <strong><dp-card-text [text]="project().name" [links]="false" /></strong>,
                choose read-only or edit access, and authorize the connection.
              </li>
            </ol>
            <label for="codex-server-url">MCP server URL</label
            ><input
              id="codex-server-url"
              readonly
              [value]="serverUrl()"
              spellcheck="false"
            />
<button class="primary" type="button" (click)="copyUrl()" [disabled]="!serverUrl()" title="The server URL is not available yet" cdkFocusInitial>
              <dp-icon name="check" />{{
                copied() ? "Copied" : "Copy server URL"
              }}
            </button>
            <p class="muted">
              Start a new Codex chat after connecting. Ask it to show this project's backlog.
              Check Project Settings → AI connections to verify access. Existing token
              connections keep working; remove old headers in Codex to switch to OAuth.
            </p>
          }
          </section>
        }
        }
      </div>
      @if (!inline()) {
      <footer class="sheet-footer">
        <span class="muted connection-footnote"
          >A connection is used only after Codex contacts it.</span
        ><button
          class="secondary"
          type="button"
          (click)="closed.emit()"
          [disabled]="busy()"
        >
          Done
        </button>
      </footer>
      }
    </section>
  `,
  styles: [
    `
      .connection-intro {
        margin-bottom: 28px;
      }
      .connection-logo {
        display: grid;
        place-items: center;
        width: 42px;
        height: 42px;
        background: var(--raised);
        border: 1px solid var(--border);
        border-radius: 10px;
        color: var(--accent);
        margin-bottom: 21px;
      }
      .connection-intro h2 {
        font-size: 26px;
        margin-bottom: 12px;
      }
      .connection-intro p {
        font-size: 15px;
        line-height: 1.8;
        overflow-wrap: anywhere;
      }
      .connection-intro strong {
        color: var(--text);
        font-weight: 500;
      }
      .connection-local-label {
        display: inline-block;
        margin-top: 15px;
        font-size: 13px;
        color: var(--accent);
      }
      .connection-form {
        display: flex;
        flex-direction: column;
        gap: 18px;
      }
      .connection-form p {
        font-size: 14px;
        line-height: 1.8;
      }
      .connection-form > .primary {
        align-self: flex-start;
      }
      .connection-list {
        border-top: 1px solid var(--border);
        margin-top: 32px;
        padding-top: 22px;
      }
      .connection-list > h3 { margin-bottom: 14px; }
      .connection-list h3,
      .connection-setup h3 {
        font-size: 16px;
        letter-spacing: 0;
      }
      .connection-list > p {
        font-size: 15px;
      }
      .access-confirm p { margin: 8px 0; font-size: 13px; line-height: 1.5; }
      .access-options, .access-actions { display: flex; flex-wrap: wrap; gap: 8px; }
      .connection-setup .access-options, .access-actions { margin-top: 12px; }
      .access-options button, .access-actions button { min-height: 36px; font-size: 14px; padding: 8px 12px; white-space: normal; }
      .connection-title, .connection-row .access-options { width: 100%; }
      .connection-title {
        display: grid;
        grid-template-columns: minmax(0, 1fr) max-content;
        align-items: center;
        gap: 12px;
      }
      .connection-row .access-options {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0;
        min-width: 0;
      }
      .connection-row .toggle-button {
        min-width: 0;
        gap: 5px;
        padding-inline: clamp(6px, 2vw, 14px);
        overflow-wrap: anywhere;
        border-radius: 0;
      }
      .connection-row .toggle-button:first-child {
        border-start-start-radius: 7px;
        border-end-start-radius: 7px;
        border-inline-end: 0;
      }
      .connection-row .toggle-button:last-child {
        border-start-end-radius: 7px;
        border-end-end-radius: 7px;
        border-inline-start: 1px solid var(--border);
      }
      .connection-row .toggle-button[aria-pressed="true"] {
        background: var(--accent);
        color: var(--accent-ink);
      }
      .connection-row .pending-access {
        background: color-mix(in srgb, var(--accent) 12%, var(--panel));
        color: var(--text);
      }
      .connection-row .toggle-button:focus-visible { z-index: 1; }
      .add-connection { margin: 16px 0; }
      .connection-list dp-inline-notice { margin-top: 12px; }
      .connection-row > p { font-size: 14px; margin: 0; }
      .connection-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        align-items: start;
        gap: 18px;
        width: min(100%, calc(28rem + 34px));
        margin-top: 14px;
        padding: 16px;
        border: 1px solid var(--border);
        border-top-color: color-mix(in srgb, var(--border) 88%, white);
        border-radius: 9px;
        background: var(--panel);
        box-shadow: inset 0 1px 0 rgb(255 255 255 / 5%),
          0 2px 4px color-mix(in srgb, var(--border) 30%, transparent);
        overflow-wrap: anywhere;
      }
      .connection-row strong {
        font-size: 15px;
        font-weight: 550;
        overflow-wrap: anywhere;
        display: block;
      }
      .connection-row span {
        font-size: 13px;
        color: var(--muted);
        display: block;
        margin-top: 5px;
      }
      .connection-row small {
        font-size: 12px;
        color: var(--dim);
        display: block;
        margin-top: 3px;
      }
      .revoke-button {
        justify-self: end;
        font-size: 14px;
        color: var(--error);
      }
      .connection-setup {
        background: var(--panel);
        border: 1px solid var(--border);
        border-radius: 9px;
        padding: 20px;
      }
      .connection-setup > p {
        font-size: 14px;
        line-height: 1.8;
        margin-top: 11px;
      }
      .connection-setup ol {
        font-size: 14px;
        color: var(--muted);
        padding-left: 18px;
        line-height: 1.9;
        margin: 20px 0;
      }
      .connection-setup li {
        margin-bottom: 8px;
      }
      .connection-setup label {
        font-size: 13px;
        margin-bottom: 9px;
      }
      .connection-setup textarea {
        font:
          10px/1.7 Consolas,
          monospace;
        white-space: pre;
        overflow-x: auto;
        resize: none;
      }
      .install-connection, .install-summary, .manual-setup, .install-next {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 8px;
        min-width: 0;
      }
      .install-connection {
        gap: 18px;
        padding: clamp(14px, 4vw, 24px);
        font-size: 14px;
        line-height: 1.55;
        overflow-wrap: anywhere;
      }
      .install-connection :is(p, h3, ol, li, label) { margin: 0; }
      .install-summary h3 { font-size: 17px; line-height: 1.35; }
      .install-summary dp-icon { color: var(--accent); vertical-align: middle; }
      .install-summary p { color: var(--muted); }
      .install-connection code { color: var(--text); white-space: normal; }
      .install-connection :is(.primary, .secondary) {
        justify-self: start;
        max-width: 100%;
        white-space: normal;
      }
      .install-connection > .install-action { margin: 0; padding: 12px 22px; font-size: 16px; }
      .manual-disclosure { border-top: 1px solid var(--border); padding-top: 8px; }
      .manual-toggle {
        width: 100%;
        min-height: 40px;
        justify-content: space-between;
        font-size: 14px;
        font-weight: 600;
        color: var(--muted);
      }
      .manual-toggle[aria-expanded="true"] { color: var(--text); }
      .manual-setup { gap: 12px; }
      .manual-setup label { font-weight: 600; }
      .manual-setup textarea { width: 100%; min-width: 0; font-size: 12px; }
      .manual-setup ol { display: grid; gap: 10px; color: var(--text); line-height: 1.55; padding-left: 22px; }
      .manual-setup li::marker { color: var(--muted); font-weight: 600; }
      .config-link { padding: 0; font: inherit; color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
      .configuration-copy { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
      .configuration-copy .primary { font-size: 14px; }
      .install-next { gap: 4px; background: var(--hover); border-radius: 8px; padding: 14px 16px; }
      .install-connection .back-hint, .manual-setup .muted { font-size: 13px; line-height: 1.5; }
      @media (max-width: 480px) {
        .install-connection { gap: 14px; }
        .install-connection .primary { width: 100%; }
        .install-next { padding: 12px; }
      }
      @media (prefers-reduced-motion: no-preference) {
        .copy-enter { animation: copy-fade 160ms ease-out; }
        .copy-leave { animation: copy-fade 200ms ease-in reverse forwards; }
        @keyframes copy-fade { from { opacity: 0; } to { opacity: 1; } }
      }
      .connection-setup:not(.install-connection) > .primary {
        margin-top: 12px;
        font-size: 14px;
      }
      .connection-footnote {
        font-size: 13px;
        max-width: 260px;
        line-height: 1.7;
      }
      .sheet-scroll > .error {
        margin-bottom: 18px;
      }
    `,
  ],
})
export class ConnectionsPanel implements OnInit, OnChanges {
  protected readonly timestampFormats = inject(SettingsPreferences).timestampFormats;
  dismiss(event: Event): void {
    if (this.inline()) return;
    event.preventDefault();
    event.stopPropagation();
    if (!this.busy()) this.closed.emit();
  }

  readonly desktop = ['http://127.0.0.1:14243', 'http://127.0.0.1:14244'].includes(window.location.origin);
  protected readonly windows = /Windows/i.test(navigator.userAgent);
  protected readonly openingConfig = signal(false);
  protected readonly editorStatus = signal('');
  protected async openConfig(): Promise<void> {
    if (!this.desktop || !this.windows || !this.client.openPersonalConfig || this.openingConfig() || !this.installing()) return;
    const id = this.generatedId;
    this.openingConfig.set(true);
    this.editorStatus.set('Opening configuration…');
    try {
      await this.client.openPersonalConfig();
      if (id === this.generatedId) this.editorStatus.set('Open request sent.');
    } catch {
      if (id === this.generatedId) this.editorStatus.set('Could not open the configuration. Follow the manual steps below.');
    } finally { this.openingConfig.set(false); }
  }
  protected readonly configuration = signal('');
  protected readonly setupHeader = computed(() => this.configuration().match(/^\[mcp_servers\.devpilot_[a-f0-9_]+\]/)?.[0] ?? 'the new DevPilot section');
  protected wizardToken = '';
  readonly installed = signal(false);
  readonly manual = signal(false);
  async installConfiguration(): Promise<void> {
    const id = this.generatedId;
    if (!this.desktop || !this.client.installMcp || this.busy() ||
        this.installed() || !id || !this.wizardToken || !this.discardKey) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const result = await this.client.installMcp(this.project().id, id, this.discardKey, this.wizardToken);
      if (!this.destroyed && id === this.generatedId) this.installed.set(result.installed);
    } catch (error) {
      if (this.destroyed || id !== this.generatedId) return;
      if (error && typeof error === 'object' && 'discarded' in error && error.discarded === true) {
        this.dropDraft(id);
        await this.load(true);
      }
      this.error.set(message(error));
    } finally { this.busy.set(false); }
  }
  private generatedProject = '';
  private dropDraft(id: string): void {
    ++this.request;
    this.loading.set(false);
    this.connections.update(rows => rows.filter(row => row.id !== id));
    this.clearConfiguration();
  }
  private async abandon(projectId = this.generatedProject, id = this.generatedId, key = this.discardKey): Promise<void> {
    if (!projectId || !id || !key || !this.client.abandonSetup) return;
    const result = await this.client.abandonSetup(projectId, id, key);
    if (!this.destroyed && id === this.generatedId && result.discarded) this.dropDraft(id);
  }
  @HostListener('window:pagehide')
  protected leaveSetup(): void {
    if (!this.installed()) void this.abandon().catch(() => undefined);
  }
  protected async finishSetup(): Promise<void> {
    if (this.busy()) return;
    const id = this.generatedId;
    this.busy.set(true);
    try {
      if (!this.installed()) await this.abandon();
      if (this.destroyed || (this.generatedId && id !== this.generatedId)) return;
      if (!this.generatedId) this.error.set('No saved configuration was found. The uninstalled connection was discarded.');
      else this.clearConfiguration();
      await this.load(true);
    } catch (error) {
      if (!this.destroyed && id === this.generatedId) this.error.set(message(error));
    } finally { this.busy.set(false); }
  }
  private discardKey = '';
  readonly installing = computed(() => !!this.configuration());
  private readonly accessSummary = viewChild<ElementRef<HTMLElement>>('accessSummary');
  async backToAccess(): Promise<void> {
    const id = this.generatedId;
    if (this.busy() || !id) return;
    if (!this.discardKey || !this.client.discardUnused) {
      this.error.set('Cannot safely discard this configuration. Check AI connections in Project Settings.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      const result = await this.client.discardUnused(this.project().id, id, this.discardKey);
      if (this.destroyed || id !== this.generatedId) return;
      if (typeof result?.discarded !== 'boolean') throw new Error('Could not confirm the connection status.');
      // A stale list response must not restore a just-discarded row.
      ++this.request;
      this.loading.set(false);
      if (result.discarded) this.connections.update(rows => rows.filter(row => row.id !== id));
      this.clearConfiguration();
      if (!this.onboarding()) {
        this.adding.set(result.discarded);
        await this.load(true);
      }
    } catch (error) {
      if (!this.destroyed && id === this.generatedId) this.error.set(message(error));
    } finally { this.busy.set(false); }
  }
  protected readonly copyStatus = signal('');
  protected readonly configurationCopied = signal(false);
  private copyTimer?: ReturnType<typeof setTimeout>;
  private copyRequest = 0;
  private readonly installationHeading = viewChild<ElementRef<HTMLElement>>('installationHeading');
  protected clearConfiguration(): void {
    this.editorStatus.set('');
    this.copyRequest++;
    clearTimeout(this.copyTimer);
    this.configurationCopied.set(false);
    this.configuration.set('');
    this.copyStatus.set('');
    this.generatedProject = '';
    this.generatedId = '';
    this.wizardToken = '';
    this.installed.set(false);
    this.manual.set(false);
    this.discardKey = '';
  }
  protected async copyConfiguration(field: HTMLTextAreaElement): Promise<void> {
    const id = this.generatedId;
    if (!id || !this.installing()) return;
    const request = ++this.copyRequest;
    try {
      await navigator.clipboard.writeText(this.configuration());
      if (request !== this.copyRequest) return;
      clearTimeout(this.copyTimer);
      this.copyStatus.set('');
      this.configurationCopied.set(true);
      this.copyTimer = setTimeout(() => this.configurationCopied.set(false), 4000);
    } catch {
      if (request !== this.copyRequest) return;
      clearTimeout(this.copyTimer);
      this.configurationCopied.set(false);
      field.focus();
      field.select();
      this.copyStatus.set('Automatic copy was unavailable. Press Ctrl+C to copy the selected configuration.');
    }
  }
  private generatedId = '';
  async generate(permission: 'read' | 'edit'): Promise<void> {
    if (this.busy()) return;
    if (this.configuration()) return;
    const id = this.project().id;
    this.busy.set(true);
    this.error.set('');
    try {
      const connection = await this.client.create(id, 'Codex Desktop', permission, this.onboarding(), this.desktop && !this.onboarding());
      if (this.destroyed || this.project().id !== id) {
        await this.abandon(id, connection.id, connection.discardKey ?? '');
        return;
      }
      if (!connection.configuration?.trim()) throw new Error('No configuration was returned. Check the connection list before trying again.');
      ++this.request;
      this.adding.set(false);
      this.generatedProject = id;
      this.generatedId = connection.id;
      this.wizardToken = connection.discardKey ? connection.token ?? '' : '';
      this.discardKey = connection.discardKey ?? '';
      this.configuration.set(connection.configuration);
      await this.load();
    } catch (error) { this.error.set(message(error)); }
    finally { this.busy.set(false); }
  }
  readonly inline = input(false);
  readonly onboarding = input(false);
  readonly project = input.required<Project>();
  readonly refreshVersion = input(0);
  readonly closed = output<void>();
  protected readonly client = inject(AI_CONNECTIONS);
  protected readonly accessChoices = [
    { permission: 'read', label: 'Read only', description: 'Codex can view stories, notes and activity. It cannot change the board.' },
    { permission: 'edit', label: 'Read and edit', description: 'Codex can also create and update stories, move them between columns and add notes.' },
  ] as const;
  protected readonly adding = signal(false);
  protected readonly newPermission = signal<AiConnection['permission']>('read');
  protected readonly feedback = signal<{id: string; permission?: AiConnection['permission']; error?: string} | null>(null);
  protected toggleAdd(): void {
    this.newPermission.set('read');
    this.feedback.set(null);
    this.adding.update(open => !open);
  }
  protected chooseAccess(connection: AiConnection | null): void {
    this.feedback.set(null);
    this.changing.set(connection);
  }
  protected readonly changing = signal<AiConnection | null>(null);
  protected async saveAccess(): Promise<void> {
    const current = this.changing();
    if (!current || !this.client.changeAccess || this.busy() || this.project().id !== current.project_id) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const updated = await this.client.changeAccess(current.project_id, current.id, current.permission,
        current.permission === 'read' ? 'edit' : 'read');
      if (this.destroyed || this.project().id !== current.project_id) return;
      this.feedback.set({id: updated.id, permission: updated.permission});
      this.connections.update(rows => rows.map(row => row.id === updated.id ? updated : row));
      this.changing.set(null);
      await this.load(true);
    } catch (error) {
      if (this.project().id === current.project_id) {
        this.feedback.set({id: current.id, error: message(error)});
        this.changing.set(null);
        await this.load(true);
      }
    } finally { this.busy.set(false); }
  }
  // Setup stays separate until the authenticated MCP handshake completes.
  readonly connections = signal<AiConnection[]>([]);
  protected readonly usedConnections = computed(() =>
    this.connections().filter(row => !!row.last_used_at && !row.revoked_at));
  readonly serverUrl = signal("");
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly listError = signal('');
  readonly error = signal("");
  readonly copied = signal(false);
  private initialized = false;
  private destroyed = false;
  private request = 0;
  constructor() {
    afterRenderEffect(() => (this.installationHeading() ?? (this.onboarding() ? this.accessSummary() : undefined))?.nativeElement.focus());
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.leaveSetup();
      this.request++;
      this.clearConfiguration();
    });
  }
  ngOnInit(): void {
    this.initialized = true;
    void this.load();
  }
  ngOnChanges(changes: SimpleChanges): void {
    if (!this.initialized) return;
    const projectChange = changes["project"];
    if (projectChange && projectChange.previousValue?.id !== projectChange.currentValue.id) {
      this.leaveSetup();
      this.clearConfiguration();
      this.changing.set(null);
      this.adding.set(false);
      this.feedback.set(null);
      this.connections.set([]);
      this.copied.set(false);
      void this.load();
    } else if (changes["refreshVersion"]) void this.load(true);
  }
  async load(background = false): Promise<void> {
    if (this.desktop && this.onboarding()) return;
    const request = ++this.request;
    if (!background) { this.loading.set(true); this.error.set(""); this.listError.set(''); }
    try {
      const [connections, url] = await Promise.all([
        this.client.list(this.project().id), background && this.serverUrl() ? this.serverUrl() : this.client.serverUrl(),
      ]);
      if (this.destroyed || request !== this.request) return;
      const pending = this.changing();
      if (pending && !connections.some(row => row.id === pending.id && row.last_used_at && !row.revoked_at && row.permission === pending.permission))
        this.changing.set(null);

      this.listError.set('');
      this.connections.set(connections);
      this.serverUrl.set(url);
    } catch (e) {
      if (this.destroyed || request !== this.request) return;
      if (!this.onboarding()) this.listError.set(message(e));
      else if (!background) this.error.set(message(e));
    } finally {
      if (!this.destroyed && request === this.request) this.loading.set(false);
    }
  }
  async revoke(id: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set("");
    try {
      await this.client.revoke(this.project().id, id);
      if (id === this.generatedId) this.clearConfiguration();
      await this.load();
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async copyUrl(): Promise<void> {
    const value = this.serverUrl();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      this.copied.set(true);
    } catch {
      this.error.set(
        "Clipboard access was unavailable. Select the server URL and copy it manually.",
      );
    }
  }
}
