import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { Item } from '../core/models';
import { CardText } from './card-references';
import { WorkflowSummary } from './workflow-summary';

/** Board and reference tooltip use the same small-card presentation. */
@Component({
  selector: 'dp-board-card-content',
  imports: [DatePipe, TitleCasePipe, CardText, WorkflowSummary],
  host: { style: 'display: contents' },
  template: `
    <div class="card-meta">
      <span class="type-label" [attr.data-type]="item().type"><span>{{symbol()}}</span>{{item().type}}</span>
      <span class="item-code">#{{item().card_number}}</span>
    </div>
    <h3><dp-card-text [markdown]="true" [text]="item().title" [links]="!preview()" /></h3>
    <ng-content />
    @if (item().description) {<p><dp-card-text [markdown]="true" [text]="item().description" [links]="!preview()" /></p>}
    <dp-workflow-summary [item]="item()" />
    <footer>
      <span class="priority" [attr.data-priority]="item().priority"><span class="priority-bars"><i></i><i></i><i></i></span>{{item().priority | titlecase}}</span>
      <span class="card-date" [attr.title]="item().created_at | date:'EEEE, MMMM d, y · HH:mm:ss z'">{{item().created_at | date:dateFormat()}}</span>
    </footer>
  `,
})
export class BoardCardContent {
  readonly item = input.required<Item>();
  readonly preview = input(false);
  symbol(): string { return { bug: '⊗', idea: '✧', feature: '◇', task: '□' }[this.item().type]; }
  dateFormat(): string {
    const created = new Date(this.item().created_at);
    return created.toDateString() === new Date().toDateString() ? 'HH:mm' : 'MMM d';
  }
}
