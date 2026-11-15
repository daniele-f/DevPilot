import { booleanAttribute, Directive, ElementRef, inject, input } from '@angular/core';

/** Arrow navigation is confined to confirmation buttons, leaving text editing native. */
@Directive({ selector: '[dpConfirmationOptions]', host: { '(keydown)': 'navigate($event)' } })
export class ConfirmationOptions {
  readonly dpConfirmationOptions = input(true, { transform: booleanAttribute });
  private readonly root = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  navigate(event: KeyboardEvent): void {
    if (!this.dpConfirmationOptions() || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const buttons = Array.from(this.root.querySelectorAll<HTMLButtonElement>('button'))
      .filter(button => !button.matches(':disabled, [hidden], [aria-disabled="true"]'));
    const index = buttons.indexOf(target);
    if (index < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length].focus();
  }
}
