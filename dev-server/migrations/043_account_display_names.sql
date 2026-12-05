create table account_display_names (
  user_id text primary key references users(id) on delete cascade,
  display_name text not null check(length(display_name) between 1 and 80)
) strict;
