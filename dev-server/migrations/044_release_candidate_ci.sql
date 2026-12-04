create table release_candidate_ci (
  project_id text primary key references release_drafts(project_id) on delete cascade,
  token text not null,
  commit_hash text not null,
  repository text not null,
  branch text not null unique,
  status text not null default 'waiting',
  started_at integer not null,
  result text not null default '{}'
);

create trigger release_candidate_ci_live_update after update of status,result on release_candidate_ci
when old.status is not new.status or old.result is not new.result
begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=new.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
