import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { NoteContent } from './note-content';
import { CardReferences } from './card-references';
import { Item } from '../core/models';

afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); });

it('shows safe inline titles only for matching note references and refreshes them on rename/delete', async () => {
  const body = 'See #10000027, #10000028 and `#10000027`. [Existing](https://example.com/#10000027)';
  const { fixture, element } = await render(body);
  const references = TestBed.inject(CardReferences);
  const target = { card_number: 10000027, id: 'target', title: 'Fix <script> & markup' } as Item;
  references.items.set([target]);
  fixture.detectChanges();
  expect(element.querySelectorAll('.card-reference-title')).toHaveLength(1);
  expect(element.querySelector('.card-reference-title')?.textContent).toBe('Fix <script> & markup');
  expect(element.querySelector('script, code .card-reference-title, a .card-reference-title')).toBeNull();
  expect(fixture.componentInstance.body()).toBe(body);
  references.items.set([{ ...target, title: 'Renamed story' }]);
  fixture.detectChanges();
  expect(element.querySelector('.card-reference-title')?.textContent).toBe('Renamed story');
  references.items.set([]);
  fixture.detectChanges();
  expect(element.querySelector('.card-reference-title')).toBeNull();
  expect(element.textContent).toContain('#10000027');
  expect(fixture.componentInstance.body()).toBe(body);
});

it('links matching references after sanitization, preserves links/code and reacts to deleted cards', async () => {
  const body = 'See #10000027 and #10000028. `#10000027` [Existing #10000027](https://example.com/#10000027)\n\n```text\n#10000027\n```';
  const { fixture, element } = await render(body);
  const references = TestBed.inject(CardReferences);
  references.items.set([{ card_number: 10000027, id: 'target' } as Item]);
  fixture.detectChanges();
  const links = element.querySelectorAll<HTMLAnchorElement>('a.dp-card-reference');
  expect(links).toHaveLength(1);
  expect(new URL(links[0].href).searchParams.get('story')).toBe('10000027');
  expect(element.querySelector('code a, pre a, a a')).toBeNull();
  expect(element.querySelector('a[href="https://example.com/#10000027"]')?.textContent).toBe('Existing #10000027');
  expect(element.textContent).toContain('#10000028');
  expect(fixture.componentInstance.body()).toBe(body);
  references.items.set([]);
  fixture.detectChanges();
  expect(element.querySelector('a.dp-card-reference')).toBeNull();
  expect(element.textContent).toContain('#10000027');
});

async function render(body: string) {
  await TestBed.configureTestingModule({ imports: [NoteContent] }).compileComponents();
  const fixture = TestBed.createComponent(NoteContent);
  fixture.componentRef.setInput('body', body);
  fixture.detectChanges();
  return { fixture, element: fixture.nativeElement as HTMLElement };
}

