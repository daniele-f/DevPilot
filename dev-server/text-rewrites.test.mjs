import test from 'node:test';
import assert from 'node:assert/strict';
import { TextRewrites } from './text-rewrites.mjs';

test('rewrite starts a thread using the project model', async () => {
  const { service, calls } = setup('Clearer text', 'completed', { model: 'fixture-project' });
  await service.rewrite('owner', 'project', { field: 'title', text: 'Draft', model: 'ignored-story-model' });
  assert.equal(calls.find(call => call.method === 'thread/start').params.model, 'fixture-project');
});

test('description rewrite can generate a bounded title in the same suggestion', async () => {
  const fixture = setup('', 'completed', { raw: JSON.stringify({ text: 'Clear description', title: '  Generated title  ' }) });
  assert.deepEqual(await fixture.service.rewrite('owner', 'project', { field: 'description', text: 'draft', generate_title: true }),
    { text: 'Clear description', title: 'Generated title' });
  const schema = fixture.calls.find(call => call.method === 'turn/start').params.outputSchema;
  assert.ok(schema.required.includes('title'));
});

test('generated title rejects missing, empty and oversized output', async () => {
  for (const title of [undefined, '', '   ', 'x'.repeat(201), 42]) {
    const fixture = setup('', 'completed', { raw: JSON.stringify({ text: 'Description', title }) });
    await assert.rejects(fixture.service.rewrite('owner', 'project', { field: 'description', text: 'draft', generate_title: true }), /title/i);
  }
});

function setup(output = 'Clearer text', status = 'completed', options = {}) {
  const calls = [];
  let closed = 0;
  class Rpc {
    constructor(command, cwd, onMessage) { this.event = onMessage; }
    send(message) { calls.push(message); }
    async request(method, params) {
      calls.push({ method, params });
      if (options.failAt === method) throw new Error('RPC failed');
      if (method === 'config/read') return { config: { mcp_servers: { example: { command: 'server' } } } };
      if (method === 'account/read') return { account: { type: 'chatgpt' } };
      if (method === 'thread/start') return { thread: { id: 'rewrite-thread' } };
      if (method === 'turn/start' && !options.hang) queueMicrotask(() => {
        if (options.tool) this.event({ id: 50, method: 'item/tool/call', params: {} });
        this.event({ method: 'item/completed', params: { item: { type: 'agentMessage', text: options.raw ?? JSON.stringify({ text: output }) } } });
        this.event({ method: 'turn/completed', params: { turn: { status } } });
      });
      return method === 'turn/start' ? { turn: { id: 'rewrite-turn' } } : {};
    }
    async close() { closed++; if (closed === 1 && options.closeGate) await options.closeGate; }
  }
  const service = new TextRewrites({ config(user, project) {
    assert.equal(user, 'owner'); assert.equal(project, 'project'); return { cwd: process.cwd() };
  }, projectModel() { return { model: options.model ?? null }; } }, ['codex'], { Rpc, ...(options.timeout ? { timeout: options.timeout } : {}) });
  return { service, calls, closed: () => closed };
}

test('rewrite returns a bounded suggestion in a separate tool-disabled session', async () => {
  const { service, calls, closed } = setup();
  assert.deepEqual(await service.rewrite('owner', 'project', { field: 'title', text: 'rough text' }), { text: 'Clearer text' });
  const thread = calls.find(call => call.method === 'thread/start').params;
  assert.equal(thread.sandbox, 'read-only');
  assert.equal(thread.approvalPolicy, 'never');
  assert.equal(thread.config['mcp_servers.example.enabled'], false);
  assert.equal(thread.config['features.shell_tool'], false);
  for (const feature of ['apps', 'plugins', 'hooks', 'browser_use', 'computer_use', 'image_generation', 'multi_agent', 'multi_agent_v2', 'unified_exec'])
    assert.equal(thread.config[`features.${feature}`], false);
  assert.deepEqual(thread.environments, []);
  assert.equal(closed(), 1);
  await service.close();
});

