-- Apply in the SQL Editor of the intended Raztro Supabase project.
begin;

create table if not exists public.raztro_schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);
alter table public.raztro_schema_migrations enable row level security;
revoke all on public.raztro_schema_migrations from public, anon, authenticated;

create table if not exists public.runs (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 180),
  client_run_id uuid not null,
  ended_at timestamptz not null,
  distance_m integer not null check (distance_m between 0 and 31000),
  duration_ms integer not null check (duration_ms between 0 and 14400000),
  result jsonb not null check (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 450000),
  zone jsonb check (zone is null or (jsonb_typeof(zone) = 'object' and pg_column_size(zone) <= 450000)),
  primary key (owner_id,id),
  constraint raztro_gps_run check (coalesce(result->>'mode','') = 'gps' and coalesce(result->>'id','') = id)
);
alter table public.runs add column if not exists client_run_id uuid;
update public.runs set client_run_id=gen_random_uuid() where client_run_id is null;
alter table public.runs alter column client_run_id set not null;
create unique index if not exists raztro_runs_client_id on public.runs (owner_id,client_run_id);
create index if not exists raztro_runs_history on public.runs (owner_id, ended_at desc, id);

create table if not exists public.raztro_settings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 180000),
  updated_at timestamptz not null
);

create table if not exists public.raztro_rankings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  alias text not null check (char_length(alias) between 2 and 24),
  total bigint not null check (total >= 0),
  zones bigint not null check (zones > 0),
  best bigint not null check (best >= 0)
);

-- Only explicitly published polygons are visible to the community; run routes stay private.
create table if not exists public.shared_zones (
  owner_id uuid not null references auth.users(id) on delete cascade,
  zone_id text not null check (char_length(zone_id) between 1 and 180),
  alias text not null check (char_length(alias) between 2 and 24),
  area bigint not null check (area between 0 and 80000000),
  new_area bigint not null check (new_area between 0 and 80000000),
  points jsonb not null check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) between 3 and 7000 and pg_column_size(points) <= 400000),
  south double precision not null,
  north double precision not null,
  west double precision not null,
  east double precision not null,
  visibility text not null default 'public' check (visibility in ('public','private')),
  schema_version integer not null default 1 check (schema_version >= 1),
  created_at timestamptz not null default now(),
  primary key (owner_id,zone_id)
);
alter table public.shared_zones add column if not exists south double precision;
alter table public.shared_zones add column if not exists north double precision;
alter table public.shared_zones add column if not exists west double precision;
alter table public.shared_zones add column if not exists east double precision;
alter table public.shared_zones add column if not exists visibility text not null default 'public';
alter table public.shared_zones add column if not exists schema_version integer not null default 1;
update public.shared_zones s set
  south=(select min((p.value->>'lat')::double precision) from jsonb_array_elements(s.points) p(value)),
  north=(select max((p.value->>'lat')::double precision) from jsonb_array_elements(s.points) p(value)),
  west=(select min((p.value->>'lon')::double precision) from jsonb_array_elements(s.points) p(value)),
  east=(select max((p.value->>'lon')::double precision) from jsonb_array_elements(s.points) p(value))
where s.south is null or s.north is null or s.west is null or s.east is null;
alter table public.shared_zones alter column south set not null;
alter table public.shared_zones alter column north set not null;
alter table public.shared_zones alter column west set not null;
alter table public.shared_zones alter column east set not null;
create index if not exists raztro_shared_zones_created on public.shared_zones (created_at desc);
create index if not exists raztro_shared_zones_viewport on public.shared_zones (south,north,west,east);
drop policy if exists raztro_read_shared_zones on public.shared_zones;
create policy raztro_read_shared_zones on public.shared_zones for select to anon, authenticated using (visibility='public');

alter table public.runs enable row level security;
alter table public.raztro_settings enable row level security;
alter table public.raztro_rankings enable row level security;
alter table public.shared_zones enable row level security;
revoke all on public.runs, public.raztro_settings, public.raztro_rankings, public.shared_zones from public, anon, authenticated;
grant select on public.shared_zones to anon, authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='shared_zones') then
    execute 'alter publication supabase_realtime add table public.shared_zones';
  end if;
