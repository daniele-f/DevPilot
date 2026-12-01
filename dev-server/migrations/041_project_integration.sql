-- Keep the integrated acceptance even when a story is reopened or archived.
create table integrated_stories (
  item_id text primary key references items(id) on delete cascade,
  acceptance_id text not null,
  root text not null,
  head text not null
);

create table integration_acceptances (
  repository text primary key,
  item_id text not null unique references items(id) on delete restrict,
  operation text not null
);

alter table codex_worktrees add column fork_snapshot_tree text;
alter table codex_worktrees add column fork_snapshot_unknown integer not null default 0;
update codex_worktrees set fork_snapshot_unknown=1 where exists(
  select 1 from items where id=codex_worktrees.item_id and forked_from_number is not null);
alter table codex_worktrees add column migration_review text;
alter table release_drafts add column repository text;
alter table items add column accepted_target_item_id text;
update items set accepted_target_item_id=(select coalesce(target_item_id, '') from codex_worktrees
  where item_id=items.id and target_path is not null) where accepted_head is not null;

drop trigger planning_acceptance;
create trigger planning_acceptance after update of status on items
when old.status<>new.status and (old.status='done' or new.status='done')
  and (new.status='done' or not exists(select 1 from release_stories where acceptance_id=old.acceptance_id))
begin
  update items set acceptance_id=case when new.status='done' then lower(hex(randomblob(16))) end,
    accepted_at=case when new.status='done' then new.updated_at end,
    accepted_head=null, accepted_base=null, accepted_review_base=null, accepted_root=null, accepted_target_item_id=null where id=new.id;
end;
