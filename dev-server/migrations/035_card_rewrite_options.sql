alter table codex_text_settings add column description_additions_only integer not null default 0 check(description_additions_only in (0,1));
alter table codex_text_settings add column require_approval integer not null default 0 check(require_approval in (0,1));
create table codex_card_rewrites (
  item_id text primary key references items(id) on delete cascade,
  id text not null,
  before_text text not null,
  after_text text not null,
  text_version integer not null
);
