import { Marked, Renderer } from 'marked';
import { markdownLinkTooltip } from './markdown-link-tooltip';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

const noteImagePath = /^\/api\/note-images\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const renderer = new Renderer();

// Underline is the only supported raw HTML. All other HTML is displayed literally.
renderer.html = ({ text }) => /^<\/?u\s*>$/i.test(text) ? text.toLowerCase() : escapeHtml(text);

renderer.link = function ({ href, title, tokens }) {
  const label = this.parser.parseInline(tokens);
  if (!/^(?:https?:\/\/|mailto:|#)/i.test(href) && !noteImagePath.test(href)) return label;
  const tooltip = ` title="${escapeHtml(markdownLinkTooltip(href, title))}"`;
  return `<a href="${escapeHtml(href)}"${tooltip} target="_blank" rel="noopener noreferrer">${label}</a>`;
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
