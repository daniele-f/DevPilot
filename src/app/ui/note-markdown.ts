import { Marked, Renderer, type Tokens } from 'marked';
import { formatDate } from '@angular/common';
import { defaultTimestampFormats } from '../core/settings-preferences';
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
export type QuoteSource = { author?: string | null; created_at: string };
type QuoteOptions = { deferImages?: boolean; preview?: boolean; sources?: ReadonlyMap<string, QuoteSource>; timestampFormat?: (timestamp: number) => string };

export const brainstormStartedLabel = 'Brainstorm thread started';
// Older Codex notes stored a misencoded arrow after the label.
function isLegacyBrainstormLabel(text: string, author?: string | null): boolean {
  return author === 'codex' && text === brainstormStartedLabel + ' \u00e2\u20ac\u00ba';
}

export function noteAuthorName(author?: string | null): string {
  return author === 'codex' ? 'Codex' : author === 'user' ? 'Me' : 'Unknown';
}

// Underline is the only supported raw HTML. All other HTML is displayed literally.
renderer.html = ({ text }) => /^<\/?u\s*>$/i.test(text) ? text.toLowerCase() : escapeHtml(text);
quoteTextRenderer.html = renderer.html;
quoteTextRenderer.image = ({ text }) => escapeHtml(text);

renderer.link = function ({ href, title, tokens }) {
  const label = this.parser.parseInline(tokens);
  if (!/^(?:https?:\/\/|mailto:|#)/i.test(href) && !noteImagePath.test(href)) return label;
  if (noteQuoteFragment.test(href)) return '<a href="' + href + '" title="Jump to original note">' + label + '</a>';
  const tooltip = ` title="${escapeHtml(markdownLinkTooltip(href, title))}"`;
  return `<a href="${escapeHtml(href)}"${tooltip} target="_blank" rel="noopener noreferrer">${label}</a>`;
};

function renderQuote(this: Renderer, quote: Tokens.Blockquote, options: QuoteOptions = {}): string {
  const blocks = quote.tokens.filter(token => token.type !== 'space');
  const header = blocks[0] as Tokens.Paragraph | undefined;
  if (header?.type !== 'paragraph') return Renderer.prototype.blockquote.call(this, quote);
  const source = header.tokens.find(
    (token): token is Tokens.Link => token.type === 'link' && noteQuoteFragment.test(token.href),
  );
  if (!source) return Renderer.prototype.blockquote.call(this, quote);

  quoteTextRenderer.parser = this.parser;
  const original = options.sources?.get(source.href.slice('#story-note-'.length));
  const saved = /^(user|codex|unknown) (\S+)$/.exec(source.title ?? '');
  const role = original?.author ?? saved?.[1];
  const date = original?.created_at ?? saved?.[2];
  const authorClass = role === 'user' ? ' note-author-me' : role === 'codex' ? ' note-author-codex' : '';
  const legacy = blocks.length === 1 && header.tokens.length === 1 && source.text !== 'Original note';
  const author = legacy ? (role ? escapeHtml(noteAuthorName(role)) : '')
    : this.parser.parseInline(header.tokens.filter(token => token !== source), quoteTextRenderer).trim();
  const byline = author ? `<span class="note-author${authorClass}">${author}</span>` : '';
  const time = date ? Date.parse(date) : NaN;
  const timestamp = date && Number.isFinite(time)
    ? `<time datetime="${escapeHtml(date)}">${formatDate(time, options.timestampFormat?.(time) ?? defaultTimestampFormats(time).dateTime, 'en-US')}</time>` : '';
  const jump = options.preview ? '' : `<a href="${escapeHtml(source.href)}">Original note</a>`;
  const renderParagraph = (text: string, tokens: Tokens.Paragraph['tokens']) =>
    '<p>' + (isLegacyBrainstormLabel(text, role)
      ? brainstormStartedLabel : this.parser.parseInline(tokens, quoteTextRenderer)) + '</p>';
  const excerpt = legacy
    ? renderParagraph(source.text, source.tokens)
    : blocks.slice(1).map(block => block.type === 'paragraph' && block.tokens
      ? renderParagraph(block.text, block.tokens)
      : this.parser.parse([block])).join('');
  return `<blockquote class="note-reply-quote"><div class="note-reply-quote-header">${byline}${timestamp}${jump}</div>${excerpt}</blockquote>`;
}
renderer.blockquote = renderQuote;

function renderImage({ href, text }: Tokens.Image, deferImage = false): string {
  if (!noteImagePath.test(href)) return escapeHtml(`![${text}](${href})`);
  const source = escapeHtml(href);
  const caption = escapeHtml(text);
  return `<a class="note-image-link" href="${source}" target="_blank" rel="noopener noreferrer" title="Open image in a new tab" aria-label="${caption || 'Image'} — open in a new tab"><img${deferImage ? '' : ` src="${source}"`} alt="${caption}"></a><span class="note-image-caption">${caption}</span>`;
}
renderer.image = image => renderImage(image);

// Angular's HTML sanitizer removes inputs. Accessible, noninteractive checkbox
// symbols preserve task state without introducing editable controls.
renderer.checkbox = ({ checked }) => `<span class="note-task-checkbox" role="checkbox" aria-checked="${checked}" aria-disabled="true" aria-label="${checked ? 'Completed' : 'Incomplete'}">${checked ? '&#9745;' : '&#9744;'}</span> `;

const markdown = new Marked({ renderer, gfm: true, breaks: true, async: false });

/** Returns ordinary HTML; consumers must retain Angular's normal HTML sanitization. */
export function renderNoteMarkdown(body: string, options?: QuoteOptions): string {
  if (!options) return markdown.parse(body, { async: false });
  const noteRenderer = Object.assign(new Renderer(), renderer);
  if (options.deferImages) noteRenderer.image = image => renderImage(image, true);
  noteRenderer.blockquote = function (quote) { return renderQuote.call(this, quote, options); };
  return markdown.parse(body, { async: false, renderer: noteRenderer });
}

export function renderInlineMarkdown(text: string): string {
  return markdown.parseInline(text, { async: false });
}

export function createNoteQuote(note: QuoteSource & { body: string; id: string }, document: Document): string {
  const template = document.createElement('template');
  template.innerHTML = renderNoteMarkdown(note.body).replace(/<br>|<\/(?:p|h[1-6]|li|pre|blockquote|tr|td|th)>/g, '$& ');
  template.content.querySelectorAll('.note-reply-quote-header').forEach(header => header.remove());
  const content = template.content.textContent?.replace(/\s+/g, ' ').trim() || 'Original note';
  const text = isLegacyBrainstormLabel(content, note.author) ? brainstormStartedLabel : content;
  const characters = Array.from(text);
  const limit = 160;
  const excerpt = characters.length > limit ? characters.slice(0, limit).join('').trimEnd() + '…' : text;
  const label = excerpt.replace(/[\\\x60*_\[\]<>&|~.:@#+-]/g, '\\$&');
  const role = note.author === 'user' || note.author === 'codex' ? note.author : 'unknown';
  const date = new Date(note.created_at);
  const metadata = Number.isFinite(date.valueOf()) ? ` "${role} ${date.toISOString()}"` : '';
  return `> **${noteAuthorName(role)}** [Original note](#${noteAnchorId(note.id)}${metadata})\n>\n> ${label}`;
}
