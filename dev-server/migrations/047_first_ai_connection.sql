-- A grant can be deleted. Keep first-use evidence independently of credentials.
create table project_ai_success (
  project_id text primary key references projects(id) on delete cascade,
  evidence text not null,
  recorded_at text not null default current_timestamp
);
alter table project_onboarding add column legacy integer not null default 0;

-- Only classify projects predating the wizard. Pending wizard rows still need
-- an authenticated initialization, even if a failed attempt touched a token.
insert into project_ai_success(project_id, evidence)
select id, evidence from (
  select p.id, case
    when exists(select 1 from ai_connections c where c.project_id=p.id and c.last_used_at is not null) then 'authenticated request'
    when exists(select 1 from codex_runs r where r.project_id=p.id and r.turn_id is not null and r.turn_id<>'') then 'Codex turn'
    when exists(select 1 from items i join item_activity a on a.item_id=i.id where i.project_id=p.id and a.actor='codex') then 'Codex activity'
    when exists(select 1 from items i join notes n on n.item_id=i.id where i.project_id=p.id and n.author='codex') then 'Codex note'
  end evidence from projects p where not exists(select 1 from project_onboarding where project_id=p.id)
) where evidence is not null;

insert into project_onboarding(project_id,step,legacy)
select id,'connect',1 from projects p
where not exists(select 1 from project_ai_success where project_id=p.id)
  and not exists(select 1 from project_onboarding where project_id=p.id);

create trigger project_ai_initialized after insert on project_ai_success
begin
  delete from project_onboarding where project_id=new.project_id;
  update card_revisions set revision=revision+1 where project_id=new.project_id;
end;
