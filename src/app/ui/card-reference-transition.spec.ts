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
