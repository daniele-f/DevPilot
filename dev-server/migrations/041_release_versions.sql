alter table project_releases add column version text;
create unique index project_releases_version on project_releases(project_id, version);
