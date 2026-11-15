create or replace function private.record_story_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  story_id uuid;
  owner uuid;
  writer uuid := auth.uid();
  writer_label text;
  previous jsonb;
  current_value jsonb;
  field_name text;
begin
  if tg_table_name = 'items' then
    story_id := new.id;
  elsif tg_op = 'DELETE' then
    story_id := old.item_id;
  else
    story_id := new.item_id;
  end if;
  select p.owner_id into owner from public.items i join public.projects p on p.id=i.project_id where i.id=story_id;
  -- Cascade deletion removes the story and its history as a unit.
  if owner is null then return null; end if;
  if writer is not null and writer <> owner then
    raise exception 'Story activity requires project ownership';
  end if;
  writer_label := case when writer is not null then 'user' else 'system' end;
  if tg_table_name = 'items' then
    if tg_op = 'INSERT' then
      insert into public.item_activity(item_id,actor,actor_id,kind) values(story_id,writer_label,writer,'created');
    else
      previous := to_jsonb(old);
      current_value := to_jsonb(new);
      foreach field_name in array array['title','description','type','priority','status','next_actor','next_action','acceptance_criteria','archived_at'] loop
        if field_name = 'next_actor' and old.status = 'brainstorm' and new.status = 'brainstorm' then
          continue;
        end if;
        if previous->field_name is distinct from current_value->field_name then
          insert into public.item_activity(item_id,actor,actor_id,kind,field,old_value,new_value)
          values(story_id,writer_label,writer,'changed',field_name,previous->field_name,current_value->field_name);
        end if;
      end loop;
    end if;
  elsif tg_op = 'DELETE' then
    insert into public.item_activity(item_id,actor,actor_id,kind,field,old_value)
    values(story_id,writer_label,writer,'note_deleted','note',to_jsonb(old.body));
  elsif old.body is distinct from new.body then
    insert into public.item_activity(item_id,actor,actor_id,kind,field,old_value,new_value)
    values(story_id,writer_label,writer,'note_edited','note',to_jsonb(old.body),to_jsonb(new.body));
  end if;
  return null;
end;
$$;
revoke all on function private.record_story_activity() from public, anon, authenticated;

