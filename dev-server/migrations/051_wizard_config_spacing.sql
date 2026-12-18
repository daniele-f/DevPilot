-- Only recognize installer-added separators when the preceding text still matches.
alter table wizard_connection_keys add column original_config_hash text;
