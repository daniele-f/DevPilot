import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { message } from '../core/store';
import { CardReferences, MarkdownLabel } from './card-references';
import { ErrorNotice } from './error-notice';

@Component({
  selector: 'dp-context-stories',
  imports: [ErrorNotice, MarkdownLabel, NgTemplateOutlet],
  template: `
    <section aria-labelledby="context-stories-heading">
      <h3 id="context-stories-heading">Context stories</h3>
      <p class="muted">{{ itemId() ? 'Codex reads these stories as background on its next turn.' : 'Selected stories will be linked when you create this story.' }}</p>
      @if (linkedStories().length || unavailableDraftLinks().length) {
        <ul aria-label="Linked stories">
          @for (story of linkedStories(); track story.id) {
            <li>
              <ng-template #storyLabel>
                #{{ story.card_number }} {{ story.title | markdownLabel }} @if (story.archived_at) { <span class="muted">(Archived)</span> }
              </ng-template>
              @if (itemId()) {
                <button type="button" class="text-button story-title" (click)="references.requested.next(story)">
                  <ng-container [ngTemplateOutlet]="storyLabel" />
                </button>
              } @else {
                <span class="story-title"><ng-container [ngTemplateOutlet]="storyLabel" /></span>
              }
              <button type="button" class="text-button" [attr.aria-label]="'Remove context link to #' + story.card_number"
                [disabled]="busy()" (click)="changeLink(story.id, false, search, story.card_number)">Remove</button>
            </li>
          }
          @for (id of unavailableDraftLinks(); track id) {
            <li>
              <span class="muted">Unavailable story</span>
              <button type="button" class="text-button" aria-label="Remove unavailable context story"
                [disabled]="busy()" (click)="changeLink(id, false, search)">Remove</button>
            </li>
          }
        </ul>
      }
      <label for="context-story-search">Find a story by title or number</label>
      <input #search id="context-story-search" type="search" autocomplete="off"
        [value]="query()" (input)="query.set(search.value)" />
      @if (query().trim()) {
        @if (matches().length) {
          <ul class="matches" aria-label="Matching stories">
            @for (story of matches(); track story.id) {
              <li>
                <span class="story-title">#{{ story.card_number }} {{ story.title | markdownLabel }} @if (story.archived_at) { <span class="muted">(Archived)</span> }</span>
                <button type="button" class="secondary" [attr.aria-label]="'Link story #' + story.card_number"
                  [disabled]="busy()" (click)="changeLink(story.id, true, search, story.card_number)">Link</button>
              </li>
            }
          </ul>
        } @else {
          <p class="muted">No matching stories available to link.</p>
        }
      }
      @if (error()) { <dp-error-notice context="Could not update context stories." [error]="error()" /> }
      <p role="status" class="sr-only">{{ announcement() }}</p>
    </section>
  `,
  styles: `
    section { border-top: 1px solid var(--border); margin-top: 22px; padding-top: 16px; }
    h3 { font-size: 16px; margin: 0 0 6px; }
    p { margin: 0 0 12px; }
    label { display: block; margin: 12px 0 5px; }
    ul { display: grid; gap: 4px; list-style: none; margin: 8px 0; padding: 0; }
    .matches { max-height: 15rem; overflow-y: auto; }
    li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px; }
    .story-title { min-width: 0; overflow-wrap: anywhere; text-align: left; }
  `,
})
export class ContextStories {
  readonly projectId = input.required<string>();
  readonly itemId = input<string | null>(null);
  readonly linkedStoryIds = input.required<readonly string[]>();
  readonly update = input.required<(contextItemId: string, linked: boolean) => Promise<void>>();
  readonly busy = input(false);
  readonly references = inject(CardReferences);
  readonly query = signal('');
  readonly error = signal('');
  readonly announcement = signal('');
  private readonly linkedIds = computed(() => new Set(this.linkedStoryIds()));
  private readonly projectStories = computed(() =>
    this.references.items().filter(story => story.project_id === this.projectId() && story.id !== this.itemId()));
  readonly linkedStories = computed(() => this.projectStories().filter(story => this.linkedIds().has(story.id)));
  readonly unavailableDraftLinks = computed(() => {
    if (this.itemId()) return [];
    const available = new Set(this.linkedStories().map(story => story.id));
    return this.linkedStoryIds().filter(id => !available.has(id));
  });
  readonly matches = computed(() => {
    const query = this.query().trim().toLowerCase();
    if (!query) return [];
    const number = query.replace(/^#/, '');
    return this.projectStories().filter(story => !this.linkedIds().has(story.id)
      && (story.title.toLowerCase().includes(query) || (number && String(story.card_number).includes(number))));
  });

  async changeLink(storyId: string, linked: boolean, search: HTMLInputElement, cardNumber?: number): Promise<void> {
    this.error.set('');
    this.announcement.set('');
    search.focus({ preventScroll: true });
    try {
      await this.update()(storyId, linked);
      const story = cardNumber ? `story #${cardNumber}` : 'unavailable story';
      this.announcement.set(linked ? `Selected ${story}.` : `Removed ${story} from context.`);
    } catch (error) {
      this.error.set(message(error));
    }
  }
}