it('renders the approved formatting through the actual sanitized note binding', async () => {
  const body = [
    '# Heading', '', '**Bold** *italic* <u>underline</u> ~~removed~~ `inline`', '',
    '- Bullet', '  - Nested', '', '1. Numbered', '2. Second', '',
    '- [ ] Pending', '- [x] Complete', '', '> Quote', '', '---', '',
    '| Name | Value |', '| --- | ---: |', '| Example | 12 |', '',
    '[Link](https://example.com)', '', '```html', '<u>literal</u> **literal**', '```',
  ].join('\n');
  const { fixture, element } = await render(body);
  expect(element.querySelector('h1')?.textContent).toBe('Heading');
  for (const [selector, content] of [['strong', 'Bold'], ['em', 'italic'], ['u', 'underline'], ['del', 'removed'], ['code', 'inline']]) {
    expect(element.querySelector(selector)?.textContent).toBe(content);
  }
  expect(element.querySelector('ul ul li')?.textContent).toBe('Nested');
  expect(element.querySelectorAll('ol li')).toHaveLength(2);
  expect(element.querySelector('blockquote')?.textContent).toContain('Quote');
  expect(element.querySelector('hr')).not.toBeNull();
  expect(element.querySelector('td[align="right"]')?.textContent).toBe('12');
  const tasks = element.querySelectorAll('[role="checkbox"]');
  expect(tasks).toHaveLength(2);
  expect(tasks[0].getAttribute('aria-checked')).toBe('false');
  expect(tasks[1].getAttribute('aria-checked')).toBe('true');
  expect(tasks[1].getAttribute('aria-disabled')).toBe('true');
  expect(element.querySelector('input')).toBeNull();
  expect(element.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
  expect(element.querySelector('pre code')?.textContent).toContain('<u>literal</u> **literal**');
  expect(element.querySelector('pre u')).toBeNull();
  expect(fixture.componentInstance.body()).toBe(body);

  fixture.componentRef.setInput('body', '**Updated**');
  fixture.detectChanges();
  expect(element.querySelector('strong')?.textContent).toBe('Updated');
  expect(element.querySelector('h1')).toBeNull();
});

it('preserves uploaded images and escapes HTML while rejecting unsafe destinations', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Metadata unavailable')));
  const image = '/api/note-images/12345678-1234-1234-1234-123456789abc';
  const { element } = await render([
    `![Uploaded screenshot](${image})`, '',
    '<script>alert(1)</script>', '', '<img src=x onerror="alert(1)">', '',
    '<u onclick="alert(1)">untrusted</u>', '',
    '[Unsafe](javascript:alert%281%29)', '', '[Data](data:text/html,hello)', '',
    '![External](https://example.com/tracker.png)', '',
    '[Safe](https://example.com "Example")',
  ].join('\n'));
  await vi.waitFor(() => expect(element.querySelector('img')?.getAttribute('src')).toBe(image));
  expect(element.querySelectorAll('img')).toHaveLength(1);
  expect(element.querySelector('img')?.getAttribute('src')).toBe(image);
  expect(element.querySelector('img')?.getAttribute('alt')).toBe('Uploaded screenshot');
  expect(element.querySelector('.note-image-caption')?.textContent).toBe('Uploaded screenshot');
  expect(element.querySelector('img')?.closest('a')?.getAttribute('href')).toBe(image);
  expect(element.querySelector('script, [onclick], [onerror]')).toBeNull();
  expect(element.textContent).toContain('<script>alert(1)</script>');
  expect(element.textContent).toContain('<u onclick="alert(1)">');
  expect(element.querySelectorAll('a')).toHaveLength(2);
  for (const anchor of Array.from(element.querySelectorAll('a'))) {
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
  }
});

it('reserves image dimensions before downloading bytes and labels the original size', async () => {
  let metadata!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { metadata = resolve; })));
  const path = '/api/note-images/12345678-1234-1234-1234-123456789abc';
  const { element } = await render(`![Screenshot](${path})`);
  const image = element.querySelector('img')!;
  expect(image.hasAttribute('src')).toBe(false);
  metadata(new Response(null, { headers: { 'x-image-width': '1200', 'x-image-height': '800', 'content-length': '2048' } }));
  await vi.waitFor(() => expect(image.getAttribute('src')).toBe(path));
  expect(image.getAttribute('width')).toBe('1200');
  expect(image.getAttribute('height')).toBe('800');
  expect(image.decoding).toBe('async');
  expect(element.querySelector('.note-image-caption')?.textContent).toContain('2 KB');
});

it('does not apply stale image metadata after the note changes', async () => {
  let metadata!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { metadata = resolve; })));
  const { fixture, element } = await render('![Screenshot](/api/note-images/12345678-1234-1234-1234-123456789abc)');
  const previous = element.querySelector('img')!;
  fixture.componentRef.setInput('body', 'New note without images');
  fixture.detectChanges();
  metadata(new Response(null, { headers: { 'x-image-width': '1200', 'x-image-height': '800' } }));
  // Drain the metadata handler and finally callback without running timers.
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(previous.hasAttribute('src')).toBe(false);
  expect(element.querySelector('img')).toBeNull();
  expect(element.textContent).toContain('New note without images');
});
