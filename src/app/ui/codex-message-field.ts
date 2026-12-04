import { Component, computed, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CardImageField } from './card-image-field';
import { REPOSITORY } from '../core/repository';
import { MarkdownField } from './markdown-field';
import { QuickAccept } from './quick-accept';
import { RewriteText } from './rewrite-text';
import { RichMarkdownEditor } from './rich-markdown-editor';
import { TextareaFit } from './textarea-fit';
import { CodexModelPicker } from './codex-model-picker';

/** The notes editor's writing features, shared by every direct Codex message. */
@Component({
  selector: 'dp-codex-message-field',
  imports: [CardImageField, CodexModelPicker, FormsModule, MarkdownField, QuickAccept, RewriteText, RichMarkdownEditor, TextareaFit],
  template: `
    <dp-card-image-field [projectId]="projectId()" [itemId]="itemId()" [context]="context()"
      [draftKey]="'codex:'+context()" [body]="text()" (bodyChange)="textChange.emit($event)" [disabled]="disabled()">
    <dp-markdown-field [label]="label()" [class.codex-composer]="chooseModel()">
      <dp-rewrite-text [projectId]="projectId()" [context]="context()" field="note"
        [label]="label()" [text]="text()" [disabled]="disabled()" [composer]="chooseModel()" (accepted)="textChange.emit($event)">
        <span class="quick-accept-field">
          <textarea #field dpRichMarkdown [richMarkdownKey]="context()" [richMarkdownImageAttachments]="!!repo.uploadCardImages" dpQuickAccept
            [richMarkdownSeparateImages]="!!repo.uploadCardImages"
            [richMarkdownForwardEscape]="forwardEscape()"
            [richMarkdownVisualPlaceholder]="!!visibleSuggestion()"
            (keydown)="replyKeydown($event)" (richMarkdownKeydown)="replyKeydown($event)"
            (quickAccept)="confirm.emit()" dpTextareaFit [id]="fieldId()" [rows]="rows()" maxlength="10000"
            [ngModel]="text()" (ngModelChange)="textChange.emit($event)" [ngModelOptions]="{standalone: true}"
            [disabled]="disabled()" [placeholder]="visibleSuggestion() || placeholder()" [attr.aria-label]="label()"
            [attr.aria-describedby]="fieldId() + (visibleSuggestion() ? '-suggestion' : '-shortcut')"
            [attr.aria-keyshortcuts]="visibleSuggestion() ? 'Tab Control+Enter' : suggestedReply() && text().trim() ? 'Enter Control+Enter' : 'Control+Enter'"></textarea>
          @if (!visibleSuggestion()) {
            <span class="quick-accept-hint" [id]="fieldId() + '-shortcut'">{{suggestedReply() ? 'Enter to send' : 'Ctrl + Enter to confirm'}}</span>
          }
        </span>
        @if (chooseModel()) {
          <dp-codex-model-picker composer-control [compact]="true" [projectId]="projectId()" [itemId]="itemId()" [disabled]="disabled()" />
        }
      </dp-rewrite-text>
    </dp-markdown-field>
    @if (visibleSuggestion()) {
      <p class="muted suggested-reply-hint" [id]="fieldId() + '-suggestion'">Press <kbd>Tab</kbd> to insert</p>
    }
    </dp-card-image-field>
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
    /* Rich editing focuses contenteditable, rather than the hidden textarea. */
    .quick-accept-field:focus-within .quick-accept-hint { visibility: visible; }
    .suggested-reply-hint { margin: .35rem 0 0; font-size: .75rem; }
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
  readonly suggestedReply = input('');
  readonly disabled = input(false);
  readonly chooseModel = input(false);
  readonly forwardEscape = input(false);
  readonly modelPicker = viewChild(CodexModelPicker);
  readonly textChange = output<string>();
  readonly confirm = output<void>();
  protected readonly visibleSuggestion = computed(() => !this.disabled() && !this.text() ? this.suggestedReply() : '');
  private readonly field = viewChild.required<ElementRef<HTMLTextAreaElement>>('field');
  private readonly editor = viewChild.required(RichMarkdownEditor);

  focusEditor(): boolean {
    const field = this.field().nativeElement;
    if (this.disabled() || field.disabled || field.readOnly || !field.isConnected) return false;
    this.editor().focusEnd();
    return true;
  }

  protected replyKeydown(event: KeyboardEvent): void {
    if (!this.suggestedReply() || this.disabled() || event.defaultPrevented ||
        event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
        event.isComposing || event.keyCode === 229) return;
    const field = this.field().nativeElement;
    if (field.readOnly) return;
    const suggestion = this.visibleSuggestion();
    const insert = event.key === 'Tab' && suggestion && !field.value;
    const send = event.key === 'Enter' && !!field.value.trim();
    if (!insert && !send) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (insert) {
      field.value = suggestion;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      this.editor().focusEnd();
    } else {
      this.confirm.emit();
    }
  }
}
