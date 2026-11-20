# Note image attachments

The user approved upload and paste controls with previews in the new-note composer and saved images below the text. Reuse the existing local image API, its authenticated image URLs, and Markdown rendering. Inline insertion was considered; the user chose attachments.

Provide removable previews, three images maximum, PNG/JPEG/WebP only, 5 MB per image. Allow image-only notes. Preserve pending images and text after a failed post. Do not let asynchronous file reads attach images to another story. Draft image files and unsaved image references survive refresh using private IndexedDB storage scoped to account, project, card and field; existing text drafts retain their localStorage persistence. Store selected files before showing previews and removal before dropping the preview. Failed storage shows a warning while allowing the existing session's upload/send flow to continue.

Scope is all local card text fields except the title: description, acceptance criteria, new notes, note editing, Codex prompts and replies. Hosted repositories have no image storage API and must not offer unsupported uploads. Run backend tests and builds, leaving frontend interaction and visual checks to the user.

## Approved review feedback

Replace the upload text button with a paperclip icon and remove the dedicated Paste image button and both explanatory helper paragraphs. Keep native clipboard pasting. Put pending previews and the right-aligned paperclip on one row, with preview sizes below filenames. Saved notes show sizes after filenames, including previously uploaded images. The white X at the image's top-right corner has an opaque black circular background, revealed on hover or keyboard focus (always available on touch devices).

Allow image files to be dropped onto the note input using the same validation and preview flow as upload and paste. Highlight the drop area while a file is dragged over the page, and animate a stronger glow over the input, honoring reduced-motion preferences. Clear highlights on drop, page exit or cancellation. Saved images show a compact caption arrow on hover/focus and a native new-tab tooltip, avoiding text overlays on small images, and retain their existing new-tab links.

The user confirmed extending attachments to all card text fields, including Codex prompts and replies, with the title excluded. A shared field wrapper uploads project/card-owned images, adds their Markdown references to the existing field draft, and displays them as removable thumbnails rather than duplicating them inside the editor. Existing field character limits still apply to text plus image references. Upload failures retain pending files with retry/removal; shared pending state prevents saving/sending unfinished uploads and triggers discard confirmation on close. New cards may upload project-owned images before saving; first save associates referenced description/checklist images with the new card. Images abandoned before a new card is saved remain project-owned until project deletion.

Keep the existing transactional new-note image path. If the notes composer is used to start Codex, upload its pending images as card assets and include references in the message without creating a note. Codex receives safe local attachment paths for authorized image references in story context and replies; persisted user text remains unchanged. Materialized files stay under the run folder's ignored `.codex-attachments/` directory.

Read saved file sizes using authenticated HEAD requests against existing image URLs. This avoids changing note Markdown, covers older notes, and avoids downloading image contents again. Metadata failure must leave notes readable.

Text drags show a vertical insertion caret at the pointer without horizontal block-drop lines. Insert dropped plain text inline with exactly its selected newline count, using hard breaks outside code blocks and literal newlines inside code blocks. Internal text moves retain their existing editor behavior. Image drags continue to use the attachment drop highlight and do not show a text caret.

Restore saved image drafts only into their original fields. If a saved draft conflicts with newer field contents, offer restore/discard rather than overwriting the current text. Unsent files remain removable and retryable after refresh. Clear private snapshots after successful save/send and after removing attachments. Previously selected acceptance checks remain user-owned; new draft/caret criteria require retesting.
