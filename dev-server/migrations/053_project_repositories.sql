-- Choices belong to the configured directory. Existing projects keep automatic detection.
create table project_repositories (
  project_id text primary key references codex_projects(project_id) on delete cascade,
  mode text check(mode in ('git','direct')),
  choosing integer not null default 0
);
create trigger reset_repository_folder after update of cwd on codex_projects
when new.cwd <> old.cwd begin
  delete from project_repositories where project_id=new.project_id;
end;
