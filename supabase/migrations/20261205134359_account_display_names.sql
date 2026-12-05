create table public.account_display_names (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  -- Match the client's whitespace trimming, including nonbreaking spaces.
  constraint account_display_name_valid check (
    char_length(display_name) between 1 and 80
    and display_name = btrim(display_name, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    and position(chr(10) in display_name) = 0
    and position(chr(13) in display_name) = 0
  )
);

alter table public.account_display_names enable row level security;
revoke all on public.account_display_names from public, anon, authenticated;
grant select, insert, update on public.account_display_names to authenticated;

create policy "Read own display name" on public.account_display_names
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own display name" on public.account_display_names
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own display name" on public.account_display_names
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
