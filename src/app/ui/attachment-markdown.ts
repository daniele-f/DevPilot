// Match the uploaded image references used by the attachment previews.
export const attachmentImagePattern = () => /!\[([^\]\r\n]*)\]\((\/api\/note-images\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?:\s+"[^"\r\n]*")?\)/g;

export function splitAttachmentMarkdown(body: string): { text: string; images: string[] } {
  const images: string[] = [];
  const text = body.replace(attachmentImagePattern(), image => {
    images.push(image);
    return '';
  });
  return {
    // Drop blank lines left at the edges without stripping Markdown indentation.
    text: images.length ? text.replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, '') : text,
    images,
  };
}

export function appendAttachmentMarkdown(text: string, images: readonly string[]): string {
  return images.length ? [text.trimEnd(), ...images].filter(Boolean).join('\n\n') : text;
}
