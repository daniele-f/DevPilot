import { sign } from 'node:crypto';

export class GitHubAccessLost extends Error {}

export const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const encode = value => base64url(new TextEncoder().encode(JSON.stringify(value)));
const api = 'https://api.github.com';

function appJwt({ appId, privateKey }) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iat: now - 60, exp: now + 540, iss: appId });
  return unsigned + '.' + sign('RSA-SHA256', new TextEncoder().encode(unsigned), privateKey).toString('base64url');
}

function repository(data, installationId) {
  if (!Number.isSafeInteger(data?.id) || !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(data.full_name)
      || typeof data.default_branch !== 'string') throw new Error('Invalid GitHub repository response');
  return { id: data.id, installationId, fullName: data.full_name, defaultBranch: data.default_branch };
}

export function gitHubApi(config, fetcher = fetch, jwt = () => appJwt(config)) {
  function http(url, options) {
    return fetcher(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  }
  async function rest(path, token, { method = 'GET', body, basic = false, ...options } = {}) {
    return await http(api + path, {
      method,
      headers: {
        Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'DevPilot', Authorization: (basic ? 'Basic ' : 'Bearer ') + token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      ...options,
    });
  }
  async function check(response, invalidScope = false) {
    if (response.ok) return response;
    const limited = response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0'
      || response.headers.has('retry-after');
    if (!limited && ([404, 410].includes(response.status) || (invalidScope && [403, 422].includes(response.status)))) {
      throw new GitHubAccessLost();
    }
    if (!limited && response.status === 403) {
      const body = await response.json().catch(() => null);
      if (!/rate limit|abuse/i.test(body?.message ?? '')) throw new GitHubAccessLost();
    }
    throw new Error('GitHub API unavailable');
  }
  async function paginated(path, token, field) {
    const values = [];
    for (let page = 1; ; page++) {
      const response = await check(await rest(`${path}?per_page=100&page=${page}`, token));
      const body = await response.json();
      const entries = field ? body[field] : body;
      if (!Array.isArray(entries)) throw new Error('Invalid GitHub list response');
      values.push(...entries);
      if (!/rel="next"/.test(response.headers.get('Link') ?? '')) return values;
    }
  }
  async function scoped(repo, operation) {
    const response = await check(await rest(`/app/installations/${repo.installationId}/access_tokens`, await jwt(), {
      method: 'POST', body: { repository_ids: [repo.id], permissions: { contents: 'read' } },
    }), true);
    const { token, expires_at } = await response.json();
    if (typeof token !== 'string' || !token) throw new Error('Missing GitHub installation token');
    try {
      const expiry = Date.parse(expires_at);
      if (!Number.isFinite(expiry) || expiry <= Date.now() || expiry > Date.now() + 61 * 60_000)
        throw new Error('Unexpected GitHub installation token expiry');
      const { repositories } = await (await check(await rest('/installation/repositories', token))).json();
      if (repositories?.length !== 1 || repositories[0].id !== repo.id) throw new GitHubAccessLost();
      return await operation(repository(repositories[0], repo.installationId), token);
    } finally {
      await rest('/installation/token', token, { method: 'DELETE' }).catch(() => {});
    }
  }
  return {
    async discover(code, verifier, installationId) {
      const response = await http('https://github.com/login/oauth/access_token', {
        method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: config.clientId, client_secret: config.clientSecret, code,
          code_verifier: verifier, redirect_uri: config.origin + '/github/callback',
        }),
      });
      if (!response.ok) throw new Error('GitHub authorization unavailable');
      const { access_token: token, expires_in: expires } = await response.json();
      if (typeof token !== 'string' || !token) throw new GitHubAccessLost();
      try {
        if (!Number.isInteger(expires) || expires <= 0 || expires > 28_800)
          throw new Error('Configure expiring GitHub App user tokens');
        const installations = installationId ? [{ id: installationId }]
          : await paginated('/user/installations', token, 'installations');
        const found = [];
        for (const installation of installations) {
          if (!Number.isSafeInteger(installation.id) || installation.id <= 0 || installation.suspended_at) continue;
          try {
            // This endpoint returns the intersection of the installation and the authorizing user's access.
            const repos = await paginated(`/user/installations/${installation.id}/repositories`, token, 'repositories');
            found.push(...repos.map(data => repository(data, installation.id)));
          } catch (error) {
            if (!(error instanceof GitHubAccessLost)) throw error;
          }
        }
        return found.sort((a, b) => a.fullName.localeCompare(b.fullName));
      } finally {
        const basic = btoa(config.clientId + ':' + config.clientSecret);
        await rest(`/applications/${encodeURIComponent(config.clientId)}/token`, basic, {
          method: 'DELETE', body: { access_token: token }, basic: true,
        }).catch(() => {});
      }
    },
    async branches(repo) {
      return await scoped(repo, async (current, token) => {
        const branches = await paginated(`/repos/${current.fullName}/branches`, token);
        return branches.map(branch => branch.name);
      });
    },
    async verify(repo, branch) {
      return await scoped(repo, async (current, token) => {
        const path = `/repos/${current.fullName}/branches/${encodeURIComponent(branch)}`;
        const response = await rest(path, token);
        // A renamed branch is no longer an exact match for the saved base branch.
        if (response.status === 301) throw new GitHubAccessLost();
        const found = await (await check(response)).json();
        if (found.name !== branch) throw new GitHubAccessLost();
        return current;
      });
    },
  };
}
