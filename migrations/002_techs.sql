create table if not exists techs (
  id text primary key,
  slug text unique not null,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table event_types add column if not exists tech_id text;
alter table event_types add column if not exists location_note text not null default '';
alter table event_types add column if not exists hours_json text not null default '';

create table if not exists event_hours (
  event_type_id text not null,
  weekday integer not null,
  enabled boolean not null,
  start_hm text not null,
  end_hm text not null,
  primary key (event_type_id, weekday)
);

insert into techs (id, slug, name)
values ('tech_standard', 'standard', 'Standard Computer')
on conflict (id) do nothing;

update event_types
set tech_id = 'tech_standard'
where tech_id is null or tech_id = '';

update event_types
set location_note = case location_type
  when 'phone' then 'Phone call details provided upon confirmation.'
  when 'teams' then 'Web conferencing details provided upon confirmation.'
  when 'on-site' then 'On-site visit at the dental office.'
  else 'Remote session details provided upon confirmation.'
end
where location_note = '';

insert into event_types (id, slug, name, duration_minutes, buffer_minutes, location_type, description, tech_id, location_note)
values (
  'evt_install',
  'computer-installation',
  'Computer Installation',
  90,
  15,
  'remote',
  'Install or replace a workstation at the practice.',
  'tech_standard',
  'Web conferencing details provided upon confirmation.'
)
on conflict (id) do nothing;
