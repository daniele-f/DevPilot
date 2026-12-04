import { afterEach, expect, it, vi } from 'vitest';
import { prepareBoardCardLanding } from './board-card-landing';

function setup(collapsed = true, hitLane = true, reducedMotion = false) {
  const lane = document.createElement('section');
  lane.className = collapsed ? 'board-column lane-collapsed' : 'board-column';
  const header = lane.appendChild(document.createElement('header'));
  const cards = collapsed ? lane : lane.appendChild(document.createElement('div'));
  if (!collapsed) cards.className = 'lane-cards';
  const placeholder = cards.appendChild(document.createElement('div'));
  const sourceLane = document.createElement('section');
  const preview = document.createElement('article');
  preview.className = 'board-card-drag-preview cdk-drag-preview';
  document.body.append(lane, preview);
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  const elementFromPoint = vi.fn(() => hitLane ? header : document.body);
  const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: elementFromPoint });
  vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 40, 34, 50));
  vi.spyOn(preview, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 60, 200, 150));
  cleanup = () => {
    lane.remove();
    preview.remove();
    if (originalHitTest) Object.defineProperty(document, 'elementFromPoint', originalHitTest);
    else Reflect.deleteProperty(document, 'elementFromPoint');
  };
  return { placeholder, preview, elementFromPoint, lane, sourceLane };
}

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('marks the active preview to shrink onto the collapsed header on release', () => {
  const { placeholder, preview, elementFromPoint, sourceLane } = setup();
  prepareBoardCardLanding(placeholder, sourceLane, new MouseEvent('mouseup', { clientX: 120, clientY: 80 }));
  expect(elementFromPoint).toHaveBeenCalledWith(120, 80);
  expect(preview.classList.contains('board-card-landing')).toBe(true);
  expect(preview.classList.contains('collapsed-lane-landing')).toBe(true);
  expect(preview.style.getPropertyValue('--collapsed-lane-landing-transform')).toBe('translate3d(107px, 48px, 0) scale(0.1)');
});

it('lets CDK settle a full-size preview onto the expanded lane placeholder', () => {
  const { placeholder, preview, sourceLane } = setup(false);
  prepareBoardCardLanding(placeholder, sourceLane, new MouseEvent('mouseup'));
  expect(preview.classList.contains('board-card-landing')).toBe(true);
  expect(preview.classList.contains('collapsed-lane-landing')).toBe(false);
  expect(preview.style.getPropertyValue('--collapsed-lane-landing-transform')).toBe('');
});

it('does not animate a release back into the original lane', () => {
  const { placeholder, preview, lane } = setup(false);
  prepareBoardCardLanding(placeholder, lane, new MouseEvent('mouseup'));
  expect(preview.classList.contains('board-card-landing')).toBe(false);
});

it.each([[false, false, false], [true, false, false], [false, true, true], [true, true, true]])(
  'does not animate an outside release or when reduced motion is enabled',
  (collapsed, hitLane, reducedMotion) => {
    const { placeholder, preview, sourceLane } = setup(collapsed, hitLane, reducedMotion);
    prepareBoardCardLanding(placeholder, sourceLane, new MouseEvent('mouseup'));
    expect(preview.classList.contains('board-card-landing')).toBe(false);
  },
);
