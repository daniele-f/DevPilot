import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';

/** Angular controls lifetime; the browser controls modal focus and background isolation. */
@Directive({ selector: 'dialog[dpModalDialog]' })
export class ModalDialog {
  readonly openOnRender = input(true);

  constructor() {
    const dialog = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    // closedby="any" isn't supported everywhere yet. Require both ends of a
    // pointer gesture outside the box so text selection never dismisses it.
    if (!('closedBy' in dialog)) {
      let pressedOutside = false;
      const outside = (event: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
      };
      const down = (event: PointerEvent) => { pressedOutside = event.isPrimary && event.button === 0 && outside(event); };
      const up = (event: PointerEvent) => {
        if (pressedOutside && event.isPrimary && outside(event) && dialog.getAttribute('closedby') === 'any') dialog.close();
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', down);
      dialog.addEventListener('pointerup', up);
      destroyRef.onDestroy(() => {
        dialog.removeEventListener('pointerdown', down);
        dialog.removeEventListener('pointerup', up);
      });
    }
    afterNextRender(() => { if (this.openOnRender() && dialog.isConnected && !dialog.open) dialog.showModal(); });
    destroyRef.onDestroy(() => { if (dialog.open) dialog.close(); });
  }
}
