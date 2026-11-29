import { afterNextRender, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { Project } from '../core/models';
import { ConnectionsPanel } from './connections-panel';
import { ProjectToolPermissions } from './project-tool-permissions';
import { ProjectTextSettings } from './project-text-settings';
import { CodexModelPicker } from './codex-model-picker';
import { codexStatOptions, dateFormatOptions, SettingsPreferences, timeFormatOptions } from '../core/settings-preferences';
import { FormsModule } from '@angular/forms';
import { MarkdownLabel } from './card-references';
import { BrowserNotifications, type BrowserNotificationKind } from '../core/browser-notifications';

export type SettingsSection = 'appearance' | 'notifications' | 'ai' | 'tool-permissions';

@Component({
  selector: 'dp-settings-page',
  imports: [ConnectionsPanel, ProjectToolPermissions, ProjectTextSettings, CodexModelPicker, FormsModule, MarkdownLabel],
  template: `
    <div class="settings-options">
    <div id="settings-project-selector" class="settings-project-selector" [class.is-stuck]="projectSelectorStuck()">
      <h2 id="settings-project-title">Project</h2>
      <select id="settings-project" [ngModel]="project()?.id || ''" [disabled]="busy() || !projects().length"
        (ngModelChange)="chooseProject($event)" aria-labelledby="settings-project-title">
        @if (!project()) { <option value="" disabled>{{projects().length ? 'Select a project' : 'No active projects'}}</option> }
        @for (entry of projects(); track entry.id) { <option [value]="entry.id">{{entry.name | markdownLabel}}</option> }
      </select>
    </div>
    <section #appearance id="settings-appearance" class="settings-section" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>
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
      </section>
      @if (local()) {
        <section class="settings-subsection" aria-labelledby="appearance-codex-stats-title">
          <h3 id="appearance-codex-stats-title">Codex stats</h3>
          <fieldset aria-label="Stats to show">
            @for (stat of codexStatOptions; track stat.key) {
              <label><input #visible type="checkbox" [checked]="preferences.codexStatsVisibility()[stat.key]"
                (change)="preferences.setCodexStatVisible(stat.key, visible.checked)" /> {{ stat.label }}</label>
            }
          </fieldset>
        </section>
      }
    </section>
    <section #ai id="settings-ai" class="settings-section" aria-labelledby="ai-title">
      <h2 id="ai-title">AI connections</h2>
      <p class="muted">Manage AI connections, model selection and text editing for the project selected above.</p>
      @if (!local()) {
        <p class="settings-notice">AI connection setup and access management are available in local development.</p>
      } @else if (project(); as selected) {
        <section class="settings-subsection" aria-labelledby="ai-general-title">
          <h3 id="ai-general-title">General</h3>
          <dp-codex-model-picker [projectId]="selected.id" />
          <dp-project-text-settings [projectId]="selected.id" />
        </section>
        <section class="settings-subsection" aria-labelledby="ai-initialization-title">
          <h3 id="ai-initialization-title">Initialization</h3>
          <details [open]="preferences.initializationExpanded()" (toggle)="rememberInitialization($event)">
            <summary>Setup guide</summary>
            <div class="settings-subsection-content">
              <dp-connections [inline]="true" [project]="selected" [refreshVersion]="refreshVersion()" />
            </div>
          </details>
        </section>
      } @else {
        <p class="settings-notice">Select a project above to connect AI. If no projects are available, use Go back to create one.</p>
      }
    </section>
    <section #notifications id="settings-notifications" class="settings-section" aria-labelledby="notifications-title">
      <h2 id="notifications-title">Notifications</h2>
      <fieldset class="notification-test-actions" aria-describedby="notification-test-help">
        <legend>Test notifications</legend>
        @for (kind of notificationKinds; track kind.key) {
          <button type="button" class="secondary" (click)="sendTestNotification(kind.key)">{{ kind.testLabel }}</button>
        }
      </fieldset>
      <p id="notification-test-help" class="muted">Enable browser notifications below, then send a sample from this tab.</p>
      <div role="status" [class.settings-notice]="notificationTestStatus()">{{ notificationTestStatus() }}</div>
      <p class="muted">Get browser notifications for DevPilot activity whenever the app is open. These preferences apply across all projects on this device.</p>
      <label class="notification-enable"><input #enabled type="checkbox" [checked]="browserNotifications.preferences().enabled"
        (change)="toggleNotifications(enabled)" /> Enable browser notifications</label>
      <p class="settings-notice" role="status">{{ browserNotifications.status() }}</p>
      <fieldset aria-label="Notification types">
        @for (kind of notificationKinds; track kind.key) {
          <label><input #kindEnabled type="checkbox" [checked]="browserNotifications.preferences()[kind.key]"
            [disabled]="!browserNotifications.preferences().enabled" (change)="browserNotifications.setKindEnabled(kind.key, kindEnabled.checked)" /> {{ kind.label }}</label>
        }
      </fieldset>
    </section>
    <section id="settings-tool-permissions" class="settings-section" aria-labelledby="tool-permissions-title">
      <h2 id="tool-permissions-title" tabindex="-1">Tool permissions</h2>
      <p class="muted">These permissions apply to the project selected above.</p>
      @if (!local()) {
        <p class="settings-notice">Tool permission settings are available in local development.</p>
      } @else if (project(); as selected) {
        <dp-project-tool-permissions [projectId]="selected.id" />
      } @else {
        <p class="settings-notice">Select a project above to manage tool permissions. If no projects are available, use Go back to create one.</p>
      }
    </section>
    </div>
  `,
  styles: [`
    :host { display: block; min-height: 100%; }
    h2 { margin: 0 0 16px; font-size: 20px; }
    /* Keep the initial gap in the content, so the sticky edge is the scrollport's top. */
    .settings-options { min-width: 0; width: 100%; max-width: 1902px; padding: calc(var(--settings-top-spacing, 37px) + 2px) 8px 2px 2px; }
    .settings-project-selector { position: sticky; top: var(--settings-sticky-top, 0px); z-index: 5; display: grid; grid-template-columns: auto minmax(0, 360px); align-items: center; gap: 8px 16px; padding: 16px; margin-bottom: 24px; border: 1px solid var(--border); border-radius: 12px; background: var(--panel); box-shadow: var(--shadow); }
    .settings-project-selector { box-sizing: border-box; width: 50%; margin-left: 0; margin-right: auto; grid-template-columns: auto minmax(0, 1fr); gap: 16px; }
    .settings-project-selector.is-stuck { border-top-left-radius: 0; border-top-right-radius: 0; }
    .settings-project-selector select { min-width: 0; width: min(calc(100% - 16px), 240px); justify-self: end; margin-right: 16px; }
    .settings-section { padding: 24px; margin-bottom: 24px; border: 1px solid var(--border); border-radius: 12px; background: var(--panel); }
    p { line-height: 1.7; margin-bottom: 18px; overflow-wrap: anywhere; }
    fieldset { display: flex; flex-wrap: wrap; gap: 24px; border: 0; padding: 0; margin: 20px 0 0; }
    .notification-test-actions { gap: 8px; margin: 0 0 8px; }
    .notification-enable { flex-direction: row; }
    .notification-enable input { flex-shrink: 0; padding: 0; }
    legend { margin-bottom: 12px; font-weight: 500; }
    label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
    input { width: auto; margin: 0; accent-color: var(--accent); }
    .settings-notice { padding: 16px; border-radius: 8px; background: var(--raised); }
    .settings-subsection { margin-top: 24px; padding-top: 24px; border-top: 1px solid var(--border); }
    .settings-subsection h3 { margin: 0 0 16px; font-size: 16px; font-weight: 500; }
    .timestamp-options { display: flex; flex-wrap: wrap; gap: 12px 24px; }
    .timestamp-options label { display: grid; flex: 1 1 10rem; max-width: 14rem; min-width: 0; }
    .timestamp-options select { width: 100%; }
    dp-codex-model-picker:not(:empty) { margin-bottom: 20px; }
    .settings-project-selector h2 { margin: 0; padding-left: 8px; }
    .settings-subsection summary { cursor: pointer; }
    .settings-subsection summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 3px; }
    .settings-subsection-content { padding-top: 20px; }
    @media (max-width: 600px) {
      .settings-section { padding: 12px; }
      .settings-project-selector h2 { padding-left: 0; }
      .settings-project-selector { padding-left: 12px; }
    }
  `],
})
export class SettingsPage {
  readonly projectSelectorStuck = signal(false);
  readonly projects = input<Project[]>([]);
  readonly busy = input(false);
  readonly projectChanged = output<string>();

  chooseProject(id: string): void {
    if (!this.busy() && id !== this.project()?.id && this.projects().some(project => project.id === id)) this.projectChanged.emit(id);
  }

  readonly preferences = inject(SettingsPreferences);
  protected readonly dateFormatOptions = dateFormatOptions;
  protected readonly timeFormatOptions = timeFormatOptions;
  readonly browserNotifications = inject(BrowserNotifications);
  protected readonly notificationKinds: { key: BrowserNotificationKind; label: string; testLabel: string }[] = [
    { key: 'question', label: 'Questions', testLabel: 'Test question' },
    { key: 'approval', label: 'Approval requests', testLabel: 'Test approval request' },
    { key: 'failure', label: 'Failed runs', testLabel: 'Test failed run' },
    { key: 'review', label: 'Cards ready for review', testLabel: 'Test ready for review' },
  ];
  protected readonly notificationTestStatus = signal('');
  private notificationTestRequest = 0;
  protected readonly codexStatOptions = codexStatOptions;

  rememberInitialization(event: Event): void {
    this.preferences.setInitializationExpanded((event.target as HTMLDetailsElement).open);
  }

  readonly sectionChanged = output<SettingsSection>();
  private readonly destroyRef = inject(DestroyRef);
  private container: HTMLElement | null = null;
  private navigation: { section: SettingsSection; top: number; scrolling: boolean } | null = null;

  scrollToSection(section: SettingsSection, behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'): void {
    const container = this.container;
    const target = document.getElementById('settings-' + section);
    if (!container || !target) return;
    const top = section === 'appearance' ? 0 : Math.max(0, Math.min(container.scrollHeight - container.clientHeight,
      container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top - this.projectSelectorHeight() - 24));
    this.navigation = { section, top, scrolling: behavior === 'smooth' };
    this.sectionChanged.emit(section);
    container.scrollTo({ top, behavior });
  }

  constructor() {
    afterNextRender(() => {
      const container = document.querySelector<HTMLElement>('.workspace-content');
      const sections = (['appearance', 'notifications', 'ai', 'tool-permissions'] as const).map(id => ({ id, heading: document.getElementById(id + '-title') }));
      if (!container || sections.some(section => !section.heading)) return;
      this.container = container;
      this.scrollToSection(this.initialSection(), 'instant');
      if (this.initialSection() !== 'appearance') {
        sections.find(section => section.id === this.initialSection())?.heading?.focus({ preventScroll: true });
      }
      const updateSection = () => {
        const selector = document.getElementById('settings-project-selector');
        const stickyTop = selector ? parseFloat(getComputedStyle(selector).top) || 0 : 0;
        this.projectSelectorStuck.set(!!selector && container.scrollTop > 0
          && selector.getBoundingClientRect().top <= container.getBoundingClientRect().top + container.clientTop + stickyTop + 0.5);
        // Keep explicit navigation selected through animation and at clamped destinations.
        if (this.navigation) {
          if (this.navigation.scrolling || Math.abs(container.scrollTop - this.navigation.top) <= 2) return;
          this.navigation = null;
        }
        const threshold = container.getBoundingClientRect().top + this.projectSelectorHeight() + 48;
        const scrollable = container.scrollHeight > container.clientHeight + 1;
        const atBottom = scrollable && container.scrollTop + container.clientHeight >= container.scrollHeight - 2;
        const current = atBottom ? sections.at(-1)! : sections.filter(section => section.heading!.getBoundingClientRect().top <= threshold).at(-1) ?? sections[0];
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
      const selector = document.getElementById('settings-project-selector');
      if (selector) observer.observe(selector);
      container.querySelectorAll('.settings-section').forEach(section => observer.observe(section));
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
  private projectSelectorHeight(): number {
    const selector = document.getElementById('settings-project-selector');
    return selector ? selector.offsetHeight + (parseFloat(getComputedStyle(selector).top) || 0) : 0;
  }
  readonly initialSection = input<SettingsSection>('appearance');
  readonly themeChanged = output<'light' | 'dark'>();
  readonly project = input<Project | null>(null);
  readonly local = input(false);
  readonly refreshVersion = input(0);

  protected sendTestNotification(kind: BrowserNotificationKind): void {
    const request = ++this.notificationTestRequest;
    this.browserNotifications.sendTest(kind, status => {
      if (request === this.notificationTestRequest) this.notificationTestStatus.set(status);
    });
  }

  async toggleNotifications(control: HTMLInputElement): Promise<void> {
    this.notificationTestRequest++;
    this.notificationTestStatus.set('');
    await this.browserNotifications.setEnabled(control.checked);
    control.checked = this.browserNotifications.preferences().enabled;
  }
}
