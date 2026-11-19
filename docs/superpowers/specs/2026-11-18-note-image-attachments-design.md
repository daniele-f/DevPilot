# Note image attachments

The user approved upload and paste controls with previews in the new-note composer and saved images below the text. Reuse the existing local image API, its authenticated image URLs, and Markdown rendering. Inline insertion was considered; the user chose attachments.

Provide removable previews, three images maximum, PNG/JPEG/WebP only, 5 MB per image. Allow image-only notes. Preserve pending images and text after a failed post. Do not let asynchronous file reads attach images to another story. Pending image files are session-only; explain this in the composer. Existing text drafts retain their current persistence.

Scope is new notes using the existing local backend. Hosted repositories have no image storage API and must not offer unsupported uploads. Existing note editing remains unchanged. Run backend tests and builds, leaving frontend interaction and visual checks to the user.

## Approved review feedback

Replace the upload text button with a paperclip icon and remove the dedicated Paste image button and both explanatory helper paragraphs. Keep native clipboard pasting. Put pending previews and the right-aligned paperclip on one row, with preview sizes below filenames. Saved notes show sizes after filenames, including previously uploaded images. The white X at the image's top-right corner has an opaque black circular background, revealed on hover or keyboard focus (always available on touch devices).

Allow image files to be dropped onto the note input using the same validation and preview flow as upload and paste. Highlight the drop area while a file is dragged over the page, and animate a stronger glow over the input, honoring reduced-motion preferences. Clear highlights on drop, page exit or cancellation. Saved images show a compact caption arrow on hover/focus and a native new-tab tooltip, avoiding text overlays on small images, and retain their existing new-tab links.

The user also requested extending image attachments to other card text fields, excluding the title. Clarification is pending on whether this includes Codex prompts/replies in addition to description, acceptance criteria and note editing. Existing images are note-owned; expansion requires storage and save handling for those other contexts.

Read saved file sizes using authenticated HEAD requests against existing image URLs. This avoids changing note Markdown, covers older notes, and avoids downloading image contents again. Metadata failure must leave notes readable.
