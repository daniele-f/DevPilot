create table codex_command_approvals (
  user_id text not null references users(id) on delete cascade,
  project_id text not null references projects(id) on delete cascade,
  cwd text not null,
  command text not null,
  created_at text not null,
  primary key (user_id, project_id, cwd, command)
);
