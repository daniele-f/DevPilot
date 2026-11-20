import { CardText } from './card-references';
import { Component, ElementRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { PREVIEW_CHECKLIST, PREVIEW_CONTEXT, PreviewChecklistValue } from '../core/preview-context';
import { Icon } from './icon';
import { PreviewPreferences } from '../core/preview-preferences';

@Component({
  selector: 'dp-preview-checklist',
  imports: [CardText, Icon],
  template: `
    @if (context(); as preview) {
      <section #panel popover="manual" class="checklist" [class.on-left]="atLeft()" [class.minimized]="minimized()"
        (keydown)="$event.stopPropagation()" (wheel)="$event.stopPropagation()"
        [attr.aria-label]="'Acceptance checklist for preview #' + preview.cardNumber">
        <header>
          <button type="button" class="heading" (click)="toggleMinimized()"
            [attr.aria-expanded]="!minimized()" aria-controls="preview-checklist-body"
            [attr.title]="minimized() ? 'Restore checklist' : 'Minimize checklist'">
            Acceptance <span>{{completed()}}/{{value()?.criteria?.length ?? 0}}</span>
          </button>
          @if (!sidePanelOpen()) {
          <button type="button" class="icon-button" (click)="switchSide()"
            [attr.aria-label]="atLeft() ? 'Move checklist to bottom-right' : 'Move checklist to bottom-left'"
            [attr.title]="atLeft() ? 'Move to bottom-right' : 'Move to bottom-left'">
            <dp-icon [name]="atLeft() ? 'dock-right' : 'dock-left'" />
          </button>
          }
          <button type="button" class="icon-button" (click)="toggleMinimized()"
            [attr.aria-label]="minimized() ? 'Restore checklist' : 'Minimize checklist'"
            [attr.title]="minimized() ? 'Restore checklist' : 'Minimize checklist'">
            <dp-icon [name]="minimized() ? 'plus' : 'minimise'" [class.lowered]="!minimized()" />
          </button>
        </header>
        <div id="preview-checklist-body" [hidden]="minimized()" class="body">
          <p class="source">Source story #{{preview.cardNumber}}</p>
          @if (loadError()) {
            <p role="alert">{{loadError()}} <button type="button" (click)="refresh()">Retry</button></p>
          } @else if (!value()) {
            <p role="status">Loading checklist…</p>
          }
          @if (value(); as checklist) {
            @for (entry of checklist.criteria; track $index; let index = $index) {
              <label [class.completed]="entry.completed">
                <input type="checkbox" [checked]="entry.completed" [disabled]="saving() || !!loadError()"
                  [class.checked-by-codex]="entry.completed && entry.checked_by === 'codex'"
                  (change)="toggle(index, $event)" />
                <span><dp-card-text [text]="entry.text" /></span>
              </label>
            } @empty {
              <p>No acceptance criteria on this story yet.</p>
            }
          }
          @if (saving()) { <p role="status">Saving to main project…</p> }
          @if (saveError()) { <p role="alert">{{saveError()}}</p> }
        </div>
      </section>
    }
  `,
  styles: `
    .checklist { position: fixed; inset: auto; right: max(16px, env(safe-area-inset-right));
      bottom: max(16px, env(safe-area-inset-bottom)); margin: 0; padding: 0;
      width: 340px; max-width: calc(100vw - 32px); max-height: calc(100dvh - 32px);
      border: 1px solid var(--border); border-radius: 10px; background: var(--panel);
      color: var(--text); box-shadow: var(--shadow-compact); overflow: auto; overscroll-behavior: contain; }
    .checklist.on-left { right: auto; left: max(16px, env(safe-area-inset-left)); }
    .checklist.minimized { width: max-content; }
    .minimized header { gap: 4px; padding: 4px; }
    .minimized .heading { flex: 0 1 auto; padding: 0 6px; }
    .checklist::backdrop { display: none; }
    header { display: flex; align-items: center; gap: 6px; padding: 8px; }
    button { cursor: pointer; color: var(--text); background: transparent; border: 1px solid var(--border);
      border-radius: 5px; min-width: 32px; min-height: 32px; font: inherit; }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .heading { flex: 1; border: 0; text-align: left; font-size: 14px; font-weight: 650; }
    .heading span { font-weight: 400; margin-left: 6px; }
    .icon-button { display: grid; place-items: center; flex-shrink: 0; width: 32px; height: 32px; padding: 0; }
    .lowered { transform: translateY(4px); }
    .body { padding: 0 12px 12px; max-height: min(50dvh, 420px); overflow: auto; overscroll-behavior: contain; font-size: 13px; }
    .source { opacity: .7; margin-top: 0; }
    label { display: flex; flex-direction: row; align-items: center; gap: 9px; padding: 10px;
      border: 1px solid var(--border); border-radius: 6px; background: var(--raised);
      cursor: pointer; line-height: 1.5; }
    label + label { margin-top: 8px; }
    label:hover, label:focus-within { background: var(--hover); border-color: var(--accent); }
    label span { overflow-wrap: anywhere; min-width: 0; }
    input[type="checkbox"] { flex-shrink: 0; width: 17px; height: 17px; padding: 0; margin: 0; accent-color: var(--accent); }
    input[type="checkbox"].checked-by-codex { accent-color: var(--ai-author); }
    .completed span { text-decoration: line-through; opacity: .7; }
    p { line-height: 1.5; overflow-wrap: anywhere; }
  `,
})
export class PreviewChecklist {
  readonly context = inject(PREVIEW_CONTEXT);
  private readonly api = inject(PREVIEW_CHECKLIST);
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly preferences = inject(PreviewPreferences);
  readonly left = this.preferences.checklistLeft.asReadonly();
  readonly sidePanelOpen = input(false);
  readonly atLeft = computed(() => this.sidePanelOpen() || this.left());
  readonly minimized = this.preferences.checklistMinimized.asReadonly();
  readonly saving = signal(false);
  readonly value = signal<PreviewChecklistValue | null>(null);
  readonly loadError = signal('');
  readonly saveError = signal('');
  readonly completed = computed(() => this.value()?.criteria.filter(entry => entry.completed).length ?? 0);
  private version = 0;

  switchSide(): void {
    if (!this.sidePanelOpen()) this.preferences.set('checklistLeft', !this.left());
  }

  toggleMinimized(): void {
    this.preferences.set('checklistMinimized', !this.minimized());
  }

  constructor() {
    effect(onCleanup => {
      const preview = this.context();
      this.version++;
      this.value.set(null);
      this.loadError.set('');
      this.saveError.set('');
      if (!preview) return;
      let active = true;
      let timer: ReturnType<typeof setTimeout>;
      const poll = async () => {
        await this.refresh();
        if (active) timer = setTimeout(() => void poll(), 3000);
      };
      // Only preview identity should restart this effect, not refresh/save state.
      untracked(() => void poll());
      onCleanup(() => { active = false; this.version++; clearTimeout(timer); });
    });
    effect(() => {
      const element = this.panel()?.nativeElement;
      if (element && !element.matches(':popover-open')) element.showPopover();
    });
  }

  async refresh(): Promise<void> {
    if (this.saving() || !this.context()) return;
    const version = ++this.version;
    try {
      const value = await this.api.read();
      if (version !== this.version) return;
      this.value.set(value);
      this.loadError.set('');
    } catch {
      if (version === this.version) this.loadError.set('Could not load the source checklist.');
    }
  }

  async toggle(index: number, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const completed = input.checked;
    const value = this.value();
    // Keep the checkbox at its saved state until the main project confirms it.
    input.checked = value?.criteria[index]?.completed ?? false;
    if (!value || this.saving()) return;
    const version = ++this.version;
    this.saving.set(true);
    this.saveError.set('');
    try {
      const saved = await this.api.update({ index, completed, revision: value.revision });
      if (version === this.version) this.value.set(saved);
    } catch {
      if (version === this.version) this.saveError.set('Could not confirm the save. The checklist may have changed or the connection failed. Review the refreshed list and try again.');
    } finally {
      this.saving.set(false);
    }
    await this.refresh();
  }
}