test('rejects unsupported, empty and overlong inputs without launching Codex', async () => {
  const { service, calls } = setup();
  for (const input of [{ field: 'password', text: 'x' }, { field: 'note', text: ' ' }, { field: 'title', text: 'x'.repeat(201) }, { field: 'note', text: 1 }]) {
    await assert.rejects(service.rewrite('owner', 'project', input));
  }
  assert.equal(calls.length, 0);
});

test('rejects empty or oversized model output and failed turns; always closes RPC', async () => {
  for (const [output, status] of [['', 'completed'], ['x'.repeat(201), 'completed'], ['text', 'failed']]) {
    const { service, closed } = setup(output, status);
    await assert.rejects(service.rewrite('owner', 'project', { field: 'title', text: 'draft' }));
    assert.equal(closed(), 1);
  }
});

test('checks project access before creating a session', async () => {
  const service = new TextRewrites({ config() { throw new Error('Access denied'); } }, ['codex']);
  await assert.rejects(service.rewrite('other', 'project', { field: 'title', text: 'draft' }), /Access denied/);
});

test('all four field limits are enforced for both input and output without truncation', async () => {
  for (const [field, limit] of Object.entries({ title: 200, description: 20000, criterion: 500, note: 10000 })) {
    const valid = setup('x'.repeat(limit));
    assert.equal((await valid.service.rewrite('owner', 'project', { field, text: 'x'.repeat(limit) })).text.length, limit);
    const invalid = setup('x'.repeat(limit + 1));
    await assert.rejects(invalid.service.rewrite('owner', 'project', { field, text: 'draft' }), /limit/);
    const tooLong = setup();
    await assert.rejects(tooLong.service.rewrite('owner', 'project', { field, text: 'x'.repeat(limit + 1) }));
    assert.equal(tooLong.calls.length, 0);
  }
});

test('timeout and server shutdown release the session and per-user lock', async () => {
  const timed = setup('text', 'completed', { hang: true, timeout: 20 });
  const pending = timed.service.rewrite('owner', 'project', { field: 'note', text: 'draft' });
  await assert.rejects(timed.service.rewrite('owner', 'project', { field: 'title', text: 'another' }), error => error.status === 429);
  await assert.rejects(pending, /timed out/);
  assert.equal(timed.closed(), 1);
  assert.equal(timed.service.active.size, 0);
  const stopped = setup('text', 'completed', { hang: true });
  const waiting = stopped.service.rewrite('owner', 'project', { field: 'note', text: 'draft' });
  await stopped.service.close();
  await assert.rejects(waiting, /shutting down/);
  assert.equal(stopped.closed(), 1);
});

test('RPC errors, malformed JSON and tool requests fail without returning a suggestion', async () => {
  for (const options of [{ failAt: 'thread/start' }, { raw: 'bad JSON' }, { tool: true }]) {
    const fixture = setup('text', 'completed', options);
    await assert.rejects(fixture.service.rewrite('owner', 'project', { field: 'title', text: 'draft' }));
    assert.equal(fixture.closed(), 1);
  }
});

test('aborting generation closes Codex and lets the same user rewrite again', async () => {
  const options = { hang: true, timeout: 100 };
  const fixture = setup('Retried text', 'completed', options);
  const controller = new AbortController();
  const pending = fixture.service.rewrite('owner', 'project', { field: 'title', text: 'draft' }, { signal: controller.signal });
  const cancelled = assert.rejects(pending, error => error.name === 'AbortError');
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await cancelled;
  assert.equal(fixture.closed(), 1);
  assert.ok(fixture.calls.some(call => call.method === 'turn/interrupt'));
  assert.equal(fixture.service.active.size, 0);
  options.hang = false;
  assert.deepEqual(await fixture.service.rewrite('owner', 'project', { field: 'title', text: 'retry' }), { text: 'Retried text' });
});

