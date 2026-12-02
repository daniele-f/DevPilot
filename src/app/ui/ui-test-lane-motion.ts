import { Component, signal } from '@angular/core';
import { Item, STATUSES } from '../core/models';
import { BoardCardContent } from './board-card-content';
import { CollapseToggle } from './collapse-toggle';

const sampleStoryDefaults = {
  project_id: 'lane-motion-preview',
  status: STATUSES[3].id,
  archived_at: null,
  created_at: '2026-01-15T12:00:00Z',
  updated_at: '2026-01-15T12:00:00Z',
};

@Component({
  selector: 'dp-ui-test-lane-motion',
  imports: [BoardCardContent, CollapseToggle],
  template: `
    <section id="lane-animations" aria-labelledby="lane-animation-title">
      <h2 id="lane-animation-title">Lane collapse and reopen</h2>
      <section class="preview" aria-labelledby="lane-rise-title">
        <h3 id="lane-rise-title">Rise into place</h3>
        <p>Click the lane header to see the cards rise and fade in, then lower and fade out on close.</p>
        <div class="board board-lane-motion preview-board" [class.preview-collapsed]="collapsed()">
          <div class="board-column" [class.lane-collapsed]="collapsed()" [style.--column-color]="activeLane.color">
            <header>
              <h2><i class="status-dot" aria-hidden="true" [style.background]="activeLane.color"></i>{{ activeLane.label }}
                <span class="count">{{ stories.length }}</span>
              </h2>
              <button dpCollapseToggle lane [expanded]="!collapsed()" controls="motion-cards"
                [target]="activeLane.label + ' lane'" [titleTarget]="activeLane.label"
                (click)="collapsed.set(!collapsed())"></button>
            </header>
            <div class="column-items" id="motion-cards" [attr.inert]="collapsed() ? '' : null">
              @if (!collapsed()) {
                <div class="lane-cards" animate.enter="lane-cards-enter" animate.leave="lane-cards-leave">
                  @for (story of stories; track story.id) {
                    <article class="item-card">
                      <div class="card-open"><dp-board-card-content [item]="story" [preview]="true" /></div>
                    </article>
                  }
                </div>
              }
            </div>
          </div>
          <div class="board-column preview-neighbor">
            <header>
              <h2><i class="status-dot" aria-hidden="true" [style.background]="neighborLane.color"></i>{{ neighborLane.label }}
                <span class="count">0</span>
              </h2>
            </header>
          </div>
        </div>
      </section>
    </section>
  `,
  styleUrl: './ui-test-lane-motion.css',
})
export class UiTestLaneMotion {
  protected readonly activeLane = STATUSES[3];
  protected readonly neighborLane = STATUSES[2];
  protected readonly stories: readonly Item[] = [
    {
      ...sampleStoryDefaults,
      id: 'preview-filters',
      card_number: 42,
      title: 'Update board filters',
      description: 'Let users filter stories by priority.',
      type: 'feature',
      priority: 'medium',
    },
    {
      ...sampleStoryDefaults,
      id: 'preview-focus',
      card_number: 43,
      title: 'Keep keyboard focus after moving a story',
      description: 'Keep the focused story in view in its new lane.',
      type: 'bug',
      priority: 'high',
    },
    {
      ...sampleStoryDefaults,
      id: 'preview-empty',
      card_number: 44,
      title: 'Review empty lanes',
      description: 'Check the copy for lanes with no stories.',
      type: 'task',
      priority: 'low',
    },
  ];
  protected readonly collapsed = signal(false);
}
