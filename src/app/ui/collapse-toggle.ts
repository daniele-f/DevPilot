import { Component, DestroyRef, booleanAttribute, computed, inject, input, signal, type WritableSignal } from '@angular/core';
import { Icon } from './icon';

@Component({
  selector: 'button[dpCollapseToggle]',
  imports: [Icon],
  host: {
    class: 'icon-button',
    type: 'button',
    '[class.lane-toggle]': 'lane()',
    '[attr.aria-expanded]': 'expanded() || forceExpanded()',
    '[attr.aria-controls]': 'controls()',
    '[attr.aria-label]': "action() + ' ' + target()",
    '[attr.aria-description]': 'exactCount()',
    '[title]': "exactCount() || action() + ' ' + (titleTarget() || target())",
  },
  template: `<dp-icon [name]="lane() || expanded() ? 'lane-collapse' : 'lane-expand'" />`,
})
export class CollapseToggle {
  readonly expanded = input.required<boolean>();
  readonly lane = input(false, { transform: booleanAttribute });
  readonly laneCount = input(0);
  readonly forceExpanded = input(false);
  readonly controls = input.required<string>();
  readonly target = input.required<string>();
  readonly titleTarget = input('');
  readonly action = computed(() => this.expanded() ? 'Collapse' : 'Expand');

  protected readonly exactCount = computed(() =>
    this.lane() && !this.expanded() && this.laneCount() > 99 ? `${this.laneCount()} stories` : null,
  );
}

// Fade the current layout before replacing full labels with shortcuts or vice versa.
export function sidebarMotion(collapsed: WritableSignal<boolean>, available = () => true) {
  const phase = signal<'out' | 'in' | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  const canAnimate = () => window.matchMedia?.('(min-width: 761px) and (prefers-reduced-motion: no-preference)').matches;
  // Settings changes the effective width without changing the saved preference.
  function resize() {
    clearTimeout(timer);
    if (!canAnimate()) { phase.set(null); return; }
    phase.set('in');
    timer = setTimeout(() => phase.set(null), 360);
  }
  function toggle() {
    clearTimeout(timer);
    if (phase() === 'out') {
      phase.set(null);
      return;
    }
    if (!canAnimate()) {
      phase.set(null);
      collapsed.update(value => !value);
      return;
    }
    phase.set('out');
    timer = setTimeout(() => {
      if (!available()) { phase.set(null); return; }
      collapsed.update(value => !value);
      resize();
    }, 90);
  }
  return { phase: phase.asReadonly(), toggle, resize };
}
