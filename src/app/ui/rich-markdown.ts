import { type Extensions, type MarkdownToken, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownExtensionOptions } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Image } from '@tiptap/extension-image';
import Paragraph from '@tiptap/extension-paragraph';
import { Lexer, Marked } from 'marked';

const localImage = /^\/api\/note-images\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const allowedMarkdownLink = (url: string): boolean => /^(?:https?:\/\/|mailto:|#)/i.test(url) || localImage.test(url);

// Match the saved-note policy: raw HTML is text, apart from the underline
// tokenizer supplied by StarterKit. Never let the rich parser interpret scripts,
// event attributes, arbitrary images, or HTML that saved notes display literally.
function literalHtml(tokens: MarkdownToken[]): void {
  for (const token of tokens) {
    if (token.type === 'html') {
      const text = token.raw ?? token.text ?? '';
      const block = token['block'];
      token.type = block ? 'paragraph' : 'escape';
      token.text = text;
      token.tokens = block ? [{ type: 'escape', raw: text, text }] : undefined;
    } else if (token.tokens) {
      literalHtml(token.tokens);
    }
    if (token.items) literalHtml(token.items);
  }
}

class LiteralHtmlLexer<ParserOutput = string, RendererOutput = string> extends Lexer<ParserOutput, RendererOutput> {
  override lex(src: string) {
    const tokens = super.lex(src);
    literalHtml(tokens);
    return tokens;
  }

  override inlineTokens(src: string, tokens?: Parameters<Lexer<ParserOutput, RendererOutput>['inlineTokens']>[1]) {
    const result = super.inlineTokens(src, tokens);
    literalHtml(result);
    return result;
  }
}

const NoteImage = Image.extend({
  parseHTML() {
    return [{ tag: 'img[src]', getAttrs: element => localImage.test(element.getAttribute('src') ?? '') ? null : false }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const src = String(node.attrs['src'] ?? '');
    if (!localImage.test(src)) return ['span', {}, `![${node.attrs['alt'] ?? ''}](${src})`];
    return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes)];
  },
});

const MarkdownParagraph = Paragraph.extend({
  parseMarkdown(token, helpers) {
    // Images are inline in this editor. Keep an image-only line inside a
    // paragraph instead of the default paragraph parser's block-image unwrap.
    if (token.tokens?.length === 1 && token.tokens[0].type === 'image') {
      return helpers.createNode('paragraph', {}, helpers.parseInline(token.tokens));
    }
    return this.parent!(token, helpers);
  },
  renderMarkdown(node, helpers, context) {
    const content = this.parent!(node, helpers, context);
    // A literal '# title', '- item', '1. item', etc. must remain a paragraph
    // after a rich edit. Tiptap escapes inline syntax but not block prefixes.
    return content
      .replace(/(^|\n)([ \t]*)([>#=+|\-])/g, '$1$2\\$3')
      .replace(/(^|\n)([ \t]*)(\d{1,9})([.)])(?=\s|$)/g, '$1$2$3\\$4')
      .replace(/(^|\n)([ \t]+)/g, (_match, line: string, spaces: string) =>
        line + spaces.replace(/ /g, '&#32;').replace(/\t/g, '&#9;'));
  },
});

export function richMarkdownExtensions(): Extensions {
  // Each editor needs an independent lexer: Tiptap registers extension-specific
  // tokenizers, which must not accumulate across checklist fields or reopenings.
  const marked = new Marked();
  marked.Lexer = LiteralHtmlLexer;
  // Nested task items in mixed lists use the instance method rather than the
  // Lexer constructor; route that path through the same literal-HTML policy.
  marked.lexer = (source, options) => new LiteralHtmlLexer(options ?? marked.defaults).lex(source);
  return [
    StarterKit.configure({
      // The browser supplies the text insertion caret. Image attachments use
      // the field highlight, so an extra block drop cursor is redundant.
      dropcursor: false,
      link: { openOnClick: false, isAllowedUri: allowedMarkdownLink, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } },
      trailingNode: false,
      paragraph: false,
    }),
    MarkdownParagraph,
    TableKit.configure({ table: { resizable: false } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    NoteImage.configure({ inline: true }),
    Markdown.configure({
      // Marked's instance exposes the lexer/defaults/use API used by Tiptap.
      marked: marked as unknown as MarkdownExtensionOptions['marked'],
      markedOptions: { gfm: true, breaks: true },
    }),
  ];
}
