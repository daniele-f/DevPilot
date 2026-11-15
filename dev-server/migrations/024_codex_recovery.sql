alter table codex_runs add column recovery_status text
  check(recovery_status is null or recovery_status in ('starting','recovered','failed'));
