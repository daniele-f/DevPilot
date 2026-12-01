import { Component, DestroyRef, contentChild, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { CardImageUploads } from '../core/card-image-uploads';
import { REPOSITORY } from '../core/repository';
import { ImageDraft, ImageDrafts } from '../core/image-drafts';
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
        [persistImages]="persistImages"
        (imagesChange)="changeImages($event)" [reading]="reading()" (readingChange)="setReading($event)"
        [disabled]="disabled() || uploading() || !draftReady() || !!pendingRestore()" />
      @if (draftError()) { <p class="error" role="status">{{ draftError() }}</p> }
      @if (pendingRestore()) {
        <p class="muted">A saved image draft differs from the current field. Restore it or discard it before continuing.</p>
        <button type="button" class="text-button" [disabled]="disabled()" (click)="restoreSavedDraft()" title="Unavailable while image editing is disabled">Restore draft</button>
        <button type="button" class="text-button" [disabled]="disabled()" (click)="discardSavedDraft()" title="Unavailable while image editing is disabled">Discard draft</button>
      }
      @if (uploading()) { <p class="muted" role="status">Uploading images<span class="loading-dots" aria-hidden="true">…</span></p> }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
        @if (hasPending()) { <button type="button" class="text-button" [disabled]="disabled() || uploading() || reading()" title="Unavailable while image editing or another upload is in progress" (click)="upload()">Retry image upload</button> }
      }
    }
  `,
  styles: `:host { display: block; width: 100%; min-width: 0; }`,
})
export class CardImageField {
  readonly projectId = input.required<string>();
  readonly itemId = input('');
  readonly context = input<unknown>('');
  readonly draftKey = input.required<string>();
  readonly body = model.required<string>();
  readonly disabled = input(false);
  readonly maximum = input(10000);
  readonly settled = output<void>();
  readonly draftActive = output<boolean>();
  readonly repo = inject(REPOSITORY);
  readonly previews = signal<ImagePreview[]>([]);
  readonly reading = signal(false);
  readonly uploading = signal(false);
  readonly error = signal('');
  readonly draftReady = signal(false);
  readonly draftError = signal('');
  readonly pendingRestore = signal<ImageDraft | undefined>(undefined);
  private readonly editor = contentChild(RichMarkdownEditor, { descendants: true });
  private readonly controls = viewChild(NoteAttachments);
  // The controls belong to our view, not the projected content.
  private readonly uploads = inject(CardImageUploads);
  private readonly drafts = inject(ImageDrafts);
  private readonly key = Symbol('image-field');
  private readonly handledDrops = new WeakSet<DragEvent>();
  private readonly sizes = new Map<string, number>();
  private generation = 0;
  private request?: AbortController;
  private destroyed = false;
  private activeDraftKey = '';
  private baseline = '';
  private hadDraft = false;
  private draftWrite = 0;
  private previousProject = '';
  private previousItem: string | undefined;
  private suppressDraft = false;

  constructor() {
    effect(() => {
      this.projectId(); this.itemId(); this.context();
      const key = this.drafts.key(this.projectId(), this.itemId(), this.draftKey());
      untracked(() => {
        this.suppressDraft = false;
        if (this.activeDraftKey && this.previousItem === '' && this.itemId() && this.previousProject === this.projectId()) {
          void this.drafts.save(this.activeDraftKey, undefined).catch(() => {});
        }
        this.previousItem = this.itemId();
        this.previousProject = this.projectId();
        this.generation++;
        this.request?.abort();
        this.previews.set([]);
        this.reading.set(false);
        this.uploading.set(false);
        this.error.set('');
        this.pendingRestore.set(undefined);
        this.draftReady.set(false);
        this.draftError.set('');
        this.baseline = this.body();
        this.activeDraftKey = key;
        this.hadDraft = false;
        this.syncPreviews(this.body());
        const generation = this.generation;
        void this.drafts.load(key).then(draft => {
          if (this.destroyed || generation !== this.generation) return;
          this.hadDraft = !!draft;
          if (draft) {
            if (this.body() === this.baseline && (draft.baseline === this.baseline || draft.body === this.baseline)) {
              this.applyDraft(draft);
            } else this.pendingRestore.set(draft);
          }
        }).catch(() => {
          if (!this.destroyed && generation === this.generation) this.draftError.set('Image draft storage is unavailable. Keep this page open until you save or send your images.');
        }).finally(() => {
          if (!this.destroyed && generation === this.generation) { this.draftReady.set(true); this.updatePending(); }
        });
      });
    });
    effect(() => {
      const body = this.body();
      untracked(() => this.syncPreviews(body));
    });
    effect(() => {
      this.uploads.set(this.key, this.projectId(), this.itemId(), !this.draftReady() || !!this.pendingRestore() || this.reading() || this.uploading() || this.hasPending());
    });
    effect(() => {
      const ready = this.draftReady();
      const conflict = this.pendingRestore();
      const reading = this.reading();
      const body = this.body();
      const previews = this.previews();
      if (!ready || conflict || reading) return;
      untracked(() => this.persistDraft(body, previews));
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
    this.uploads.set(this.key, this.projectId(), this.itemId(), !this.destroyed && (!this.draftReady() || !!this.pendingRestore() || this.reading() || this.uploading() || this.hasPending()));
  }

  private applyDraft(draft: ImageDraft): void {
    if (draft.body !== this.body()) this.body.set(draft.body);
    this.previews.set(draft.pending.map(image => ({ ...image, url: `data:${image.upload.mime_type};base64,${image.upload.data_base64}` })));
    this.syncPreviews(draft.body);
    if (draft.pending.length) this.error.set('Unsent images restored. Retry the upload, or remove them to continue.');
  }

  restoreSavedDraft(): void {
    const draft = this.pendingRestore();
    if (!draft || this.disabled()) return;
    this.applyDraft(draft);
    this.pendingRestore.set(undefined);
    this.updatePending();
  }

  discardSavedDraft(): void {
    this.pendingRestore.set(undefined);
    this.hadDraft = true;
    this.persistDraft(this.body(), this.previews());
    this.updatePending();
  }

  private persistDraft(body: string, previews: ImagePreview[]): Promise<void> {
    if (!this.repo.uploadCardImages || !this.activeDraftKey || this.suppressDraft) return Promise.resolve();
    const pending = previews.filter(image => !!image.upload.data_base64).map(image => ({ upload: image.upload, size: image.size }));
    const needsDraft = pending.length > 0 || (body !== this.baseline && (imagePattern().test(body) || imagePattern().test(this.baseline)));
    this.draftActive.emit(needsDraft);
    if (!needsDraft && !this.hadDraft) return Promise.resolve();
    this.hadDraft = needsDraft;
    const key = this.activeDraftKey;
    const write = ++this.draftWrite;
    return this.drafts.save(key, needsDraft ? { body, baseline: this.baseline, pending } : undefined).then(() => {
      if (!this.destroyed && key === this.activeDraftKey && write === this.draftWrite) this.draftError.set('');
    }).catch(() => {
      if (!this.destroyed && key === this.activeDraftKey && write === this.draftWrite) this.draftError.set('Image drafts could not be saved on this device. Keep this page open until you save or send your images.');
    });
  }

  readonly persistImages = (images: ImagePreview[]): Promise<void> => this.persistDraft(this.bodyAfterRemoval(images), images);

  discardDraft(): void {
    this.suppressDraft = true;
    this.generation++;
    this.request?.abort();
    this.previews.set([]);
    this.pendingRestore.set(undefined);
    this.uploading.set(false);
    this.reading.set(false);
    this.controls()?.clear();
    this.updatePending();
    if (this.activeDraftKey) void this.drafts.save(this.activeDraftKey, undefined).catch(() => {});
  }

  private bodyAfterRemoval(images: ImagePreview[]): string {
    const retained = new Set(images.map(image => image.url));
    let body = this.body();
    for (const image of this.previews()) {
      if (!image.upload.data_base64 && !retained.has(image.url)) {
        body = body.replace(imagePattern(), (match, _name: string, path: string) => path === image.url ? '' : match);
      }
    }
    return body;
  }
  paste(event: ClipboardEvent): void { this.controls()?.paste(event); }
  dragOver(event: DragEvent): void { this.controls()?.dragOver(event); }
  drop(event: DragEvent): void {
    if (this.handledDrops.has(event)) return;
    this.handledDrops.add(event);
    this.controls()?.drop(event);
  }

  changeImages(images: ImagePreview[]): void {
    if (this.disabled() || this.uploading() || !this.draftReady() || this.suppressDraft) return;
    const body = this.bodyAfterRemoval(images);
    this.previews.set(images);
    this.persistDraft(body, images);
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
    if (!pending.length || this.uploading() || this.disabled() || !this.draftReady() || !this.repo.uploadCardImages) return;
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
      void this.persistDraft(value, this.previews().filter(image => !pending.includes(image)));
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
