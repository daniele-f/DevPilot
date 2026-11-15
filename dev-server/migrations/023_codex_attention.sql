-- Keep old run summaries usable without guessing whether they request approval.
alter table codex_runs add column attention text not null default 'null';
