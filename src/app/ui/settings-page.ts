import { afterNextRender, Component, DestroyRef, ElementRef, inject, input, output, signal } from '@angular/core';
import type { Project } from '../core/models';
import { globalSettingsSections, projectSettingsSections, type SettingsSection } from '../core/panel-state';
import { ConnectionsPanel } from './connections-panel';
import { ProjectToolPermissions } from './project-tool-permissions';
import { ProjectTextSettings } from './project-text-settings';
import { CodexModelPicker } from './codex-model-picker';
import { codexStatOptions, dateFormatOptions, SettingsPreferences, timeFormatOptions } from '../core/settings-preferences';
import { FormsModule } from '@angular/forms';
import { IconToggle } from './icon-toggle';
import { SwitchControl } from './switch-control';
import { BrowserNotifications, type BrowserNotificationKind } from '../core/browser-notifications';
import { CardText } from './card-references';
import { PREVIEW_CONTEXT } from '../core/preview-context';
import { AUTH } from '../core/auth';
import { PROJECT_GITHUB } from '../core/project-github';
import { ProjectGitHubPanel } from './project-github-panel';

@Component({
  selector: 'dp-settings-page',
  imports: [ConnectionsPanel, ProjectToolPermissions, ProjectTextSettings, CodexModelPicker, FormsModule, IconToggle, SwitchControl, CardText, ProjectGitHubPanel],
  template: `
    <div class="settings-options">
    @if (!projectScope()) {
    <section id="settings-appearance" class="settings-section" aria-labelledby="appearance-title">
      <h2 id="appearance-title" tabindex="-1">Appearance</h2>
      <p class="muted">Choose how DevPilot looks. Your preference is saved on this device.</p>
      <fieldset>
        <legend>Theme</legend>
        <label><input type="radio" name="settings-theme" value="light" [checked]="theme() === 'light'"
          (change)="themeChanged.emit('light')" /> Light</label>
        <label><input type="radio" name="settings-theme" value="dark" [checked]="theme() === 'dark'"
          (change)="themeChanged.emit('dark')" /> Dark</label>
      </fieldset>
      <section class="settings-subsection" aria-labelledby="appearance-timestamp-title">
        <h3 id="appearance-timestamp-title">Date and time</h3>
        <div class="timestamp-options">
          <label>
            Date format
            <select [ngModel]="preferences.dateFormat()" (ngModelChange)="preferences.setDateFormat($event)">
              @for (option of dateFormatOptions; track option.key) {
                <option [value]="option.key">{{ option.label }}</option>
              }
            </select>
          </label>
          <label>
            Time format
            <select [ngModel]="preferences.timeFormat()" (ngModelChange)="preferences.setTimeFormat($event)">
              @for (option of timeFormatOptions; track option.key) {
                <option [value]="option.key">{{ option.label }}</option>
              }
            </select>
          </label>
        </div>
        <label dpSwitch descriptionId="current-year-help" [checked]="preferences.showCurrentYear()"
          (checkedChange)="preferences.setShowCurrentYear($event)">Show current year</label>
        <p id="current-year-help" class="muted">When off, dates this year omit the year. Dates in other years always include it.</p>
      </section>
      @if (local()) {
        <section class="settings-subsection" aria-labelledby="appearance-codex-stats-title">
          <h3 id="appearance-codex-stats-title">Codex stats</h3>
          <fieldset class="codex-stat-options" aria-label="Stats to show">
            @for (stat of codexStatOptions; track stat.key) {
              <label dpSwitch [checked]="preferences.codexStatsVisibility()[stat.key]"
                (checkedChange)="preferences.setCodexStatVisible(stat.key, $event)">{{ stat.label }}</label>
            }
          </fieldset>
        </section>
      }
    </section>
    <section id="settings-notifications" class="settings-section" aria-labelledby="notifications-title">
      <h2 id="notifications-title" tabindex="-1">Notifications</h2>
      <p class="muted">Get browser notifications for DevPilot activity whenever the app is open. These preferences apply across all projects on this device.</p>
      <label dpSwitch class="notification-enable" [checked]="browserNotifications.preferences().enabled"
        [disabled]="notificationPermissionPending()" (checkedChange)="toggleNotifications($event)">Enable browser notifications</label>
      <div role="status" [class.settings-notice]="browserNotifications.permissionWarning()">{{ browserNotifications.permissionWarning() }}</div>
      <fieldset class="notification-types" aria-label="Notification types" [disabled]="!browserNotifications.preferences().enabled">
        @for (kind of notificationKinds; track kind.key) {
          <div class="labeled-toggle">
            <button dpIconToggle [id]="'notification-' + kind.key" [label]="kind.label"
              [pressed]="browserNotifications.preferences()[kind.key]"
              (click)="browserNotifications.setKindEnabled(kind.key, !browserNotifications.preferences()[kind.key])"></button>
            <label [attr.for]="'notification-' + kind.key">{{ kind.label }}</label>
          </div>
        }
      </fieldset>
      <button type="button" class="secondary notification-test-button" (click)="sendTestNotification()">Send test notification</button>
      <div class="notification-test-status" role="status" [class.settings-notice]="notificationTestStatus()">{{ notificationTestStatus() }}</div>
    </section>
    } @else if (project(); as selected) {
    <header class="page-heading project-settings-heading">
      <h1><dp-card-text [text]="selected.name" [links]="false" /></h1>
    </header>
    <section id="settings-general" class="settings-section" aria-labelledby="general-title">
      <h2 id="general-title" tabindex="-1">General</h2>
      <button type="button" class="secondary" [disabled]="busy()" (click)="projectAction.emit('rename')">Rename project</button>
    </section>
    @if (projectGitHub && !local() && !previewContext()) {
      <section id="settings-github" class="settings-section" aria-labelledby="github-title">
        <h2 id="github-title" tabindex="-1">GitHub repository</h2>
        @if (account?.user()?.id === selected.owner_id) {
          <dp-project-github-panel [api]="projectGitHub" [projectId]="selected.id" [userId]="selected.owner_id" />
        } @else {
          <p class="muted">Only the project owner can manage the GitHub repository.</p>
        }
      </section>
    }
    <section id="settings-ai" class="settings-section" aria-labelledby="ai-title">
      <h2 id="ai-title" tabindex="-1">AI connections</h2>
      <p class="muted">Manage AI connections, model selection and text editing for this project.</p>
      @if (!local()) {
        <p class="settings-notice">AI connection setup and access management are available in local development.</p>
      } @else {
        <section class="settings-subsection" aria-labelledby="ai-general-title">
          <h3 id="ai-general-title">General</h3>
          <dp-codex-model-picker [projectId]="selected.id" />
          <dp-project-text-settings [projectId]="selected.id" />
        </section>
        <section class="settings-subsection" aria-labelledby="ai-initialization-title">
          <h3 id="ai-initialization-title">Initialization</h3>
          @if (previewContext(); as preview) {
            <p class="settings-notice">To view project connections or connect AI, <a [href]="preview.mainUrl">open the main workspace</a>.</p>
          } @else {
            <details [open]="preferences.initializationExpanded()" (toggle)="rememberInitialization($event)">
              <summary>Setup guide</summary>
              <div class="settings-subsection-content">
                @if (preferences.initializationExpanded()) {
                  <dp-connections [inline]="true" [project]="selected" [refreshVersion]="refreshVersion()" />
                }
              </div>
            </details>
          }
        </section>
      }
    </section>
    <section id="settings-tool-permissions" class="settings-section" aria-labelledby="tool-permissions-title">
      <h2 id="tool-permissions-title" tabindex="-1">Tool permissions</h2>
      <p class="muted">These permissions apply to this project.</p>
      @if (!local()) {
        <p class="settings-notice">Tool permission settings are available in local development.</p>
      } @else {
        <dp-project-tool-permissions [projectId]="selected.id" />
      }
    </section>
    <section class="settings-section" aria-labelledby="project-delete-title">
      <h2 id="project-delete-title">Delete project</h2>
      <p class="muted">Permanently remove this project, its stories and notes.</p>
      <button type="button" class="danger" [disabled]="busy()" (click)="projectAction.emit('delete')">Delete project</button>
    </section>
    }
    </div>
  `,
  styleUrl: './settings-layout.css',
  styles: [`
    .project-settings-heading { margin-block-end: 24px; overflow-wrap: anywhere; }
    p { line-height: 1.7; margin-bottom: 18px; overflow-wrap: anywhere; }
    fieldset { display: flex; flex-wrap: wrap; gap: 24px; border: 0; padding: 0; margin: 20px 0 0; }
    .codex-stat-options { flex-flow: column nowrap; align-items: flex-start; gap: 8px; }
    .notification-enable { margin-block-end: 24px; }
    .notification-types {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px clamp(12px, 3vw, 24px);
      min-inline-size: 0;
      max-inline-size: 28rem;
      margin-block-start: 0;
    }
    .labeled-toggle { display: flex; align-items: center; gap: 8px; }
    .labeled-toggle label { min-inline-size: 0; overflow-wrap: anywhere; }
    .notification-types:disabled label { cursor: default; }
    .settings-notice + .notification-types, .notification-test-status.settings-notice { margin-block-start: 8px; }
    .notification-test-button { margin-block-start: 16px; }
    legend { margin-bottom: 12px; font-weight: 500; }
    label { display: flex; align-items: center; gap: 8px; }
    label:not(.switch-control) { cursor: pointer; }
    input { width: auto; margin: 0; accent-color: var(--accent); }
    .settings-notice { padding: 16px; border-radius: 8px; background: var(--raised); }
    .settings-subsection { margin-top: 24px; padding-top: 24px; border-top: 1px solid var(--border); }
    .settings-subsection h3 { margin: 0 0 16px; font-size: 16px; font-weight: 500; }
    .timestamp-options { display: flex; flex-wrap: wrap; gap: 12px 24px; }
    .timestamp-options label { display: grid; flex: 1 1 10rem; max-width: 14rem; min-width: 0; }
    .timestamp-options select { width: 100%; }
    .timestamp-options + label.switch-control { margin-block-start: 16px; }
    #current-year-help { margin: 4px 0 0; margin-inline-start: calc(var(--switch-track-width) + var(--switch-label-gap)); }
    dp-codex-model-picker:not(:empty) { margin-bottom: 20px; }
    .settings-subsection summary { cursor: pointer; }
    .settings-subsection summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 3px; }
    .settings-subsection-content { padding-top: 20px; }
  `],
})
export class SettingsPage {
  readonly busy = input(false);
  readonly projectAction = output<'rename' | 'delete'>();

