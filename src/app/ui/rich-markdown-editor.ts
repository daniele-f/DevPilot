import { afterEveryRender, DestroyRef, Directive, ElementRef, inject, input, NgZone, output, signal } from '@angular/core';
import { Editor, Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { CardReferences } from './card-references';
import { referenceHref, referenceParts } from './card-reference-text';
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { MARKDOWN_RICH_MODE } from './markdown-mode';
import { richMarkdownExtensions } from './rich-markdown';
import { markdownLinkTooltip } from './markdown-link-tooltip';
import { editorReferenceAtPoint } from './editor-reference-probe';
import { pasteMarkdown } from './rich-markdown-paste';
import { appendAttachmentMarkdown, splitAttachmentMarkdown } from './attachment-markdown';

let nextEditorId = 0;

function previewLineBottoms(content: HTMLElement): number[] {
  const document = content.ownerDocument;
  const nodes = document.createTreeWalker(content, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const range = document.createRange();
  const fragments: DOMRect[] = [];
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    if (node instanceof Text) {
      range.selectNodeContents(node);
      fragments.push(...Array.from(range.getClientRects()));
    } else if (node instanceof HTMLElement && node.matches('br, img, hr')) {
      fragments.push(node.getBoundingClientRect());
    }
  }
  // Inline formatting splits one visual line across several DOM fragments.
  // Group vertically overlapping fragments so wraps count and block margins don't.
  const lines: number[] = [];
  fragments.sort((left, right) => left.top - right.top);
  for (const { top, bottom } of fragments) {
    if (bottom <= top) continue;
    const previous = lines.length - 1;
    if (previous >= 0 && top < lines[previous]) {
      lines[previous] = Math.max(lines[previous], bottom);
    } else {
      if (lines.length === 9) break;
      lines.push(bottom);
    }
  }
  return lines;
}

/** Adapt the existing Angular textarea instead of creating a second form value. */
@Directive({ selector: 'textarea[dpRichMarkdown]' })
export class RichMarkdownEditor {
  readonly contextKey = input<unknown>('', { alias: 'richMarkdownKey' });
  readonly collapseEnabled = input(false, { alias: 'richMarkdownCollapsible' });
  readonly forwardEscape = input(false, { alias: 'richMarkdownForwardEscape' });
  readonly visualPlaceholder = input(false, { alias: 'richMarkdownVisualPlaceholder' });
  readonly collapsible = signal(false);
  readonly expanded = signal(false);
  readonly editorId = `formatted-markdown-${++nextEditorId}`;
  readonly imageAttachments = input(false, { alias: 'richMarkdownImageAttachments' });
  readonly separateImages = input(false, { alias: 'richMarkdownSeparateImages' });
  readonly imageDrop = output<DragEvent>({ alias: 'richMarkdownImageDrop' });
  readonly keydown = output<KeyboardEvent>({ alias: 'richMarkdownKeydown' });
  private readonly source = inject<ElementRef<HTMLTextAreaElement>>(ElementRef).nativeElement;
  private readonly richMode = inject(MARKDOWN_RICH_MODE);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly references = inject(CardReferences);
  private referenceNumbers?: ReadonlySet<number>;
  private editor?: Editor;
  private releaseReferences?: () => void;
  private container?: HTMLDivElement;
  private placeholderPreview?: HTMLSpanElement;
  private status?: HTMLParagraphElement;
  private lastSource = '';
  private lastSeparateImages = false;
  private attachmentImages: readonly string[] = [];
  private lastContext: unknown = '';
  private replacing = false;
  private disposed = false;
  private labels: HTMLLabelElement[] = [];
  private initialFocus = false;
  private dragResetTimer?: ReturnType<typeof setTimeout>;
  private textDropCaret?: HTMLDivElement;
  private syncState: unknown[] = [];
  private descriptionObserver?: ResizeObserver;

  toggleExpanded(): void {
    this.expanded.update(value => !value);
    this.resizeDescription();
  }

  private resizeDescription(): void {
    const container = this.container;
    const content = this.editor?.view.dom;
    if (!container || !content || container.hidden || !content.offsetWidth || !this.collapseEnabled()) return;
    const lines = previewLineBottoms(content);
    const canCollapse = lines.length > 8;
    this.collapsible.set(canCollapse);
    const collapsed = canCollapse && !this.expanded();
    container.classList.toggle('description-with-toggle', canCollapse);
    container.classList.toggle('description-collapsed', collapsed);
    // Position the cut between the sixth and seventh lines, including any
    // spacing introduced by paragraphs, lists, or other Markdown blocks.
    const previewHeight = collapsed
      ? Math.ceil(lines[5] - content.getBoundingClientRect().top + 3)
      : content.offsetHeight;
    container.style.height = canCollapse
      ? `${previewHeight + 2}px`
      : '';
  }

  focusEnd(): void {
    if (this.disposed || !this.source.isConnected || this.source.disabled) return;
    this.sync();
    if (this.richMode() && this.editor) {
      this.editor.commands.focus('end');
    } else {
      this.source.focus();
      this.source.setSelectionRange(this.source.value.length, this.source.value.length);
    }
  }

  constructor() {
    // ngModel writes the textarea value as a property, so an attribute observer
    // cannot detect external rewrites. Read a cheap snapshot after rendering
    // and only touch the editor DOM when relevant state actually changes.
    afterEveryRender({ write: () => {
      const state = [this.source.value, this.source.disabled, this.source.placeholder,
        this.source.getAttribute('aria-describedby'), this.source.getAttribute('aria-keyshortcuts'),
        this.source.hasAttribute('cdkFocusInitial'), this.contextKey(), this.richMode(),
        this.imageAttachments(), this.separateImages(), this.collapseEnabled(), this.visualPlaceholder(), this.references.numbers()];
      if (state.every((value, index) => value === this.syncState[index])) return;
      this.syncState = state;
      this.sync();
    } });
    const document = this.source.ownerDocument;
    // Capture document drags so the input is discoverable before it is hovered.
    document.addEventListener('dragenter', this.highlightImageDrop, true);
    document.addEventListener('dragover', this.highlightImageDrop, true);
    document.addEventListener('dragleave', this.leaveImagePage, true);
    document.addEventListener('drop', this.finishImageDrag, true);
    document.addEventListener('dragend', this.resetImageDrop, true);
    this.destroyRef.onDestroy(() => {
      this.disposed = true;
      this.releaseReferences?.();
      document.removeEventListener('dragenter', this.highlightImageDrop, true);
      document.removeEventListener('dragover', this.highlightImageDrop, true);
      document.removeEventListener('dragleave', this.leaveImagePage, true);
      document.removeEventListener('drop', this.finishImageDrag, true);
      document.removeEventListener('dragend', this.resetImageDrop, true);
      this.resetImageDrop();
      this.descriptionObserver?.disconnect();
      this.editor?.destroy();
      this.container?.remove();
      this.status?.remove();
    });
  }

  private readonly highlightImageDrop = (event: DragEvent): void => {
    if (!this.imageAttachments() || this.source.disabled || !event.dataTransfer?.types.includes('Files')) {
      this.resetImageDrop();
      this.showTextDropCaret(event);
      return;
    }
    this.clearTextDropCaret();
    const target = event.target;
    const overInput = target instanceof Node && (this.container?.contains(target) || target === this.source);
    for (const element of [this.container, this.source]) {
      element?.classList.add('note-image-drop-ready');
      element?.classList.toggle('note-image-drop-active', !!overInput);
    }
    // Prevent a file dropped elsewhere in this page from navigating away.
    if (event.type === 'dragover') {
      event.preventDefault();
      event.dataTransfer.dropEffect = this.enabledDropTarget(event.target) ? 'copy' : 'none';
    }
    clearTimeout(this.dragResetTimer);
    this.dragResetTimer = setTimeout(this.resetImageDrop, 1500);
  };

  private readonly leaveImagePage = (event: DragEvent): void => {
    if (!(event.relatedTarget instanceof Node) || !this.container?.contains(event.relatedTarget)) this.clearTextDropCaret();
    if (!event.relatedTarget && (event.clientX <= 0 || event.clientY <= 0 ||
        event.clientX >= this.source.ownerDocument.documentElement.clientWidth ||
        event.clientY >= this.source.ownerDocument.documentElement.clientHeight)) this.resetImageDrop();
  };

  private readonly finishImageDrag = (event: DragEvent): void => {
    // Every editor observes the document. Recognize all enabled image inputs,
    // so one field cannot swallow a different field's ProseMirror drop event.
    if (this.imageAttachments() && event.dataTransfer?.files.length && !this.enabledDropTarget(event.target)) event.preventDefault();
    this.resetImageDrop();
  };

  private enabledDropTarget(target: EventTarget | null): Element | null {
    const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    return element?.closest('.image-attachment-target') ?? null;
  }

  private readonly resetImageDrop = (): void => {
    clearTimeout(this.dragResetTimer);
    this.clearTextDropCaret();
    for (const element of [this.container, this.source]) {
      element?.classList.remove('note-image-drop-ready', 'note-image-drop-active');
    }
  };

  private textDropPosition(event: DragEvent): number | undefined {
    const view = this.editor?.view;
    const position = view?.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
    if (!view || position === undefined) return undefined;
    const selection = TextSelection.near(view.state.doc.resolve(position));
    return selection.$from.parent.inlineContent ? selection.from : undefined;
  }

  private showTextDropCaret(event: DragEvent): void {
    if (this.source.disabled || !this.richMode() || !this.editor ||
        event.dataTransfer?.types.includes('Files') || !event.dataTransfer?.types.includes('text/plain') ||
        !(event.target instanceof Node) || !this.container?.contains(event.target)) return;
    const position = this.textDropPosition(event);
    if (position === undefined) return;
    const coordinates = this.editor.view.coordsAtPos(position);
    const caret = this.textDropCaret = this.source.ownerDocument.createElement('div');
    caret.className = 'rich-markdown-text-drop-caret';
    caret.setAttribute('aria-hidden', 'true');
    Object.assign(caret.style, { left: `${coordinates.left}px`, top: `${coordinates.top}px`, height: `${Math.max(12, coordinates.bottom - coordinates.top)}px` });
    this.source.ownerDocument.body.append(caret);
  }

  private clearTextDropCaret(): void {
    this.textDropCaret?.remove();
    this.textDropCaret = undefined;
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
      this.descriptionObserver?.disconnect();
      this.expanded.set(false);
      this.container.classList.remove('description-with-toggle', 'description-collapsed');
      this.container.style.height = '';
      this.container.scrollTop = 0;
      this.resetImageDrop();
      this.replacing = true;
      this.releaseReferences?.();
      this.editor?.destroy();
      this.editor = undefined;
      this.replacing = false;
      this.lastContext = this.contextKey();
    }
    const rich = this.richMode();
    const canAttach = this.imageAttachments() && !this.source.disabled;
    this.source.classList.toggle('image-attachment-target', canAttach && !rich);
    this.container.classList.toggle('image-attachment-target', canAttach && rich);
    const measureDescription = rich && this.collapseEnabled();
    const measurementChanged = this.container.classList.contains('description-scrollport') !== measureDescription;
    this.container.classList.toggle('description-scrollport', measureDescription);
    if (rich && this.editor && this.lastSeparateImages && this.separateImages() && this.lastSource !== this.source.value) {
      this.syncAttachmentReferences();
    }
    const replace = rich && (!this.editor || this.lastSource !== this.source.value || this.lastSeparateImages !== this.separateImages());
    const previousScroll = this.container.scrollTop;
    if (replace) {
      // Recreate on external changes (rewrite, draft restore, another story,
      // successful submission), so undo cannot restore a different document.
      this.replaceEditor();
    }
    const focusedSource = this.source.ownerDocument.activeElement === this.source;
    this.source.style.setProperty('display', rich ? 'none' : 'block', 'important');
    this.container.hidden = !rich;
    this.status!.hidden = !rich || !this.status!.textContent;
    if (!this.editor) return;
    if (replace || measurementChanged) {
      this.descriptionObserver?.disconnect();
      if (measureDescription) {
        this.resizeDescription();
        this.container.scrollTop = previousScroll;
        if (typeof ResizeObserver !== 'undefined') {
          this.descriptionObserver ??= new ResizeObserver(() => this.resizeDescription());
          this.descriptionObserver.observe(this.editor.view.dom);
        }
      } else {
        this.collapsible.set(false);
        this.expanded.set(false);
        this.container.classList.remove('description-with-toggle', 'description-collapsed');
        this.container.style.height = '';
      }
    }
    const numbers = this.references.numbers();
    if (numbers !== this.referenceNumbers) {
      this.referenceNumbers = numbers;
      this.editor.view.dispatch(this.editor.state.tr.setMeta('cardReferences', true));
    }
    if (this.editor.isEditable === this.source.disabled) this.editor.setEditable(!this.source.disabled, false);
    const editable = this.editor.view.dom;
    for (const name of ['aria-describedby', 'aria-keyshortcuts']) {
      const value = this.source.getAttribute(name);
      if (value) editable.setAttribute(name, value);
      else if (name === 'aria-describedby') editable.removeAttribute(name);
    }
    if (this.source.placeholder) editable.setAttribute('aria-placeholder', this.source.placeholder);
    else editable.removeAttribute('aria-placeholder');
    this.setEmptyState(this.editor);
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

  private syncAttachmentReferences(): void {
    const body = this.source.value;
    const { text, images } = splitAttachmentMarkdown(body);
    const previousText = splitAttachmentMarkdown(this.lastSource).text;
    const referencesChanged = images.length !== this.attachmentImages.length
      || images.some((image, index) => image !== this.attachmentImages[index]);
    // Uploads trim trailing whitespace before appending references. Neither
    // that normalization nor the hidden references need to replace the editor.
    if (referencesChanged && (text === previousText || (images.length > 0 && text === previousText.trimEnd()))) {
      this.attachmentImages = images;
      this.lastSource = body;
    }
  }

  private replaceEditor(): void {
    this.resetImageDrop();
    this.replacing = true;
    this.releaseReferences?.();
    this.editor?.destroy();
    this.lastSource = this.source.value;
    this.lastSeparateImages = this.separateImages();
    // Fields with a separate attachment tray keep its images out of the editable document.
    const { text, images } = this.lastSeparateImages
      ? splitAttachmentMarkdown(this.lastSource) : { text: this.lastSource, images: [] };
    this.attachmentImages = images;
    const withImages = (markdown: string) => appendAttachmentMarkdown(markdown, this.attachmentImages);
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
                const link = node.marks.find(mark => mark.type.name === 'link');
                if (node.isText && link) {
                  decorations.push(Decoration.inline(position, position + node.nodeSize, {
                    title: markdownLinkTooltip(String(link.attrs['href'] ?? ''), link.attrs['title']),
                  }));
                }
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
            const size = withImages(thisEditor.markdown!.serialize(transaction.doc.toJSON())).length;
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
      content: text,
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
          dragover: (_view, event) => {
            if (!this.imageAttachments() || !event.dataTransfer?.types.includes('Files')) return false;
            event.preventDefault();
            event.dataTransfer.dropEffect = this.source.disabled ? 'none' : 'copy';
            return true;
          },
          keydown: (view, event) => {
            if (event.defaultPrevented || event.isComposing || view.composing) return false;
            if ((event.key === 'Tab' || event.key === 'Enter') && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey) {
              this.zone.run(() => this.keydown.emit(event));
              if (event.defaultPrevented) return true;
            }
            const quickAccept = event.key === 'Enter' && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
            // ProseMirror prevents Escape by default. Give the card's keyboard handler
            // an unhandled event from the source field before the editor consumes it.
            const cancelEdit = event.key === 'Escape' && this.forwardEscape();
            if (!quickAccept && !cancelEdit) return false;
            event.preventDefault();
            event.stopPropagation();
            this.zone.run(() => this.source.dispatchEvent(new KeyboardEvent('keydown', {
              key: event.key, ctrlKey: event.ctrlKey, repeat: event.repeat, bubbles: true, cancelable: true,
            })));
            return true;
          },
        },
        handlePaste: (_view, event) => {
          // Let the surrounding note composer receive files without also pasting
          // their text/HTML representation into the Markdown editor.
          if (this.imageAttachments() && event.clipboardData?.files.length) {
            event.preventDefault();
            return true;
          }
          const text = event.clipboardData?.getData('text/plain');
          if (text === undefined) return false;
          event.preventDefault();
          // Paste Markdown/plain text only. Never interpret arbitrary clipboard HTML.
          if (text) {
            if (thisEditor.isActive('codeBlock') || thisEditor.isActive('code')) {
              thisEditor.view.dispatch(thisEditor.state.tr.insertText(text));
            } else pasteMarkdown(thisEditor, text);
          }
          return true;
        },
        clipboardTextSerializer: slice => thisEditor.markdown!.serialize({ type: 'doc', content: slice.content.toJSON() }),
        handleDrop: (view, event, _slice, moved) => {
          if (this.imageAttachments() && event.dataTransfer?.files.length) {
            event.preventDefault();
            this.zone.run(() => this.imageDrop.emit(event));
            return true;
          }
          if (event.dataTransfer?.files.length) {
            event.preventDefault();
            return true;
          }
          // ProseMirror already knows how to move this editor's own selection
          // without duplicating it or deleting the wrong range.
          if (moved) return false;
          const text = event.dataTransfer?.getData('text/plain');
          if (text) {
            event.preventDefault();
            const position = this.textDropPosition(event);
            if (position === undefined || this.source.disabled) return true;
            const target = view.state.doc.resolve(position);
            if (target.parent.type.spec.code) {
              const transaction = view.state.tr.insertText(text, position, position);
              transaction.setSelection(TextSelection.near(transaction.doc.resolve(position + text.length)));
              view.dispatch(transaction.scrollIntoView().setMeta('uiEvent', 'drop'));
            } else {
              // A drop is literal selected text, not a Markdown document. Inline
              // hard breaks preserve newlines without introducing paragraphs.
              const nodes: ProseMirrorNode[] = [];
              const lines = text.replace(/\r\n?/g, '\n').split('\n');
              const marks = target.marks();
              lines.forEach((line, index) => {
                if (index) nodes.push(view.state.schema.nodes['hardBreak'].create(null, null, marks));
                if (line) nodes.push(view.state.schema.text(line, marks));
              });
              const content = Fragment.fromArray(nodes);
              const transaction = view.state.tr.replaceWith(position, position, content);
              transaction.setSelection(TextSelection.near(transaction.doc.resolve(position + content.size)));
              view.dispatch(transaction.scrollIntoView().setMeta('uiEvent', 'drop'));
            }
            thisEditor.commands.focus();
            return true;
          }
          if (event.dataTransfer?.getData('text/html')) {
            event.preventDefault();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor }) => {
        if (this.replacing || this.disposed) return;
        this.zone.run(() => {
          this.lastSource = withImages(editor.isEmpty ? '' : editor.getMarkdown());
          this.source.value = this.lastSource;
          this.source.dispatchEvent(new Event('input', { bubbles: true }));
          this.setEmptyState(editor);
          this.resizeDescription();
        });
        this.syncCaretAfterHardBreak(editor);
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

  private syncCaretAfterHardBreak({ state, view }: Editor): void {
    const { selection } = state;
    if (!selection.empty || selection.$head.nodeBefore?.type.name !== 'hardBreak' || !view.hasFocus()) return;
    const document = view.dom.ownerDocument;
    if (!/\bGecko\/\d+/i.test(document.defaultView?.navigator.userAgent ?? '')) return;
    const domSelection = document.getSelection();
    if (!domSelection?.isCollapsed) return;

    // ProseMirror 1.43 dropped the Range workaround for Firefox's caret
    // lag after a <br>. Restore it after the editor has rendered the break.
    const { node, offset } = view.domAtPos(selection.head, -1);
    const range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    domSelection.removeAllRanges();
    domSelection.addRange(range);
  }

  private setEmptyState(editor: Editor): void {
    const empty = editor.isEmpty;
    const placeholder = empty ? this.source.placeholder : '';
    const preview = placeholder && this.visualPlaceholder() ? placeholder : '';
    const paragraph = editor.view.dom.firstElementChild;
    paragraph?.classList.toggle('is-editor-empty', empty && !preview);
    if (empty && !preview) paragraph?.setAttribute('data-placeholder', placeholder);

    if (!preview) {
      this.placeholderPreview?.remove();
      this.placeholderPreview = undefined;
      return;
    }
    // Keep the visual hint outside the editable document and its draft value.
    if (!this.placeholderPreview) {
      this.placeholderPreview = this.source.ownerDocument.createElement('span');
      this.placeholderPreview.className = 'rich-markdown-placeholder';
      this.placeholderPreview.setAttribute('aria-hidden', 'true');
      this.container!.append(this.placeholderPreview);
    }
    this.placeholderPreview.textContent = preview;
  }
}
