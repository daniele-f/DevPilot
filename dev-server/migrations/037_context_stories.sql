create unique index items_project_id_id on items(project_id, id);

create table context_stories (
  project_id text not null,
  item_id text not null,
  context_item_id text not null,
  primary key (item_id, context_item_id),
  check (item_id <> context_item_id),
  foreign key (project_id, item_id) references items(project_id, id) on delete cascade,
  foreign key (project_id, context_item_id) references items(project_id, id) on delete cascade
);
create index context_stories_target on context_stories(context_item_id);

create trigger context_stories_live_insert after insert on context_stories
begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=new.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
create trigger context_stories_live_delete after delete on context_stories
begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=old.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
