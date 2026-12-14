-- =====================================================================
--  Stúdióbérlés — adatbázis séma (közös Supabase projekt, `rental` séma)
--
--  Új és meglévő adatbázison is futtatható; a foglalásokat megtartja.
--  A korábban a `public` sémában létrehozott táblákat és függvényeket
--  ADATVESZTÉS NÉLKÜL átteszi a `rental` sémába (alter … set schema).
--
--  FONTOS (egyszer): Supabase → Project Settings → Data API → Exposed schemas:
--  add hozzá a `rental` sémát (az app a Data API-n, service role kulccsal éri el).
--  Az anon / authenticated szerepkör semmit nem lát (RLS + nincs jogosultság).
-- =====================================================================
begin;

create schema if not exists rental;
revoke all on schema rental from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema rental from anon, authenticated';
  end if;
end $$;
grant usage on schema rental to service_role;

-- Régi (public sémás) táblák és függvények átköltöztetése, ha még ott vannak.
do $$
declare
  t text;
  f text;
begin
  foreach t in array array['studio_requests', 'studio_slots', 'studio_slot_units'] loop
    if to_regclass('public.' || t) is not null and to_regclass('rental.' || t) is null then
      execute format('alter table public.%I set schema rental', t);
    end if;
  end loop;
  -- a régi függvényeket töröljük (lent a rental sémában újra létrejönnek)
  if to_regclass('rental.studio_slots') is not null then
    drop trigger if exists studio_slot_units_sync on rental.studio_slots;
  end if;
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in
             ('sync_studio_slot_units', 'create_studio_request', 'decide_studio_request', 'create_admin_studio_request') loop
    execute 'drop function ' || f;
  end loop;
end $$;

create table if not exists rental.studio_requests (
  id uuid primary key default gen_random_uuid(),
  customer jsonb not null,
  lesson_type text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);
-- óratípusok (a forgatás 2026 decemberétől)
alter table rental.studio_requests drop constraint if exists studio_requests_lesson_type_check;
alter table rental.studio_requests add constraint studio_requests_lesson_type_check
  check (lesson_type in ('privat', 'kiscsoportos', 'csoportos', 'forgatas'));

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


