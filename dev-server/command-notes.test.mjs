import { seedBoard } from './fixtures/connected-board.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile } from 'node:fs/promises';
import { Workspace } from './workspace.mjs';
import { CodexRuns } from './codex-runs.mjs';

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const directory = new URL('./migrations/', import.meta.url);
  for (const file of (await readdir(directory)).filter(f => f.endsWith('.sql')).sort())
    db.exec(await readFile(new URL(file, directory), 'utf8'));
  db.prepare('insert into users values(?,?,?,?)').run('owner', 'owner', 'salt', 'hash');
  const workspace = new Workspace(db);
  const project = seedBoard(workspace, 'owner', 'Command notes');
  const item = workspace.saveItem('owner', project.id, { title: 'Commands', description: '', type: 'feature', priority: 'medium', status: 'in_progress' });
  return { db, workspace, project, item };
}

const command = String.raw`"C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.exe" -Command 'npm.cmd run build'`;
const heading = 'Codex tool permission automatically approved using the project setting.';

test('existing approval notes gain code blocks on read without rewriting audit data or ordinary notes', async t => {
  const { db, workspace, item } = await setup(t);
  const bodies = [
    `${heading}\n${command}`,
    `Codex command approved using remembered approval for this project and folder.\nFolder: C:\\Project\n${command}`,
    `Codex command approved and remembered for this project and folder across runs and restarts.\nFolder: C:\\Project\n${command}`,
    `Codex needs approval: Review the proposed action.\n${command}`,
  ];
  for (const [index, body] of bodies.entries()) {
    const author = index === 2 ? 'user' : 'codex';
    db.prepare('insert into notes(id,item_id,body,created_at,author) values(?,?,?,?,?)').run(`legacy-${index}`, item.id, body, 'now', author);
  }
  workspace.addNote('owner', item.id, 'Run npm build when ready.');
  const formatted = workspace.addNote('owner', item.id, `${heading}\n\n\`\`\`text\n${command}\n\`\`\``, 'codex');
  const notes = workspace.notes('owner', item.id);
  for (const [index, original] of bodies.entries()) {
    const note = notes.find(n => n.id === `legacy-${index}`);
    assert.ok(note.body.endsWith(`\n\n\`\`\`text\n${command}\n\`\`\``));
    assert.equal(db.prepare('select body from notes where id=?').get(note.id).body, original);
  }
  assert.equal(notes.find(n => n.body === 'Run npm build when ready.')?.author, 'user');
  assert.equal(notes.find(n => n.id === formatted.id).body, formatted.body);
  const userProse = workspace.addNote('owner', item.id, `${heading}\n${command}`, 'user');
  assert.equal(workspace.notes('owner', item.id).find(n => n.id === userProse.id).body, userProse.body);
});

test('new automatic approval notes store literal multiline commands with safe fences', async t => {
  const { db, workspace, project, item } = await setup(t);
  const runs = new CodexRuns(db, workspace, []);
  runs.projectPermissions('owner', project.id, { auto_approve: true });
  const messages = [];
  const run = { userId: 'owner', itemId: item.id, rpc: { send: value => messages.push(value) } };
  const multiline = command + "\nWrite-Output '``` <script> & **literal**'";
  assert.equal(runs.autoApprove(run, { id: 1, method: 'item/commandExecution/requestApproval', params: { command: multiline } }), true);
  const stored = db.prepare('select body from notes where item_id=?').get(item.id).body;
  assert.equal(stored, `${heading}\n\n\`\`\`\`text\n${multiline}\n\`\`\`\``);
  assert.deepEqual(messages, [{ id: 1, result: { decision: 'accept' } }]);
});
