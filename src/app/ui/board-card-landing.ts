/** Prepare CDK's existing drag preview to settle after a valid lane change. */
export function prepareBoardCardLanding(placeholder: HTMLElement, sourceLane: HTMLElement, event: MouseEvent | TouchEvent): void {
  const lane = placeholder.closest<HTMLElement>('.board-column');
  if (!lane || lane === sourceLane || event.type === 'touchcancel') return;

  const document = lane.ownerDocument;
  if (document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  // CDK keeps the placeholder in the last entered lane, even after the pointer leaves it.
  const point = 'changedTouches' in event ? event.changedTouches[0] : event;
  if (!point || !lane.contains(document.elementFromPoint(point.clientX, point.clientY))) return;

  const previewLayer = document.fullscreenElement ?? document.body;
  const preview = previewLayer.querySelector<HTMLElement>(':scope > .board-card-drag-preview:not(.cdk-drag-animating)');
  if (!preview) return;

  if (!lane.classList.contains('lane-collapsed')) {
    // CDK already settles to the visible card placeholder in an expanded lane.
    if (placeholder.parentElement?.matches('.lane-cards:not(.lane-cards-leave)')) {
      preview.classList.add('board-card-landing');
    }
    return;
  }

  const target = lane.querySelector(':scope > header')?.getBoundingClientRect();
  if (!target) return;
  const { width, height } = preview.getBoundingClientRect();
  if (!width || !height) return;
  preview.style.setProperty('--collapsed-lane-landing-transform', collapsedLaneLandingTransform(target, { width, height }));
  preview.classList.add('board-card-landing', 'collapsed-lane-landing');
}

export function collapsedLaneLandingTransform(
  header: Pick<DOMRect, 'left' | 'top' | 'width'>,
  card: Pick<DOMRect, 'width' | 'height'>,
): string {
  const scale = Math.min(0.1, 20 / card.width, 18 / card.height);
  const x = header.left + (header.width - card.width * scale) / 2;
  const y = header.top + 8;
  return `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
}
