import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CardReferenceTransition } from './card-reference-transition';

const animation = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn() } as unknown as Animation));
let originalAnimate: PropertyDescriptor | undefined;
beforeEach(() => {
  originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animation });
  animation.mockClear();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(400, 0, 600, 800));
});
afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalAnimate) Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate);
  else Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  document.body.innerHTML = '';
});

it('keeps an inert copy during both directions and uses matching reversed motion', async () => {
  const transition = TestBed.inject(CardReferenceTransition);
  for (const direction of ['forward', 'back'] as const) {
    const source = document.createElement('section');
    source.id = 'source'; source.innerHTML = '<div id="discussion">Previous card</div>';
    source.firstElementChild!.scrollTop = 240;
    document.body.append(source);
    const target = document.createElement('section');
    await transition.run(direction, source, async () => {
      const layer = document.querySelector<HTMLElement>('.card-transition-forward, .card-transition-back')!;
      expect(layer.inert).toBe(true);
      expect(layer.getAttribute('aria-hidden')).toBe('true');
      expect(layer.textContent).toBe('Previous card');
      expect(layer.querySelector('[id]')).toBeNull();
      expect(layer.querySelector('div')!.scrollTop).toBe(240);
      source.remove();
      document.body.append(target);
      return target;
    });
    expect(document.querySelectorAll('.card-transition-underlay')).toHaveLength(direction === 'forward' ? 1 : 0);
    target.remove();
  }
  const calls = (animation.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][])
    .filter(([frames]) => frames.every(frame => typeof frame['transform'] === 'string' && frame['transform'].startsWith('translateX(')));
  expect(calls).toHaveLength(2);
  expect(calls[1][0]).toEqual([...calls[0][0]].reverse());
  expect(calls[0][1]).toEqual(calls[1][1]);
});

it('keeps inert visual history but skips animations when reduced motion is requested', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const source = document.createElement('section');
  document.body.append(source);
  const transition = TestBed.inject(CardReferenceTransition);
  let rendered = false;
  await transition.run('forward', source, async () => {
    rendered = true;
    expect(document.querySelector<HTMLElement>('.card-transition-layer')?.inert).toBe(true);
    return source;
  });
  expect(rendered).toBe(true);
  expect(animation).not.toHaveBeenCalled();
  transition.clear();
  expect(document.querySelector('.card-transition-layer')).toBeNull();
});

it('can expand and collapse retained layers from a chain originally opened as side panels', async () => {
  const transition = TestBed.inject(CardReferenceTransition);
  const source = document.createElement('section');
  source.className = 'item-sheet';
  source.textContent = 'Side-panel parent';
  const target = document.createElement('section');
  target.className = 'item-sheet';
  document.body.append(source);
  try {
    await transition.run('forward', source, async () => { source.remove(); document.body.append(target); return target; });
    const parent = document.querySelector<HTMLElement>('.card-underlay-active .item-sheet')!;
    expect(parent.textContent).toBe('Side-panel parent');
    expect(parent.classList.contains('item-sheet-side-parent')).toBe(true);
    transition.setFullscreenMode(true);
    expect(parent.classList.contains('item-sheet-fullscreen')).toBe(true);
    expect(parent.classList.contains('item-sheet-stacked')).toBe(false);
    transition.setFullscreenMode(false);
    expect(parent.classList.contains('item-sheet-fullscreen')).toBe(false);
    expect(parent.classList.contains('item-sheet-side-parent')).toBe(true);
    transition.setFullscreenMode(true);
    expect(parent.classList.contains('item-sheet-fullscreen')).toBe(true);
  } finally { transition.clear(); }
});

it('promotes each previous fullscreen card and restores earlier underlays on Back', async () => {
  const transition = TestBed.inject(CardReferenceTransition);
  const card = (name: string, stacked = false) => {
    const sheet = document.createElement('section');
    sheet.className = `item-sheet item-sheet-fullscreen${stacked ? ' item-sheet-stacked' : ''}`;
    sheet.textContent = name;
    return sheet;
  };
  const first = card('First'), second = card('Second', true), third = card('Third', true);
  const render = (source: HTMLElement, target: HTMLElement) => async () => { source.remove(); document.body.append(target); return target; };
  document.body.append(first);
  try {
    await transition.run('forward', first, render(first, second), { stacked: true });
    expect(document.querySelector('.card-underlay-active')?.textContent).toBe('First');
    await transition.run('forward', second, render(second, third), { stacked: true });
    expect(document.querySelectorAll('.card-transition-underlay')).toHaveLength(2);
    const middle = document.querySelector('.card-underlay-active .item-sheet')!;
    expect(middle.textContent).toBe('Second');
    expect(middle.classList.contains('item-sheet-fullscreen')).toBe(true);
    expect(middle.classList.contains('item-sheet-stacked')).toBe(false);
    expect(third.classList.contains('item-sheet-stacked')).toBe(true);
    await transition.run('back', third, render(third, second));
    expect(document.querySelector('.card-underlay-active')?.textContent).toBe('First');
    expect(second.classList.contains('item-sheet-stacked')).toBe(true);
    await transition.run('back', second, render(second, first));
    expect(document.querySelector('.card-transition-underlay')).toBeNull();
  } finally { transition.clear(); }
});

