create table public.story_views (
  sequence bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  item_id uuid not null,
  opened_at timestamptz not null default clock_timestamp()
);
create index story_views_recent on public.story_views(user_id,project_id,sequence desc);
alter table public.story_views enable row level security;
grant select on public.story_views to authenticated;
create policy story_views_read on public.story_views for select to authenticated using (
  user_id=(select auth.uid()) and exists (
    select 1 from public.projects p where p.id=project_id and p.owner_id=(select auth.uid())
  )
);

-- Serialize append and trim so simultaneous devices retain exactly ten visits.
create function public.record_story_view(target_project uuid, target_item uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid();
begin
  perform 1 from public.projects where id=target_project and owner_id=viewer for update;
  if not found then raise exception 'Project not found'; end if;
  perform 1 from public.items where id=target_item and project_id=target_project;
  if not found then raise exception 'Story not found'; end if;
  insert into public.story_views(user_id,project_id,item_id) values(viewer,target_project,target_item);
  delete from public.story_views where user_id=viewer and project_id=target_project and sequence not in (
    select sequence from public.story_views where user_id=viewer and project_id=target_project order by sequence desc limit 10
  );
end;
$$;
revoke all on function public.record_story_view(uuid,uuid) from public;
grant execute on function public.record_story_view(uuid,uuid) to authenticated;
