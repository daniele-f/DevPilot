-- Token rotation and pruning must not erase the scope approved at consent.
create table oauth_project_consent (
  connection_id text primary key references ai_connections(id) on delete cascade,
  permission text not null check(permission in ('read','edit'))
);
insert into oauth_project_consent
select id,permission from ai_connections c
where exists(select 1 from oauth_tokens t where t.connection_id=c.id)
   or exists(select 1 from oauth_consumed_refresh t where t.connection_id=c.id);
