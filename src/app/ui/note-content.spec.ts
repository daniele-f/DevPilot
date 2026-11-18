import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it } from 'vitest';
import { NoteContent } from './note-content';

afterEach(() => TestBed.resetTestingModule());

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
  const image = '/api/note-images/12345678-1234-1234-1234-123456789abc';
  const { element } = await render([
    `![Uploaded screenshot](${image})`, '',
    '<script>alert(1)</script>', '', '<img src=x onerror="alert(1)">', '',
    '<u onclick="alert(1)">untrusted</u>', '',
    '[Unsafe](javascript:alert%281%29)', '', '[Data](data:text/html,hello)', '',
    '![External](https://example.com/tracker.png)', '',
    '[Safe](https://example.com "Example")',
  ].join('\n'));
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
