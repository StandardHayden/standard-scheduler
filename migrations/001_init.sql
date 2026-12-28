create table if not exists event_types (
  id text primary key,
  slug text unique not null,
  name text not null,
  duration_minutes integer not null,
  buffer_minutes integer not null default 0,
  location_type text not null,
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists availability (
  weekday integer primary key,
  enabled boolean not null,
  start_hm text not null,
  end_hm text not null
);

create table if not exists bookings (
  id text primary key,
  event_type_id text not null,
  event_type_slug text not null,
  event_type_name text not null,
  location_type text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  name text not null,
  email text not null,
  phone text not null,
  dental_office_name text not null,
  notes text not null default '',
  status text not null,
  timezone text not null,
  created_at timestamptz not null default now(),
  canceled_at timestamptz
);

insert into event_types (id, slug, name, duration_minutes, buffer_minutes, location_type, description)
values
  ('evt_intro', 'intro-call', 'Intro call', 30, 10, 'phone', 'A short call to learn about the office and current IT pain points.'),
  ('evt_teams', 'teams-review', 'Microsoft Teams review', 45, 15, 'teams', 'Walk through Teams, email, and file sharing for the practice.'),
  ('evt_onsite', 'on-site-visit', 'On-site visit', 60, 30, 'on-site', 'A technician visits the dental office for hands-on support.'),
  ('evt_remote', 'remote-support', 'Remote support session', 30, 0, 'remote', 'Remote session for workstations, imaging PCs, or practice software.')
on conflict (id) do nothing;

insert into availability (weekday, enabled, start_hm, end_hm)
values
  (0, false, '09:00', '17:00'),
  (1, true, '09:00', '17:00'),
  (2, true, '09:00', '17:00'),
  (3, true, '09:00', '17:00'),
  (4, true, '09:00', '17:00'),
  (5, true, '09:00', '17:00'),
  (6, false, '09:00', '13:00')
on conflict (weekday) do nothing;
