-- Preserve the complete original message and its attribution/time.
insert into item_activity(item_id,actor,kind,field,new_value,created_at,note_id,note_created_at)
select item_id,author,'preview',
  case when body glob 'Starting a preview of *.' then 'starting'
    when body glob 'Card preview ready: *' then 'running'
    when body='Card preview stopped.' then 'stopped' else 'failed' end,
  json_quote(body),created_at,id,created_at
from notes
where author='codex' and (
  body glob 'Starting a preview of *.' or body glob 'Card preview ready: *'
  or body='Card preview stopped.' or body glob 'Card preview stopped: *'
  or body glob 'Card preview failed: *')
and not exists(select 1 from item_activity a where a.kind='preview' and a.note_id=notes.id);

-- Conversion is not a user removal. Keep the note-stream deletion events.
drop trigger activity_note_delete;
create trigger activity_note_delete after delete on notes
when exists(select 1 from items where id=old.item_id)
and not exists(select 1 from item_activity where kind='preview' and note_id=old.id)
begin
  insert into item_activity(item_id,actor,kind,field,old_value,note_id,note_created_at)
  values(old.item_id,(select actor from activity_context where id=1),'note_deleted','note',
    json_quote(old.body),old.id,old.created_at);
end;

delete from notes where id in (select note_id from item_activity where kind='preview');

create trigger if not exists preview_activity_live after insert on item_activity
when new.kind='preview'
begin
  insert into card_revisions(project_id,user_id,revision)
    select p.id,p.owner_id,1 from items i join projects p on p.id=i.project_id where i.id=new.item_id
    on conflict(project_id) do update set revision=revision+1;
end;
