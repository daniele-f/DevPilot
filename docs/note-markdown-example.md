# Note formatting example

Paste the sample below into a story note and a Codex brainstorm message. Check both narrow and fullscreen panels, and light/dark themes. Save, edit, and confirm the original Markdown remains intact. Upload an image and check its preview, caption, and link still work.

````markdown
# Heading
## Smaller heading

**Bold**, *italic*, <u>underline</u>, ~~strikethrough~~ and `inline code`.

- First bullet
  - Nested bullet
    1. Nested number
- Second bullet

1. First numbered item
2. Second numbered item

- [ ] Incomplete task
- [x] Completed task

> Quoted text with **emphasis**.

[Example link](https://example.com)

---

| Feature | State |
| --- | --- |
| Markdown | Supported |

```typescript
const literal = '<u>not underlined inside code</u>';
// **Not bold inside code**
```

First line
Second line

<script>alert('This must remain literal text')</script>
[Unsafe link](javascript:alert(1))
````

Expected: task boxes are read-only; code remains literal; the script is visible text and cannot execute; the unsafe link has no clickable destination. No toolbar appears.