  readonly preferences = inject(SettingsPreferences);
  protected readonly previewContext = inject(PREVIEW_CONTEXT);
  protected readonly projectGitHub = inject(PROJECT_GITHUB, { optional: true });
  protected readonly account = inject(AUTH, { optional: true });
  protected readonly dateFormatOptions = dateFormatOptions;
  protected readonly timeFormatOptions = timeFormatOptions;
  readonly browserNotifications = inject(BrowserNotifications);
  protected readonly notificationKinds: { key: BrowserNotificationKind; label: string }[] = [
    { key: 'question', label: 'Questions' },
    { key: 'approval', label: 'Approval requests' },
    { key: 'failure', label: 'Failed runs' },
    { key: 'review', label: 'Cards ready for review' },
  ];
  protected readonly notificationTestStatus = signal('');
  protected readonly notificationPermissionPending = signal(false);
  private notificationTestRequest = 0;
  protected readonly codexStatOptions = codexStatOptions;

  rememberInitialization(event: Event): void {
    this.preferences.setInitializationExpanded((event.target as HTMLDetailsElement).open);
  }

  readonly sectionChanged = output<SettingsSection>();
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private container: HTMLElement | null = null;
  private navigation: { section: SettingsSection; top: number; scrolling: boolean } | null = null;

