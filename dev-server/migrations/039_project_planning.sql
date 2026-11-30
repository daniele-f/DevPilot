create table milestones (
  id text primary key,
  project_id text not null references projects(id) on delete cascade,
  name text not null,
  goal text not null,
  created_at text not null,
  completed_at text,
  unique(project_id, id)
);

alter table items add column milestone_id text references milestones(id) on delete set null;
alter table items add column acceptance_id text;
alter table items add column accepted_at text;
alter table items add column accepted_head text;
alter table items add column accepted_base text;
alter table items add column accepted_review_base text;
alter table items add column accepted_root text;
create index items_milestone on items(milestone_id);

update items set acceptance_id=lower(hex(randomblob(16))),
  accepted_at=coalesce((select created_at from item_activity where item_id=items.id and field='status'
    and new_value='"done"' order by sequence desc limit 1), updated_at),
  accepted_head=(select review_head from codex_worktrees where item_id=items.id and status='merged'),
  accepted_base=(select coalesce(creation_head,review_base) from codex_worktrees where item_id=items.id and status='merged'),
  accepted_review_base=(select review_base from codex_worktrees where item_id=items.id and status='merged'),
  accepted_root=(select root from codex_worktrees where item_id=items.id and status='merged')
where status='done';

create trigger planning_initial_acceptance after insert on items when new.status='done' begin
  update items set acceptance_id=lower(hex(randomblob(16))), accepted_at=new.updated_at where id=new.id;
end;
create trigger planning_acceptance after update of status on items
when old.status<>new.status and (old.status='done' or new.status='done') begin
  update items set acceptance_id=case when new.status='done' then lower(hex(randomblob(16))) end,
    accepted_at=case when new.status='done' then new.updated_at end,
    accepted_head=null, accepted_base=null, accepted_review_base=null, accepted_root=null where id=new.id;
end;

create table project_releases (
  id text primary key,
  project_id text not null references projects(id) on delete cascade,
  number integer not null,
  branch text not null,
  commit_hash text not null,
  root text not null,
  notes text not null,
  published_at text not null,
  unique(project_id, number)
);

-- Historical snapshots survive edits, reopening and deletion of a story.
create table release_stories (
  release_id text not null references project_releases(id) on delete cascade,
  position integer not null,
  acceptance_id text not null unique,
  snapshot text not null,
  primary key(release_id, position)
);

create table release_drafts (
  project_id text primary key references projects(id) on delete cascade,
  token text not null unique,
  root text,
  base text,
  head text,
  snapshot text not null,
  confirmed_notes text,
  confirmed_at text
);

create trigger milestones_live_insert after insert on milestones begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=new.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
create trigger milestones_live_update after update on milestones begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=new.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
create trigger project_releases_live_insert after insert on project_releases begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=new.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
