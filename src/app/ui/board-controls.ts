import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Icon } from './icon';

const STORY_VIEWS = [
  { id: 'board', label: 'Board' },
  { id: 'list', label: 'List' },
  { id: 'history', label: 'History' },
  { id: 'archive', label: 'Archive' },
] as const;

export type StoryDisplayMode = (typeof STORY_VIEWS)[number]['id'];

@Component({
  selector: 'div[dpStoryViewSwitcher]',
  imports: [Icon],
  host: { class: 'view-tabs', role: 'group', 'aria-label': 'View' },
  template: `
    @for (option of views; track option.id) {
      @if (option.id !== 'history' || showHistory()) {
        <button type="button" [class.active]="view() === option.id" [attr.aria-pressed]="view() === option.id"
          (click)="viewSelected.emit(option.id)"><dp-icon [name]="option.id === 'history' ? 'activity' : option.id" /> {{ option.label }}</button>
      }
    }
  `,
})
export class StoryViewSwitcher {
  readonly views = STORY_VIEWS;
  readonly showHistory = input(false);
  readonly view = input.required<StoryDisplayMode>();
  readonly viewSelected = output<StoryDisplayMode>();
}

@Component({
  selector: 'button[dpReopenLastStory]',
  imports: [Icon],
  host: {
    type: 'button',
    class: 'icon-button',
    'aria-label': 'Reopen last story',
    title: 'Reopen the last story you viewed',
  },
  template: '<dp-icon name="activity" />',
})
export class ReopenLastStoryButton {}

@Component({
  selector: 'label[dpStorySearch]',
  imports: [FormsModule, Icon],
  host: { class: 'search-box' },
  template: `
    <dp-icon name="search" />
    <input type="search" [attr.aria-label]="label()" [placeholder]="placeholder()"
      [ngModel]="query()" (ngModelChange)="queryChange.emit($event)" />
    @if (query()) {
      <button type="button" class="search-clear" aria-label="Clear search" title="Clear search"
        (click)="queryChange.emit('')"><dp-icon name="close" /></button>
    }
  `,
})
export class StorySearch {
  readonly label = input('Search stories');
  readonly placeholder = input('Search...');
  readonly query = input.required<string>();
  readonly queryChange = output<string>();
}

@Component({
  selector: 'div[dpProjectSummary]',
  host: { class: 'project-summary' },
  template: `
    <span><i class="status-dot green" aria-hidden="true"></i>{{ activeCount() }} active stories</span>
    <span class="summary-divider" aria-hidden="true"></span><span>{{ completedCount() }} completed</span>
    <div class="progress-track" role="progressbar" [attr.aria-label]="progressLabel()"
      aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="progress()">
      <span [style.width.%]="progress()"></span>
    </div>
    <span class="progress-value">{{ progress() }}%</span>
  `,
})
export class ProjectSummary {
  readonly activeCount = input.required<number>();
  readonly completedCount = input.required<number>();
  readonly progress = input.required<number>();
  readonly progressLabel = input('Project completion');
}
