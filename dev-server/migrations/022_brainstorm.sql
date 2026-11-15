-- Rebuild with foreign keys disabled by the migration runner, inside its transaction.
pragma foreign_keys=off;
pragma legacy_alter_table=on;
CREATE TABLE items_brainstorm (
  id text primary key,
  project_id text not null references projects(id) on delete cascade,
  title text not null check(length(trim(title)) between 1 and 200),
  description text not null default '' check(length(description)<=20000),
  type text not null check(type in ('idea','feature','bug','task')),
  priority text not null check(priority in ('low','medium','high','urgent')),
  status text not null check(status in ('ideas','brainstorm','todo','in_progress','testing','done')),
  archived_at text,
  created_at text not null,
  updated_at text not null
, next_actor TEXT CHECK(next_actor IN ('user','codex')), next_action TEXT NOT NULL DEFAULT '' CHECK(length(next_action)<=2000), acceptance_criteria TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(acceptance_criteria) AND json_type(acceptance_criteria)='array' AND json_array_length(acceptance_criteria)<=50), card_number integer
  check(card_number is null or card_number between 10000000 and 99999999), lane_position integer not null default 0);
insert into items_brainstorm (id,project_id,title,description,type,priority,status,archived_at,created_at,updated_at,next_actor,next_action,acceptance_criteria,card_number,lane_position) select id,project_id,title,description,type,priority,status,archived_at,created_at,updated_at,next_actor,next_action,acceptance_criteria,card_number,lane_position from items;
drop table items;
alter table items_brainstorm rename to items;
CREATE UNIQUE INDEX items_card_number on items(card_number);
CREATE INDEX items_project on items(project_id);
CREATE TRIGGER activity_acceptance_criteria after update of acceptance_criteria on items when old.acceptance_criteria is not new.acceptance_criteria begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','acceptance_criteria',old.acceptance_criteria,new.acceptance_criteria);
end;
CREATE TRIGGER activity_archived_at after update of archived_at on items when old.archived_at is not new.archived_at begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','archived_at',json_quote(old.archived_at),json_quote(new.archived_at));
end;
CREATE TRIGGER activity_created after insert on items begin
  insert into item_activity(item_id,actor,kind) values(new.id,(select actor from activity_context where id=1),'created');
end;
CREATE TRIGGER activity_description after update of description on items when old.description is not new.description begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','description',json_quote(old.description),json_quote(new.description));
end;
CREATE TRIGGER activity_next_actor after update of next_actor on items when old.next_actor is not new.next_actor begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','next_actor',json_quote(old.next_actor),json_quote(new.next_actor));
end;
CREATE TRIGGER activity_priority after update of priority on items when old.priority is not new.priority begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','priority',json_quote(old.priority),json_quote(new.priority));
end;
CREATE TRIGGER activity_status after update of status on items when old.status is not new.status begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','status',json_quote(old.status),json_quote(new.status));
end;
CREATE TRIGGER activity_title after update of title on items when old.title is not new.title begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','title',json_quote(old.title),json_quote(new.title));
end;
CREATE TRIGGER activity_type after update of type on items when old.type is not new.type begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','type',json_quote(old.type),json_quote(new.type));
end;
CREATE TRIGGER items_assign_card_number after insert on items
when new.card_number is null
begin
  update card_number_counter set value=value+1 where singleton=1;
  update items set card_number=(select value from card_number_counter where singleton=1) where id=new.id;
end;
CREATE TRIGGER items_card_number_generated before insert on items
when new.card_number is not null
begin
  select raise(abort,'Card numbers are assigned automatically.');
end;
CREATE TRIGGER items_card_number_immutable before update of card_number on items
when old.card_number is not null and new.card_number is not old.card_number
begin
  select raise(abort,'Card numbers cannot be changed.');
end;
CREATE TRIGGER items_lane_insert after insert on items
begin
  update items set lane_position=(select coalesce(max(lane_position),0)+1 from items) where id=new.id;
end;
CREATE TRIGGER items_lane_move after update of status on items
when new.status is not old.status
begin
  update items set lane_position=(select coalesce(max(lane_position),0)+1 from items) where id=new.id;
end;
CREATE TRIGGER items_live_delete after delete on items
begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=old.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
CREATE TRIGGER items_live_insert after insert on items
begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=new.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
CREATE TRIGGER items_live_update after update on items
begin
  insert into card_revisions(project_id,user_id,revision)
    select id,owner_id,1 from projects where id=new.project_id
    on conflict(project_id) do update set revision=revision+1;
end;
pragma legacy_alter_table=off;
pragma foreign_keys=on;
alter table codex_runs add column mode text not null default 'implementation' check(mode in ('implementation','brainstorm'));
