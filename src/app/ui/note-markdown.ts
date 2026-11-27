import { Marked, Renderer, type Tokens } from 'marked';
import { markdownLinkTooltip } from './markdown-link-tooltip';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

const noteImagePath = /^\/api\/note-images\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const renderer = new Renderer();
const quoteTextRenderer = new Renderer();
quoteTextRenderer.link = function ({ tokens }) { return this.parser.parseInline(tokens, quoteTextRenderer); };
export const noteQuoteFragment = /^#(story-note-[\w-]+)$/;
export const noteAnchorId = (noteId: string): string => 'story-note-' + noteId;

// Underline is the only supported raw HTML. All other HTML is displayed literally.
renderer.html = ({ text }) => /^<\/?u\s*>$/i.test(text) ? text.toLowerCase() : escapeHtml(text);

renderer.link = function ({ href, title, tokens }) {
  const label = this.parser.parseInline(tokens);
  if (!/^(?:https?:\/\/|mailto:|#)/i.test(href) && !noteImagePath.test(href)) return label;
  if (noteQuoteFragment.test(href)) return '<a href="' + href + '" title="Jump to original note">' + label + '</a>';
  const tooltip = ` title="${escapeHtml(markdownLinkTooltip(href, title))}"`;
  return `<a href="${escapeHtml(href)}"${tooltip} target="_blank" rel="noopener noreferrer">${label}</a>`;
};

renderer.blockquote = function (quote) {
  const blocks = quote.tokens.filter(token => token.type !== 'space');
  const header = blocks[0] as Tokens.Paragraph | undefined;
  if (header?.type !== 'paragraph') return Renderer.prototype.blockquote.call(this, quote);
  const source = header.tokens.find(
    (token): token is Tokens.Link => token.type === 'link' && noteQuoteFragment.test(token.href),
  );
  if (!source) return Renderer.prototype.blockquote.call(this, quote);

  quoteTextRenderer.parser = this.parser;
  const legacy = blocks.length === 1 && header.tokens.length === 1 && source.text !== 'Original note';
  const author = legacy ? '' : this.parser.parseInline(header.tokens.filter(token => token !== source)).trim();
  const excerpt = legacy
    ? '<p>' + this.parser.parseInline(source.tokens, quoteTextRenderer) + '</p>'
    : blocks.slice(1).map(block => block.type === 'paragraph' && block.tokens
      ? '<p>' + this.parser.parseInline(block.tokens, quoteTextRenderer) + '</p>'
      : this.parser.parse([block])).join('');
  return `<blockquote class="note-reply-quote"><div class="note-reply-quote-header">${author}<a href="${escapeHtml(source.href)}">Original note</a></div>${excerpt}</blockquote>`;
};

renderer.image = ({ href, text }) => {
  if (!noteImagePath.test(href)) return escapeHtml(`![${text}](${href})`);
  const source = escapeHtml(href);
  const caption = escapeHtml(text);
  return `<a class="note-image-link" href="${source}" target="_blank" rel="noopener noreferrer" title="Open image in a new tab" aria-label="${caption || 'Image'} — open in a new tab"><img src="${source}" alt="${caption}"></a><span class="note-image-caption">${caption}</span>`;
};

// Angular's HTML sanitizer removes inputs. Accessible, noninteractive checkbox
// symbols preserve task state without introducing editable controls.
renderer.checkbox = ({ checked }) => `<span class="note-task-checkbox" role="checkbox" aria-checked="${checked}" aria-disabled="true" aria-label="${checked ? 'Completed' : 'Incomplete'}">${checked ? '&#9745;' : '&#9744;'}</span> `;

const markdown = new Marked({ renderer, gfm: true, breaks: true, async: false });

/** Returns ordinary HTML; consumers must retain Angular's normal HTML sanitization. */
export function renderNoteMarkdown(body: string): string {
  return markdown.parse(body, { async: false });
}

export function renderInlineMarkdown(text: string): string {
  return markdown.parseInline(text, { async: false });
}

export function createNoteQuote(body: string, noteId: string, author: string, document: Document): string {
  const template = document.createElement('template');
  template.innerHTML = renderNoteMarkdown(body).replace(/<br>|<\/(?:p|h[1-6]|li|pre|blockquote|tr|td|th)>/g, '$& ');
  template.content.querySelectorAll('.note-reply-quote-header').forEach(header => header.remove());
  const text = template.content.textContent?.replace(/\s+/g, ' ').trim() || 'Original note';
  const characters = Array.from(text);
  const limit = 160;
  const excerpt = characters.length > limit ? characters.slice(0, limit).join('').trimEnd() + '…' : text;
  const label = excerpt.replace(/[\\\x60*_\[\]<>&|~.:@#+-]/g, '\\$&');
  return `> **${author}** [Original note](#${noteAnchorId(noteId)})\n>\n> ${label}`;
}