test('an already-aborted request never launches Codex', async () => {
  const fixture = setup();
  await assert.rejects(fixture.service.rewrite('owner', 'project', { field: 'title', text: 'draft' }, { signal: AbortSignal.abort() }), error => error.name === 'AbortError');
  assert.equal(fixture.calls.length, 0);
});

test('immediate retry waits for aborted process cleanup instead of failing with a busy error', async () => {
  let finishClose;
  const options = { hang: true, timeout: 100, closeGate: new Promise(resolve => { finishClose = resolve; }) };
  const fixture = setup('Retried text', 'completed', options);
  const controller = new AbortController();
  const first = fixture.service.rewrite('owner', 'project', { field: 'title', text: 'draft' }, { signal: controller.signal });
  const cancelled = assert.rejects(first, error => error.name === 'AbortError');
  controller.abort();
  options.hang = false;
  const retry = fixture.service.rewrite('owner', 'project', { field: 'title', text: 'retry' });
  retry.catch(() => {});
  finishClose();
  await cancelled;
  assert.deepEqual(await retry, { text: 'Retried text' });
  assert.equal(fixture.closed(), 2);
});

test('cancellation acknowledgement waits for process cleanup and cannot stop a different request', async () => {
  let finishClose;
  const options = { hang: true, closeGate: new Promise(resolve => { finishClose = resolve; }) };
  const fixture = setup('Text', 'completed', options);
  const id = '00000000-0000-0000-0000-000000000001';
  const other = '00000000-0000-0000-0000-000000000002';
  const pending = fixture.service.rewrite('owner', 'project', { field: 'title', text: 'draft', request_id: id });
  const cancelled = assert.rejects(pending, error => error.name === 'AbortError');
  await fixture.service.cancel('owner', 'project', { request_id: other });
  assert.equal(fixture.service.active.get('owner').cancelled, false);
  let acknowledged = false;
  const stop = fixture.service.cancel('owner', 'project', { request_id: id }).then(() => { acknowledged = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(acknowledged, false);
  finishClose();
  await stop; await cancelled;
  assert.equal(fixture.service.active.size, 0);
});

test('cancel arriving before generation prevents it from starting and still checks ownership', async () => {
  const fixture = setup();
  const id = '00000000-0000-0000-0000-000000000001';
  await fixture.service.cancel('owner', 'project', { request_id: id });
  await assert.rejects(fixture.service.rewrite('owner', 'project', { field: 'title', text: 'draft', request_id: id }), error => error.name === 'AbortError');
  assert.equal(fixture.calls.length, 0);
  await assert.rejects(fixture.service.cancel('other', 'project', { request_id: id }));
  await assert.rejects(fixture.service.cancel('owner', 'project', { request_id: 'invalid' }));
});

test('queued cancellation is rechecked after waiting for an earlier process to close', async () => {
  let finishClose;
  const options = { hang: true, closeGate: new Promise(resolve => { finishClose = resolve; }) };
  const fixture = setup('Text', 'completed', options);
  const firstId = '00000000-0000-0000-0000-000000000001';
  const secondId = '00000000-0000-0000-0000-000000000002';
  const first = fixture.service.rewrite('owner', 'project', { field: 'title', text: 'first', request_id: firstId });
  const firstCancelled = assert.rejects(first, error => error.name === 'AbortError');
  const stopFirst = fixture.service.cancel('owner', 'project', { request_id: firstId });
  const second = fixture.service.rewrite('owner', 'project', { field: 'title', text: 'second', request_id: secondId });
  const secondCancelled = assert.rejects(second, error => error.name === 'AbortError');
  await fixture.service.cancel('owner', 'project', { request_id: secondId });
  options.hang = false;
  finishClose();
  await Promise.all([firstCancelled, secondCancelled, stopFirst]);
  assert.equal(fixture.closed(), 1);
});
