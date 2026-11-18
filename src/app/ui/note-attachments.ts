import { Component, DestroyRef, effect, inject, input, model, signal, untracked } from '@angular/core';
import { NoteImageUpload } from '../core/note-images';

export interface ImagePreview {
  upload: NoteImageUpload;
  url: string;
}

/** Pending files stay in memory until the note is posted; never embed base64 in Markdown. */
@Component({
  selector: 'dp-note-attachments',
  template: `
    <div class="attachment-actions">
      <input #files type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
        [disabled]="disabled() || reading()" (change)="selectFiles(files)" />
      <button type="button" class="secondary" [disabled]="disabled() || reading() || images().length >= 3"
        (click)="files.click()">Upload images</button>
      <button type="button" class="secondary" [disabled]="disabled() || reading() || images().length >= 3"
        (click)="readClipboard()">Paste image</button>
    </div>
    <p class="muted attachment-help">Or paste an image into the note (Ctrl+V / ⌘V). Up to 3 PNG, JPEG or WebP images, 5 MB each.</p>
    @if (reading()) { <p role="status">Reading images…</p> }
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (images().length) {
      <ul class="attachment-previews" aria-label="Pending image attachments">
        @for (image of images(); track image) {
          <li>
            <img [src]="image.url" [alt]="image.upload.name" />
            <span>{{ image.upload.name }}</span>
            <button type="button" class="text-button" [disabled]="disabled() || reading()"
              [attr.aria-label]="'Remove ' + image.upload.name" (click)="remove(image)">Remove</button>
          </li>
        }
      </ul>
      <p class="muted attachment-help">Images will appear below the note text. Pending images are kept only while this composer is open.</p>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; margin: .5rem 0; }
    .attachment-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
    .attachment-help { margin: .4rem 0; font-size: .8rem; }
    .attachment-previews { display: flex; flex-wrap: wrap; gap: .75rem; padding: 0; list-style: none; }
    li { display: flex; flex-direction: column; align-items: flex-start; gap: .25rem; width: 9rem; }
    img { max-width: 100%; height: 6rem; object-fit: contain; border-radius: .3rem; }
    li span { max-width: 100%; overflow-wrap: anywhere; font-size: .8rem; }
  `,
})
export class NoteAttachments {
  readonly contextKey = input.required<string>();
  readonly disabled = input(false);
  readonly images = model<ImagePreview[]>([]);
  readonly reading = model(false);
  readonly error = signal('');
  private generation = 0;

  constructor() {
    effect(() => {
      this.contextKey();
      untracked(() => { this.generation++; this.error.set(''); this.reading.set(false); });
    });
    // The panel owns pending images, so moving the composer in the timeline
    // preserves them. Invalidate in-flight reads when this view disappears.
    inject(DestroyRef).onDestroy(() => { this.generation++; this.reading.set(false); });
  }

  clear(): void {
    this.generation++;
    this.images.set([]);
    this.error.set('');
    this.reading.set(false);
  }

  remove(image: ImagePreview): void {
    if (this.disabled() || this.reading()) return;
    this.images.update(images => images.filter(value => value !== image));
    this.error.set('');
  }

  selectFiles(input: HTMLInputElement): void {
    const files = Array.from(input.files ?? []);
    input.value = '';
    void this.addFiles(files);
  }

  paste(event: ClipboardEvent): void {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (!files.length) return;
    event.preventDefault();
    void this.addFiles(files);
  }

  async readClipboard(): Promise<void> {
    if (this.disabled() || this.reading()) return;
    if (!navigator.clipboard?.read) {
      this.error.set('Paste into the note with Ctrl+V / ⌘V, or use Upload images.');
      return;
    }
    const generation = this.generation;
    const context = this.contextKey();
    this.reading.set(true);
    this.error.set('');
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find(type => ['image/png', 'image/jpeg', 'image/webp'].includes(type))
          ?? item.types.find(type => type.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], 'Pasted image', { type }));
      }
      if (generation !== this.generation || context !== this.contextKey()) return;
      this.reading.set(false);
      if (!files.length) this.error.set('No image found. Copy an image first, or use Upload images.');
      else await this.addFiles(files);
    } catch {
      if (generation === this.generation && context === this.contextKey()) {
        this.error.set('Clipboard access is unavailable. Paste into the note with Ctrl+V / ⌘V, or use Upload images.');
      }
    } finally {
      if (generation === this.generation && context === this.contextKey()) this.reading.set(false);
    }
  }

  private async addFiles(files: File[]): Promise<void> {
    if (this.disabled() || this.reading() || !files.length) return;
    this.error.set('');
    if (this.images().length + files.length > 3) {
      this.error.set('Use up to three images per note. Remove an image before adding more.');
      return;
    }
    if (files.some(file => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 5242880)) {
      this.error.set('Use a PNG, JPEG or WebP image of up to 5 MB.');
      return;
    }
    const generation = this.generation;
    const context = this.contextKey();
    this.reading.set(true);
    try {
      const uploads = await Promise.all(files.map(file => new Promise<NoteImageUpload>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ name: (file.name || 'Pasted image').replace(/[\\\[\]\r\n]/g, ' ').trim().slice(0, 100) || 'Image',
          mime_type: file.type, data_base64: String(reader.result).split(',')[1] });
        reader.onerror = () => reject(new Error('Unable to read the selected image. Try again.'));
        reader.onabort = () => reject(new Error('Image reading was cancelled. Try again.'));
        reader.readAsDataURL(file);
      })));
      if (generation !== this.generation || context !== this.contextKey()) return;
      this.images.update(images => [...images, ...uploads.map(upload => ({ upload, url: `data:${upload.mime_type};base64,${upload.data_base64}` }))]);
    } catch {
      if (generation === this.generation && context === this.contextKey()) this.error.set('Unable to read the selected image. Try again.');
    } finally {
      if (generation === this.generation && context === this.contextKey()) this.reading.set(false);
    }
  }
}
