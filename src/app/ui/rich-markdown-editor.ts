import { afterEveryRender, DestroyRef, Directive, ElementRef, inject, input, NgZone } from '@angular/core';
import { Editor, Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { CardReferences } from './card-references';
import { referenceHref, referenceParts } from './card-reference-text';
import { MARKDOWN_RICH_MODE } from './markdown-mode';
import { richMarkdownExtensions } from './rich-markdown';
import { editorReferenceAtPoint } from './editor-reference-probe';

let nextEditorId = 0;

/** Adapt the existing Angular textarea instead of creating a second form value. */
@Directive({ selector: 'textarea[dpRichMarkdown]' })
export class RichMarkdownEditor {
  readonly contextKey = input<unknown>('', { alias: 'richMarkdownKey' });
  private readonly source = inject<ElementRef<HTMLTextAreaElement>>(ElementRef).nativeElement;
  private readonly richMode = inject(MARKDOWN_RICH_MODE);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly references = inject(CardReferences);
  private referenceNumbers?: ReadonlySet<number>;
  private editor?: Editor;
  private releaseReferences?: () => void;
  private container?: HTMLDivElement;
  private status?: HTMLParagraphElement;
  private lastSource = '';
  private lastContext: unknown = '';
  private replacing = false;
  private disposed = false;
  private labels: HTMLLabelElement[] = [];
  private initialFocus = false;
  private readonly editorId = `formatted-markdown-${++nextEditorId}`;

  constructor() {
    afterEveryRender(() => this.sync());
    this.destroyRef.onDestroy(() => {
      this.disposed = true;
      this.releaseReferences?.();
      this.editor?.destroy();
      this.container?.remove();
      this.status?.remove();
    });
  }

  private sync(): void {
    if (this.disposed || !this.source.isConnected) return;
    if (!this.container) {
      this.container = document.createElement('div');
      this.container.className = 'rich-markdown-container';
      this.status = document.createElement('p');
      this.status.className = 'rich-markdown-status error';
      this.status.setAttribute('role', 'status');
      this.source.after(this.container, this.status);
      this.labels = Array.from(this.source.labels ?? []);
      for (const label of this.labels) {
        label.addEventListener('click', this.focusFromLabel);
        this.destroyRef.onDestroy(() => label.removeEventListener('click', this.focusFromLabel));
      }
      // A label click or existing focus request should reach the visible editor.
      this.source.addEventListener('focus', this.forwardFocus);
      this.destroyRef.onDestroy(() => this.source.removeEventListener('focus', this.forwardFocus));
    }
    if (this.lastContext !== this.contextKey()) {
      this.replacing = true;
      this.releaseReferences?.();
      this.editor?.destroy();
      this.editor = undefined;
      this.replacing = false;
      this.lastContext = this.contextKey();
    }
    const rich = this.richMode();
    if (rich && (!this.editor || this.lastSource !== this.source.value)) {
      // Recreate on external changes (rewrite, draft restore, another story,
      // successful submission), so undo cannot restore a different document.
      this.replaceEditor();
    }
    const focusedSource = this.source.ownerDocument.activeElement === this.source;
    this.source.style.setProperty('display', rich ? 'none' : 'block', 'important');
    this.container.hidden = !rich;
    this.status!.hidden = !rich || !this.status!.textContent;
    if (!this.editor) return;
    const numbers = this.references.numbers();
    if (numbers !== this.referenceNumbers) {
      this.referenceNumbers = numbers;
      this.editor.view.dispatch(this.editor.state.tr.setMeta('cardReferences', true));
    }
    if (this.editor.isEditable === this.source.disabled) this.editor.setEditable(!this.source.disabled, false);
    this.initialFocus ||= this.source.hasAttribute('cdkFocusInitial');
    if (this.initialFocus) {
      this.editor!.view.dom.toggleAttribute('cdkFocusInitial', rich);
      this.source.toggleAttribute('cdkFocusInitial', !rich);
    }
    if (rich && focusedSource) this.editor!.commands.focus();
  }

  private readonly forwardFocus = (): void => {
    if (this.richMode()) this.editor?.commands.focus();
  };

  private readonly focusFromLabel = (event: MouseEvent): void => {
    if (this.richMode()) {
      event.preventDefault();
      this.editor?.commands.focus();
    }
  };

  private replaceEditor(): void {
    this.replacing = true;
    this.releaseReferences?.();
    this.editor?.destroy();
    this.lastSource = this.source.value;
    this.status!.textContent = '';
    this.status!.hidden = true;
    const adapter = this;
    const limit = Extension.create({
      name: 'markdownSourceLimit',
      addProseMirrorPlugins() {
        return [new Plugin({
          props: {
            decorations(state) {
              const decorations: Decoration[] = [];
              state.doc.descendants((node, position, parent) => {
                if (!node.isText || parent?.type.spec.code || node.marks.some(mark => mark.type.name === 'code' || mark.type.name === 'link')) return;
                let offset = 0;
                for (const part of referenceParts(node.text ?? '', adapter.references.numbers())) {
                  if (part.number) decorations.push(Decoration.inline(position + offset, position + offset + part.text.length, {
                    nodeName: 'a', class: 'dp-card-reference', href: referenceHref(part.number), tabindex: '0',
                  }));
                  offset += part.text.length;
                }
              });
              return DecorationSet.create(state.doc, decorations);
            },
          },
          filterTransaction(transaction) {
            if (!transaction.docChanged || adapter.replacing) return true;
            if (adapter.source.disabled) return false;
            const maximum = adapter.source.maxLength;
            if (maximum < 0) return true;
            const size = thisEditor.markdown!.serialize(transaction.doc.toJSON()).length;
            const oldSize = adapter.source.value.length;
            if (size <= maximum || (oldSize > maximum && size < oldSize)) {
              adapter.status!.textContent = '';
              adapter.status!.hidden = true;
              return true;
            }
            adapter.status!.textContent = `Maximum ${maximum.toLocaleString()} Markdown characters. Shorten the content to continue.`;
            adapter.status!.hidden = false;
            return false;
          },
        })];
      },
    });
    const thisEditor: Editor = new Editor({
      element: this.container!,
      extensions: [...richMarkdownExtensions(), limit],
      content: this.lastSource,
      contentType: 'markdown',
      editable: !this.source.disabled,
      editorProps: {
        attributes: {
          id: this.editorId, class: 'rich-markdown-input', role: 'textbox', 'aria-multiline': 'true',
          'aria-label': this.source.getAttribute('aria-label') ?? this.labels[0]?.textContent?.trim() ?? 'Markdown content',
          'aria-keyshortcuts': 'Control+Enter',
          'data-placeholder': this.source.placeholder,
        },
        handleDOMEvents: {
          keydown: (_view, event) => {
            if (event.key !== 'Enter' || !event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return false;
            event.preventDefault();
            event.stopPropagation();
            this.zone.run(() => this.source.dispatchEvent(new KeyboardEvent('keydown', {
              key: 'Enter', ctrlKey: true, repeat: event.repeat, bubbles: true, cancelable: true,
            })));
            return true;
          },
        },
        handlePaste: (_view, event) => {
          const text = event.clipboardData?.getData('text/plain');
          if (text === undefined) return false;
          event.preventDefault();
          // Paste Markdown/plain text only. Never interpret arbitrary clipboard HTML.
          if (text) {
            if (thisEditor.isActive('codeBlock') || thisEditor.isActive('code')) {
              thisEditor.view.dispatch(thisEditor.state.tr.insertText(text));
            } else thisEditor.commands.insertContent(text, { contentType: 'markdown' });
          }
          return true;
        },
        clipboardTextSerializer: slice => thisEditor.markdown!.serialize({ type: 'doc', content: slice.content.toJSON() }),
        handleDrop: (_view, event) => {
          if (event.dataTransfer?.files.length || event.dataTransfer?.getData('text/html')) {
            event.preventDefault();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor }) => {
        if (this.replacing || this.disposed) return;
        this.zone.run(() => {
          this.lastSource = editor.isEmpty ? '' : editor.getMarkdown();
          this.source.value = this.lastSource;
          this.source.dispatchEvent(new Event('input', { bubbles: true }));
          this.setEmptyState(editor);
        });
      },
      onBlur: () => {
        if (!this.replacing && !this.disposed) this.zone.run(() => this.source.dispatchEvent(new Event('blur')));
      },
    });
    this.editor = thisEditor;
    this.releaseReferences = this.references.registerEditor(thisEditor.view.dom,
      (x, y) => editorReferenceAtPoint(thisEditor.view, this.references.numbers(), x, y));
    this.setEmptyState(thisEditor);
    this.replacing = false;
  }

  private setEmptyState(editor: Editor): void {
    const paragraph = editor.view.dom.firstElementChild;
    paragraph?.classList.toggle('is-editor-empty', editor.isEmpty);
    if (editor.isEmpty) paragraph?.setAttribute('data-placeholder', this.source.placeholder);
  }
}
