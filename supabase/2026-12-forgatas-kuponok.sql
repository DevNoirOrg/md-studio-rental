-- =====================================================================
--  Forgatás óratípus + kuponok (2026. december). Nem destruktív, újrafuttatható.
--  Supabase → SQL Editor → futtasd le egyszer.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
--  Forgatás: új óratípus
-- ---------------------------------------------------------------------
alter table rental.studio_requests drop constraint if exists studio_requests_lesson_type_check;
alter table rental.studio_requests add constraint studio_requests_lesson_type_check
  check (lesson_type in ('privat', 'kiscsoportos', 'csoportos', 'forgatas'));

-- Forgatás (2026. december): az Astoria termekben bekapcsolva, 20 000 Ft / óra. Csak ott ír,
-- ahol a teremnek már van mentett óratípus-listája / ár-listája (különben az alapérték érvényes,
-- ami ugyanez); ha a forgatás már szerepel, nem nyúl hozzá.
update rental.rooms set data = jsonb_set(data, '{lessonTypes}', (data->'lessonTypes') || '["forgatas"]'::jsonb)
  where id in ('Astoria - Nagy Terem', 'Astoria - Kis Terem')
    and jsonb_typeof(data->'lessonTypes') = 'array' and not (data->'lessonTypes') ? 'forgatas';
update rental.rooms set data = jsonb_set(data, '{prices,forgatas}', '20000'::jsonb)
  where jsonb_typeof(data->'prices') = 'object' and not (data->'prices') ? 'forgatas';

-- ---------------------------------------------------------------------
--  Kuponok (admin → Kuponok): %-os kedvezmény a foglalás árából.
--  Egy kód többször (több foglalásnál) is felhasználható; a kód kis- és nagybetűtől
--  függetlenül, nagybetűsen tárolva. A foglalás (studio_requests) eltárolja a kupont
--  (coupon_id) és a foglaláskori kódot / százalékot; az idősávok ára már a kedvezményes ár.
--  Felhasznált kupon nem törölhető (on delete restrict), csak kikapcsolható.
-- ---------------------------------------------------------------------
create table if not exists rental.coupons (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),
  percent    integer not null check (percent between 1 and 100),
  active     boolean not null default true,
  note       text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by text
);
alter table rental.coupons enable row level security;
revoke all on rental.coupons from anon, authenticated;
grant all on rental.coupons to service_role;
insert into rental.coupons (code, percent, note) values
  ('TANAR100', 100, 'Tánctanároknak, gyakorlásra'),
  ('TANAR50', 50, 'Tánctanároknak, gyakorlásra')
on conflict (code) do nothing;

alter table rental.studio_requests add column if not exists coupon_id uuid references rental.coupons(id) on delete restrict;
alter table rental.studio_requests add column if not exists coupon_code text;
alter table rental.studio_requests add column if not exists coupon_percent integer;
create index if not exists studio_requests_coupon on rental.studio_requests(coupon_id) where coupon_id is not null;

-- a 100%-os kuponnal ingyenes foglalás „fizetve” lesz, kuponnal (nincs fizetés és számla)
alter table rental.studio_requests drop constraint if exists studio_requests_paid_via_check;
alter table rental.studio_requests add constraint studio_requests_paid_via_check
  check (paid_via is null or paid_via in ('stripe', 'manual', 'coupon'));

-- a foglalás a kupont is eltárolja (új paraméter: p_coupon)
-- p_coupon: a felhasznált kupon ({id, code, percent}) vagy null; az idősávok ára már a kedvezményes ár.
drop function if exists rental.create_studio_request(jsonb, text, text, jsonb);
create or replace function rental.create_studio_request(
  p_customer jsonb, p_lesson_type text, p_token_hash text, p_slots jsonb, p_coupon jsonb default null
)
returns jsonb language plpgsql security invoker set search_path = rental as $$
declare
  v_request_id uuid;
  result jsonb;
begin
  insert into studio_requests(customer, lesson_type, token_hash, coupon_id, coupon_code, coupon_percent)
    values (p_customer, p_lesson_type, p_token_hash, (p_coupon->>'id')::uuid, p_coupon->>'code', (p_coupon->>'percent')::integer)
    returning id into v_request_id;
  insert into studio_slots(request_id, room, date, hour, duration_minutes, price)
    select v_request_id, item->>'room', (item->>'date')::date,
      (item->>'hour')::numeric, coalesce((item->>'durationMinutes')::integer, 60),
      (item->>'price')::integer from jsonb_array_elements(p_slots) as item
    order by item->>'date', item->>'room', (item->>'hour')::numeric;
  select jsonb_build_object('id', v_request_id, 'slots', jsonb_agg(
    jsonb_build_object('id', id, 'room', room, 'date', date, 'hour', hour,
      'durationMinutes', duration_minutes, 'price', price, 'status', status)
    order by date, hour, room
  )) into result from studio_slots where studio_slots.request_id = v_request_id;
  return result;
end;
$$;

revoke all on function rental.create_studio_request(jsonb, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function rental.create_studio_request(jsonb, text, text, jsonb, jsonb) to service_role;

drop function if exists rental.create_admin_studio_request(jsonb, text, text, jsonb);
create or replace function rental.create_admin_studio_request(
  p_customer jsonb, p_lesson_type text, p_token_hash text, p_slots jsonb, p_coupon jsonb default null
)
returns jsonb language plpgsql security invoker set search_path = rental as $$
declare
  result jsonb;
begin
  result := create_studio_request(p_customer, p_lesson_type, p_token_hash, p_slots, p_coupon);
  perform decide_studio_request(p_token_hash, 'approve-all', null);
  return jsonb_build_object('id', result->'id');
end;
$$;
revoke all on function rental.create_admin_studio_request(jsonb, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function rental.create_admin_studio_request(jsonb, text, text, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
