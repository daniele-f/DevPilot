export async function copyTextToClipboard(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    // The local phone URL uses HTTP, where the modern clipboard API may be unavailable.
    const focused = document.activeElement as HTMLElement | null;
    const selection = focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement
      ? [focused.selectionStart, focused.selectionEnd] as const : null;
    const field = document.createElement('textarea');
    field.value = value;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(field);
    try {
      field.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      focused?.focus({ preventScroll: true });
      if (selection && (focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement)) {
        try { focused.setSelectionRange(selection[0], selection[1]); } catch {}
      }
    }
  }
}
