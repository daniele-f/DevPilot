import { Component, input, output } from '@angular/core';

@Component({
  selector: 'label[dpSwitch]',
  host: { class: 'switch-control' },
  template: `
    <input #control class="sr-only" type="checkbox" role="switch" [checked]="checked()" [disabled]="disabled()"
      [attr.aria-describedby]="descriptionId()" (change)="requestChange(control)" />
    <span class="switch-track" aria-hidden="true"></span>
    <ng-content />
  `,
})
export class SwitchControl {
  readonly checked = input.required<boolean>();
  readonly disabled = input(false);
  readonly descriptionId = input<string | null>(null);
  readonly checkedChange = output<boolean>();

  protected requestChange(control: HTMLInputElement): void {
    const requested = control.checked;
    // Keep the switch on the confirmed value while the caller saves or requests permission.
    control.checked = this.checked();
    this.checkedChange.emit(requested);
  }
}
