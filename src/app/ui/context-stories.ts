import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, ElementRef, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { message } from '../core/store';
import { referenceHref } from './card-reference-text';
import { CardReferences, MarkdownLabel } from './card-references';
import { suggestContextStories } from './context-story-suggestions';
import { ErrorNotice } from './error-notice';
import { ContextStoryModePicker, type ContextStoryMode } from './context-story-mode-picker';
import { ContextStorySearch } from './context-story-search';
import { ContextStoryMatch } from './context-story-match';

export interface ContextStoriesView {
  mode: ContextStoryMode;
  query: string;
  resultsScrollTop: number;
}

@Component({
  selector: 'dp-context-stories',
  imports: [ContextStoryMatch, ContextStoryModePicker, ContextStorySearch, ErrorNotice, MarkdownLabel, NgTemplateOutlet],
  template: `
    <section aria-labelledby="context-stories-heading">
      <h3 id="context-stories-heading">Context stories</h3>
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
      <dp-context-story-mode-picker #modePicker [mode]="pickerMode()" searchControls="context-story-search-panel"
        (modeChange)="setPickerMode($event)" />
      <ng-template #storyLabel let-story>
        @let title = story.title | markdownLabel;
        @if (story.card_number; as number) {
          <a class="dp-card-reference" [href]="referenceHref(number)"
            [attr.aria-label]="'Open #' + number + ' ' + title">#{{ number }}</a>&ngsp;
        } @else {
          <button type="button" class="text-button" [attr.aria-label]="'Open ' + title"
            (click)="references.requested.next(story)">Open</button>&ngsp;
        }
        {{ title }}
        @if (story.archived_at) { <span class="muted"> (Archived)</span> }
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
      @if (suggestions(); as results) {
        @if (results.length) {
          <h4>Suggested stories</h4>
          <ul aria-label="Suggested stories">
            @for (suggestion of results; track suggestion.story.id) {
              <li>
                <div class="story-title">
                  <ng-container [ngTemplateOutlet]="storyLabel" [ngTemplateOutletContext]="{ $implicit: suggestion.story }" />
                </div>
                <dp-context-story-match [label]="suggestion.label" [reason]="suggestion.reason"
                  [reasonId]="'context-story-match-' + suggestion.story.id" />
                <button type="button" class="secondary" [attr.aria-label]="'Link suggested story #' + suggestion.story.card_number"
                  [disabled]="busy()" (click)="changeLink(suggestion.story.id, true, modePicker.suggestionsButton().nativeElement, suggestion.story.card_number)">Link</button>
              </li>
            }
          </ul>
        } @else {
          <p class="muted suggestion-empty">No related stories found to link.</p>
        }
      }
      @if (error()) { <dp-error-notice context="Could not update context stories." [error]="error()" /> }
      <p role="status" class="sr-only">{{ announcement() }}</p>
    </section>
  `,
  styles: `
    section { border-top: 1px solid var(--border); margin-top: 22px; padding-top: 16px; }
    h3 { font-size: 16px; margin: 0 0 6px; }
    h4 { font-size: 14px; margin: 12px 0 6px; }
    p { margin: 0 0 12px; }
    .suggestion-empty { margin: 12px 0 0; }
    ul { display: grid; gap: 4px; list-style: none; margin: 8px 0; padding: 0; }
    .matches { max-height: 15rem; overflow-y: auto; }
    li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px; }
    .story-title { min-width: 0; overflow-wrap: anywhere; text-align: left; }
    dp-context-story-match { margin-inline-start: auto; }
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
  readonly pickerMode = linkedSignal<readonly [string, string | null], ContextStoriesView['mode'] | null>({
    source: () => [this.projectId(), this.itemId()],
    computation: () => this.initialView()?.mode ?? null,
  });
  readonly searchOpen = computed(() => this.pickerMode() === 'search');
  readonly query = linkedSignal({
    source: () => [this.projectId(), this.itemId()],
    computation: () => this.initialView()?.query ?? '',
  });
  private readonly searchResults = viewChild<ElementRef<HTMLUListElement>>('searchResults');
  readonly error = signal('');
  readonly announcement = signal('');
  private readonly linkedIds = computed(() => new Set(this.linkedStoryIds()));
  private readonly projectStories = computed(() =>
    this.references.items().filter(story => story.project_id === this.projectId() && story.id !== this.itemId()));
  private readonly linkableStories = computed(() => this.projectStories().filter(story => !this.linkedIds().has(story.id)));
  readonly suggestions = computed(() => this.pickerMode() === 'suggestions'
    ? suggestContextStories(this.title(), this.description(), this.linkableStories(), this.currentNumber())
    : null);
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
    const mode = this.pickerMode();
    if (!mode) return undefined;
    return {
      mode,
      query: this.query(),
      resultsScrollTop: this.searchResults()?.nativeElement.scrollTop ?? 0,
    };
  }

  setPickerMode(mode: ContextStoryMode | null): void {
    this.pickerMode.set(mode);
    if (mode === null) this.query.set('');
    if (mode !== 'suggestions') {
      this.announcement.set('');
      return;
    }
    const count = this.suggestions()?.length ?? 0;
    this.announcement.set(count ? `Found ${count} related ${count === 1 ? 'story' : 'stories'}.` : 'No related stories found to link.');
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
