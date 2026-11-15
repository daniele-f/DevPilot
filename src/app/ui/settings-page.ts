import { afterNextRender, Component, DestroyRef, inject, input, output } from '@angular/core';
import { Project } from '../core/models';
import { ConnectionsPanel } from './connections-panel';

@Component({
  selector: 'dp-settings-page',
  imports: [ConnectionsPanel],
  template: `
    <div class="settings-options">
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
    </section>
    <section #ai id="settings-ai" class="settings-section" aria-labelledby="ai-title">
      <h2 id="ai-title">AI connections</h2>
      @if (project(); as selected) {
        <p class="settings-project">Selected project: <strong>{{selected.name}}</strong></p>
      }
      <p class="muted">Connections belong to a project. Use Go back to select a different project, then return to Settings to manage its connections.</p>
      @if (!local()) {
        <p class="settings-notice">AI connection setup and access management are available in local development.</p>
      } @else if (project(); as selected) {
        <dp-connections [inline]="true" [project]="selected" [refreshVersion]="refreshVersion()" />
      } @else {
        <p class="settings-notice">Use Go back to create or select a project, then return to Settings to connect AI.</p>
      }
    </section>
    </div>
  `,
  styles: [`
    :host { display: block; min-height: 100%; }
    h2 { margin: 0 0 16px; font-size: 20px; }
    .settings-options { min-width: 0; width: 100%; max-width: 1902px; padding: 2px 8px 2px 2px; }
    .settings-section { padding: 24px; margin-bottom: 24px; border: 1px solid var(--border); border-radius: 12px; background: var(--panel); }
    p { line-height: 1.7; margin-bottom: 18px; overflow-wrap: anywhere; }
    fieldset { display: flex; flex-wrap: wrap; gap: 24px; border: 0; padding: 0; margin: 20px 0 0; }
    legend { margin-bottom: 12px; font-weight: 500; }
    label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
    input { width: auto; margin: 0; accent-color: var(--accent); }
    .settings-notice { padding: 16px; border-radius: 8px; background: var(--raised); }
    @media (max-width: 600px) {
      .settings-section { padding: 12px; }
    }
  `],
})
export class SettingsPage {
  readonly sectionChanged = output<'appearance' | 'ai'>();
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    afterNextRender(() => {
      const container = document.querySelector<HTMLElement>('.workspace-content');
      const ai = document.getElementById('ai-title');
      if (!container || !ai) return;
      const updateSection = () => {
        const threshold = container.getBoundingClientRect().top + container.clientHeight / 4;
        const scrollable = container.scrollHeight > container.clientHeight + 1;
        const atBottom = scrollable && container.scrollTop + container.clientHeight >= container.scrollHeight - 2;
        this.sectionChanged.emit(atBottom || ai.getBoundingClientRect().top <= threshold ? 'ai' : 'appearance');
      };
      container.addEventListener('scroll', updateSection, { passive: true });
      const observer = new ResizeObserver(updateSection);
      observer.observe(container);
      container.querySelectorAll('.settings-section').forEach(section => observer.observe(section));
      updateSection();
      this.destroyRef.onDestroy(() => {
        container.removeEventListener('scroll', updateSection);
        observer.disconnect();
      });
    });
  }

  readonly theme = input.required<'light' | 'dark'>();
  readonly themeChanged = output<'light' | 'dark'>();
  readonly project = input<Project | null>(null);
  readonly local = input(false);
  readonly refreshVersion = input(0);
}
