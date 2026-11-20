create table card_images (
  id text primary key,
  project_id text not null references projects(id) on delete cascade,
  item_id text references items(id) on delete cascade,
  name text not null,
  mime_type text not null,
  data blob not null
);
create index card_images_project on card_images(project_id);
create index card_images_item on card_images(item_id);
