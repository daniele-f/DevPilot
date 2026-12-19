import { DestroyRef, inject, signal, untracked } from '@angular/core';

// Keep one inert panel mounted during exit. Reopening reverses its transitions.
export function stagedPopup() {
  const open = signal(false);
  const mounted = signal(false);
  let fallback: ReturnType<typeof setTimeout> | undefined;
  inject(DestroyRef).onDestroy(() => clearTimeout(fallback));

  function set(next: boolean, immediate = false) {
    // Reset effects must not subscribe to the popup they close.
    if (!immediate && next === untracked(open)) return;
    clearTimeout(fallback);
    open.set(next);
    if (next || immediate || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) {
      mounted.set(next);
    } else {
      // A transition can be cancelled by navigation or a change to reduced motion.
      fallback = setTimeout(() => mounted.set(false), 350);
    }
  }

  function finish(event: TransitionEvent) {
    if (!open() && event.target === event.currentTarget && event.propertyName === 'transform') {
      set(false, true);
    }
  }

  return { open: open.asReadonly(), mounted: mounted.asReadonly(), set, finish };
}
