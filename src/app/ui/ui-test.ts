import { Component, inject, signal } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { IconToggle } from './icon-toggle';
import { SwitchControl } from './switch-control';
import { UiTestLaneMotion } from './ui-test-lane-motion';

type ExampleColumn = 'first' | 'second';

@Component({
  selector: 'app-root',
  imports: [IconToggle, SwitchControl, UiTestLaneMotion],
  template: `
    <main>
      <a href="/ui-showcase#showcase-fields">Back to UI Showcase</a>
      <h1>UI Test</h1>
      <nav class="test-links" aria-label="UI Test sections">
        <a href="#loading-dots">Loading dots</a>
        <a href="#lane-animations">Lane animations</a>
        <a href="#on-off-controls">On/off controls</a>
      </nav>
      <section id="loading-dots" class="dots-comparison" [class.dots-paused]="dotsPaused()" aria-labelledby="loading-dots-title">
        <h2 id="loading-dots-title">Loading dots</h2>
        <p>Compare the current reveal with three alternatives using the same loading message.</p>
        <button type="button" class="secondary dots-playback" (click)="dotsPaused.set(!dotsPaused())">
          {{ dotsPaused() ? 'Resume animations' : 'Pause animations' }}
        </button>
        <p class="dots-reduced-motion">The examples stay still when reduced motion is enabled.</p>
        <dl class="dots-examples">
          @for (example of dotExamples; track example.id) {
            <div class="dots-example">
              <dt>{{ example.label }}</dt>
              <dd>
                @if (example.id === 'current') {
                  Loading changes<span class="loading-dots" aria-hidden="true">&hellip;</span>
                } @else {
                  Loading changes<span class="loading-dots loading-dots--staggered"
                    [class]="'loading-dots--' + example.id" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
                }
              </dd>
            </div>
          }
        </dl>
      </section>
      <dp-ui-test-lane-motion />
      <section id="on-off-controls" class="control-comparison" aria-labelledby="on-off-title">
      <h2 id="on-off-title">On/off controls</h2>
      <p>Change any control to swap the On and Off columns. The examples use demo data.</p>
      <table class="examples" aria-label="On and off control comparison">
        <thead>
          <tr>
            <th scope="col">Control</th>
            @for (column of columns; track column) {
              <th scope="col">{{ onColumn() === column ? 'On' : 'Off' }}</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (example of examples; track example.id) {
            <tr>
              <th scope="row">{{ example.label }}</th>
              @for (column of columns; track column) {
                @let enabled = onColumn() === column;
                <td>
                  @switch (example.id) {
                    @case ('checkbox') {
                      <label class="option">
                        <input #checkbox type="checkbox" [checked]="enabled" (change)="setEnabled(column, checkbox.checked)" />
                        Notifications
                      </label>
                    }
                    @case ('switch') {
                      <label dpSwitch [checked]="enabled" (checkedChange)="setEnabled(column, $event)">Notifications</label>
                    }
                    @case ('toggle') {
                      <button type="button" class="secondary toggle-button" [attr.aria-pressed]="enabled"
                        (click)="setEnabled(column, !enabled)">Notifications</button>
                    }
                    @case ('status') {
                      <button type="button" class="secondary status-button" [attr.aria-pressed]="enabled"
                        (click)="setEnabled(column, !enabled)">
                        Notifications <span aria-hidden="true">{{ enabled ? 'On' : 'Off' }}</span>
                      </button>
                    }
                    @case ('icon') {
                      <button dpIconToggle label="Notifications" [pressed]="enabled"
                        (click)="setEnabled(column, !enabled)"></button>
                    }
                    @default {
                      @let segmented = example.id === 'segments';
                      <fieldset class="choice" [class.segments]="segmented" aria-label="Notifications">
                        @for (choice of choices; track choice.label) {
                          <label class="option">
                            <input type="radio" [class.sr-only]="segmented" [name]="example.id + '-' + column"
                              [checked]="enabled === choice.enabled" (change)="setEnabled(column, choice.enabled)" />
                            <span>{{ choice.label }}</span>
                          </label>
                        }
                      </fieldset>
                    }
                  }
                </td>
              }
            </tr>
          }
        </tbody>
      </table>
      </section>
    </main>
  `,
  styles: [`
    main { width: min(100%, 64rem); margin-inline: auto; padding: clamp(1rem, 4vw, 3rem); }
    h1 { margin-block: 1.25rem 0.5rem; font-size: clamp(1.75rem, 5vw, 2.75rem); }
    .test-links { display: flex; flex-wrap: wrap; gap: 0.75rem 1.25rem; margin-block-end: 2rem; }
    .dots-comparison { margin-block-end: 2.5rem; }
    .dots-playback { display: none; }
    .dots-reduced-motion { color: var(--muted); }
    .dots-examples { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); margin-block: 1rem 0; }
    .dots-example { padding: 0.75rem 1rem; border-block-end: 1px solid var(--border); background: var(--panel); }
    .dots-example dt { font-weight: 600; }
    .dots-example dd { margin: 0.25rem 0 0; }
    @media (prefers-reduced-motion: no-preference) {
      .dots-playback { display: inline-flex; }
      .dots-reduced-motion { display: none; }
      .dots-paused .loading-dots, .dots-paused .loading-dots > span { animation-play-state: paused; }
    }
    .control-comparison { margin-block-start: 2.5rem; }
    .examples { width: 100%; table-layout: fixed; border-collapse: collapse; margin-block-start: 1.5rem; }
    th, td {
      padding: 0.75rem clamp(0.25rem, 2vw, 1rem);
      border-bottom: 1px solid var(--border);
      text-align: start;
      overflow-wrap: anywhere;
    }
    thead { background: var(--raised); }
    th:first-child { width: 27%; }
    td { background: var(--panel); }
    td .secondary { max-inline-size: 100%; white-space: normal; }
    td .switch-control { flex-wrap: wrap; }
    .choice, .option { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
    .choice { min-inline-size: 0; border: 0; margin: 0; padding: 0; }
    .option input:not(.sr-only) { inline-size: 1rem; block-size: 1rem; margin: 0; padding: 0; accent-color: var(--accent); }
    .status-button { flex-wrap: wrap; }
    .status-button span { padding: 0.125rem 0.5rem; border: 1px solid var(--muted); border-radius: 999px; }
    .status-button[aria-pressed="true"] span { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
    .segments { display: inline-flex; flex-wrap: nowrap; gap: 1px; padding: 2px; border: 1px solid var(--muted); border-radius: 7px; }
    .segments span { display: block; padding: 0.375rem clamp(0.35rem, 1.5vw, 0.75rem); border-radius: 4px; cursor: pointer; }
    .segments input:checked + span { background: var(--accent); color: var(--accent-ink); }
    .segments input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: 2px; }
    @media (forced-colors: active) {
      .segments input:checked + span { outline: 1px solid Highlight; outline-offset: -1px; }
      .segments input:focus-visible + span { outline: 2px solid Highlight; outline-offset: 2px; }
    }
  `],
})
export class UiTest {
  protected readonly dotsPaused = signal(false);
  protected readonly dotExamples = [
    { id: 'current', label: 'Current reveal' },
    { id: 'fade', label: 'Staggered fade' },
    { id: 'pulse', label: 'Scaling pulse' },
    { id: 'wave', label: 'Rising wave' },
  ] as const;
  protected readonly columns = ['first', 'second'] as const;
  protected readonly onColumn = signal<ExampleColumn>('first');
  protected readonly examples = [
    { id: 'checkbox', label: 'Checkbox' },
    { id: 'switch', label: 'Switch' },
    { id: 'toggle', label: 'Toggle button' },
    { id: 'radios', label: 'On/Off radios' },
    { id: 'segments', label: 'Segmented choice' },
    { id: 'status', label: 'Status button' },
    { id: 'icon', label: 'Icon toggle' },
  ] as const;
  protected readonly choices = [{ label: 'On', enabled: true }, { label: 'Off', enabled: false }];

  constructor() {
    inject(Title).setTitle('UI Test · DevPilot');
    inject(Meta).addTag({ name: 'robots', content: 'noindex' });
  }

  protected setEnabled(column: ExampleColumn, enabled: boolean): void {
    const otherColumn = column === 'first' ? 'second' : 'first';
    this.onColumn.set(enabled ? column : otherColumn);
  }
}
