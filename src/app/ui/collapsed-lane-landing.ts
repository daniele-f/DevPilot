/** Give CDK's existing drag preview a different landing point for a collapsed lane. */
export function prepareCollapsedLaneLanding(placeholder: HTMLElement, event: MouseEvent | TouchEvent): void {
  const lane = placeholder.parentElement;
  if (!lane?.matches('.board-column.lane-collapsed') || event.type === 'touchcancel') return;

  const document = lane.ownerDocument;
  if (document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  // CDK keeps the placeholder in the last entered lane, even after the pointer leaves it.
  const point = 'changedTouches' in event ? event.changedTouches[0] : event;
  if (!point || !lane.contains(document.elementFromPoint(point.clientX, point.clientY))) return;

  const header = lane.querySelector(':scope > header');
  const previewLayer = document.fullscreenElement ?? document.body;
  const preview = previewLayer.querySelector<HTMLElement>(':scope > .board-card-drag-preview:not(.cdk-drag-animating)');
  if (!header || !preview) return;

  const target = header.getBoundingClientRect();
  const { width, height } = preview.getBoundingClientRect();
  if (!width || !height) return;
  const scale = Math.min(0.1, 20 / width, 18 / height);
  const x = target.left + (target.width - width * scale) / 2;
  const y = target.top + 8;
  preview.style.setProperty('--collapsed-lane-landing-transform', `translate3d(${x}px, ${y}px, 0) scale(${scale})`);
  preview.classList.add('collapsed-lane-landing');
}
