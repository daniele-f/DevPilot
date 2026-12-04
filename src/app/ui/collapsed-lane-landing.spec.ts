import { afterEach, expect, it, vi } from 'vitest';
import { prepareCollapsedLaneLanding } from './collapsed-lane-landing';

function setup(collapsed = true, hitLane = true, reducedMotion = false) {
  const lane = document.createElement('section');
  lane.className = collapsed ? 'board-column lane-collapsed' : 'board-column';
  const header = lane.appendChild(document.createElement('header'));
  const placeholder = lane.appendChild(document.createElement('div'));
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
  return { placeholder, preview, elementFromPoint };
}

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('marks the active preview to shrink onto the collapsed header on release', () => {
  const { placeholder, preview, elementFromPoint } = setup();
  prepareCollapsedLaneLanding(placeholder, new MouseEvent('mouseup', { clientX: 120, clientY: 80 }));
  expect(elementFromPoint).toHaveBeenCalledWith(120, 80);
  expect(preview.classList.contains('collapsed-lane-landing')).toBe(true);
  expect(preview.style.getPropertyValue('--collapsed-lane-landing-transform')).toBe('translate3d(107px, 48px, 0) scale(0.1)');
});

it.each([[false, true, false], [true, false, false], [true, true, true]])(
  'does not animate unless the release is on a collapsed lane and motion is allowed',
  (collapsed, hitLane, reducedMotion) => {
    const { placeholder, preview } = setup(collapsed, hitLane, reducedMotion);
    prepareCollapsedLaneLanding(placeholder, new MouseEvent('mouseup'));
    expect(preview.classList.contains('collapsed-lane-landing')).toBe(false);
  },
);
