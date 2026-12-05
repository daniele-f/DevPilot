import { base64url, GitHubAccessLost } from './github.mjs';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const randomKey = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const ttl = 15 * 60_000;
const stale = 'This GitHub connection attempt is no longer active. Start again in this project.';
const isId = value => Number.isSafeInteger(value) && value > 0;
const publicConnection = row => ({ fullName: row.repository_name, baseBranch: row.base_branch });
const choices = repositories => repositories.map(({ id, fullName, defaultBranch }) => ({ id, fullName, defaultBranch }));

export function projectGitHubHandler({ config, identify, db, github, now = Date.now }) {
  return async request => {
    const origin = request.headers.get('Origin');
    const headers = {
      'Cache-Control': 'no-store', Vary: 'Origin',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      ...(origin && origin === config.origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    };
    const respond = (data, status = 200) => Response.json(data, { status, headers });
    const fail = (status, error) => respond({ error }, status);
    if (origin && origin !== config.origin) return fail(403, 'Origin not allowed.');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return fail(405, 'Method not allowed.');

    try {
      const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
      const identity = token && await identify(token);
      if (!identity) return fail(401, 'Sign in to DevPilot to connect GitHub.');
      const input = await request.json().catch(() => null);
      const projectId = input?.projectId;
      if (typeof projectId !== 'string' || !uuid.test(projectId)) return fail(400, 'Invalid project.');
      if (!await db.owns(projectId, identity.user)) return fail(403, 'Only the project owner can manage the GitHub connection.');

      const active = flow => flow && flow.user === identity.user && flow.session === identity.session && flow.expires > now();
      const newFlow = (phase, extras = {}) => ({
        key: randomKey(), phase, user: identity.user, session: identity.session, expires: now() + ttl, ...extras,
      });
      async function oauth(installationId) {
        const flow = newFlow('authorize', { installationId, verifier: randomKey() });
        const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(flow.verifier))));
        const url = new URL('https://github.com/login/oauth/authorize');
        url.search = new URLSearchParams({
          client_id: config.clientId, redirect_uri: config.origin + '/github/callback',
          state: flow.key, code_challenge_method: 'S256', code_challenge: challenge,
        }).toString();
        return { flow, url: url.href };
      }

      if (input.action === 'disconnect') {
        await db.disconnect(projectId);
        return respond({ status: 'disconnected', connection: null });
      }
      if (input.action === 'start') {
        if (!github) return fail(503, 'GitHub connections are not configured on this deployment.');
        if (input.existing === true) {
          const { flow, url } = await oauth(null);
          await db.start(projectId, flow);
          return respond({ url });
        }
        const flow = newFlow('setup');
        await db.start(projectId, flow);
        const url = new URL(`https://github.com/apps/${config.slug}/installations/new`);
        url.searchParams.set('state', flow.key);
        return respond({ url: url.href });
      }

      const row = await db.read(projectId);
      const flow = row?.flow;
      if (input.action === 'cancel') {
        if (active(flow)) await db.replace(projectId, flow.key, { flow: null });
        return respond({});
      }
      if (input.action === 'status') {
        const pending = active(flow) && flow.phase === 'select' ? { repositories: choices(flow.repositories) } : {};
        const connection = row?.repository_id ? publicConnection(row) : null;
        if (!github) return respond({ status: 'unconfigured', connection });
        if (!connection) return respond({ status: 'disconnected', connection, ...pending });
        try {
          const repo = await github.verify({ id: row.repository_id, installationId: row.installation_id }, row.base_branch);
          return respond({ status: 'connected', connection: { ...connection, fullName: repo.fullName }, ...pending });
        } catch (error) {
          return respond({ status: error instanceof GitHubAccessLost ? 'reconnect' : 'unverified', connection, ...pending });
        }
      }
      if (!github) return fail(503, 'GitHub connections are not configured on this deployment.');

      if (input.action === 'setup' || input.action === 'authorize') {
        if (!active(flow) || flow.phase !== input.action || flow.key !== input.state) return fail(409, stale);
        if (input.action === 'setup') {
          if (input.requested === true) {
            if (!await db.replace(projectId, flow.key, { flow: null })) return fail(409, stale);
            return respond({ requested: true });
          }
          const installationId = typeof input.installationId === 'string' && /^\d+$/.test(input.installationId)
            ? Number(input.installationId) : null;
          if (!isId(installationId)) return fail(409, 'GitHub did not return an installation. Start again or use an existing installation.');
          const next = await oauth(installationId);
          if (!await db.replace(projectId, flow.key, { flow: next.flow })) return fail(409, stale);
          return respond({ url: next.url });
        }

        // Claim the callback before making external calls. Disconnect or a new attempt invalidates the claim.
        const claimed = newFlow('checking');
        if (!await db.replace(projectId, flow.key, { flow: claimed })) return fail(409, stale);
        if (typeof input.code !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/.test(input.code)) {
          await db.replace(projectId, claimed.key, { flow: null });
          return fail(409, 'GitHub authorization was not completed. Try connecting again.');
        }
        const repositories = await github.discover(input.code, flow.verifier, flow.installationId);
        const next = newFlow('select', { repositories });
        if (!active(claimed) || !await db.replace(projectId, claimed.key, { flow: next })) return fail(409, stale);
        return respond({ repositories: choices(repositories) });
      }

      if (input.action === 'branches' || input.action === 'connect') {
        const repo = active(flow) && flow.phase === 'select' && isId(input.repositoryId)
          ? flow.repositories.find(repository => repository.id === input.repositoryId) : null;
        if (!repo) return fail(409, stale);
        if (input.action === 'branches') {
          try { return respond({ branches: await github.branches(repo) }); }
          catch (error) {
            if (error instanceof GitHubAccessLost) return fail(409, 'GitHub no longer grants access to this repository. Reconnect GitHub.');
            throw error;
          }
        }
        const branch = input.branch;
        if (typeof branch !== 'string' || !branch.trim() || branch.length > 1024 || branch === '.' || branch === '..')
          return fail(400, 'Choose a base branch.');
        let current;
        try { current = await github.verify(repo, branch); }
        catch (error) {
          if (error instanceof GitHubAccessLost) return fail(409, 'GitHub could not find this repository or branch. Choose another branch or reconnect GitHub.');
          throw error;
        }
        const connection = {
          installation_id: repo.installationId, repository_id: repo.id, repository_name: current.fullName, base_branch: branch,
        };
        if (!active(flow) || !await db.replace(projectId, flow.key, { ...connection, flow: null })) return fail(409, stale);
        return respond({ connection: publicConnection(connection), status: 'connected' });
      }
      return fail(400, 'Unknown GitHub connection action.');
    } catch (error) {
      // Do not return or log upstream responses, credentials, codes or database errors.
      if (error instanceof GitHubAccessLost) return fail(409, 'GitHub did not grant access. Check the installation and reconnect.');
      return fail(502, 'The GitHub connection service could not complete the request. Try again.');
    }
  };
}
