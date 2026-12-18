import { seedBoard, connectBoard } from './fixtures/connected-board.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startLocalServer } from './server.mjs';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const attachment = { name: 'Screenshot', mime_type: 'image/png', data_base64: png };
const draft = { title: 'Image card', description: '', type: 'task', priority: 'medium', status: 'todo' };

test('independent card images validate uploads, preserve notes, authorize reads and cascade with their owner', async () => {
  const server = await startLocalServer({ databasePath: ':memory:', port: 0 });
  let cookie = '';
  const api = async (path, method = 'GET', value) => {
    const response = await fetch(`${server.url}/api${path}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-DevPilot-Local': '1', Cookie: cookie },
      ...(value ? { body: JSON.stringify(value) } : {}) });
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, value: await response.json() };
  };
  try {
    assert.equal((await api('/projects/missing/images', 'POST', { images: [attachment] })).status, 401);
    await api('/auth/login', 'POST', { username: 'dev', password: 'dev' });
    const project = (await api('/projects', 'POST', { name: 'Images' })).value;
    await connectBoard(api, project);
    const other = (await api('/projects', 'POST', { name: 'Other' })).value;
    await connectBoard(api, other);
    const item = (await api(`/projects/${project.id}/items`, 'POST', draft)).value;
    const upload = (projectId, images = [attachment], item_id) => api(`/projects/${projectId}/images`, 'POST', { images, ...(item_id ? { item_id } : {}) });
    const result = await upload(project.id, [attachment], item.id);
    assert.equal(result.status, 200, JSON.stringify(result.value));
    const image = result.value[0];
    assert.deepEqual(image, { id: image.id, name: 'Screenshot', url: `/api/note-images/${image.id}`, mime_type: 'image/png', size: Buffer.from(png, 'base64').length });
    assert.deepEqual((await api(`/items/${item.id}/notes`)).value, []);
    assert.equal((await api(`/projects/${project.id}/items`)).value[0].description, '');
    for (const method of ['GET', 'HEAD']) {
      const read = await fetch(`${server.url}${image.url}`, { method, headers: { Cookie: cookie } });
      assert.equal(read.status, 200);
      assert.equal(read.headers.get('content-type'), 'image/png');
      assert.equal(Number(read.headers.get('content-length')), image.size);
      assert.equal(read.headers.get('x-image-width'), '1');
      assert.equal(read.headers.get('x-image-height'), '1');
      assert.equal((await read.arrayBuffer()).byteLength, method === 'HEAD' ? 0 : image.size);
      assert.equal((await fetch(`${server.url}${image.url}`, { method })).status, 401);
    }
    assert.equal((await upload(other.id, [attachment], item.id)).status, 404);
    assert.equal((await upload('missing')).status, 404);
    for (const images of [Array(4).fill(attachment), [{ ...attachment, mime_type: 'image/svg+xml' }], [{ ...attachment, data_base64: 'bad!' }], [{ ...attachment, data_base64: Buffer.concat([Buffer.from(png, 'base64'), Buffer.alloc(5242880)]).toString('base64') }]])
      assert.equal((await upload(project.id, images)).status, 400);
    const [descriptionImage, criterionImage] = (await upload(project.id, [attachment, attachment])).value;
    const foreign = (await upload(other.id)).value[0];
    const markdown = image => `![Screenshot](${image.url})`;
    const created = (await api(`/projects/${project.id}/items`, 'POST', { ...draft,
      description: `${markdown(descriptionImage)} ${markdown(foreign)}`,
      acceptance_criteria: [{ text: markdown(criterionImage), completed: false }] })).value;
    await api(`/items/${created.id}/archive`, 'PATCH', { archived: true });
    await api(`/items/${created.id}`, 'DELETE');
    for (const removed of [descriptionImage, criterionImage])
      assert.equal((await fetch(`${server.url}${removed.url}`, { headers: { Cookie: cookie } })).status, 404);
    assert.equal((await fetch(`${server.url}${foreign.url}`, { headers: { Cookie: cookie } })).status, 200);
    const orphan = (await upload(project.id)).value[0];
    await api(`/projects/${project.id}`, 'DELETE');
    for (const removed of [image, orphan])
      assert.equal((await fetch(`${server.url}${removed.url}`, { headers: { Cookie: cookie } })).status, 404);
  } finally { await server.close(); }
});

test('image ownership checks hide other users images and reject batches atomically', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { readFile, readdir } = await import('node:fs/promises');
  const { Workspace } = await import('./workspace.mjs');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('pragma foreign_keys=on');
    for (const name of (await readdir(new URL('./migrations/', import.meta.url))).filter(name => name.endsWith('.sql')).sort())
      db.exec(await readFile(new URL(`./migrations/${name}`, import.meta.url), 'utf8'));
    db.exec("insert into users values('alice','alice','salt','hash'),('bob','bob','salt','hash')");
    const workspace = new Workspace(db);
    const project = seedBoard(workspace, 'alice', 'Private');
    const item = workspace.saveItem('alice', project.id, draft);
    const [image] = workspace.uploadImages('alice', project.id, { item_id: item.id, images: [attachment] });
    assert.throws(() => workspace.noteImage('bob', image.id), error => error.status === 404);
    assert.throws(() => workspace.uploadImages('bob', project.id, { images: [attachment] }), error => error.status === 404);
    assert.throws(() => workspace.uploadImages('alice', project.id, { images: [attachment, { ...attachment, mime_type: 'image/svg+xml' }] }), error => error.status === 400);
    assert.equal(db.prepare('select count(*) as total from card_images').get().total, 1);
    const another = workspace.saveItem('alice', project.id, { ...draft, description: `![image](${image.url})` });
    assert.equal(workspace.noteImage('alice', image.id).item_id, item.id, 'existing card attachments cannot be reassigned by another card');
    workspace.archiveItem('alice', another.id, true);
    workspace.deleteItem('alice', another.id);
    assert.equal(workspace.noteImage('alice', image.id).item_id, item.id);
    workspace.archiveItem('alice', item.id, true);
    workspace.deleteItem('alice', item.id);
    assert.equal(db.prepare('select count(*) as total from card_images').get().total, 0);
  } finally { db.close(); }
});
