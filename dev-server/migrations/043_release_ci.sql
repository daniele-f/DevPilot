create table release_ci (
  release_id text primary key references project_releases(id) on delete cascade,
  repository text not null,
  status text not null default 'waiting',
  started_at integer not null,
  result text not null default '{}',
  repair_item_id text references items(id) on delete set null
);

create trigger release_ci_live_update after update of status,result,repair_item_id on release_ci
when old.status is not new.status or old.result is not new.result or old.repair_item_id is not new.repair_item_id
begin
  insert into card_revisions(project_id,user_id,revision)
    select p.id,p.owner_id,1 from projects p join project_releases r on r.project_id=p.id
    where r.id=new.release_id
    on conflict(project_id) do update set revision=revision+1;
end;
