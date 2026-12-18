-- Only the generating wizard gets the random discard key. Store its hash only.
create table wizard_connection_keys (
  connection_id text primary key references ai_connections(id) on delete cascade,
  key_hash text not null
);
