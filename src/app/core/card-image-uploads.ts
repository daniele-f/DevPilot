import { Injectable, signal } from '@angular/core';

/** Prevent a field's unresolved files from being omitted by a card save or send. */
@Injectable({ providedIn: 'root' })
export class CardImageUploads {
  private readonly fields = signal(new Map<symbol, { project: string; item: string }>());

  set(key: symbol, project: string, item: string, pending: boolean): void {
    this.fields.update(current => {
      const next = new Map(current);
      if (pending) next.set(key, { project, item });
      else next.delete(key);
      return next;
    });
  }

  busy(project: string, item: string): boolean {
    return Array.from(this.fields().values()).some(field => field.project === project && field.item === item);
  }
}
