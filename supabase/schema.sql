create table if not exists public.driver_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  start_latitude double precision not null
    check (start_latitude between -90 and 90),
  start_longitude double precision not null
    check (start_longitude between -180 and 180),
  stopped_at timestamptz,
  stop_latitude double precision
    check (stop_latitude between -90 and 90),
  stop_longitude double precision
    check (stop_longitude between -180 and 180),
  constraint driver_sessions_stop_fields_consistent check (
    (stopped_at is null and stop_latitude is null and stop_longitude is null)
    or
    (stopped_at is not null and stop_latitude is not null and stop_longitude is not null)
  ),
  constraint driver_sessions_stop_after_start check (
    stopped_at is null or stopped_at >= started_at
  )
);

create index if not exists driver_sessions_user_started_at_idx
  on public.driver_sessions (user_id, started_at desc);

alter table public.driver_sessions
  add column if not exists start_utc_offset_minutes smallint
    check (start_utc_offset_minutes between -840 and 840),
  add column if not exists stop_utc_offset_minutes smallint
    check (stop_utc_offset_minutes between -840 and 840);

alter table public.driver_sessions enable row level security;

revoke all on table public.driver_sessions from anon, authenticated;
grant select, insert, update on table public.driver_sessions to authenticated;

drop policy if exists driver_sessions_select_own on public.driver_sessions;
create policy driver_sessions_select_own
  on public.driver_sessions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists driver_sessions_insert_own on public.driver_sessions;
create policy driver_sessions_insert_own
  on public.driver_sessions
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists driver_sessions_update_own on public.driver_sessions;
create policy driver_sessions_update_own
  on public.driver_sessions
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace view public.driver_sessions_readable
  with (security_invoker = true)
as
select
  id,
  user_id,
  to_char(
    (started_at at time zone 'UTC')
      + make_interval(mins => coalesce(start_utc_offset_minutes, 0)),
    'Mon FMDD, YYYY "at" FMHH12:MI AM'
  ) as start_time,
  started_at,
  start_latitude,
  start_longitude,
  case
    when stopped_at is null then null
    else to_char(
      (stopped_at at time zone 'UTC')
        + make_interval(mins => coalesce(stop_utc_offset_minutes, 0)),
      'Mon FMDD, YYYY "at" FMHH12:MI AM'
    )
  end as end_time,
  stopped_at,
  stop_latitude,
  stop_longitude
from public.driver_sessions;

revoke all on public.driver_sessions_readable from anon, authenticated;
grant select on public.driver_sessions_readable to authenticated;

create table if not exists public.user_vehicles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  year smallint check (year between 1886 and 2200),
  make text not null check (length(btrim(make)) between 1 and 80),
  model text not null check (length(btrim(model)) between 1 and 80),
  trim text check (trim is null or length(trim) <= 80),
  color text check (color is null or length(color) <= 50),
  license_plate text check (license_plate is null or length(license_plate) <= 32),
  vin text check (vin is null or length(vin) <= 32),
  odometer_km integer check (odometer_km is null or odometer_km >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_vehicles
  drop constraint if exists user_vehicles_user_id_key;

create index if not exists user_vehicles_user_created_at_idx
  on public.user_vehicles (user_id, created_at);

alter table public.user_vehicles enable row level security;

revoke all on table public.user_vehicles from anon, authenticated;
grant select, insert, update, delete on table public.user_vehicles to authenticated;

drop policy if exists user_vehicles_select_own on public.user_vehicles;
create policy user_vehicles_select_own
  on public.user_vehicles
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists user_vehicles_insert_own on public.user_vehicles;
create policy user_vehicles_insert_own
  on public.user_vehicles
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists user_vehicles_update_own on public.user_vehicles;
create policy user_vehicles_update_own
  on public.user_vehicles
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists user_vehicles_delete_own on public.user_vehicles;
create policy user_vehicles_delete_own
  on public.user_vehicles
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.driving_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null
    references public.driver_sessions (id) on delete cascade,
  event_type text not null
    check (event_type in ('harsh_braking', 'rapid_acceleration', 'speeding')),
  occurred_at timestamptz not null default now(),
  latitude double precision not null
    check (latitude between -90 and 90),
  longitude double precision not null
    check (longitude between -180 and 180),
  speed_kmh double precision
    check (speed_kmh >= 0),
  speed_change_kmh double precision,
  speed_limit_kmh double precision
    check (speed_limit_kmh > 0),
  duration_seconds integer
    check (duration_seconds >= 0)
);

create index if not exists driving_events_session_occurred_at_idx
  on public.driving_events (session_id, occurred_at);

alter table public.driving_events enable row level security;

revoke all on table public.driving_events from anon, authenticated;
grant select, insert on table public.driving_events to authenticated;

drop policy if exists driving_events_select_own on public.driving_events;
create policy driving_events_select_own
  on public.driving_events
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists driving_events_insert_own on public.driving_events;
create policy driving_events_insert_own
  on public.driving_events
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.driver_sessions s
      where s.id = session_id
        and s.user_id = (select auth.uid())
    )
  );