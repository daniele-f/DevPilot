-- No client grants or policies. The Edge Function checks ownership before using this table.
create table public.project_github (
  project_id uuid primary key references public.projects(id) on delete cascade,
  installation_id bigint,
  repository_id bigint,
  repository_name text,
  base_branch text,
  flow jsonb,
  constraint project_github_complete_connection check (
    (installation_id is null and repository_id is null and repository_name is null and base_branch is null)
    or (installation_id is not null and installation_id > 0 and repository_id is not null and repository_id > 0
      and repository_name is not null and btrim(repository_name) <> '' and base_branch is not null and btrim(base_branch) <> '')
  )
);
alter table public.project_github enable row level security;
revoke all on public.project_github from public, anon, authenticated;
grant select, insert, update, delete on public.project_github to service_role;
