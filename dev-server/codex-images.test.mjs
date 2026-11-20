import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { imageContext } from './codex-images.mjs';
import { CodexRuns } from './codex-runs.mjs';

const id = '12345678-1234-4234-8234-123456789abc';
const ref = `/api/note-images/${id}`;
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'codex-images-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}
test('materializes authorized images once and retains original text', t => {
  const cwd = fixture(t), calls = [];
  const workspace = { noteImage(user, imageId) { calls.push([user, imageId]); return { mime_type: 'image/png', data: Buffer.from('image') }; } };
  const original = `Story ![image](${ref}) and reply ${ref}`;
  const result = imageContext(workspace, 'owner', cwd, original);
  assert.ok(result.startsWith(original));
  assert.ok(result.includes(JSON.stringify(join(cwd, '.codex-attachments', `${id}.png`))));
  assert.equal(readFileSync(join(cwd, '.codex-attachments', `${id}.png`), 'utf8'), 'image');
  assert.deepEqual(calls, [['owner', id]]);
  assert.equal(imageContext(workspace, 'owner', cwd, original), result);
});
test('ignores foreign URLs, invalid ids, missing and unauthorized images', t => {
  const cwd = fixture(t), calls = [];
  const workspace = { noteImage(user, imageId) { calls.push(imageId); throw new Error('Forbidden'); } };
  const foreign = `https://evil.test${ref} /api/note-images/../../secret /api/note-images/${id}suffix`;
  assert.equal(imageContext(workspace, 'owner', cwd, foreign), foreign);
  assert.deepEqual(calls, []);
  const original = `https://evil.test${ref} /api/note-images/../../secret /api/note-images/${id}suffix ${ref}`;
  assert.equal(imageContext(workspace, 'owner', cwd, original), original);
  assert.deepEqual(calls, [id]);
});
test('does not overwrite existing attachment files', t => {
  const cwd = fixture(t), dir = join(cwd, '.codex-attachments');
  mkdirSync(dir); writeFileSync(join(dir, `${id}.png`), 'keep');
  assert.equal(imageContext({ noteImage: () => ({ mime_type: 'image/png', data: Buffer.from('new') }) }, 'owner', cwd, ref), ref);
  assert.equal(readFileSync(join(dir, `${id}.png`), 'utf8'), 'keep');
});
test('rejects attachment directories and files that are symlinks', t => {
  const cwd = fixture(t), outside = fixture(t), dir = join(cwd, '.codex-attachments');
  try { symlinkSync(outside, dir, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (error.code === 'EPERM') return t.skip('Symlink permission unavailable'); throw error; }
  const workspace = { noteImage: () => ({ mime_type: 'image/png', data: Buffer.from('new') }) };
  assert.equal(imageContext(workspace, 'owner', cwd, ref), ref);
  rmSync(dir); mkdirSync(dir);
  const target = join(outside, 'target'); writeFileSync(target, 'keep');
  try { symlinkSync(target, join(dir, `${id}.png`)); }
  catch (error) { if (error.code === 'EPERM') return t.skip('File symlink permission unavailable'); throw error; }
  assert.equal(imageContext(workspace, 'owner', cwd, ref), ref);
  assert.equal(readFileSync(target, 'utf8'), 'keep');
});
test('Codex replies receive image paths while saved user notes retain original text', t => {
  const cwd = fixture(t), notes = [], sent = [];
  const pending = { id: 12, kind: 'question', params: { questions: [{ id: 'image', question: 'Show image?' }] } };
  const run = { id: 'run', cwd, pending: [pending], rpc: { send: value => sent.push(value) } };
  const runs = Object.create(CodexRuns.prototype);
  runs.live = new Map([['run', run]]);
  runs.state = () => ({ id: 'run' });
  runs.workspace = { noteImage: () => ({ mime_type: 'image/jpeg', data: Buffer.from('jpeg') }) };
  runs.note = (...args) => notes.push(args);
  runs.update = () => {};
  runs.handoff = () => {};
  runs.reply('owner', 'item', { request_id: 12, answers: { image: ref } });
  assert.equal(notes[0][2], ref);
  assert.ok(sent[0].result.answers.image.answers[0].includes(`${id}.jpg`));
  assert.equal(readFileSync(join(cwd, '.codex-attachments', `${id}.jpg`), 'utf8'), 'jpeg');
});
