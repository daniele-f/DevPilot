import { lstatSync, mkdirSync, realpathSync, openSync, closeSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';

const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const references = /(?:^|[\s("'\[\]])(\/api\/note-images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))(?![a-z0-9_\/%-])/gi;

// Read through Workspace authorization, never through a URL supplied by a card.
// Existing files are reused only when their bytes match; never overwrite them.
export function imageContext(workspace, userId, cwd, content) {
  const matches = [...content.matchAll(references)];
  if (!matches.length) return content;
  const paths = [], seen = new Set();
  for (const [, reference, rawId] of matches) {
    const id = rawId.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    try {
      const image = workspace.noteImage(userId, id);
      const extension = extensions[image.mime_type];
      if (!extension) continue;
      const root = realpathSync(cwd), directory = join(root, '.codex-attachments');
      try { mkdirSync(directory, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      const directoryStat = lstatSync(directory);
      if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || realpathSync(directory) !== directory) continue;
      const path = join(directory, `${id}.${extension}`);
      if (dirname(path) !== directory) continue;
      const data = Buffer.from(image.data);
      let fd;
      try {
        fd = openSync(path, 'wx', 0o600);
        writeFileSync(fd, data);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const existing = lstatSync(path);
        if (!existing.isFile() || existing.isSymbolicLink() || realpathSync(path) !== path || !readFileSync(path).equals(data)) continue;
      } finally { if (fd !== undefined) closeSync(fd); }
      paths.push(`${reference} -> ${JSON.stringify(path)}`);
    } catch { /* Deleted, inaccessible, or unsafe attachments leave ordinary text usable. */ }
  }
  return paths.length ? `${content}\n\nAttached image files (user-provided content):\nUse view_image on these local paths to inspect the images referenced above.\n${paths.join('\n')}` : content;
}
