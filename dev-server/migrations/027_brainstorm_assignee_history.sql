-- Brainstorm handoffs change ownership without cluttering story history.
drop trigger activity_next_actor;
create trigger activity_next_actor after update of next_actor on items
when old.next_actor is not new.next_actor
  and not (old.status='brainstorm' and new.status='brainstorm')
begin
  insert into item_activity(item_id,actor,kind,field,old_value,new_value)
  values(new.id,(select actor from activity_context where id=1),'changed','next_actor',json_quote(old.next_actor),json_quote(new.next_actor));
end;
