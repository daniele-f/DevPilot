import { Component, computed, signal } from '@angular/core';
import { STATUSES } from '../core/models';
import { CollapseToggle } from './collapse-toggle';

const laneOptions = [
  { id: 'instant', label: 'Instant', description: 'The lane switches immediately.' },
  { id: 'chevron', label: 'Chevron turn', description: 'The lane switches immediately and the chevron turns in place.' },
  { id: 'width', label: 'Width only', description: 'The column eases to its new width while the cards switch immediately.' },
  { id: 'fade', label: 'Card fade', description: 'The cards fade as the column changes width.' },
  { id: 'slide', label: 'Slide reveal', description: 'The cards slide behind the left edge, then slide back into view.' },
  { id: 'cards-first', label: 'Cards first', description: 'The cards fade before the lane narrows. On reopen, the width changes first.' },
  { id: 'stagger', label: 'Staggered cards', description: 'Cards enter from top to bottom and leave in reverse order.' },
  { id: 'quick-close', label: 'Quick close, gentle reopen', description: 'The lane closes briskly and gives the header and cards more time to settle on reopen.' },
] as const;

type LaneOption = typeof laneOptions[number]['id'];

@Component({
  selector: 'dp-ui-test-lane-motion',
  imports: [CollapseToggle],
  template: `
    <section id="lane-animations" aria-labelledby="lane-animation-title">
      <div class="section-header">
        <div>
          <h2 id="lane-animation-title">Lane collapse and reopen</h2>
          <p>Click a lane header to try one option, or run the previews together to compare their timing.</p>
        </div>
        <button type="button" class="secondary" (click)="toggleAll()">
          {{ allCollapsed() ? 'Expand all previews' : 'Collapse all previews' }}
        </button>
      </div>
      <div class="previews">
        @for (option of options; track option.id) {
          @let isCollapsed = collapsed().has(option.id);
          <section class="preview" [attr.aria-labelledby]="'lane-option-' + option.id">
            <h3 [id]="'lane-option-' + option.id">{{ option.label }}</h3>
            <p>{{ option.description }}</p>
            <div class="board board-lane-motion preview-board"
              [attr.data-motion]="option.id" [class.preview-collapsed]="isCollapsed">
              <div class="board-column" [class.lane-collapsed]="isCollapsed" [style.--column-color]="activeLane.color">
                <header>
                  <h2><i class="status-dot" aria-hidden="true" [style.background]="activeLane.color"></i>{{ activeLane.label }}
                    <span class="count">{{ stories.length }}</span>
                  </h2>
                  <button dpCollapseToggle lane [expanded]="!isCollapsed" [controls]="'motion-cards-' + option.id"
                    [target]="activeLane.label + ' lane, ' + option.label + ' preview'" [titleTarget]="activeLane.label"
                    (click)="toggle(option.id)"></button>
                </header>
                <div class="column-items" [id]="'motion-cards-' + option.id" [attr.inert]="isCollapsed ? '' : null">
                  <div class="lane-cards preview-cards">
                    @for (story of stories; track story) {
                      <article class="item-card" [style.--story-delay]="$index * 35 + 'ms'">
                        <div class="card-open">{{ story }}</div>
                      </article>
                    }
                  </div>
                </div>
              </div>
              <div class="board-column">
                <header>
                  <h2><i class="status-dot" aria-hidden="true" [style.background]="neighborLane.color"></i>{{ neighborLane.label }}
                    <span class="count">1</span>
                  </h2>
                </header>
                <div class="column-items">
                  <article class="item-card"><div class="card-open">Review changes</div></article>
                </div>
              </div>
            </div>
          </section>
        }
      </div>
    </section>
  `,
  styleUrl: './ui-test-lane-motion.css',
})
export class UiTestLaneMotion {
  protected readonly options = laneOptions;
  protected readonly activeLane = STATUSES[3];
  protected readonly neighborLane = STATUSES[2];
  protected readonly stories = ['Update board filters', 'Check keyboard navigation', 'Refine empty states'];
  protected readonly collapsed = signal<ReadonlySet<LaneOption>>(new Set());
  protected readonly allCollapsed = computed(() => this.collapsed().size === laneOptions.length);

  protected toggle(option: LaneOption): void {
    this.collapsed.update(current => {
      const next = new Set(current);
      if (next.has(option)) next.delete(option);
      else next.add(option);
      return next;
    });
  }

  protected toggleAll(): void {
    this.collapsed.set(new Set(this.allCollapsed() ? [] : laneOptions.map(option => option.id)));
  }
}
