alter table event_types drop constraint if exists event_types_slug_key;
create unique index if not exists event_types_tech_slug_idx on event_types (tech_id, slug);
