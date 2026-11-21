/** Keep the destination visible even when Markdown supplies a custom title. */
export function markdownLinkTooltip(href: string, title?: string | null): string {
  return title && title !== href ? `${title}\n${href}` : href;
}
