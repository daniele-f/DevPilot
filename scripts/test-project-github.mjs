import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateKeyPairSync, verify } from 'node:crypto';
import { projectGitHubHandler } from '../supabase/functions/project-github/handler.mjs';
import { GitHubAccessLost, gitHubApi } from '../supabase/functions/project-github/github.mjs';

const origin = 'https://devpilot.example';
const projectId = '1cfee9ca-0bb1-45ab-923d-aea9bc625f25';
const otherProject = '5df9e6a1-f8bb-4122-9f22-25125b17fff9';
const repo = { id: 8, installationId: 7, fullName: 'team/code', defaultBranch: 'main' };
const config = { origin, slug: 'devpilot', clientId: 'client', clientSecret: 'secret', appId: '1' };

function fixture() {
  const rows = new Map();
  let now = 0, exchanges = 0, inaccessible = false;
  const db = {
    owns: (id, user) => [projectId, otherProject].includes(id) && user === 'owner',
    read: id => rows.get(id),
    start: (id, flow) => rows.set(id, { ...rows.get(id), flow }),
    replace: (id, key, patch) => {
      if (rows.get(id)?.flow?.key !== key) return false;
      rows.set(id, { ...rows.get(id), ...patch });
      return true;
    },
    disconnect: id => rows.delete(id),
  };
  const github = {
    discover: (_code, verifier, installationId) => {
      exchanges++;
      assert.equal(verifier.length, 43);
      return installationId === null || installationId === 7 ? [repo] : [];
    },
    branches: () => ['main', 'release/v1'],
    verify: (_repo, branch) => {
      if (inaccessible || !['main', 'release/v1'].includes(branch)) throw new GitHubAccessLost();
      return repo;
    },
  };
  const handler = projectGitHubHandler({
    config, db, github, now: () => now,
    identify: token => token ? { user: token === 'other-user' ? 'other' : 'owner', session: token } : null,
  });
  const call = async (action, data = {}, token = 'session-1', id = projectId) => {
    const response = await handler(new Request(origin, {
      method: 'POST', headers: { Origin: origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, projectId: id, ...data }),
    }));
    return { status: response.status, data: await response.json() };
  };
  return { call, advance: ms => { now += ms; }, revoke: () => { inaccessible = true; }, exchanges: () => exchanges };
}

test('installation and OAuth callbacks require the original owner, session and project and are single-use', async () => {
  const { call, exchanges } = fixture();
  for (const action of ['status', 'start', 'setup', 'authorize', 'branches', 'connect', 'cancel', 'disconnect']) {
    assert.equal((await call(action, {}, 'other-user')).status, 403);
  }
  const start = await call('start');
  const installation = new URL(start.data.url);
  assert.equal(installation.pathname, '/apps/devpilot/installations/new');
  const setup = { state: installation.searchParams.get('state'), installationId: '7' };
  assert.equal((await call('setup', setup, 'other-session')).status, 409);
  assert.equal((await call('setup', setup, 'session-1', otherProject)).status, 409);
  const setupResult = await call('setup', setup);
  assert.equal((await call('setup', setup)).status, 409);
  const authorize = new URL(setupResult.data.url);
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authorize.searchParams.get('redirect_uri'), origin + '/github/callback');
  const callback = { state: authorize.searchParams.get('state'), code: 'code' };
  assert.equal((await call('authorize', callback, 'other-session')).status, 409);
  assert.equal((await call('authorize', callback, 'session-1', otherProject)).status, 409);
  assert.deepEqual((await call('authorize', callback)).data.repositories, [
    { id: 8, fullName: 'team/code', defaultBranch: 'main' },
  ]);
  assert.equal((await call('authorize', callback)).status, 409);
  assert.equal(exchanges(), 1);
});

test('only an authorized repository and existing branch can be saved, revoked access stays visible, and disconnect clears selection', async () => {
  const { call, revoke } = fixture();
  const authorize = await call('start', { existing: true });
  const state = new URL(authorize.data.url).searchParams.get('state');
  await call('authorize', { state, code: 'code' });
  assert.equal((await call('connect', { repositoryId: 9, branch: 'main' })).status, 409);
  assert.equal((await call('branches', { repositoryId: 8 }, 'other-session')).status, 409);
  assert.deepEqual((await call('branches', { repositoryId: 8 })).data.branches, ['main', 'release/v1']);
  assert.equal((await call('connect', { repositoryId: 8, branch: 'missing' })).status, 409);
  assert.equal((await call('connect', { repositoryId: 8, branch: 'release/v1' })).status, 200);
  assert.deepEqual((await call('status')).data.connection, { fullName: 'team/code', baseBranch: 'release/v1' });
  await call('start');
  await call('cancel');
  assert.deepEqual((await call('status')).data.connection, { fullName: 'team/code', baseBranch: 'release/v1' });
  revoke();
  assert.equal((await call('status')).data.status, 'reconnect');
  await call('disconnect');
  assert.equal((await call('status')).data.status, 'disconnected');
  assert.equal((await call('connect', { repositoryId: 8, branch: 'main' })).status, 409);
});

