import { Injectable, signal } from '@angular/core';

/** Keep the chosen edge for all cards in the current app session. */
@Injectable({ providedIn: 'root' })
export class CardScrollState {
  readonly direction = signal<'top' | 'bottom' | null>(null);
}
