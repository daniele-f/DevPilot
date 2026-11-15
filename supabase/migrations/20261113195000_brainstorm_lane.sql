alter table public.items drop constraint items_status_check;
alter table public.items add constraint items_status_check
  check (status in ('ideas','brainstorm','todo','in_progress','testing','done'));
comment on column public.items.status is 'ideas, brainstorm (requirements discussion), todo, in_progress, testing (Ready for Review), done. Done requires user testing and explicit approval.';
