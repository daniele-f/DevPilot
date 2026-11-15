create table brainstorm_threads (
  id text primary key,
  item_id text not null references items(id) on delete cascade,
  note_id text unique references notes(id) on delete set null,
  created_at text not null,
  closed_at text
);
create unique index brainstorm_one_open on brainstorm_threads(item_id) where closed_at is null;
create table brainstorm_messages (
  sequence integer primary key autoincrement,
  thread_id text not null references brainstorm_threads(id) on delete cascade,
  author text not null check(author in ('user','codex')),
  body text not null,
  created_at text not null
);
create index brainstorm_messages_thread on brainstorm_messages(thread_id,sequence);
alter table codex_runs add column brainstorm_thread_id text references brainstorm_threads(id) on delete set null;
alter table codex_runs add column brainstorm_finished integer not null default 0;
