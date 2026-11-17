import { describe, expect, it } from 'vitest';
import { CodexRun, LocalCodexRuns } from './codex-runs';
import { LocalApi } from './local';

function prepared(preview?: CodexRun['preview']): CodexRun {
  return {
    id: 'run', status: 'review', cwd: '/story', thread_id: null, summary: '', pending: [], preview,
    worktree: {
      root: '/main', path: '/story', branch: 'story', target_branch: 'main', merge_mode: 'managed',
      status: 'prepared', review_head: 'head', review_base: 'base',
    },
  };
}

describe('preparing a testing preview', () => {
  for (const preview of [undefined, { status: 'stopped', url: '', error: '' } as const]) {
    it(`starts the preview when an older prepare response returns ${preview?.status ?? 'no preview'}`, async () => {
      const calls: string[] = [];
      const starting = prepared({ status: 'starting', url: '', error: '' });
      const client = new LocalCodexRuns(new LocalApi(async (input, options) => {
        calls.push(String(input));
        expect(options?.method).toBe('POST');
        return new Response(JSON.stringify(String(input).endsWith('/prepare') ? prepared(preview) : starting));
      }));
      await expect(client.workspaceAction('story', 'prepare')).resolves.toEqual(starting);
      expect(calls).toEqual(['/api/items/story/codex/prepare', '/api/items/story/codex/start-preview']);
    });
  }

  for (const status of ['starting', 'running', 'stopping', 'failed'] as const) {
    it(`preserves a ${status} preview without another startup request`, async () => {
      const calls: string[] = [];
      const result = prepared({ status, url: '', error: status === 'failed' ? 'Startup failed' : '' });
      const client = new LocalCodexRuns(new LocalApi(async input => {
        calls.push(String(input));
        return new Response(JSON.stringify(result));
      }));
      await expect(client.workspaceAction('story', 'prepare')).resolves.toEqual(result);
      expect(calls).toEqual(['/api/items/story/codex/prepare']);
    });
  }

  it('does not start a preview when preparation fails', async () => {
    const calls: string[] = [];
    const client = new LocalCodexRuns(new LocalApi(async input => {
      calls.push(String(input));
      return new Response(JSON.stringify({ message: 'Resolve conflicts' }), { status: 409 });
    }));
    await expect(client.workspaceAction('story', 'prepare')).rejects.toMatchObject({ status: 409 });
    expect(calls).toEqual(['/api/items/story/codex/prepare']);
  });

  it('surfaces fallback startup failures', async () => {
    const client = new LocalCodexRuns(new LocalApi(async input => String(input).endsWith('/prepare')
      ? new Response(JSON.stringify(prepared()))
      : new Response(JSON.stringify({ message: 'Preview unavailable' }), { status: 409 })));
    await expect(client.workspaceAction('story', 'prepare')).rejects.toMatchObject({ status: 409 });
  });

  it('leaves explicit stop actions stopped', async () => {
    const calls: string[] = [];
    const result = prepared({ status: 'stopped', url: '', error: '' });
    const client = new LocalCodexRuns(new LocalApi(async input => {
      calls.push(String(input));
      return new Response(JSON.stringify(result));
    }));
    await expect(client.workspaceAction('story', 'stop-preview')).resolves.toEqual(result);
    expect(calls).toEqual(['/api/items/story/codex/stop-preview']);
  });
});
