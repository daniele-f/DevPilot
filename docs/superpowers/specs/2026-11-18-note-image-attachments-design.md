# Note image attachments

The user approved upload and paste controls with previews in the new-note composer and saved images below the text. Reuse the existing local image API, its authenticated image URLs, and Markdown rendering. Inline insertion was considered; the user chose attachments.

Provide removable previews, three images maximum, PNG/JPEG/WebP only, 5 MB per image. Allow image-only notes. Preserve pending images and text after a failed post. Do not let asynchronous file reads attach images to another story. Pending image files are session-only; explain this in the composer. Existing text drafts retain their current persistence.

Scope is new notes using the existing local backend. Hosted repositories have no image storage API and must not offer unsupported uploads. Existing note editing remains unchanged. Run backend tests and builds, leaving frontend interaction and visual checks to the user.
