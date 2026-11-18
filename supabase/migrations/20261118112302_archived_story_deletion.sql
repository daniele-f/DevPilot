-- Keep the existing ownership policy for all operations; additionally constrain
-- direct story deletion to archived rows. Project deletion still cascades.
create policy items_delete_archived on public.items
  as restrictive for delete to authenticated
  using (archived_at is not null);