create table if not exists rental.studio_slots (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references rental.studio_requests(id) on delete cascade,
  room text not null,
  date date not null,
  hour numeric(3,1) not null,
  duration_minutes integer not null default 60,
  price integer not null check (price > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_at timestamptz
);

lock table rental.studio_slots in access exclusive mode;
drop trigger if exists studio_slot_units_sync on rental.studio_slots;
-- (a lenti Google Naptár trigger is az oszlopokra hivatkozik → átalakítás előtt eldobjuk, lent újra létrejön)
drop trigger if exists studio_slots_gcal_dirty on rental.studio_slots;
alter table rental.studio_slots add column if not exists duration_minutes integer not null default 60;
alter table rental.studio_slots drop constraint if exists studio_slots_hour_check;
alter table rental.studio_slots alter column hour type numeric(3,1);
alter table rental.studio_slots drop constraint if exists studio_slots_interval_check;
-- A nyitvatartás termenként és naponként állítható (adminban), ezért itt csak a napon belüliséget
-- ellenőrizzük; a nyitvatartást az alkalmazás nézi.
alter table rental.studio_slots add constraint studio_slots_interval_check check (
  hour >= 0 and hour * 2 = trunc(hour * 2) and
  duration_minutes >= 60 and duration_minutes % 30 = 0 and
  hour * 60 + duration_minutes <= 1440
);

-- Egy idősávot egyszerre csak egy aktív igény vagy foglalás tarthat fenn.
create unique index if not exists studio_slots_active_unique
  on rental.studio_slots(room, date, hour) where status in ('pending', 'approved');

alter table rental.studio_requests enable row level security;
alter table rental.studio_slots enable row level security;
revoke all on rental.studio_requests, rental.studio_slots from anon, authenticated;
grant all on rental.studio_requests, rental.studio_slots to service_role;

-- A félórás egységek egyedi kulcsa eltérő kezdésnél is kizárja az átfedést.
create table if not exists rental.studio_slot_units (
  slot_id uuid not null references rental.studio_slots(id) on delete cascade,
  room text not null,
  date date not null,
  minute integer not null,
  primary key (room, date, minute)
);
alter table rental.studio_slot_units enable row level security;
revoke all on rental.studio_slot_units from anon, authenticated;
grant all on rental.studio_slot_units to service_role;

delete from rental.studio_slot_units;
insert into rental.studio_slot_units(slot_id, room, date, minute)
  select id, room, date, generate_series((hour * 60)::integer,
    (hour * 60)::integer + duration_minutes - 30, 30)
  from rental.studio_slots where status in ('pending', 'approved');

create or replace function rental.sync_studio_slot_units()
returns trigger language plpgsql security invoker set search_path = rental as $$
begin
  delete from studio_slot_units where slot_id = new.id;
  if new.status in ('pending', 'approved') then
    insert into studio_slot_units(slot_id, room, date, minute)
      select new.id, new.room, new.date, generate_series((new.hour * 60)::integer,
        (new.hour * 60)::integer + new.duration_minutes - 30, 30);
  end if;
  return new;
end;
$$;
create trigger studio_slot_units_sync after insert or update of room, date, hour, duration_minutes, status
  on rental.studio_slots for each row execute function rental.sync_studio_slot_units();
revoke all on function rental.sync_studio_slot_units() from public, anon, authenticated;
grant execute on function rental.sync_studio_slot_units() to service_role;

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

-- A kérés zárolása sorba rendezi az egyedi és az összesített döntéseket.
-- Végleges döntést egy régi vagy ismételt kattintás nem írhat felül.
create or replace function rental.decide_studio_request(p_token_hash text, p_action text, p_slot_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = rental as $$
declare
  target_id uuid;
  changed integer;
begin
  if p_action not in ('approve', 'reject', 'approve-all') or
     (p_action <> 'approve-all' and p_slot_id is null) then
    raise exception 'Invalid decision';
  end if;
  select id into target_id from studio_requests where token_hash = p_token_hash for update;
  if target_id is null then return null; end if;
  if p_action <> 'approve-all' and not exists (
    select 1 from studio_slots where request_id = target_id and id = p_slot_id
  ) then return null; end if;
  update studio_slots
    set status = case when p_action = 'reject' then 'rejected' else 'approved' end,
        decided_at = now()
    where request_id = target_id and status = 'pending'
      and (p_action = 'approve-all' or id = p_slot_id);
  get diagnostics changed = row_count;
  return jsonb_build_object('changed', changed);
end;
$$;

revoke all on function rental.create_studio_request(jsonb, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function rental.decide_studio_request(text, text, uuid) from public, anon, authenticated;
grant execute on function rental.create_studio_request(jsonb, text, text, jsonb, jsonb) to service_role;
grant execute on function rental.decide_studio_request(text, text, uuid) to service_role;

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

-- ---------------------------------------------------------------------
--  Google Naptár szinkron (egyirányú: a foglalási rendszer → a termek Google Naptárai)
--  Csak a jóváhagyott („Foglalás alatt”) idősávok kerülnek a naptárba. Az esemény
--  azonosítója az idősáv azonosítójából képződik, így a szinkron megismételhető.
--    gcal_dirty     — a naptárat frissíteni kell (új jóváhagyás, átfoglalás, státuszváltás)
--    gcal_synced_at — mikor írtuk utoljára sikeresen a naptárba
--    gcal_error     — az utolsó sikertelen próbálkozás hibája
--  A törölt idősávok eseményét a gcal_deletions sor alapján távolítja el a szinkron.
-- ---------------------------------------------------------------------
alter table rental.studio_slots add column if not exists gcal_dirty boolean not null default false;
alter table rental.studio_slots add column if not exists gcal_synced_at timestamptz;
alter table rental.studio_slots add column if not exists gcal_error text;
create index if not exists studio_slots_gcal_dirty on rental.studio_slots(id) where gcal_dirty;

create table if not exists rental.gcal_deletions (
  slot_id    uuid primary key,
  room       text not null,
  created_at timestamptz not null default now()
);
alter table rental.gcal_deletions enable row level security;
revoke all on rental.gcal_deletions from anon, authenticated;
grant all on rental.gcal_deletions to service_role;

create or replace function rental.gcal_mark_dirty()
returns trigger language plpgsql security invoker set search_path = rental as $$
begin
  if new.status = 'approved' or (tg_op = 'UPDATE' and (old.status = 'approved' or old.gcal_synced_at is not null)) then
    new.gcal_dirty := true;
  end if;
  return new;
end;
$$;
drop trigger if exists studio_slots_gcal_dirty on rental.studio_slots;
create trigger studio_slots_gcal_dirty before insert or update of room, date, hour, duration_minutes, status
  on rental.studio_slots for each row execute function rental.gcal_mark_dirty();

create or replace function rental.gcal_queue_deletion()
returns trigger language plpgsql security invoker set search_path = rental as $$
begin
  if old.status = 'approved' or old.gcal_synced_at is not null then
    insert into gcal_deletions(slot_id, room) values (old.id, old.room) on conflict (slot_id) do nothing;
  end if;
  return old;
end;
$$;
drop trigger if exists studio_slots_gcal_deletion on rental.studio_slots;
create trigger studio_slots_gcal_deletion after delete on rental.studio_slots
  for each row execute function rental.gcal_queue_deletion();
revoke all on function rental.gcal_mark_dirty() from public, anon, authenticated;
revoke all on function rental.gcal_queue_deletion() from public, anon, authenticated;

-- ---------------------------------------------------------------------
--  Adminok — csak az itt szereplő e-mail címek léphetnek be a /admin felületre
--  (e-mailes egyszer használatos kóddal). Új admin:
--    insert into rental.admins (email) values ('valaki@pelda.hu');
-- ---------------------------------------------------------------------
create table if not exists rental.admins (
  email      text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table rental.admins enable row level security;
revoke all on rental.admins from anon, authenticated;
grant all on rental.admins to service_role;

-- ---------------------------------------------------------------------
--  Termek beállításai (admin → Termek). A 4 terem fix; az azonosító (id)
--  az, amivel a foglalások hivatkoznak rá — nem változtatható.
--  A `data` a kódban lévő alapértékekre fésülődik rá (lib/room-config.ts),
--  ezért az üres {} is teljes beállítás: nevek, képek, méretek, óratípusok,
--  óradíjak óratípusonként, heti nyitvatartás.
-- ---------------------------------------------------------------------
create table if not exists rental.rooms (
  id         text primary key,
  sort       integer not null default 0,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz,
  updated_by text
);
alter table rental.rooms enable row level security;
revoke all on rental.rooms from anon, authenticated;
grant all on rental.rooms to service_role;
insert into rental.rooms (id, sort) values
  ('Astoria - Nagy Terem', 1),
  ('Astoria - Kis Terem', 2),
  ('Opera - Nagy Terem', 3),
  ('Opera - Közepes Terem', 4)
on conflict (id) do nothing;
-- Forgatás (2026. december): az Astoria termekben bekapcsolva, 20 000 Ft / óra. Csak ott ír,
-- ahol a teremnek már van mentett óratípus-listája / ár-listája (különben az alapérték érvényes,
-- ami ugyanez); ha a forgatás már szerepel, nem nyúl hozzá.
update rental.rooms set data = jsonb_set(data, '{lessonTypes}', (data->'lessonTypes') || '["forgatas"]'::jsonb)
  where id in ('Astoria - Nagy Terem', 'Astoria - Kis Terem')
    and jsonb_typeof(data->'lessonTypes') = 'array' and not (data->'lessonTypes') ? 'forgatas';
update rental.rooms set data = jsonb_set(data, '{prices,forgatas}', '20000'::jsonb)
  where jsonb_typeof(data->'prices') = 'object' and not (data->'prices') ? 'forgatas';

-- ---------------------------------------------------------------------
--  Szövegek (admin → Szövegek): a foglalóoldal óratípus-kártyái és
--  tájékoztatója magyarul és angolul ('page' kulcs). Üresen az alapértékek.
-- ---------------------------------------------------------------------
create table if not exists rental.settings (
  key        text primary key,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz,
  updated_by text
);
alter table rental.settings enable row level security;
revoke all on rental.settings from anon, authenticated;
grant all on rental.settings to service_role;

-- ---------------------------------------------------------------------
--  Online fizetés (Stripe) és számlázás (Billingo) — egy igényhez egy fizetés
--  (az igény jóváhagyott időpontjai). Lásd lib/payment-flow.ts.
--    decision_notified_at — az ügyfél megkapta a döntésről szóló e-mailt
--    payment_status       — awaiting (fizetésre vár) / paid (fizetve) / expired (lejárt)
--    payment_due          — fizetési határidő (null = nincs határidő)
--    paid_via             — stripe / manual (az adminban kézzel fizetettnek jelölve)
--    invoice_*            — a Billingo számla állapota
--  Az idősáv új állapota: expired (a fizetési határidő lejárt, az időpont felszabadult).
-- ---------------------------------------------------------------------
alter table rental.studio_requests add column if not exists decision_notified_at timestamptz;
alter table rental.studio_requests add column if not exists payment_status text;
alter table rental.studio_requests add column if not exists payment_due timestamptz;
alter table rental.studio_requests add column if not exists payment_reminded_at timestamptz;
alter table rental.studio_requests add column if not exists stripe_session_id text;
alter table rental.studio_requests add column if not exists stripe_session_expires_at timestamptz;
alter table rental.studio_requests add column if not exists stripe_payment_intent text;
alter table rental.studio_requests add column if not exists paid_at timestamptz;
alter table rental.studio_requests add column if not exists paid_via text;
alter table rental.studio_requests add column if not exists paid_amount integer;
alter table rental.studio_requests add column if not exists billing jsonb;
alter table rental.studio_requests add column if not exists invoice_status text;
alter table rental.studio_requests add column if not exists invoice_id text;
alter table rental.studio_requests add column if not exists invoice_number text;
alter table rental.studio_requests add column if not exists invoice_error text;
alter table rental.studio_requests add column if not exists invoice_attempts integer not null default 0;
alter table rental.studio_requests add column if not exists invoice_claimed_at timestamptz;
alter table rental.studio_requests add column if not exists access_sent_at timestamptz;
alter table rental.studio_requests add column if not exists studio_paid_notified_at timestamptz;

alter table rental.studio_requests drop constraint if exists studio_requests_payment_status_check;
alter table rental.studio_requests add constraint studio_requests_payment_status_check
  check (payment_status is null or payment_status in ('awaiting', 'paid', 'expired'));
alter table rental.studio_requests drop constraint if exists studio_requests_paid_via_check;
alter table rental.studio_requests add constraint studio_requests_paid_via_check
  check (paid_via is null or paid_via in ('stripe', 'manual', 'coupon'));
alter table rental.studio_requests drop constraint if exists studio_requests_invoice_status_check;
alter table rental.studio_requests add constraint studio_requests_invoice_status_check
  check (invoice_status is null or invoice_status in ('pending', 'issued', 'error', 'skipped'));
create index if not exists studio_requests_payment_open
  on rental.studio_requests(payment_status) where payment_status = 'awaiting';

-- az idősáv lehetséges állapotai (+ expired)
alter table rental.studio_slots drop constraint if exists studio_slots_status_check;
alter table rental.studio_slots add constraint studio_slots_status_check
  check (status in ('pending', 'approved', 'rejected', 'expired'));

-- ---------------------------------------------------------------------
--  Termenkénti Google Naptárak + időpont előtti emlékeztetők (bejutási infók)
--    studio_slots.gcal_calendar_id   — melyik naptárba írtuk az eseményt (áthelyezéshez / törléshez)
--    gcal_deletions.calendar_id      — a törlendő esemény naptára
--    studio_requests.access_reminders_enabled — kap-e az ügyfél időpont előtti emlékeztetőt
--    studio_requests.payment_overdue_notified_at — kiment-e a „még nem rendezted” e-mail
--    rental.access_reminders         — foglalási naponként: kiment-e az emlékeztető (és benne a bejutási infó)
-- ---------------------------------------------------------------------
alter table rental.studio_slots add column if not exists gcal_calendar_id text;
alter table rental.gcal_deletions add column if not exists calendar_id text;
alter table rental.studio_requests add column if not exists access_reminders_enabled boolean not null default false;
alter table rental.studio_requests add column if not exists payment_overdue_notified_at timestamptz;

create or replace function rental.gcal_queue_deletion()
returns trigger language plpgsql security invoker set search_path = rental as $$
begin
  if old.status = 'approved' or old.gcal_synced_at is not null then
    insert into gcal_deletions(slot_id, room, calendar_id) values (old.id, old.room, old.gcal_calendar_id)
      on conflict (slot_id) do nothing;
  end if;
  return old;
end;
$$;
revoke all on function rental.gcal_queue_deletion() from public, anon, authenticated;

create table if not exists rental.access_reminders (
  request_id  uuid not null references rental.studio_requests(id) on delete cascade,
  day         date not null,
  with_access boolean not null default false,
  sent_at     timestamptz not null default now(),
  primary key (request_id, day)
);
alter table rental.access_reminders enable row level security;
revoke all on rental.access_reminders from anon, authenticated;
grant all on rental.access_reminders to service_role;

-- az online fizetős foglalások (fizetésre vár / fizetve) mostantól emlékeztetőt kapnak az időpont előtt
update rental.studio_requests set access_reminders_enabled = true
  where access_reminders_enabled = false and payment_status in ('awaiting', 'paid') and paid_via is distinct from 'manual';

-- ---------------------------------------------------------------------
--  Saját órák (a stúdió saját, ismétlődő foglalásai — pl. félévre a táncórák)
--    rental.own_series — a sorozat: terem, napok (0 = hétfő … 6 = vasárnap), idősáv, időszak, szünetek
--    Az alkalmak sima, jóváhagyott studio_slots sorok egy saját igény (studio_requests) alatt
--    (customer.own = true, ár 0), így ugyanúgy foglalják a termet, a foglalóoldalon „foglalt”-ként
--    látszanak, és bekerülnek a terem Google naptárába. Egy alkalom törlése = felszabadítás.
-- ---------------------------------------------------------------------
create table if not exists rental.own_series (
  id               uuid primary key default gen_random_uuid(),
  request_id       uuid not null unique references rental.studio_requests(id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 80),
  room             text not null,
  weekdays         smallint[] not null,
  hour             numeric(3,1) not null,
  duration_minutes integer not null,
  start_date       date not null,
  end_date         date not null,
  excluded         jsonb not null default '[]'::jsonb,
  skipped          jsonb not null default '[]'::jsonb,
  created_by       text,
  created_at       timestamptz not null default now()
);
alter table rental.own_series enable row level security;
revoke all on rental.own_series from anon, authenticated;
grant all on rental.own_series to service_role;

-- a saját órák ára 0 (eddig legalább 1 Ft kellett)
alter table rental.studio_slots drop constraint if exists studio_slots_price_check;
alter table rental.studio_slots add constraint studio_slots_price_check check (price >= 0);

-- Sorozat létrehozása: a foglalt (ütköző) alkalmakat kihagyja, és visszaadja a dátumukat.
create or replace function rental.create_own_series(
  p_name text, p_room text, p_weekdays smallint[], p_hour numeric, p_duration integer,
  p_start date, p_end date, p_excluded jsonb, p_created_by text
)
returns jsonb language plpgsql security invoker set search_path = rental as $$
declare
  v_request uuid;
  v_series uuid;
  v_day date;
  v_created integer := 0;
  v_skipped jsonb := '[]'::jsonb;
begin
  if p_end < p_start or p_end - p_start > 366 then raise exception 'Invalid period'; end if;
  insert into studio_requests(customer, lesson_type, token_hash)
    values (jsonb_build_object('name', p_name, 'email', '', 'phone', '', 'own', true), 'csoportos', 'own-' || gen_random_uuid()::text)
    returning id into v_request;
  for v_day in select generate_series(p_start, p_end, interval '1 day')::date loop
    continue when not ((extract(isodow from v_day)::int - 1) = any(p_weekdays));
    continue when exists (
      select 1 from jsonb_array_elements(coalesce(p_excluded, '[]'::jsonb)) as e
      where v_day between (e->>'from')::date and (e->>'to')::date
    );
    begin
      insert into studio_slots(request_id, room, date, hour, duration_minutes, price, status, decided_at)
        values (v_request, p_room, v_day, p_hour, p_duration, 0, 'approved', now());
      v_created := v_created + 1;
    exception when unique_violation then
      v_skipped := v_skipped || to_jsonb(v_day::text);
    end;
  end loop;
  insert into own_series(request_id, name, room, weekdays, hour, duration_minutes, start_date, end_date, excluded, skipped, created_by)
    values (v_request, p_name, p_room, p_weekdays, p_hour, p_duration, p_start, p_end, coalesce(p_excluded, '[]'::jsonb), v_skipped, p_created_by)
    returning id into v_series;
  update studio_requests set customer = customer || jsonb_build_object('seriesId', v_series) where id = v_request;
  return jsonb_build_object('id', v_series, 'created', v_created, 'skipped', v_skipped);
end;
$$;
revoke all on function rental.create_own_series(text, text, smallint[], numeric, integer, date, date, jsonb, text) from public, anon, authenticated;
grant execute on function rental.create_own_series(text, text, smallint[], numeric, integer, date, date, jsonb, text) to service_role;

-- Képek tárhelye (Supabase Storage, nyilvános olvasás; feltölteni csak az admin
-- szerveroldalon kért, egyszer használatos linkkel lehet).
do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('rental', 'rental', true, 10485760, array['image/webp', 'image/jpeg', 'image/png'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;
  end if;
end $$;

-- a Data API (PostgREST) frissítse a függvénylistát (új paraméter: p_coupon)
notify pgrst, 'reload schema';

commit;
