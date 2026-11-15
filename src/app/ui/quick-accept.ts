import { Directive, ElementRef, inject, output } from '@angular/core';

/** Confirm through the same action as the field's button or form submit. */
@Directive({
  selector: '[dpQuickAccept]',
  host: { '(keydown)': 'confirm($event)' },
})
export class QuickAccept {
  readonly quickAccept = output<void>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  confirm(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.key !== 'Enter' || !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.isComposing) return;
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || field.disabled || field.readOnly) return;
    if (field instanceof HTMLInputElement && !['text', 'email', 'password', 'search', 'url', 'tel', 'number'].includes(field.type)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (this.element instanceof HTMLFormElement) {
      const form = this.element;
      const submit = Array.from(form.elements).find((element): element is HTMLButtonElement | HTMLInputElement =>
        (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) && element.type === 'submit');
      if (submit && !submit.disabled) form.requestSubmit(submit);
    } else {
      this.quickAccept.emit();
    }
  }
}
