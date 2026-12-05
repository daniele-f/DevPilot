-- New threads use the activity timeline. Keep older note-backed links intact.
create trigger brainstorm_start_activity after insert on brainstorm_threads
when new.note_id is null
begin
  insert into item_activity(item_id,actor,kind,new_value,created_at)
    values(new.item_id,'codex','brainstorm_started',json_quote(new.id),new.created_at);
  insert into card_revisions(project_id,user_id,revision)
    select p.id,p.owner_id,1 from items i join projects p on p.id=i.project_id where i.id=new.item_id
    on conflict(project_id) do update set revision=revision+1;
end;
