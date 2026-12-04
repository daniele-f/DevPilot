drop trigger planning_acceptance;

-- A lane change is not a Git review. Only refresh acceptance for cards
-- without a reviewed commit; the merge workflow records new code approvals.
create trigger planning_acceptance after update of status on items
when old.status<>new.status and (old.status='done' or new.status='done')
  and old.accepted_head is null
  and (new.status='done' or not exists(select 1 from release_stories where acceptance_id=old.acceptance_id))
begin
  update items set acceptance_id=case when new.status='done' then lower(hex(randomblob(16))) end,
    accepted_at=case when new.status='done' then new.updated_at end
  where id=new.id;
end;
