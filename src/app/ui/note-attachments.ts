import { LoadingDots } from './loading-dots';
import { Component, DestroyRef, effect, inject, input, model, signal, untracked } from '@angular/core';
import { NoteImageUpload } from '../core/note-images';
import { Icon } from './icon';
import { formatImageSize } from './image-size';

export interface ImagePreview {
  upload: NoteImageUpload;
  url: string;
  size: number;
}

/** Pending files stay in memory until the note is posted; never embed base64 in Markdown. */
@Component({
  selector: 'dp-note-attachments',
  imports: [LoadingDots, Icon],
  template: `
    <div class="attachment-row">
      <input #files type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
        [disabled]="disabled() || reading()" (change)="selectFiles(files)" />
      @if (images().length) {
        <ul class="attachment-previews" aria-label="Pending image attachments">
          @for (image of images(); track image) {
            <li>
              <div class="image-preview">
                <img [src]="image.url" [alt]="image.upload.name" />
                <button type="button" class="remove-image" [disabled]="disabled() || reading()"
                  [attr.aria-label]="'Remove ' + image.upload.name" [title]="disabled() || reading() ? 'Unavailable while attachments are being processed' : 'Remove image'" (click)="remove(image)">
                  <dp-icon name="close" />
                </button>
              </div>
              <span>{{ image.upload.name }}</span>
              @if (image.size > 0) { <span class="muted">{{ formatSize(image.size) }}</span> }
            </li>
          }
        </ul>
      }
      <div class="attachment-actions">
        <button type="button" class="icon-button" aria-label="Attach images" title="Attach images"
          [disabled]="disabled() || reading() || images().length >= 3"
          (click)="files.click()"><dp-icon name="paperclip" /></button>
      </div>
    </div>
    @if (reading()) { <p role="status">Reading images<dp-loading-dots /></p> }
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; margin: .5rem 0; }
    .attachment-row { display: flex; align-items: flex-start; gap: .75rem; }
    .attachment-actions { display: flex; flex: 0 0 auto; margin-left: auto; }
    .attachment-previews { display: flex; flex: 1; min-width: 0; gap: .75rem; margin: 0; padding: 0; list-style: none; }
    li { display: flex; flex-direction: column; align-items: flex-start; gap: .25rem; flex: 0 1 9rem; min-width: 0; }
    .image-preview { position: relative; max-width: 100%; }
    img { display: block; max-width: 100%; max-height: 6rem; border-radius: .3rem; }
    .remove-image { position: absolute; top: .25rem; right: .25rem; width: 24px; height: 24px;
      display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%;
      background: #000; color: #fff; opacity: 0; pointer-events: none; cursor: pointer;
      filter: drop-shadow(0 1px 2px #000) drop-shadow(0 0 1px #000); }
    .image-preview:hover .remove-image, .image-preview:focus-within .remove-image {
      opacity: 1; pointer-events: auto;
    }
    .remove-image:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .remove-image:disabled { cursor: default; }
    @media (hover: none) { .remove-image { opacity: 1; pointer-events: auto; } }
    li span { max-width: 100%; overflow-wrap: anywhere; font-size: .8rem; }
  `,
})
export class NoteAttachments {
  readonly contextKey = input.required<string>();
  readonly disabled = input(false);
  readonly persistImages = input<((images: ImagePreview[]) => Promise<void>) | null>(null);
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

  async remove(image: ImagePreview): Promise<void> {
    if (this.disabled() || this.reading()) return;
    const images = this.images().filter(value => value !== image);
    const generation = this.generation;
    const context = this.contextKey();
    this.reading.set(true);
    try {
      await this.persistImages()?.(images);
      if (generation !== this.generation || context !== this.contextKey()) return;
      this.images.set(images);
      this.error.set('');
    } catch {
      if (generation === this.generation && context === this.contextKey()) this.error.set('Unable to update the image draft. Try again.');
    } finally {
      if (generation === this.generation && context === this.contextKey()) this.reading.set(false);
    }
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

  dragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = this.disabled() || this.reading() ? 'none' : 'copy';
  }

  drop(event: DragEvent): void {
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (!files.length) return;
    event.preventDefault();
    void this.addFiles(files);
  }

  readonly formatSize = formatImageSize;

  private async addFiles(files: File[]): Promise<void> {
    if (this.disabled() || this.reading() || !files.length) return;
    this.error.set('');
    if (this.images().length + files.length > 3) {
      this.error.set('Use up to three images per field. Remove an image before adding more.');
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
      const images = [...this.images(), ...uploads.map((upload, index) => ({ upload, size: files[index].size, url: `data:${upload.mime_type};base64,${upload.data_base64}` }))];
      if (images.length > 3) { this.error.set('Use up to three images per field.'); return; }
      await this.persistImages()?.(images);
      if (generation !== this.generation || context !== this.contextKey()) return;
      this.images.set(images);
    } catch {
      if (generation === this.generation && context === this.contextKey()) this.error.set('Unable to read the selected image. Try again.');
    } finally {
      if (generation === this.generation && context === this.contextKey()) this.reading.set(false);
    }
  }
}
