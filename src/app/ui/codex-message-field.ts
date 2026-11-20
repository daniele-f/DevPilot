import { Component, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CardImageField } from './card-image-field';
import { REPOSITORY } from '../core/repository';
import { MarkdownField } from './markdown-field';
import { QuickAccept } from './quick-accept';
import { RewriteText } from './rewrite-text';
import { RichMarkdownEditor } from './rich-markdown-editor';
import { TextareaFit } from './textarea-fit';

/** The notes editor's writing features, shared by every direct Codex message. */
@Component({
  selector: 'dp-codex-message-field',
  imports: [CardImageField, FormsModule, MarkdownField, QuickAccept, RewriteText, RichMarkdownEditor, TextareaFit],
  template: `
    <dp-card-image-field [projectId]="projectId()" [itemId]="itemId()" [context]="context()"
      [draftKey]="'codex:'+context()" [body]="text()" (bodyChange)="textChange.emit($event)" [disabled]="disabled()">
    <dp-markdown-field [label]="label()">
      <dp-rewrite-text [projectId]="projectId()" [context]="context()" field="note"
        [label]="label()" [text]="text()" [disabled]="disabled()" (accepted)="textChange.emit($event)">
        <span class="quick-accept-field">
          <textarea dpRichMarkdown [richMarkdownKey]="context()" [richMarkdownImageAttachments]="!!repo.uploadCardImages" dpQuickAccept
            (quickAccept)="confirm.emit()" dpTextareaFit [id]="fieldId()" [rows]="rows()" maxlength="10000"
            [ngModel]="text()" (ngModelChange)="textChange.emit($event)" [ngModelOptions]="{standalone: true}"
            [disabled]="disabled()" [placeholder]="placeholder()" [attr.aria-label]="label()"
            [attr.aria-describedby]="fieldId() + '-shortcut'" aria-keyshortcuts="Control+Enter"></textarea>
          <span class="quick-accept-hint" [id]="fieldId() + '-shortcut'">Ctrl + Enter to confirm</span>
        </span>
      </dp-rewrite-text>
    </dp-markdown-field>
    </dp-card-image-field>
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
    /* Rich editing focuses contenteditable, rather than the hidden textarea. */
    .quick-accept-field:focus-within .quick-accept-hint { visibility: visible; }
  `,
})
export class CodexMessageField {
  readonly repo = inject(REPOSITORY);
  readonly itemId = input('');
  readonly projectId = input.required<string>();
  readonly context = input.required<string>();
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly text = input.required<string>();
  readonly rows = input(2);
  readonly placeholder = input('');
  readonly disabled = input(false);
  readonly textChange = output<string>();
  readonly confirm = output<void>();
}
