-- Preserve explicit choices while changing the default for new settings rows.
alter table codex_text_settings rename to codex_text_settings_previous;
create table codex_text_settings (
  project_id text primary key references projects(id) on delete cascade,
  automatic_rewriting integer not null default 0 check(automatic_rewriting in (0,1))
);
insert into codex_text_settings select * from codex_text_settings_previous;
drop table codex_text_settings_previous;
