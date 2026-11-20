import { Component, DestroyRef, contentChild, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { CardImageUploads } from '../core/card-image-uploads';
import { REPOSITORY } from '../core/repository';
import { message } from '../core/store';
import { NoteAttachments, ImagePreview } from './note-attachments';
import { RichMarkdownEditor } from './rich-markdown-editor';

const imagePattern = () => /!\[([^\]\r\n]*)\]\((\/api\/note-images\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?:\s+"[^"\r\n]*")?\)/g;

/** Share attachment controls without changing each field's existing save path. */
@Component({
  selector: 'dp-card-image-field',
  imports: [NoteAttachments],
  host: { class: 'card-image-field', '[class.field-image-previews-enabled]': '!!repo.uploadCardImages', '(paste)': 'paste($event)', '(drop)': 'drop($event)', '(dragover)': 'dragOver($event)' },
  template: `
    <ng-content />
    @if (repo.uploadCardImages) {
      <dp-note-attachments #attachments [contextKey]="identity()" [images]="previews()"
        (imagesChange)="changeImages($event)" [reading]="reading()" (readingChange)="setReading($event)"
        [disabled]="disabled() || uploading()" />
      @if (uploading()) { <p class="muted" role="status">Uploading images…</p> }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
        @if (hasPending()) { <button type="button" class="text-button" [disabled]="disabled() || uploading() || reading()" (click)="upload()">Retry image upload</button> }
      }
    }
  `,
  styles: `:host { display: block; width: 100%; min-width: 0; }`,
})
export class CardImageField {
  readonly projectId = input.required<string>();
  readonly itemId = input('');
  readonly context = input<unknown>('');
  readonly body = model.required<string>();
  readonly disabled = input(false);
  readonly maximum = input(10000);
  readonly settled = output<void>();
  readonly repo = inject(REPOSITORY);
  readonly previews = signal<ImagePreview[]>([]);
  readonly reading = signal(false);
  readonly uploading = signal(false);
  readonly error = signal('');
  private readonly editor = contentChild(RichMarkdownEditor, { descendants: true });
  private readonly controls = viewChild(NoteAttachments);
  // The controls belong to our view, not the projected content.
  private readonly uploads = inject(CardImageUploads);
  private readonly key = Symbol('image-field');
  private readonly handledDrops = new WeakSet<DragEvent>();
  private readonly sizes = new Map<string, number>();
  private generation = 0;
  private request?: AbortController;
  private destroyed = false;

  constructor() {
    effect(() => {
      this.projectId(); this.itemId(); this.context();
      untracked(() => {
        this.generation++;
        this.request?.abort();
        this.previews.set([]);
        this.reading.set(false);
        this.uploading.set(false);
        this.error.set('');
        this.syncPreviews(this.body());
      });
    });
    effect(() => {
      const body = this.body();
      untracked(() => this.syncPreviews(body));
    });
    effect(() => {
      this.uploads.set(this.key, this.projectId(), this.itemId(), this.reading() || this.uploading() || this.hasPending());
    });
    effect(onCleanup => {
      const editor = this.editor();
      const subscription = editor?.imageDrop.subscribe(event => this.drop(event));
      onCleanup(() => subscription?.unsubscribe());
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.generation++;
      this.request?.abort();
      this.uploads.set(this.key, '', '', false);
    });
  }

  identity(): string { return `${this.projectId()}:${this.itemId()}:${this.generation}`; }
  hasPending(): boolean { return this.previews().some(image => !!image.upload.data_base64); }

  setReading(reading: boolean): void {
    this.reading.set(reading);
    this.updatePending();
  }
  private updatePending(): void {
    this.uploads.set(this.key, this.projectId(), this.itemId(), !this.destroyed && (this.reading() || this.uploading() || this.hasPending()));
  }
  paste(event: ClipboardEvent): void { this.controls()?.paste(event); }
  dragOver(event: DragEvent): void { this.controls()?.dragOver(event); }
  drop(event: DragEvent): void {
    if (this.handledDrops.has(event)) return;
    this.handledDrops.add(event);
    this.controls()?.drop(event);
  }

  changeImages(images: ImagePreview[]): void {
    if (this.disabled() || this.uploading()) return;
    const retained = new Set(images.map(image => image.url));
    let body = this.body();
    for (const image of this.previews()) {
      if (!image.upload.data_base64 && !retained.has(image.url)) {
        body = body.replace(imagePattern(), (match, _name: string, path: string) => path === image.url ? '' : match);
      }
    }
    this.previews.set(images);
    this.updatePending();
    this.error.set('');
    const changed = body !== this.body();
    if (changed) this.body.set(body);
    if (this.hasPending()) void this.upload();
    else if (changed) this.settled.emit();
  }

  private syncPreviews(body: string): void {
    if (!this.repo.uploadCardImages) return;
    const existing = new Map(this.previews().map(image => [image.url, image]));
    const images: ImagePreview[] = [];
    for (const match of body.matchAll(imagePattern())) {
      const url = match[2];
      if (images.some(image => image.url === url)) continue;
      images.push({ upload: { name: match[1] || 'Image', mime_type: '', data_base64: '' }, url, size: this.sizes.get(url) ?? existing.get(url)?.size ?? 0 });
      if (!this.sizes.has(url)) this.readSize(url);
    }
    this.previews.set([...images, ...this.previews().filter(image => !!image.upload.data_base64)]);
  }

  private readSize(url: string): void {
    const generation = this.generation;
    // Mark in flight; metadata is optional and must never block editing.
    this.sizes.set(url, 0);
    void fetch(url, { method: 'HEAD' }).then(response => {
      const size = Number(response.headers.get('content-length'));
      if (!response.ok || size <= 0 || size > 5242880) return;
      this.sizes.set(url, size);
      if (!this.destroyed && generation === this.generation) this.previews.update(images => images.map(image => image.url === url ? { ...image, size } : image));
    }).catch(() => {});
  }

  async upload(): Promise<void> {
    const pending = this.previews().filter(image => !!image.upload.data_base64);
    if (!pending.length || this.uploading() || this.disabled() || !this.repo.uploadCardImages) return;
    const generation = this.generation;
    const project = this.projectId();
    const item = this.itemId();
    const estimated = pending.map(image => `\n\n![${image.upload.name}](/api/note-images/00000000-0000-0000-0000-000000000000)`).join('');
    if ((this.body().trimEnd() + estimated).length > this.maximum()) {
      this.error.set(`The text and image references must fit within ${this.maximum().toLocaleString()} characters. Shorten the text or remove an image, then retry.`);
      return;
    }
    this.uploading.set(true);
    this.error.set('');
    this.request = new AbortController();
    try {
      const images = await this.repo.uploadCardImages(project, item || undefined, pending.map(image => image.upload), this.request.signal);
      if (this.destroyed || generation !== this.generation) return;
      for (const image of images) this.sizes.set(image.url, image.size);
      const markdown = images.map(image => `![${image.name.replace(/[\\\[\]\r\n]/g, ' ')}](${image.url})`).join('\n\n');
      const value = [this.body().trimEnd(), markdown].filter(Boolean).join('\n\n');
      if (value.length > this.maximum()) throw new Error('The field changed during upload. Shorten it or remove an image, then retry.');
      this.previews.set(this.previews().filter(image => !pending.includes(image)));
      this.body.set(value);
      this.syncPreviews(value);
      this.uploading.set(false);
      this.reading.set(false);
      this.uploads.set(this.key, project, item, false);
      this.settled.emit();
    } catch (error) {
      if (!this.destroyed && generation === this.generation) this.error.set(message(error));
    } finally {
      if (!this.destroyed && generation === this.generation) this.uploading.set(false);
    }
  }
}