  scrollToSection(section: SettingsSection, behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'): void {
    const container = this.container;
    const target = this.host.querySelector('#settings-' + section);
    if (!container || !target) return;
    const firstSection = this.projectScope() ? 'general' : 'appearance';
    const top = section === firstSection ? 0 : Math.max(0, Math.min(container.scrollHeight - container.clientHeight,
      container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top - 24));
    this.navigation = { section, top, scrolling: behavior === 'smooth' };
    this.sectionChanged.emit(section);
    if (Math.abs(container.scrollTop - top) <= 2) this.navigation.scrolling = false;
    container.scrollTo({ top, behavior });
  }

  constructor() {
    afterNextRender(() => {
      const container = this.host.closest<HTMLElement>('.workspace-content');
      const entries = this.projectScope() ? projectSettingsSections : globalSettingsSections;
      const sections = entries.flatMap(({ id }) => {
        const heading = this.host.querySelector<HTMLElement>('#' + id + '-title');
        return heading ? [{ id, heading }] : [];
      });
      if (!container || !sections.length) return;
      this.container = container;
      this.scrollToSection(this.initialSection(), 'instant');
      if (this.initialSection() !== sections[0].id) {
        sections.find(section => section.id === this.initialSection())?.heading.focus({ preventScroll: true });
      }
      const updateSection = () => {
        // Keep explicit navigation selected through animation and at clamped destinations.
        if (this.navigation) {
          if (this.navigation.scrolling || Math.abs(container.scrollTop - this.navigation.top) <= 2) return;
          this.navigation = null;
        }
        const threshold = container.getBoundingClientRect().top + 48;
        const scrollable = container.scrollHeight > container.clientHeight + 1;
        const atBottom = scrollable && container.scrollTop + container.clientHeight >= container.scrollHeight - 2;
        const current = atBottom ? sections.at(-1)! : sections.filter(section => section.heading.getBoundingClientRect().top <= threshold).at(-1) ?? sections[0];
        this.sectionChanged.emit(current.id);
      };
      const finishNavigation = () => {
        if (this.navigation) this.navigation.scrolling = false;
        updateSection();
      };
      const interruptNavigation = () => { this.navigation = null; };
      const scrollKey = (event: KeyboardEvent) => {
        if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) interruptNavigation();
      };
      container.addEventListener('scroll', updateSection, { passive: true });
      container.addEventListener('scrollend', finishNavigation);
      container.addEventListener('wheel', interruptNavigation, { passive: true });
      container.addEventListener('touchstart', interruptNavigation, { passive: true });
      container.addEventListener('pointerdown', interruptNavigation, { passive: true });
      container.addEventListener('keydown', scrollKey);
      const observer = new ResizeObserver(updateSection);
      observer.observe(container);
      this.host.querySelectorAll('.settings-section').forEach(section => observer.observe(section));
      updateSection();
      this.destroyRef.onDestroy(() => {
        container.removeEventListener('scroll', updateSection);
        container.removeEventListener('scrollend', finishNavigation);
        container.removeEventListener('wheel', interruptNavigation);
        container.removeEventListener('touchstart', interruptNavigation);
        container.removeEventListener('pointerdown', interruptNavigation);
        container.removeEventListener('keydown', scrollKey);
        this.container = null;
        observer.disconnect();
      });
    });
  }

  readonly theme = input.required<'light' | 'dark'>();
  readonly initialSection = input<SettingsSection>('appearance');
  readonly themeChanged = output<'light' | 'dark'>();
  readonly projectScope = input(false);
  readonly project = input<Project | null>(null);
  readonly local = input(false);
  readonly refreshVersion = input(0);

  protected sendTestNotification(): void {
    const request = ++this.notificationTestRequest;
    this.notificationTestStatus.set('');
    this.browserNotifications.sendTest(status => {
      if (request === this.notificationTestRequest) this.notificationTestStatus.set(status);
    });
  }

  protected async toggleNotifications(enabled: boolean): Promise<void> {
    if (this.notificationPermissionPending()) return;
    this.notificationTestRequest++;
    this.notificationTestStatus.set('');
    this.notificationPermissionPending.set(true);
    try {
      await this.browserNotifications.setEnabled(enabled);
    } finally {
      this.notificationPermissionPending.set(false);
    }
  }
}