test('expired or replaced callbacks and unverified installation IDs cannot grant access', async () => {
  const { call, advance, exchanges } = fixture();
  const expired = new URL((await call('start')).data.url).searchParams.get('state');
  advance(30 * 60_000);
  assert.equal((await call('setup', { state: expired, installationId: '7' })).status, 409);
  const old = new URL((await call('start')).data.url).searchParams.get('state');
  const latest = new URL((await call('start')).data.url).searchParams.get('state');
  assert.equal((await call('setup', { state: old, installationId: '7' })).status, 409);
  const setup = await call('setup', { state: latest, installationId: '9' });
  const state = new URL(setup.data.url).searchParams.get('state');
  assert.deepEqual((await call('authorize', { state, code: 'code' })).data.repositories, []);
  assert.equal(exchanges(), 1);
  assert.equal((await call('connect', { repositoryId: 8, branch: 'main' })).status, 409);
});

test('repository operations mint one read-only repository token and revoke it even if the operation fails', async () => {
  const calls = [];
  const github = gitHubApi(config, async (url, options) => {
    const path = new URL(url).pathname;
    calls.push([path, options]);
    if (path.endsWith('/access_tokens')) return Response.json({ token: 'installation-token', expires_at: new Date(Date.now() + 3600000).toISOString() });
    if (path === '/installation/repositories') return Response.json({ repositories: [{ id: 8, full_name: 'team/code', default_branch: 'main' }] });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    return new Response(null, { status: 404 });
  }, async () => 'app-jwt');
  await assert.rejects(github.verify(repo, 'release/v1'), GitHubAccessLost);
  assert.deepEqual(JSON.parse(calls[0][1].body), { repository_ids: [8], permissions: { contents: 'read' } });
  assert.equal(calls[2][0], '/repos/team/code/branches/release%2Fv1');
  assert.equal(calls[3][0], '/installation/token');
});

test('OAuth discovery never uses installation-wide credentials or persists user tokens', async () => {
  const calls = [];
  const github = gitHubApi(config, async (url, options) => {
    const path = new URL(url).pathname;
    calls.push([path, options]);
    if (path === '/login/oauth/access_token') {
      return Response.json({ access_token: 'oauth-token', refresh_token: 'never-used', expires_in: 28800 });
    }
    if (path === '/user/installations/7/repositories') {
      return Response.json({ repositories: [{ id: 8, full_name: 'team/code', default_branch: 'main' }] });
    }
    if (path === '/applications/client/token') return new Response(null, { status: 204 });
    throw new Error('unexpected path');
  }, () => assert.fail('discovery must not use app credentials'));
  assert.deepEqual(await github.discover('oauth-code', 'flow-verifier', 7), [repo]);
  assert.equal(calls[0][1].body.get('code_verifier'), 'flow-verifier');
  assert.equal(calls[1][1].headers.Authorization, 'Bearer oauth-token');
  assert.deepEqual(JSON.parse(calls[2][1].body), { access_token: 'oauth-token' });
});

test('a short-lived RS256 app JWT mints the token, but broader repository access is refused', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  let revoked = false;
  const github = gitHubApi({ ...config, privateKey }, (url, options) => {
    const path = new URL(url).pathname;
    if (path === '/app/installations/7/access_tokens') {
      const [header, claims, signature] = options.headers.Authorization.slice('Bearer '.length).split('.');
      assert.equal(JSON.parse(Buffer.from(header, 'base64url')).alg, 'RS256');
      const payload = JSON.parse(Buffer.from(claims, 'base64url'));
      assert.equal(payload.iss, config.appId);
      assert.equal(payload.exp - payload.iat, 600);
      assert.ok(verify('RSA-SHA256', Buffer.from(header + '.' + claims), publicKey, Buffer.from(signature, 'base64url')));
      return Response.json({ token: 'installation-token', expires_at: new Date(Date.now() + 3600000).toISOString() });
    }
    if (path === '/installation/repositories') return Response.json({ repositories: [{ id: 8 }, { id: 9 }] });
    if (path === '/installation/token') {
      revoked = true;
      return new Response(null, { status: 204 });
    }
    assert.fail('must not operate on a repository with a broader token');
  });
  await assert.rejects(github.branches(repo), GitHubAccessLost);
  assert.equal(revoked, true);
});
