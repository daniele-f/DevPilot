-- Carry forward title protection from projects that enabled append-only rewrites.
alter table codex_text_settings rename column description_additions_only to restrict_title_rewrites;
