import { expect, it } from 'vitest';
import { boardStatusMoveFrames, collapsedLaneStagingPoint } from './board-status-motion';

const card = { width: 200, height: 150 };

it('slides from the old board position into a full-size destination card', () => {
  expect(boardStatusMoveFrames(
    { left: 80, top: 120, width: 200, collapsed: false }, { left: 320, top: 180, width: 200, collapsed: false }, card,
  ))
    .toEqual([
      { transform: 'translate3d(80px, 120px, 0)' },
      { transform: 'translate3d(320px, 180px, 0)' },
    ]);
});

it('shrinks toward the actual collapsed lane header', () => {
  expect(boardStatusMoveFrames(
    { left: 80, top: 120, width: 200, collapsed: false }, { left: 320, top: 180, width: 34, collapsed: true }, card,
  ).at(-1))
    .toEqual({ transform: 'translate3d(327px, 188px, 0) scale(0.1)' });
});

it('grows from the actual collapsed source header into the expanded destination slot', () => {
  expect(boardStatusMoveFrames(
    { left: 320, top: 180, width: 34, collapsed: true }, { left: 80, top: 120, width: 200, collapsed: false }, card,
  )).toEqual([
    { transform: 'translate3d(327px, 188px, 0) scale(0.1)' },
    { transform: 'translate3d(80px, 120px, 0)' },
  ]);
});

it('holds the full-size card beside the destination before shrinking onto its header', () => {
  const source = { left: 80, top: 120, width: 34, collapsed: true };
  const target = { left: 320, top: 180, width: 34, height: 50, collapsed: true };
  const stage = collapsedLaneStagingPoint(source, target, card, { width: 800, height: 600 });
  expect(boardStatusMoveFrames(source, target, card, stage)).toEqual([
    { transform: 'translate3d(108px, 180px, 0)' },
    { transform: 'translate3d(108px, 180px, 0)', offset: 0.36, easing: 'cubic-bezier(.2, .8, .25, 1)' },
    { transform: 'translate3d(327px, 188px, 0) scale(0.1)' },
  ]);
});

it('stages on the other side when the preferred side would clip the card', () => {
  const target = { left: 80, top: 510, width: 34, height: 50 };
  expect(collapsedLaneStagingPoint({ left: 40 }, target, card, { width: 390, height: 600 }))
    .toEqual({ left: 126, top: 442 });
});

it('keeps the full-size card below the lane when neither side has room', () => {
  expect(collapsedLaneStagingPoint({ left: 20 }, new DOMRect(145, 80, 34, 50), card, { width: 320, height: 600 }))
    .toEqual({ left: 62, top: 142 });
});
