import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QuickAccept } from './quick-accept';

@Component({
  imports: [QuickAccept],
  template: `<form dpQuickAccept (submit)="recordSubmission($event)">
    <textarea></textarea><button [disabled]="disabled()">Confirm</button>
  </form><textarea dpQuickAccept (quickAccept)="recordSave()"></textarea>`,
})
class Host {
  submissions = 0;
  saves = 0;
  readonly disabled = signal(false);

  recordSubmission(event: Event): void {
    event.preventDefault();
    this.submissions++;
  }

  recordSave(): void {
    this.saves++;
  }
}

describe('QuickAccept', () => {
  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const fields = fixture.nativeElement.querySelectorAll('textarea') as NodeListOf<HTMLTextAreaElement>;
    const press = (field: HTMLTextAreaElement, options: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...options });
      field.dispatchEvent(event);
      return event;
    };
    return { fixture, fields, press, host: fixture.componentInstance };
  }

  it('submits once with Ctrl+Enter and preserves plain Enter', () => {
    const { host, fields, press } = setup();
    expect(press(fields[0]).defaultPrevented).toBe(false);
    expect(host.submissions).toBe(0);
    expect(press(fields[0], { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(host.submissions).toBe(1);
  });

  it('respects a disabled submit button', () => {
    const { fixture, host, fields, press } = setup();
    host.disabled.set(true);
    fixture.detectChanges();
    press(fields[0], { ctrlKey: true });
    expect(host.submissions).toBe(0);
  });

  it('confirms individual fields while ignoring repeats, IME and read-only fields', () => {
    const { host, fields, press } = setup();
    press(fields[1], { ctrlKey: true, repeat: true });
    press(fields[1], { ctrlKey: true, isComposing: true });
    expect(host.saves).toBe(0);
    press(fields[1], { ctrlKey: true });
    expect(host.saves).toBe(1);
    fields[1].readOnly = true;
    press(fields[1], { ctrlKey: true });
    expect(host.saves).toBe(1);
  });
});
