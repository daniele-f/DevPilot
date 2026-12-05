/// <reference lib="deno.ns" />
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { gitHubApi } from './github.mjs';
import { projectGitHubHandler } from './handler.mjs';

const env = (name: string) => Deno.env.get(name) ?? '';
const config = {
  origin: env('DEVPILOT_HOSTED_ORIGIN'),
  slug: env('GITHUB_APP_SLUG'),
  appId: env('GITHUB_APP_ID'),
  clientId: env('GITHUB_APP_CLIENT_ID'),
  clientSecret: env('GITHUB_APP_CLIENT_SECRET'),
  privateKey: env('GITHUB_APP_PRIVATE_KEY').replace(/\\n/g, '\n'),
};
const configured = /^https:\/\/[^/]+$/.test(config.origin) && /^[a-z0-9-]+$/.test(config.slug)
  && /^\d+$/.test(config.appId) && Boolean(config.clientId && config.clientSecret && config.privateKey);
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { autoRefreshToken: false, persistSession: false },
});
const table = () => admin.from('project_github');

Deno.serve(projectGitHubHandler({
  config,
  github: configured ? gitHubApi(config) : null,
  now: Date.now,
  async identify(token: string) {
    // getUser verifies the very JWT from which we read the stable Supabase session claim.
    const { data: { user }, error } = await admin.auth.getUser(token);
    if (error || !user) return null;
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const session = payload.session_id;
    return payload.sub === user.id && payload.role === 'authenticated'
      && typeof session === 'string' && session ? { user: user.id, session } : null;
  },
  db: {
    async owns(projectId: string, user: string) {
      const { data, error } = await admin.from('projects').select('id')
        .eq('id', projectId).eq('owner_id', user).maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },
    async read(projectId: string) {
      const { data, error } = await table().select('*').eq('project_id', projectId).maybeSingle();
      if (error) throw error;
      return data;
    },
    async start(projectId: string, flow: object) {
      const { error } = await table().upsert({ project_id: projectId, flow }, { onConflict: 'project_id', defaultToNull: false });
      if (error) throw error;
    },
    async replace(projectId: string, key: string, patch: object) {
      const { data, error } = await table().update(patch).eq('project_id', projectId)
        .eq('flow->>key', key).select('project_id').maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },
    async disconnect(projectId: string) {
      const { error } = await table().delete().eq('project_id', projectId);
      if (error) throw error;
    },
  },
}));
