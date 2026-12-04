-- Apply AFTER raztro-pages.sql in the intended RAZTRO Supabase project's SQL Editor.
-- Run the entire transaction. Before exposing the controls, verify with two test accounts:
-- publish an opted-in synced GPS run, read as anon, retract as owner, then confirm it is no longer listed.
-- The server verifies source ownership, not whether the underlying GPS data was physically recorded.
begin;

create table if not exists public.raztro_community_routes (
  id uuid not null unique default gen_random_uuid(),
  owner_id uuid not null,
  run_id text not null,
  points jsonb not null check (jsonb_typeof(points)='array' and jsonb_array_length(points) between 3 and 2400),
  distance_m integer not null check (distance_m between 300 and 31000),
  south double precision not null,
  west double precision not null,
  north double precision not null,
  east double precision not null,
  primary key (owner_id,run_id),
  foreign key (owner_id,run_id) references public.runs(owner_id,id) on delete cascade
);
alter table public.raztro_community_routes enable row level security;
revoke all on public.raztro_community_routes from public,anon,authenticated;
create index if not exists raztro_community_routes_bounds
  on public.raztro_community_routes(south,north,west,east);

create or replace function public.raztro_route_distance_m(
  p_lat1 double precision,p_lon1 double precision,p_lat2 double precision,p_lon2 double precision)
returns double precision language sql immutable strict set search_path='' as $$
  select 12742000 * asin(sqrt(least(1.0,
    sin(radians(p_lat2-p_lat1)/2)^2 +
    cos(radians(p_lat1))*cos(radians(p_lat2))*sin(radians(p_lon2-p_lon1)/2)^2
  )));
$$;

create or replace function public.raztro_build_community_route(p_run_id text)
returns table(points jsonb,distance_m integer) language plpgsql stable set search_path='' as $$
declare
  actor uuid := auth.uid();
  source_points jsonb;
  item jsonb;
  row_num integer;
  n integer;
  lat_one double precision;
  lon_one double precision;
  lat_last double precision;
  lon_last double precision;
  raw_lat double precision;
  raw_lon double precision;
  snapped_lat double precision;
  snapped_lon double precision;
  prev_lat double precision;
  prev_lon double precision;
  previous_raw_lat double precision;
  previous_raw_lon double precision;
  leg double precision;
  current_m double precision := 0;
  best_m double precision := 0;
  segment jsonb[] := '{}'::jsonb[];
  best jsonb[] := '{}'::jsonb[];
begin
  if actor is null then raise exception 'Inicia sesión para compartir una ruta.' using errcode='42501'; end if;
  if p_run_id is null or char_length(p_run_id) not between 1 and 180 then
    raise exception 'Carrera no válida.' using errcode='22023';
  end if;
  select r.result->'points' into source_points
  from public.runs r
  where r.owner_id=actor and r.id=p_run_id and r.result->>'mode'='gps';
  if jsonb_typeof(source_points) is distinct from 'array' then
    raise exception 'Primero sincroniza una carrera GPS propia.' using errcode='22023';
  end if;
  n := jsonb_array_length(source_points);
  if n not between 3 and 2400 then
    raise exception 'El recorrido no tiene suficientes puntos registrados.' using errcode='22023';
  end if;
  -- Validate all points before extracting endpoints or doing numeric math.
  for item in select value from jsonb_array_elements(source_points) loop
    if jsonb_typeof(item->'lat') is distinct from 'number' or jsonb_typeof(item->'lon') is distinct from 'number'
      or (item->>'lat')::numeric not between -90 and 90
      or (item->>'lon')::numeric not between -180 and 180 then
      raise exception 'Hay coordenadas no válidas en la carrera.' using errcode='22023';
    end if;
  end loop;
  lat_one := (source_points->0->>'lat')::double precision;
  lon_one := (source_points->0->>'lon')::double precision;
  lat_last := (source_points->(n-1)->>'lat')::double precision;
  lon_last := (source_points->(n-1)->>'lon')::double precision;

  for item,row_num in select value,ordinality::integer from jsonb_array_elements(source_points) with ordinality loop
    raw_lat := (item->>'lat')::double precision;
    raw_lon := (item->>'lon')::double precision;
    snapped_lat := round(raw_lat::numeric,4);
    snapped_lon := round(raw_lon::numeric,4);
    -- Remove points within 300 m of either endpoint, even when the run passes one again.
    -- The 400 m sample threshold leaves margin for rounding and segments up to 150 m. Never bridge a cut or GPS interruption.
    if row_num in (1,n)
      or public.raztro_route_distance_m(lat_one,lon_one,raw_lat,raw_lon) < 400
      or public.raztro_route_distance_m(lat_last,lon_last,raw_lat,raw_lon) < 400
      or public.raztro_route_distance_m(lat_one,lon_one,snapped_lat,snapped_lon) < 300
      or public.raztro_route_distance_m(lat_last,lon_last,snapped_lat,snapped_lon) < 300 then
      segment := '{}'::jsonb[];
      current_m := 0;
      prev_lat := null;
      previous_raw_lat := null;
      continue;
    end if;
    if item->'breakBefore' = 'true'::jsonb
      or (previous_raw_lat is not null and
        public.raztro_route_distance_m(previous_raw_lat,previous_raw_lon,raw_lat,raw_lon)>150) then
      segment := '{}'::jsonb[];
      current_m := 0;
      prev_lat := null;
    end if;
    previous_raw_lat := raw_lat;
    previous_raw_lon := raw_lon;
    leg := coalesce(public.raztro_route_distance_m(prev_lat,prev_lon,snapped_lat,snapped_lon),0);
    if prev_lat is null or leg>0 then
      segment := array_append(segment,jsonb_build_object('lat',snapped_lat,'lon',snapped_lon));
      current_m := current_m+leg;
      prev_lat := snapped_lat;
      prev_lon := snapped_lon;
      if cardinality(segment)>=3 and current_m>best_m then
        best:=segment;
        best_m:=current_m;
      end if;
    end if;
  end loop;
  if best_m not between 300 and 31000 then
    raise exception 'Con el recorte de privacidad no queda un tramo continuo de al menos 300 m.' using errcode='22023';
  end if;
  return query select to_jsonb(best),round(best_m)::integer;
