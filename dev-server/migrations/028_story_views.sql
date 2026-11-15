create table story_views (
  sequence integer primary key autoincrement,
  user_id text not null references users(id) on delete cascade,
  project_id text not null references projects(id) on delete cascade,
  item_id text not null,
  opened_at text not null
);
create index story_views_recent on story_views(user_id,project_id,sequence desc);
