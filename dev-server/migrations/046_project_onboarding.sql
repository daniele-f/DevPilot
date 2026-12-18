-- Only projects created with the new folder setup receive a pending row.
create table project_onboarding (
  project_id text primary key references projects(id) on delete cascade,
  step text not null check (step in ('codex','connect'))
);
create trigger block_unconnected_story before insert on items
when exists(select 1 from project_onboarding where project_id=new.project_id)
begin
  select raise(abort, 'Finish Connect AI before adding stories.');
end;