end $$;
grant select, insert on public.runs to authenticated;
grant select on public.raztro_settings to authenticated;
grant select (owner_id,alias) on public.raztro_rankings to authenticated;

drop policy if exists raztro_read_runs on public.runs;
create policy raztro_read_runs on public.runs for select to authenticated
  using ((select auth.uid()) = owner_id);
drop policy if exists raztro_insert_runs on public.runs;
create policy raztro_insert_runs on public.runs for insert to authenticated
  with check ((select auth.uid()) = owner_id);
drop policy if exists raztro_read_settings on public.raztro_settings;
create policy raztro_read_settings on public.raztro_settings for select to authenticated
  using ((select auth.uid()) = owner_id);
drop policy if exists raztro_read_own_ranking on public.raztro_rankings;
create policy raztro_read_own_ranking on public.raztro_rankings for select to authenticated
  using ((select auth.uid()) = owner_id);

create or replace function public.raztro_save_settings(p_payload jsonb,p_updated timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_updated is null or p_updated > now() + interval '1 day' then
    raise exception 'Invalid update time' using errcode='22023';
  end if;
  insert into public.raztro_settings (owner_id,payload,updated_at)
  values (auth.uid(),p_payload,p_updated)
  on conflict (owner_id) do update set payload=excluded.payload,updated_at=excluded.updated_at
  where raztro_settings.updated_at < excluded.updated_at;
end
$$;

create or replace function public.raztro_publish(p_alias text,p_publish boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  mark_total bigint;
  mark_zones bigint;
  mark_best bigint;
begin
  if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_publish is false then
    delete from public.raztro_rankings where owner_id=actor;
    return true;
  end if;
  if p_publish is null or char_length(btrim(coalesce(p_alias,''))) not between 2 and 24 then
    raise exception 'Invalid alias' using errcode='22023';
  end if;
  -- These are beta claims from the browser. Only aggregate summaries are exposed.
  with claims as (
    select case when jsonb_typeof(zone->'newArea') = 'number' then (zone->>'newArea')::numeric end as gained,
           case when jsonb_typeof(zone->'area') = 'number' then (zone->>'area')::numeric end as area
    from public.runs where owner_id=actor and distance_m>=250 and zone is not null
  )
  select coalesce(sum(round(gained)),0), count(*), coalesce(max(round(area)),0)
  into mark_total,mark_zones,mark_best
  from claims where gained between 1000 and 80000000 and area between gained and 80000000;
  if mark_zones = 0 then return false; end if;
  insert into public.raztro_rankings (owner_id,alias,total,zones,best)
  values (actor,btrim(p_alias),mark_total,mark_zones,mark_best)
  on conflict (owner_id) do update set alias=excluded.alias,total=excluded.total,zones=excluded.zones,best=excluded.best;
  return true;
end
$$;

create or replace function public.raztro_publish_zone(p_zone_id text,p_publish boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid(); saved_zone jsonb; saved_alias text; saved_area numeric; gained numeric; polygon jsonb; saved_at timestamptz;
  south_value double precision; north_value double precision; west_value double precision; east_value double precision;
begin
  if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_zone_id is null or char_length(p_zone_id) not between 1 and 180 or p_publish is null then raise exception 'Invalid zone' using errcode='22023'; end if;
  if p_publish is false then delete from public.shared_zones where owner_id=actor and zone_id=p_zone_id; return true; end if;
  select r.zone,r.ended_at into saved_zone,saved_at from public.runs r where r.owner_id=actor and r.distance_m>=250 and r.zone->>'id'=p_zone_id order by r.ended_at desc limit 1;
  if saved_zone is null or jsonb_typeof(saved_zone->'points') <> 'array' or jsonb_array_length(saved_zone->'points') not between 3 and 7000 or pg_column_size(saved_zone->'points') > 400000 then raise exception 'Zone not found or invalid' using errcode='22023'; end if;
  if jsonb_typeof(saved_zone->'area') <> 'number' or jsonb_typeof(saved_zone->'newArea') <> 'number' then raise exception 'Invalid zone metrics' using errcode='22023'; end if;
  if exists (select 1 from jsonb_array_elements(saved_zone->'points') as p(value) where not coalesce(jsonb_typeof(value->'lat')='number',false) or not coalesce(jsonb_typeof(value->'lon')='number',false) or (value->>'lat')::numeric not between -90 and 90 or (value->>'lon')::numeric not between -180 and 180) then raise exception 'Invalid polygon coordinates' using errcode='22023'; end if;
  saved_area := (saved_zone->>'area')::numeric; gained := (saved_zone->>'newArea')::numeric;
  if saved_area not between 0 and 80000000 or gained not between 0 and saved_area then raise exception 'Invalid zone metrics' using errcode='22023'; end if;
  select left(btrim(coalesce(s.payload->>'alias','')),24) into saved_alias from public.raztro_settings s where s.owner_id=actor;
  if char_length(coalesce(saved_alias,'')) < 2 then saved_alias := 'Corredor'; end if;
  polygon := saved_zone->'points';
  select min((p.value->>'lat')::double precision),max((p.value->>'lat')::double precision),
         min((p.value->>'lon')::double precision),max((p.value->>'lon')::double precision)
    into south_value,north_value,west_value,east_value
    from jsonb_array_elements(polygon) p(value);
  insert into public.shared_zones(owner_id,zone_id,alias,area,new_area,points,south,north,west,east,visibility,schema_version,created_at)
  values (actor,p_zone_id,saved_alias,round(saved_area)::bigint,round(gained)::bigint,polygon,south_value,north_value,west_value,east_value,'public',1,saved_at)
  on conflict (owner_id,zone_id) do update set alias=excluded.alias, area=excluded.area, new_area=excluded.new_area,
    points=excluded.points, south=excluded.south, north=excluded.north, west=excluded.west, east=excluded.east,
    visibility='public',schema_version=excluded.schema_version,created_at=excluded.created_at;
  return true;
end
$$;

create or replace function public.raztro_public_zones(p_south double precision,p_west double precision,p_north double precision,p_east double precision)
returns table(zone_id text,owner_id uuid,alias text,area bigint,new_area bigint,points jsonb,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if p_south is null or p_north is null or p_west is null or p_east is null
     or p_south < -90 or p_north > 90 or p_south >= p_north
     or p_west < -180 or p_west > 180 or p_east < -180 or p_east > 180 then
    raise exception 'Invalid map bounds' using errcode='22023';
  end if;
  return query
    select z.zone_id,z.owner_id,z.alias,z.area,z.new_area,z.points,z.created_at
    from public.shared_zones z
    where z.visibility='public' and z.south <= p_north and z.north >= p_south
      and ((p_west <= p_east and z.west <= p_east and z.east >= p_west)
        or (p_west > p_east and (z.west <= p_east or z.east >= p_west)))
    order by z.created_at desc limit 250;
end
$$;

create or replace function public.raztro_my_published_zones()
returns table(zone_id text) language sql stable security definer set search_path='' as $$
  select z.zone_id from public.shared_zones z where z.owner_id=auth.uid()
$$;

create or replace function public.raztro_publish_recovered_zone(p_zone jsonb,p_publish boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid(); zone_key text; saved_alias text; saved_area numeric; gained numeric;
  polygon jsonb; saved_at timestamptz; south_value double precision; north_value double precision;
  west_value double precision; east_value double precision;
begin
  if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
  zone_key := p_zone->>'id';
  if zone_key is null or char_length(zone_key) not between 1 and 180 or p_publish is null then
    raise exception 'Invalid zone' using errcode='22023';
  end if;
  if p_publish is false then
    delete from public.shared_zones where owner_id=actor and zone_id=zone_key;
    return true;
  end if;
  polygon := p_zone->'points';
  if jsonb_typeof(polygon) <> 'array' or jsonb_array_length(polygon) not between 3 and 7000
     or pg_column_size(polygon) > 400000 then
    raise exception 'Invalid polygon' using errcode='22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(polygon) p(value)
    where not coalesce(jsonb_typeof(value->'lat')='number',false)
       or not coalesce(jsonb_typeof(value->'lon')='number',false)
       or (value->>'lat')::numeric not between -90 and 90
       or (value->>'lon')::numeric not between -180 and 180
  ) then raise exception 'Invalid polygon coordinates' using errcode='22023'; end if;
  if jsonb_typeof(p_zone->'area') <> 'number' or jsonb_typeof(p_zone->'newArea') <> 'number' then
    raise exception 'Invalid zone metrics' using errcode='22023';
  end if;
  saved_area := (p_zone->>'area')::numeric;
  gained := (p_zone->>'newArea')::numeric;
  if saved_area not between 0 and 80000000 or gained not between 0 and saved_area then
    raise exception 'Invalid zone metrics' using errcode='22023';
  end if;
  select left(btrim(coalesce(s.payload->>'alias','')),24) into saved_alias
    from public.raztro_settings s where s.owner_id=actor;
  if char_length(coalesce(saved_alias,'')) < 2 then saved_alias := 'Corredor'; end if;
  select min((p.value->>'lat')::double precision),max((p.value->>'lat')::double precision),
         min((p.value->>'lon')::double precision),max((p.value->>'lon')::double precision)
    into south_value,north_value,west_value,east_value from jsonb_array_elements(polygon) p(value);
  saved_at := case when jsonb_typeof(p_zone->'date')='number'
    then to_timestamp((p_zone->>'date')::double precision / 1000.0) else now() end;
  insert into public.shared_zones(owner_id,zone_id,alias,area,new_area,points,south,north,west,east,visibility,schema_version,created_at)
  values (actor,zone_key,saved_alias,round(saved_area)::bigint,round(gained)::bigint,polygon,
          south_value,north_value,west_value,east_value,'public',1,saved_at)
  on conflict (owner_id,zone_id) do update set alias=excluded.alias,area=excluded.area,new_area=excluded.new_area,
    points=excluded.points,south=excluded.south,north=excluded.north,east=excluded.east,west=excluded.west,
    visibility='public',schema_version=excluded.schema_version,created_at=excluded.created_at;
  return true;
end
$$;

create or replace function public.raztro_erase()
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
  delete from public.raztro_rankings where owner_id=actor;
  delete from public.raztro_settings where owner_id=actor;
  delete from public.runs where owner_id=actor;
end
$$;

create or replace function public.delete_own_account()
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
  delete from auth.users where id=actor;
end
$$;

-- This definer view exposes four aggregate columns only. Source tables retain RLS.
create or replace view public.leaderboard with (security_barrier=true) as
  select marks.alias, totals.total, totals.zones, totals.best
  from public.raztro_rankings marks
  cross join lateral (
    select coalesce(sum(round(gained)),0)::bigint as total,
           count(*) as zones,
           coalesce(max(round(area)),0)::bigint as best
    from (
      select case when jsonb_typeof(zone->'newArea')='number' then (zone->>'newArea')::numeric end as gained,
             case when jsonb_typeof(zone->'area')='number' then (zone->>'area')::numeric end as area
      from public.runs where owner_id=marks.owner_id and distance_m>=250 and zone is not null
    ) claims
    where gained between 1000 and 80000000 and area between gained and 80000000
  ) totals
  where totals.zones>0;
revoke all on public.leaderboard from public, anon, authenticated;
grant select on public.leaderboard to anon, authenticated;
revoke all on function public.raztro_save_settings(jsonb,timestamptz),public.raztro_publish(text,boolean),public.raztro_publish_zone(text,boolean),public.raztro_public_zones(double precision,double precision,double precision,double precision),public.raztro_my_published_zones(),public.raztro_publish_recovered_zone(jsonb,boolean),public.raztro_erase() from public, anon, authenticated;
grant execute on function public.raztro_save_settings(jsonb,timestamptz),public.raztro_publish(text,boolean),public.raztro_publish_zone(text,boolean),public.raztro_my_published_zones(),public.raztro_publish_recovered_zone(jsonb,boolean),public.raztro_erase() to authenticated;
grant execute on function public.raztro_public_zones(double precision,double precision,double precision,double precision) to anon, authenticated;
revoke all on function public.delete_own_account() from public, anon, authenticated;
grant execute on function public.delete_own_account() to authenticated;

insert into public.raztro_schema_migrations(version)
values ('20261202_shared_zones_viewport_v1')
on conflict (version) do nothing;

commit;
