import test from 'node:test';
import assert from 'node:assert/strict';
import { TextRewrites } from './text-rewrites.mjs';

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
      return {};
    }
    async close() { closed++; }
  }
  const service = new TextRewrites({ config(user, project) {
    assert.equal(user, 'owner'); assert.equal(project, 'project'); return { cwd: process.cwd() };
  } }, ['codex'], { Rpc, ...(options.timeout ? { timeout: options.timeout } : {}) });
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
