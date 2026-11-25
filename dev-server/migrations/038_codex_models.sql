create table codex_project_models (
  project_id text primary key references projects(id) on delete cascade,
  model text not null
);

create table codex_story_models (
  item_id text primary key references items(id) on delete cascade,
  model text not null
);
