import { Component, inject, signal } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { NoteContent } from './note-content';

const sampleMarkdown = `
# Heading 1
## Heading 2
### Heading 3
#### Heading 4
##### Heading 5
###### Heading 6

Setext heading 1
================

Setext heading 2
----------------

## Inline formatting

**Bold** and __bold with underscores__, *italic* and _italic with underscores_, ***bold italic***, <u>underline</u>, ~~strikethrough~~, and \`inline code\`.

Escaped punctuation: \\*asterisks\\*, \\#hash, and \\[brackets\\]. Entities: &copy; and &amp;.

First line with a soft break
Second line with an explicit hard break\\
Third line

A blank line starts another paragraph.

---

## Lists

- Dash bullet
  - Nested bullet
    1. Nested numbered item
    2. Another nested item
- Another bullet

* Asterisk bullet

+ Plus bullet

3. Ordered list starting at three
4. Next item

1) Parenthesized list marker
2) Next item

- [ ] Incomplete task
  - [x] Completed nested task
- [x] Completed task

## Quotes

> A blockquote with **emphasis** and \`inline code\`.
>
> > A nested blockquote.

> **Codex** [Original note](#story-note-markdown-showcase "codex 2026-11-29T12:00:00.000Z")
>
> A quoted reply with an author, timestamp, and link to the original.

## Links

- [Inline link with a title](https://example.com "Example Domain")
- [Full reference][example], [collapsed reference][], and [shortcut reference].
- <https://example.com> and https://example.com
- <reader@example.com> and [email link](mailto:reader@example.com)
- [Jump to the sample](#story-note-markdown-showcase)

[example]: https://example.com
[collapsed reference]: https://example.com
[shortcut reference]: https://example.com

## Code

\`\`\`typescript
const markdown = '**literal text**';
\`\`\`

~~~
A tilde-fenced code block without a language.
~~~

    An indented code block.

## Table

| Left | Center | Right |
| :--- | :---: | ---: |
| **Bold** | \`code\` | 42 |
| A \\| B | *Italic* | 7 |

## Images and literal HTML

![External image fallback](https://example.com/diagram.png)

To preview an uploaded image and its caption, add \`![Caption](/api/note-images/IMAGE-ID)\` to the source and replace \`IMAGE-ID\` with an uploaded note image’s ID.

Unsupported HTML appears as text: <mark>highlighted text</mark>. [Unsupported link destination](/unrecognized-path) appears as a plain label.`.trim();

@Component({
  selector: 'app-root',
  imports: [NoteContent],
  template: `
    <main>
      <h1>Markdown showcase</h1>
      <details>
        <summary>Markdown source</summary>
        <label for="markdown-source">Edit the source to update the preview.</label>
        <textarea id="markdown-source" #source rows="12" spellcheck="false"
          [value]="markdown()" (input)="markdown.set(source.value)"></textarea>
        <button type="button" class="secondary" (click)="markdown.set(sampleMarkdown)">Reset sample</button>
      </details>
      <section aria-labelledby="story-note-markdown-showcase">
        <h2 id="story-note-markdown-showcase">Rendered Markdown</h2>
        <dp-note-content [body]="markdown()" />
      </section>
    </main>
  `,
  styles: [`
    main { width: min(100%, 52rem); margin-inline: auto; padding: clamp(1rem, 4vw, 3rem); }
    h1 { margin: 0 0 1rem; }
    h2 { margin-block: 1.5rem .75rem; }
    summary { cursor: pointer; }
    label { display: block; margin-block: .75rem .5rem; }
    textarea { display: block; width: 100%; resize: vertical; font-family: ui-monospace, Consolas, monospace; }
    button { margin-top: .75rem; }
    dp-note-content { padding: clamp(.75rem, 3vw, 1.5rem); border: 1px solid var(--border); border-radius: 8px; background: var(--panel); }
  `],
})
export class MarkdownShowcase {
  protected readonly sampleMarkdown = sampleMarkdown;
  protected readonly markdown = signal(sampleMarkdown);

  constructor() {
    inject(Title).setTitle('Markdown Showcase · DevPilot');
    inject(Meta).addTag({ name: 'robots', content: 'noindex' });
  }
}
