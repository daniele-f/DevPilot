import { Component, input } from '@angular/core';

@Component({
  selector: 'dp-profile-details',
  template: `
    <h2>Sign-in information</h2>
    <dl>
      <dt class="muted">{{ local() ? 'Username' : 'Email address' }}</dt>
      <dd>{{ identity() || 'Not available' }}</dd>
    </dl>
  `,
  styles: `
    :host {
      display: block;
      max-inline-size: 40rem;
      margin-block-start: 24px;
      padding: clamp(12px, 3vw, 24px);
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--panel);
    }
    h2 { margin: 0 0 16px; font-size: 20px; }
    dl { margin: 0; }
    dd { margin: 4px 0 0; overflow-wrap: anywhere; }
  `,
})
export class ProfileDetails {
  readonly local = input.required<boolean>();
  readonly identity = input.required<string | undefined>();
}