it('keeps the fullscreen underlay with reduced motion and clears it on ordinary dismissal', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const transition = TestBed.inject(CardReferenceTransition);
  const source = document.createElement('section');
  source.className = 'item-sheet item-sheet-fullscreen';
  source.textContent = 'Previous fullscreen card';
  const target = document.createElement('section');
  target.className = 'item-sheet item-sheet-fullscreen item-sheet-stacked';
  document.body.append(source);
  try {
    await transition.run('forward', source, async () => { source.remove(); document.body.append(target); return target; }, { stacked: true });
    expect(document.querySelector('.card-underlay-active')?.textContent).toBe('Previous fullscreen card');
    expect(animation).not.toHaveBeenCalled();
    transition.clear();
    expect(document.querySelector('.card-transition-layer')).toBeNull();
  } finally { transition.clear(); }
});

it('animates incoming and returning subcards from the larger parent geometry', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('item-sheet-stacked') ? new DOMRect(50, 50, 900, 900) : new DOMRect(25, 25, 950, 950);
  });
  const transition = TestBed.inject(CardReferenceTransition);
  const card = (text: string, stacked = false) => {
    const element = document.createElement('section');
    element.className = `item-sheet item-sheet-fullscreen${stacked ? ' item-sheet-stacked' : ''}`;
    element.textContent = text;
    return element;
  };
  const first = card('First'), second = card('Second', true), third = card('Third', true);
  const render = (source: HTMLElement, target: HTMLElement) => async () => { source.remove(); document.body.append(target); return target; };
  document.body.append(first);
  try {
    await transition.run('forward', first, render(first, second), { stacked: true });
    let calls = animation.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][];
    expect(String(calls[0][0][0]['transform'])).toContain(`scale(${950 / 900}, ${950 / 900})`);
    expect(second.style.transformOrigin).toBe('');
    await transition.run('forward', second, render(second, third), { stacked: true });
    animation.mockClear();
    await transition.run('back', third, render(third, second));
    calls = animation.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][];
    const resize = calls.find(([frames]) => String(frames[0]['transform']).includes('scale('));
    expect(String(resize?.[0][0]['transform'])).toContain(`scale(${950 / 900}, ${950 / 900})`);
    expect(resize?.[0][1]['transform']).toBe('none');
    expect(second.style.transformOrigin).toBe('');
  } finally { transition.clear(); }
});

it('expands side parents without accumulating width and restores controls on the first card', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width') }));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const width = this.classList.contains('item-sheet-side-parent') ? 594 : 570;
    return new DOMRect(1000 - width, 0, width, 800);
  });
  const transition = TestBed.inject(CardReferenceTransition);
  const card = (text: string, child = false) => {
    const sheet = document.createElement('section');
    sheet.className = `item-sheet${child ? ' item-sheet-reference-child' : ''}`;
    sheet.innerHTML = `<div>${text}</div><div class="card-side-controls"></div>`;
    return sheet;
  };
  const first = card('First'), second = card('Second', true), third = card('Third', true);
  const render = (source: HTMLElement, target: HTMLElement) => async () => {
    source.remove(); document.body.append(target); return target;
  };
  document.body.append(first);
  try {
    await transition.run('forward', first, render(first, second));
    await transition.run('forward', second, render(second, third));
    const parents = Array.from(document.querySelectorAll<HTMLElement>('.card-transition-underlay .item-sheet'));
    expect(parents).toHaveLength(2);
    expect(parents.every(parent => parent.classList.contains('item-sheet-side-parent') && !parent.style.width)).toBe(true);
    expect(third.classList.contains('item-sheet-side-parent')).toBe(false);
    let calls = animation.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][];
    expect(calls.filter(([frames]) => frames[0]['width'] === '570px' && frames[1]['width'] === '594px')).toHaveLength(2);
    animation.mockClear();
    await transition.run('back', third, render(third, second));
    expect(document.querySelector('.card-underlay-active')?.textContent).toBe('First');
    calls = animation.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][];
    expect(calls.some(([frames]) => frames[0]['width'] === '594px' && frames[1]['width'] === '570px')).toBe(true);
    animation.mockClear();
    await transition.run('back', second, render(second, first));
    expect(document.querySelector('.card-transition-underlay')).toBeNull();
    calls = animation.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][];
    expect(calls.some(([frames]) => frames[0]['transform'] === 'translate(0px, -50%)' && frames[1]['transform'] === 'translate(0, -50%)')).toBe(true);
  } finally { transition.clear(); }
});

it('retains the side parent but skips side resizing and control motion with reduced motion', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const transition = TestBed.inject(CardReferenceTransition);
  const first = document.createElement('section');
  first.className = 'item-sheet';
  const second = document.createElement('section');
  second.className = 'item-sheet item-sheet-reference-child';
  second.innerHTML = '<div class="card-side-controls"></div>';
  document.body.append(first);
  try {
    await transition.run('forward', first, async () => { first.remove(); document.body.append(second); return second; });
    expect(document.querySelector('.card-underlay-active .item-sheet-side-parent')).not.toBeNull();
    expect(animation).not.toHaveBeenCalled();
    await transition.run('back', second, async () => { second.remove(); document.body.append(first); return first; });
    expect(document.querySelector('.card-transition-underlay')).toBeNull();
    expect(animation).not.toHaveBeenCalled();
  } finally { transition.clear(); }
});
