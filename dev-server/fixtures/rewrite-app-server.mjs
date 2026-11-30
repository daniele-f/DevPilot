// Test-only peer: validates rewrite protocol over real stdio, never calls a model.
import { createInterface } from 'node:readline';
import { writeFile } from 'node:fs/promises';
const send = value => process.stdout.write(JSON.stringify(value) + '\n');
let model;
for await (const line of createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  const { id, method, params } = message;
  if (method === 'initialize') send({ id, result: {} });
  else if (method === 'account/read') send({ id, result: { account: { type: 'chatgpt' } } });
  else if (method === 'config/read') send({ id, result: { config: { mcp_servers: { fixture: { command: 'must-not-start' } } } } });
  else if (method === 'thread/start') {
    model = params.model;
    if (params.sandbox !== 'read-only' || params.approvalPolicy !== 'never'
      || params.config['features.shell_tool'] !== false || params.config['mcp_servers.fixture.enabled'] !== false)
      send({ id, error: { code: -1, message: 'Unsafe rewrite thread' } });
    else send({ id, result: { thread: { id: 'rewrite' } } });
  } else if (method === 'turn/start') {
    const source = JSON.parse(params.input[0].text).text;
    if (source.startsWith('MODEL:') && source.slice(6) !== model) {
      send({ id, error: { code: -1, message: 'Wrong project model' } });
      continue;
    }
    send({ id, result: { turn: { id: 'rewrite-turn' } } });
    if (source.startsWith('WAIT:')) { await writeFile(source.slice(5), String(process.pid)); continue; }
    send({ method: 'item/completed', params: { item: { type: 'agentMessage', text: JSON.stringify({ text: source + ' rewritten', ...(params.outputSchema.required.includes('title') ? { title: 'Generated story title' } : {}) }) } } });
    send({ method: 'turn/completed', params: { turn: { status: 'completed' } } });
  } else if (method === 'turn/interrupt') {
    send({ id, result: {} });
    send({ method: 'turn/completed', params: { turn: { status: 'interrupted' } } });
  }
}
