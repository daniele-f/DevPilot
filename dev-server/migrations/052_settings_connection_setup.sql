alter table wizard_connection_keys add column settings_setup integer not null default 0 check(settings_setup in (0,1));
