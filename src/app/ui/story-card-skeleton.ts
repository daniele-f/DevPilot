import { Component } from '@angular/core';

@Component({
  selector: 'div[dpStoryCardSkeleton]',
  host: { class: 'item-card skeleton-card', 'aria-hidden': 'true' },
  template: `
    <div class="card-open">
      <div class="card-meta"><span class="skeleton skeleton-short"></span><span class="skeleton skeleton-short"></span></div>
      <span class="skeleton skeleton-title"></span>
      <span class="skeleton"></span>
      <span class="skeleton skeleton-description"></span>
      <footer><span class="skeleton skeleton-short"></span><span class="skeleton skeleton-short"></span></footer>
    </div>
  `,
})
export class StoryCardSkeleton {}
