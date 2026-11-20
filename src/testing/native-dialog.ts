/** jsdom lacks dialog lifecycle methods. This only supports component state tests;
 * native focus containment, inertness and top-layer behavior require user testing. */
export function installNativeDialogStub(): void {
  const prototype = HTMLDialogElement.prototype;
  const openers = new WeakMap<HTMLDialogElement, Element | null>();
  if (!prototype.showModal) {
    Object.defineProperty(prototype, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) {
        openers.set(this, document.activeElement);
        this.open = true;
        this.querySelector<HTMLElement>('[autofocus]')?.focus();
      },
    });
  }
  if (!prototype.close) {
    Object.defineProperty(prototype, 'close', {
      configurable: true,
      value(this: HTMLDialogElement) {
        if (!this.open) return;
        this.open = false;
        const opener = openers.get(this);
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        queueMicrotask(() => this.dispatchEvent(new Event('close')));
      },
    });
  }
}