end
$$;

create or replace function public.raztro_preview_community_route(p_run_id text)
returns table(points jsonb,distance_m integer) language sql stable security definer set search_path='' as $$
  select b.points,b.distance_m from public.raztro_build_community_route(p_run_id) b;
$$;

create or replace function public.raztro_publish_community_route(p_run_id text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  route uuid;
  safe_points jsonb;
  safe_distance integer;
begin
  if actor is null then raise exception 'Inicia sesión para publicar una ruta.' using errcode='42501'; end if;
  -- Serialize the per-account quota, including simultaneous uploads.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,827541));
  select c.id into route from public.raztro_community_routes c where c.owner_id=actor and c.run_id=p_run_id;
  if route is not null then return route; end if;
  if (select count(*) from public.raztro_community_routes c where c.owner_id=actor) >= 20 then
    raise exception 'Ya tienes 20 rutas compartidas. Retira una antes de publicar otra.' using errcode='22023';
  end if;
  select b.points,b.distance_m into safe_points,safe_distance from public.raztro_build_community_route(p_run_id) b;
  insert into public.raztro_community_routes(owner_id,run_id,points,distance_m,south,west,north,east)
  select actor,p_run_id,safe_points,safe_distance,
         min((p->>'lat')::double precision),min((p->>'lon')::double precision),
         max((p->>'lat')::double precision),max((p->>'lon')::double precision)
  from jsonb_array_elements(safe_points) as route_points(p)
  returning id into route;
  return route;
end
$$;

create or replace function public.raztro_retract_community_route(p_run_id text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'Inicia sesión para retirar la ruta.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,827541));
  delete from public.raztro_community_routes c where c.owner_id=actor and c.run_id=p_run_id;
  return true;
end
$$;

create or replace function public.raztro_my_community_routes()
returns table(id uuid,run_id text) language sql stable security definer set search_path='' as $$
  select c.id,c.run_id from public.raztro_community_routes c where c.owner_id=auth.uid();
$$;

create or replace function public.raztro_public_community_routes(
  p_south double precision default -90,p_west double precision default -180,
  p_north double precision default 90,p_east double precision default 180)
returns table(id uuid,points jsonb,distance_m integer)
language sql stable security definer set search_path='' as $$
  select c.id,c.points,c.distance_m
  from public.raztro_community_routes c
  where p_south between -90 and 90 and p_north between p_south and 90
    and p_west between -180 and 180 and p_east between -180 and 180
    and c.south<=p_north and c.north>=p_south
    and ((p_west<=p_east and c.east>=p_west and c.west<=p_east)
      or (p_west>p_east and (c.east>=p_west or c.west<=p_east)))
  order by c.id
  limit 30;
$$;

revoke all on function public.raztro_route_distance_m(double precision,double precision,double precision,double precision),
  public.raztro_build_community_route(text),public.raztro_preview_community_route(text),
  public.raztro_publish_community_route(text),public.raztro_retract_community_route(text),
  public.raztro_my_community_routes(),
  public.raztro_public_community_routes(double precision,double precision,double precision,double precision)
from public,anon,authenticated;
grant execute on function public.raztro_preview_community_route(text),public.raztro_publish_community_route(text),public.raztro_retract_community_route(text),
  public.raztro_my_community_routes() to authenticated;
grant execute on function public.raztro_public_community_routes(double precision,double precision,double precision,double precision)
to anon,authenticated;

insert into public.raztro_schema_migrations(version)
values ('20261204_community_routes_v1') on conflict (version) do nothing;
commit;
