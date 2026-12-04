import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, ElementRef, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { message } from '../core/store';
import { referenceHref } from './card-reference-text';
import { CardReferences, MarkdownLabel } from './card-references';
import { suggestContextStories } from './context-story-suggestions';
import { ErrorNotice } from './error-notice';
import { ContextStoryModePicker } from './context-story-mode-picker';
import { ContextStorySearch } from './context-story-search';
import { StoryDisclosure } from './story-disclosure';

export interface ContextStoriesView {
  query: string;
  resultsScrollTop: number;
}

@Component({
  selector: 'dp-context-stories',
  imports: [ContextStoryModePicker, ContextStorySearch, ErrorNotice, MarkdownLabel, NgTemplateOutlet, StoryDisclosure],
  template: `
    <details class="context-stories-disclosure" dpStoryDisclosure="context-stories">
      <summary>Context stories <span class="muted">({{ linkedCount() }} linked)</span></summary>
      @if (!itemId()) {
        <p class="muted">Selected stories will be linked when you create this story.</p>
      }
      @if (linkedStories().length || unavailableDraftLinks().length) {
        <ul aria-label="Linked stories">
          @for (story of linkedStories(); track story.id) {
            <li>
              <div class="story-title">
                <ng-container [ngTemplateOutlet]="storyLabel" [ngTemplateOutletContext]="{ $implicit: story }" />
              </div>
              <button type="button" class="danger" [attr.aria-label]="'Remove context link to #' + story.card_number"
                [disabled]="busy()" (click)="changeLink(story.id, false, searchOpen() ? search.field().nativeElement : modePicker.searchButton().nativeElement, story.card_number)">Remove</button>
            </li>
          }
          @for (id of unavailableDraftLinks(); track id) {
            <li>
              <span class="muted">Unavailable story</span>
              <button type="button" class="danger" aria-label="Remove unavailable context story"
                [disabled]="busy()" (click)="changeLink(id, false, searchOpen() ? search.field().nativeElement : modePicker.searchButton().nativeElement)">Remove</button>
            </li>
          }
        </ul>
      }
      <dp-context-story-mode-picker #modePicker [searchOpen]="searchOpen()" searchControls="context-story-search-panel"
        (searchOpenChange)="setSearchOpen($event)" />
      <ng-template #storyLabel let-story>
        @let title = story.title | markdownLabel;
        @if (story.card_number; as number) {
          <a class="dp-card-reference" [href]="referenceHref(number)"
            [attr.aria-label]="'Open #' + number + ' ' + title">#{{ number }}</a>
        } @else {
          <button type="button" class="text-button" [attr.aria-label]="'Open ' + title"
            (click)="references.requested.next(story)">Open</button>
        }
        <span class="story-title-text">
          {{ title }}
          @if (story.archived_at) { <span class="muted"> (Archived)</span> }
        </span>
      </ng-template>
      <div id="context-story-search-panel" [hidden]="!searchOpen()">
        <dp-context-story-search #search inputId="context-story-search" [(query)]="query" />
        @if (searchOpen() && query().trim()) {
          @if (matches().length) {
            <ul #searchResults class="matches" aria-label="Matching stories">
              @for (story of matches(); track story.id) {
                <li>
                  <div class="story-title">
                    <ng-container [ngTemplateOutlet]="storyLabel" [ngTemplateOutletContext]="{ $implicit: story }" />
                  </div>
                  <button type="button" class="secondary" [attr.aria-label]="'Link story #' + story.card_number"
                    [disabled]="busy()" (click)="changeLink(story.id, true, search.field().nativeElement, story.card_number)">Link</button>
                </li>
              }
            </ul>
          } @else {
            <p class="muted">No matching stories available to link.</p>
          }
        }
      </div>
      @let results = suggestions();
      @if (results.length) {
        <h4 #suggestionsHeading tabindex="-1">Suggested stories</h4>
        <ul aria-label="Suggested stories">
          @for (story of results; track story.id) {
            <li>
              <div class="story-title">
                <ng-container [ngTemplateOutlet]="storyLabel" [ngTemplateOutletContext]="{ $implicit: story }" />
              </div>
              <button type="button" class="secondary" [attr.aria-label]="'Link suggested story #' + story.card_number"
                [disabled]="busy()"
                (click)="changeLink(story.id, true, results.length > 1 ? suggestionsHeading : modePicker.searchButton().nativeElement, story.card_number)">Link</button>
            </li>
          }
        </ul>
      }
      @if (error()) { <dp-error-notice context="Could not update context stories." [error]="error()" /> }
      <p role="status" class="sr-only">{{ announcement() }}</p>
    </details>
  `,
  styles: `
    details { border-top: 1px solid var(--border); margin-top: 22px; padding-top: 8px; }
    h4 { font-size: 14px; margin: 12px 0 6px; }
    p { margin: 0 0 12px; }
    ul { display: grid; gap: 4px; list-style: none; margin: 8px 0; padding: 0; }
    .matches { max-height: 15rem; overflow-y: auto; }
    li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px; }
    .story-title { display: flex; align-items: baseline; gap: 4px; min-width: 0; text-align: start; }
    .story-title > :is(a, button) { flex: none; white-space: nowrap; }
    .story-title-text { min-width: 0; overflow-wrap: anywhere; }
  `,
})
export class ContextStories {
  readonly projectId = input.required<string>();
  readonly itemId = input<string | null>(null);
  readonly title = input.required<string>();
  readonly currentNumber = input<number>();
  readonly description = input.required<string>();
  readonly linkedStoryIds = input.required<readonly string[]>();
  readonly initialView = input<ContextStoriesView>();
  readonly update = input.required<(contextItemId: string, linked: boolean) => Promise<void>>();
  readonly busy = input(false);
  readonly references = inject(CardReferences);
  readonly referenceHref = referenceHref;
  readonly searchOpen = linkedSignal({
    source: () => [this.projectId(), this.itemId()],
    computation: () => !!this.initialView(),
  });
  readonly query = linkedSignal({
    source: () => [this.projectId(), this.itemId()],
    computation: () => this.initialView()?.query ?? '',
  });
  private readonly searchResults = viewChild<ElementRef<HTMLUListElement>>('searchResults');
  readonly error = signal('');
  readonly announcement = signal('');
  private readonly linkedIds = computed(() => new Set(this.linkedStoryIds()));
  readonly linkedCount = computed(() => this.linkedIds().size);
  private readonly projectStories = computed(() =>
    this.references.items().filter(story => story.project_id === this.projectId() && story.id !== this.itemId()));
  private readonly linkableStories = computed(() => this.projectStories().filter(story => !this.linkedIds().has(story.id)));
  readonly suggestions = computed(() => suggestContextStories(this.title(), this.description(), this.linkableStories(), this.currentNumber()));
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
    return this.linkableStories().filter(story =>
      story.title.toLowerCase().includes(query) || (number && String(story.card_number).includes(number)));
  });

  constructor() {
    afterNextRender({
      write: () => {
        const list = this.searchResults()?.nativeElement;
        if (list) list.scrollTop = this.initialView()?.resultsScrollTop ?? 0;
      },
    });
  }

  visitView(): ContextStoriesView | undefined {
    if (!this.searchOpen()) return undefined;
    return {
      query: this.query(),
      resultsScrollTop: this.searchResults()?.nativeElement.scrollTop ?? 0,
    };
  }

  setSearchOpen(open: boolean): void {
    this.searchOpen.set(open);
    if (!open) this.query.set('');
  }

  async changeLink(storyId: string, linked: boolean, focusTarget: HTMLElement, cardNumber?: number): Promise<void> {
    this.error.set('');
    this.announcement.set('');
    focusTarget.focus({ preventScroll: true });
    try {
      await this.update()(storyId, linked);
      const story = cardNumber ? `story #${cardNumber}` : 'unavailable story';
      this.announcement.set(linked ? `Selected ${story}.` : `Removed ${story} from context.`);
    } catch (error) {
      this.error.set(message(error));
    }
  }
}
