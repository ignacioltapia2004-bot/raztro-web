-- Apply in the SQL Editor of the intended Raztro Supabase project.
begin;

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

alter table public.runs enable row level security;
alter table public.raztro_settings enable row level security;
alter table public.raztro_rankings enable row level security;
revoke all on public.runs, public.raztro_settings, public.raztro_rankings from public, anon, authenticated;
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
revoke all on function public.raztro_save_settings(jsonb,timestamptz),public.raztro_publish(text,boolean),public.raztro_erase() from public, anon, authenticated;
grant execute on function public.raztro_save_settings(jsonb,timestamptz),public.raztro_publish(text,boolean),public.raztro_erase() to authenticated;
revoke all on function public.delete_own_account() from public, anon, authenticated;
grant execute on function public.delete_own_account() to authenticated;

commit;
