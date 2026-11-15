import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { installShutdownPrompt } from '../scripts/shutdown-prompt.mjs';

function terminal() {
  const input = new PassThrough();
  input.isTTY = true;
  input.isRaw = false;
  input.setRawMode = value => { input.isRaw = value; };
  let output = '', confirmations = 0;
  const dispose = installShutdownPrompt({ input, output: { write: text => { output += text; } }, onConfirm: () => confirmations++ });
  return { input, dispose, confirmations: () => confirmations, output: () => output };
}

test('Ctrl+C asks before stopping; Y or an empty answer confirms once', () => {
  for (const answer of ['Y', 'y', '\r', '\n', '\r\n']) {
    const t = terminal();
    t.input.emit('data', Buffer.from('\x03'));
    assert.match(t.output(), /Close DevPilot.*Y\/n/);
    assert.equal(t.confirmations(), 0);
    t.input.emit('data', Buffer.from(answer));
    assert.equal(t.confirmations(), 1);
    t.dispose();
    assert.equal(t.input.isRaw, false);
  }
});

test('N cancels closing and another Ctrl+C can ask again', () => {
  const t = terminal();
  t.input.emit('data', Buffer.from('\x03n\r'));
  assert.equal(t.confirmations(), 0);
  t.input.emit('data', Buffer.from('\x03?'));
  assert.equal(t.confirmations(), 0);
  t.input.emit('data', Buffer.from('Y'));
  assert.equal(t.confirmations(), 1);
  t.dispose();
});

test('noninteractive startup does not change stdin or install a prompt', () => {
  const input = new PassThrough();
  const dispose = installShutdownPrompt({ input, output: { write() { assert.fail('unexpected prompt'); } }, onConfirm() { assert.fail('unexpected shutdown'); } });
  assert.equal(input.listenerCount('data'), 0);
  dispose();
});
