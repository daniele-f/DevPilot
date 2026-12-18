alter table project_onboarding add column editing_details integer not null default 0
  check (editing_details = 0 or (editing_details = 1 and step = 'codex' and legacy = 0));

create trigger onboarding_step_changed after update of step,editing_details on project_onboarding
begin
  update card_revisions set revision=revision+1 where project_id=new.project_id;
end;
