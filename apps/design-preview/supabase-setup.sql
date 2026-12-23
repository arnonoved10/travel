-- ============================================================================
-- design-preview — הקמת טבלאות במסד-הנתונים (חד-פעמי)
-- ============================================================================
-- להריץ פעם אחת בלוח הבקרה של Supabase: Dashboard → SQL Editor → New query
-- → הדבקת כל הקובץ הזה → Run.
--
-- כל הטבלאות מתחילות ב-dp_ בכוונה, כדי שלא יהיה שום סיכוי להתנגשות עם
-- הטבלאות האמיתיות של apps/web (trips, bookings, users, flights וכו') שכבר
-- קיימות באותו מסד-נתונים בדיוק.
--
-- בדיקת-תקינות אחרי ההרצה: select count(*) from dp_trips; אמור להחזיר 0
-- בלי שגיאה.
-- ============================================================================

create extension if not exists pgcrypto;

-- ============================== טיולים ==============================

create table if not exists dp_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  country_code text not null,
  status text not null check (status in ('upcoming', 'active', 'completed')),
  start_date date not null,
  end_date date not null,
  nights integer not null,
  travelers integer not null default 1,
  created_at timestamptz not null default now()
);
-- לכל משתמש יכול להיות רק טיול "פעיל" אחד בו-זמנית
create unique index if not exists dp_trips_one_active_per_user on dp_trips (user_id) where status = 'active';
create index if not exists dp_trips_user_id on dp_trips (user_id);

-- ה-policies של dp_trips נוצרות יחד עם כל השאר בבלוק ה-RLS בסוף הקובץ.

-- ============================== ארנק ==============================

create table if not exists dp_wallet_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null unique references dp_trips(id) on delete cascade,
  base_currency text not null default 'ILS',
  manual_country_code text,
  geo_country_code text,
  last_backup_at timestamptz
);

create table if not exists dp_wallet_balances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  code text not null,
  balance numeric not null default 0,
  spent numeric not null default 0,
  last_updated date not null,
  position integer not null default 0,
  unique (trip_id, code)
);

create table if not exists dp_wallet_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  nickname text not null,
  issuer text not null,
  last4 text not null,
  currency text not null,
  fee_percent numeric,
  color text not null,
  is_primary boolean not null default false
);
create unique index if not exists dp_wallet_cards_one_primary_per_trip on dp_wallet_cards (trip_id) where is_primary;

create table if not exists dp_wallet_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  title text not null,
  merchant text,
  category text not null,
  currency text not null,
  amount numeric not null,
  tip_amount numeric,
  date date not null,
  time text,
  payment_method text not null,
  card_id uuid references dp_wallet_cards(id) on delete set null,
  receipt_path text,
  notes text
);

create table if not exists dp_wallet_additions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  currency text not null,
  amount numeric not null,
  source text not null,
  date date not null,
  note text
);

create table if not exists dp_wallet_conversions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  from_currency text not null,
  from_amount numeric not null,
  to_currency text not null,
  to_amount numeric not null,
  fee numeric,
  location text,
  date_time timestamptz not null,
  effective_rate numeric not null,
  market_rate_at_time numeric
);

create table if not exists dp_wallet_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  title text not null,
  amount numeric not null,
  currency text not null,
  payment_method text not null,
  card_id uuid references dp_wallet_cards(id) on delete set null,
  booking_id uuid,
  date_given date not null,
  expected_return_date date,
  expected_return_time text,
  status text not null check (status in ('pending', 'returned')),
  returned_date date,
  notes text
);

-- ============================== מסלול ==============================

create table if not exists dp_trip_stops (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  city text not null,
  country_code text not null,
  start_date date not null,
  end_date date not null,
  transport_to_next text,
  status text,
  hotel text,
  attractions text[],
  restaurants text[],
  lat double precision,
  lon double precision
);

create table if not exists dp_trip_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  date date not null,
  time text not null,
  duration_label text,
  title text not null,
  category text not null,
  location text,
  notes text,
  lat double precision,
  lon double precision
);

-- ============================== הזמנות ==============================

create table if not exists dp_bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references dp_trips(id) on delete cascade,
  category text not null,
  title text not null,
  confirmation_number text,
  status text not null check (status in ('confirmed', 'pending', 'cancelled')),
  check_in date not null,
  check_out date,
  address text,
  guests integer,
  total_price text,
  phone text
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'dp_wallet_deposits_booking_fk') then
    alter table dp_wallet_deposits add constraint dp_wallet_deposits_booking_fk
      foreign key (booking_id) references dp_bookings(id) on delete set null;
  end if;
end $$;

-- ============================== אריזה + מעקב אישי ==============================

create table if not exists dp_packing_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null unique references dp_trips(id) on delete cascade,
  categories jsonb not null default '[]',
  updated_at timestamptz not null default now()
);

create table if not exists dp_tracker_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null unique references dp_trips(id) on delete cascade,
  massages jsonb not null default '[]',
  tips jsonb not null default '[]',
  fruits jsonb not null default '[]',
  updated_at timestamptz not null default now()
);

-- ============================== מסמכים / פרופיל / הגדרות (גלובלי, לא לפי טיול) ==============================

create table if not exists dp_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('insurance', 'passport', 'flight', 'hotel', 'other')),
  title text not null,
  storage_path text not null,
  created_at timestamptz not null default now()
);

create table if not exists dp_profile (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null default '',
  phone text not null default '',
  email text not null default '',
  country_code text not null default 'IL',
  language text not null default 'he',
  base_currency text not null default 'ILS',
  emergency_contact_name text not null default '',
  emergency_contact_phone text not null default '',
  photo_storage_path text
);

create table if not exists dp_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  temperature_unit text not null default 'C' check (temperature_unit in ('C', 'F'))
);

create table if not exists dp_custom_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  unique (user_id, name)
);

create table if not exists dp_import_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  imported_at timestamptz not null default now()
);

-- ============================================================================
-- אינדקסים לפי trip_id (לביצועים — כל מסך קורא "כל השורות של הטיול הזה")
-- ============================================================================

create index if not exists dp_wallet_settings_trip_id on dp_wallet_settings (trip_id);
create index if not exists dp_wallet_balances_trip_id on dp_wallet_balances (trip_id);
create index if not exists dp_wallet_cards_trip_id on dp_wallet_cards (trip_id);
create index if not exists dp_wallet_expenses_trip_id on dp_wallet_expenses (trip_id);
create index if not exists dp_wallet_additions_trip_id on dp_wallet_additions (trip_id);
create index if not exists dp_wallet_conversions_trip_id on dp_wallet_conversions (trip_id);
create index if not exists dp_wallet_deposits_trip_id on dp_wallet_deposits (trip_id);
create index if not exists dp_trip_stops_trip_id on dp_trip_stops (trip_id);
create index if not exists dp_trip_activities_trip_id on dp_trip_activities (trip_id);
create index if not exists dp_bookings_trip_id on dp_bookings (trip_id);

-- ============================================================================
-- הגנת-פרטיות (RLS): כל משתמש רואה ויכול לערוך רק את השורות שלו.
-- לטבלאות ששייכות לטיול, ה-insert/update גם מוודאים שהטיול עצמו שייך
-- לאותו משתמש (לא ניתן "לתלות" שורה על טיול של מישהו אחר), וכשיש הפניה
-- לכרטיס/הזמנה (card_id / booking_id) — שגם הם שייכים לאותו משתמש ולאותו
-- טיול.
--
-- (select auth.uid()) ולא auth.uid() ישירות — כך Postgres מחשב את הערך פעם
-- אחת לשאילתה ולא פעם לכל שורה (המלצת הביצועים של Supabase).
-- "to authenticated" — משתמש אנונימי לא נכנס לבדיקה בכלל.
--
-- הקובץ בטוח להרצה חוזרת: כל policy נמחקת (אם קיימת) ונוצרת מחדש.
-- ============================================================================

do $$
declare
  trip_scoped_tables text[] := array[
    'dp_wallet_settings', 'dp_wallet_balances', 'dp_wallet_cards',
    'dp_wallet_expenses', 'dp_wallet_additions', 'dp_wallet_conversions',
    'dp_wallet_deposits', 'dp_trip_stops', 'dp_trip_activities', 'dp_bookings',
    'dp_packing_lists', 'dp_tracker_lists'
  ];
  global_tables text[] := array[
    'dp_trips', 'dp_documents', 'dp_profile', 'dp_settings', 'dp_custom_categories', 'dp_import_log'
  ];
  owner_check constant text := 'user_id = (select auth.uid())';
  trip_check constant text := 'trip_id in (select id from dp_trips where user_id = (select auth.uid()))';
  -- %1$I = שם הטבלה החיצונית. חובה לסייג את trip_id בשמה: בתוך תת-השאילתה
  -- "trip_id" לבדו היה נקשר לעמודה של c/b עצמם, והבדיקה הייתה תמיד אמת.
  card_check constant text :=
    '%1$I.card_id is null or exists (select 1 from dp_wallet_cards c where c.id = %1$I.card_id and c.trip_id = %1$I.trip_id and c.user_id = (select auth.uid()))';
  booking_check constant text :=
    '%1$I.booking_id is null or exists (select 1 from dp_bookings b where b.id = %1$I.booking_id and b.trip_id = %1$I.trip_id and b.user_id = (select auth.uid()))';
  write_check text;
  t text;
  action text;
begin
  foreach t in array trip_scoped_tables || global_tables loop
    execute format('alter table %I enable row level security', t);
    foreach action in array array['select', 'insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on %I', t || '_' || action, t);
    end loop;

    write_check := owner_check;
    if t = any (trip_scoped_tables) then
      write_check := write_check || ' and ' || trip_check;
    end if;
    if t in ('dp_wallet_expenses', 'dp_wallet_deposits') then
      write_check := write_check || ' and (' || format(card_check, t) || ')';
    end if;
    if t = 'dp_wallet_deposits' then
      write_check := write_check || ' and (' || format(booking_check, t) || ')';
    end if;

    execute format('create policy %I on %I for select to authenticated using (%s)', t || '_select', t, owner_check);
    execute format('create policy %I on %I for insert to authenticated with check (%s)', t || '_insert', t, write_check);
    execute format('create policy %I on %I for update to authenticated using (%s) with check (%s)', t || '_update', t, owner_check, write_check);
    execute format('create policy %I on %I for delete to authenticated using (%s)', t || '_delete', t, owner_check);
  end loop;
end $$;

-- ============================================================================
-- אחסון תמונות: 3 "תיקיות" פרטיות. כל קובץ נשמר תחת נתיב שמתחיל במזהה
-- המשתמש עצמו (למשל <user_id>/<file>), וה-policy מוודאת שרק הבעלים יכול
-- לגשת אליו.
-- ============================================================================

insert into storage.buckets (id, name, public)
values ('dp-receipts', 'dp-receipts', false),
       ('dp-documents', 'dp-documents', false),
       ('dp-profile-photos', 'dp-profile-photos', false)
on conflict (id) do nothing;

drop policy if exists dp_receipts_owner on storage.objects;
create policy dp_receipts_owner on storage.objects for all to authenticated
  using (bucket_id = 'dp-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'dp-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists dp_documents_owner on storage.objects;
create policy dp_documents_owner on storage.objects for all to authenticated
  using (bucket_id = 'dp-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'dp-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists dp_profile_photos_owner on storage.objects;
create policy dp_profile_photos_owner on storage.objects for all to authenticated
  using (bucket_id = 'dp-profile-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'dp-profile-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ============================================================================
-- סוף. אחרי ההרצה: select count(*) from dp_trips; אמור להחזיר 0 בלי שגיאה.
-- ============================================================================

-- ############################################################################
-- ## חלק ב' (2026-12-17): סנכרון ענן "מראה מפתח-ערך" + שיתוף טיול בקישור   ##
-- ############################################################################
-- זה החלק שהקוד הנוכחי משתמש בו בפועל (app/cloud-sync/*). הטבלאות
-- היחסיות dp_* שלמעלה ישנות ביחס למבני-הנתונים הנוכחיים ואינן בשימוש —
-- נשארות בקובץ רק כדי לא לשבור מסד שכבר הריץ אותן.
-- אידמפוטנטי: מותר להריץ שוב ושוב (if not exists / or replace / drop policy if exists).
--
-- בדיקת-תקינות אחרי ההרצה (אמורות לרוץ בלי שגיאה):
--   select count(*) from public.dp_user_kv;
--   select public.get_shared_trip(repeat('x', 43));   -- מחזיר null
--   select public.dp_kv_upsert('[]'::jsonb);           -- מחזיר {}
-- ############################################################################

-- ============================== dp_user_kv ==============================
-- שורה לכל מפתח localStorage מסונכרן של המשתמש. updated_at נקבע ע"י
-- הלקוח (זמן השינוי במכשיר), deleted = מחיקה (tombstone), is_default =
-- ערך שנוצר במכשיר כברירת-מחדל ולא נערך (לעולם לא דורס ערך אמיתי).

create table if not exists public.dp_user_kv (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (char_length(key) between 1 and 300 and key like 'design-preview-%'),
  value jsonb,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  primary key (user_id, key),
  -- מגבלת גודל לשורה (~2MB) — מונעת ניצול-לרעה; ערכים אמיתיים קטנים בהרבה.
  constraint dp_user_kv_value_size check (value is null or octet_length(value::text) <= 2000000)
);
-- נוסף 2026-12-17 (לטבלה שכבר נוצרה בהרצה קודמת).
alter table public.dp_user_kv add column if not exists is_default boolean not null default false;

alter table public.dp_user_kv enable row level security;

drop policy if exists dp_user_kv_select_own on public.dp_user_kv;
create policy dp_user_kv_select_own on public.dp_user_kv for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists dp_user_kv_insert_own on public.dp_user_kv;
create policy dp_user_kv_insert_own on public.dp_user_kv for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists dp_user_kv_update_own on public.dp_user_kv;
create policy dp_user_kv_update_own on public.dp_user_kv for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists dp_user_kv_delete_own on public.dp_user_kv;
create policy dp_user_kv_delete_own on public.dp_user_kv for delete to authenticated
  using ((select auth.uid()) = user_id);

-- מגבלת כמות לכל משתמש: עד 5,000 מפתחות (כולל מחיקות) ועד 20MB בסך הכול.
-- מחיקה (tombstone) תמיד מותרת — היא רק מקטינה את הנפח, וכך גם "מחיקת כל
-- הנתונים" זולה. אבל מחיקה תמיד ריקה: הטריגר מאפס את הערך, כך ש-insert/update
-- ישיר דרך REST עם deleted=true וערך של 2MB לא עוקף את המכסה (security.md, H2).
-- השגיאה מתחילה ב-dp_quota_exceeded — הלקוח מציג הודעה בעברית.
create or replace function public.dp_user_kv_quota()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_keys integer;
  v_bytes bigint;
begin
  if new.deleted then
    new.value := null;
    new.is_default := false;
    return new;
  end if;
  -- נעילה למשתמש — כתיבות מקבילות לא יעברו יחד את המכסה (כמו במכסת השיתופים).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('dp_user_kv_quota:' || new.user_id::text));
  select count(*), coalesce(sum(octet_length(coalesce(k.value::text, ''))), 0)
    into v_keys, v_bytes
  from public.dp_user_kv as k
  where k.user_id = new.user_id and k.key <> new.key;
  if v_keys + 1 > 5000 then
    raise exception 'dp_quota_exceeded: too many keys (max 5000)';
  end if;
  if v_bytes + octet_length(coalesce(new.value::text, '')) > 20000000 then
    raise exception 'dp_quota_exceeded: total size over 20MB';
  end if;
  return new;
end;
$$;

drop trigger if exists dp_user_kv_quota on public.dp_user_kv;
create trigger dp_user_kv_quota before insert or update on public.dp_user_kv
  for each row execute function public.dp_user_kv_quota();

-- שכבה שנייה מעבר לטריגר: אילוץ שמחיקה ריקה. קודם מנקים מחיקות ישנות עם
-- תוכן (אם נכתבו לפני התיקון), כדי שהאילוץ ייווצר נקי. בטוח להרצה חוזרת.
update public.dp_user_kv set value = null where deleted and value is not null;
alter table public.dp_user_kv drop constraint if exists dp_user_kv_tombstone_empty;
alter table public.dp_user_kv add constraint dp_user_kv_tombstone_empty check (not deleted or value is null);

-- דחיפה במנה אחת. שורה נכתבת רק אם: היא אמיתית והקיימת ברירת-מחדל (ברירת-
-- מחדל לעולם לא גוברת על ערך אמיתי, בכל כיוון), או שזמנה לא ישן מהקיימת ואין
-- כאן ברירת-מחדל שמנסה לדרוס ערך אמיתי/מחיקה. מחזירה את המפתחות שנכתבו בפועל —
-- הלקוח ממזג מחדש את מה שנדחה (מכשיר אחר כתב באמצע), במקום לאבד אותו בשקט.
-- security invoker — RLS של הטבלה חל כרגיל, ו-user_id נלקח תמיד מה-session.
-- drop: סוג ההחזרה השתנה (integer → text[]), ו-create or replace לא מאפשר זאת.
drop function if exists public.dp_kv_upsert(jsonb);
create function public.dp_kv_upsert(p_rows jsonb)
returns text[]
language sql
security invoker
set search_path = ''
as $$
  with input as (
    select distinct on (r->>'key')
      r->>'key' as key,
      case when coalesce((r->>'deleted')::boolean, false) then null else r->'value' end as value,
      (r->>'updated_at')::timestamptz as updated_at,
      coalesce((r->>'deleted')::boolean, false) as deleted,
      coalesce((r->>'is_default')::boolean, false) and not coalesce((r->>'deleted')::boolean, false) as is_default
    from jsonb_array_elements(p_rows) as r
    order by r->>'key', (r->>'updated_at')::timestamptz desc
  ), written as (
    insert into public.dp_user_kv as t (user_id, key, value, updated_at, deleted, is_default)
    select (select auth.uid()), key, value, updated_at, deleted, is_default from input
    on conflict (user_id, key) do update
      set value = excluded.value, updated_at = excluded.updated_at, deleted = excluded.deleted, is_default = excluded.is_default
      where (t.is_default and not excluded.is_default)
         or (excluded.updated_at >= t.updated_at and (t.is_default or not excluded.is_default))
    returning t.key
  )
  select coalesce(array_agg(key), '{}'::text[]) from written;
$$;

revoke all on function public.dp_kv_upsert(jsonb) from public, anon;
grant execute on function public.dp_kv_upsert(jsonb) to authenticated;

-- ============================== dp_shared_trips ==============================
-- תמונת-מצב מסוננת של טיול (ר' app/cloud-sync/share.ts — בלי כסף, מספרי
-- אישור, טלפונים, הערות ומסמכים). הבעלים מנהל את השורות שלו; הציבור קורא
-- רק דרך get_shared_trip לפי טוקן מדויק — אין שום policy ל-anon על הטבלה.

create table if not exists public.dp_shared_trips (
  token text primary key check (char_length(token) between 32 and 128 and token ~ '^[A-Za-z0-9_-]+$'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trip_id text not null check (char_length(trip_id) between 1 and 200),
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  revoked boolean not null default false,
  constraint dp_shared_trips_snapshot_size check (octet_length(snapshot::text) <= 1000000)
);
-- תוקף לקישור (נוסף 2026-12-17). הלקוח קובע 90 יום ומחדש בכל עדכון תוכן;
-- הטריגר מגביל ל-180 יום לכל היותר. קישור שפג תוקפו לא נקרא ב-get_shared_trip.
alter table public.dp_shared_trips add column if not exists expires_at timestamptz not null default (now() + interval '90 days');

create or replace function public.dp_shared_trips_clamp_expiry()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.expires_at := least(coalesce(new.expires_at, now() + interval '90 days'), now() + interval '180 days');
  return new;
end;
$$;

drop trigger if exists dp_shared_trips_clamp_expiry on public.dp_shared_trips;
create trigger dp_shared_trips_clamp_expiry before insert or update on public.dp_shared_trips
  for each row execute function public.dp_shared_trips_clamp_expiry();
create index if not exists dp_shared_trips_owner_trip on public.dp_shared_trips (user_id, trip_id) where not revoked;

-- מגבלת קישורים למשתמש: עד 50 שורות (כל שורה עד 1MB → עד ~50MB למשתמש).
-- לפני הספירה נמחקים הקישורים של המשתמש שבוטלו או שפג תוקפם — כך משתמש רגיל
-- לא נחסם בגלל קישורים ישנים, ותוקף לא יכול לעקוף את המגבלה עם expires_at
-- בעבר. נעילה לפי משתמש (advisory, עד סוף הטרנזקציה) מונעת מרוץ בין
-- הכנסות מקבילות. security invoker — RLS חל, אז נמחקות רק שורות של המשתמש.
-- (security.md, H2)
create or replace function public.dp_shared_trips_quota()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_links integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('dp_shared_trips_quota:' || new.user_id::text));
  delete from public.dp_shared_trips as s
  where s.user_id = new.user_id and (s.revoked or s.expires_at <= now());
  select count(*) into v_links from public.dp_shared_trips as s where s.user_id = new.user_id;
  if v_links + 1 > 50 then
    raise exception 'dp_quota_exceeded: too many share links (max 50)';
  end if;
  return new;
end;
$$;

drop trigger if exists dp_shared_trips_quota on public.dp_shared_trips;
create trigger dp_shared_trips_quota before insert on public.dp_shared_trips
  for each row execute function public.dp_shared_trips_quota();

alter table public.dp_shared_trips enable row level security;

drop policy if exists dp_shared_trips_select_own on public.dp_shared_trips;
create policy dp_shared_trips_select_own on public.dp_shared_trips for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists dp_shared_trips_insert_own on public.dp_shared_trips;
create policy dp_shared_trips_insert_own on public.dp_shared_trips for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists dp_shared_trips_update_own on public.dp_shared_trips;
create policy dp_shared_trips_update_own on public.dp_shared_trips for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists dp_shared_trips_delete_own on public.dp_shared_trips;
create policy dp_shared_trips_delete_own on public.dp_shared_trips for delete to authenticated
  using ((select auth.uid()) = user_id);

-- קריאה ציבורית: רק snapshot, רק לטוקן מדויק ותקין שלא בוטל ושלא פג תוקפו. security
-- definer כדי לעקוף RLS בצורה מבוקרת (ולא לפתוח select ל-anon על הטבלה,
-- שהיה מאפשר למנות את כל הטיולים המשותפים).
create or replace function public.get_shared_trip(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select s.snapshot
  from public.dp_shared_trips as s
  where char_length(p_token) between 32 and 128
    and s.token = p_token
    and not s.revoked
    and s.expires_at > now()
  limit 1;
$$;

revoke all on function public.get_shared_trip(text) from public;
grant execute on function public.get_shared_trip(text) to anon, authenticated;

-- "מחיקת כל הנתונים" (מסך עוד → הגדרות): כל השורות של המשתמש הופכות
-- למחיקות — גם מפתחות שקיימים רק בענן — כך שהמחיקה מגיעה לכל המכשירים
-- ושום דבר לא "חוזר" בסנכרון הבא. הזמן תמיד אחרי הזמן הקיים (גם אם שעון של
-- מכשיר אחר מקדים). קישורי השיתוף נמחקים לגמרי.
create or replace function public.dp_kv_delete_all()
returns integer
language sql
security invoker
set search_path = ''
as $$
  with kv as (
    update public.dp_user_kv
      set value = null, deleted = true, is_default = false,
          updated_at = greatest(now(), updated_at + interval '1 millisecond')
    where user_id = (select auth.uid()) and not deleted
    returning 1
  ), shares as (
    delete from public.dp_shared_trips where user_id = (select auth.uid())
    returning 1
  )
  select ((select count(*) from kv) + 0 * (select count(*) from shares))::integer;
$$;

revoke all on function public.dp_kv_delete_all() from public, anon;
grant execute on function public.dp_kv_delete_all() to authenticated;

-- "מחיקת החשבון" (מסך עוד → הגדרות): מוחק את המשתמש המחובר עצמו בלבד.
-- כל הטבלאות מפנות ל-auth.users עם on delete cascade, כך שהגיבוי בענן
-- וקישורי השיתוף נמחקים יחד איתו. security definer — כי למשתמש רגיל אין
-- הרשאה ל-auth.users; הפונקציה לא מקבלת פרמטרים ופועלת רק על auth.uid(),
-- כך שאי אפשר למחוק דרכה משתמש אחר. בלי מפתח service_role בשום מקום.
create or replace function public.dp_delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- אימות מחדש: נדרשת כניסה בסיסמה ב-10 הדקות האחרונות (amr נשמר גם
  -- ברענון אסימון, כך שעוגייה גנובה ישנה לא מספיקה כדי למחוק את החשבון).
  if not exists (
    select 1 from pg_catalog.jsonb_array_elements(coalesce((select auth.jwt()) -> 'amr', '[]'::jsonb)) as a(v)
    where (a.v ->> 'timestamp')::bigint > extract(epoch from pg_catalog.now())::bigint - 600
  ) then
    raise exception 'reauthentication required' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.dp_delete_my_account() from public, anon;
grant execute on function public.dp_delete_my_account() to authenticated;

-- ############################################################################
-- סוף חלק ב'.
-- ############################################################################

-- ============================== dp_ai_usage ==============================
-- מכסה יומית לזיהוי קבלות חכם (שירות בתשלום לפי שימוש). נספרת כאן ולא בזיכרון
-- השרת — כדי שתחזיק גם כשיש כמה מופעי שרת ואחרי הפעלה מחדש. מכסה לכל משתמש
-- וגם מכסה כוללת לכל המשתמשים יחד (הגנה על החשבונית מפני חשבונות רבים).
-- אין שום הרשאת גישה ישירה לטבלה — רק דרך הפונקציה, שפועלת על auth.uid().
create table if not exists public.dp_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  primary key (user_id, day)
);
alter table public.dp_ai_usage enable row level security;
revoke all on public.dp_ai_usage from public, anon, authenticated;

create or replace function public.dp_ai_quota_take(p_user_limit integer, p_global_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  today date := (pg_catalog.now() at time zone 'utc')::date;
  used integer;
  total integer;
begin
  if uid is null then
    return false;
  end if;
  -- נעילה ליום — שתי סריקות במקביל לא יעברו יחד את המכסה.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('dp_ai_quota:' || today::text));
  select coalesce(sum(calls), 0) into total from public.dp_ai_usage where day = today;
  select calls into used from public.dp_ai_usage where user_id = uid and day = today;
  -- התקרות קבועות כאן: גם קריאה ישירה עם מספרים גדולים לא עוקפת אותן.
  if coalesce(used, 0) >= least(p_user_limit, 50) or total >= least(p_global_limit, 2000) then
    return false;
  end if;
  insert into public.dp_ai_usage (user_id, day, calls) values (uid, today, 1)
    on conflict (user_id, day) do update set calls = public.dp_ai_usage.calls + 1;
  return true;
end;
$$;

revoke all on function public.dp_ai_quota_take(integer, integer) from public, anon;
grant execute on function public.dp_ai_quota_take(integer, integer) to authenticated;

-- ============================== ניקוי יומי ==============================
-- קישורי שיתוף שבוטלו או שפג תוקפם כבר לא נגישים לאף אחד, אבל תמונת-המצב
-- שלהם נשארת בשרת עד שהבעלים יוצר קישור חדש (dp_shared_trips_quota). כאן
-- הם נמחקים פעם ביום לכל המשתמשים, וגם רישומי מכסת הזיהוי החכם בני יותר
-- מ-30 יום. הפונקציה לא נגישה ללקוחות — רק למשימה המתוזמנת (pg_cron).
create or replace function public.dp_daily_cleanup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.dp_shared_trips where revoked or expires_at <= now();
  delete from public.dp_ai_usage where day < (now() at time zone 'utc')::date - 30;
end;
$$;

revoke all on function public.dp_daily_cleanup() from public, anon, authenticated;

-- תזמון: רק אם ההרחבה pg_cron זמינה (ב-Supabase היא זמינה גם בחינמי).
-- אידמפוטנטי — משימה קיימת באותו שם מוחלפת.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'dp-daily-cleanup';
    perform cron.schedule('dp-daily-cleanup', '17 3 * * *', 'select public.dp_daily_cleanup()');
  else
    raise notice 'pg_cron אינו זמין — הניקוי היומי לא תוזמן (הקישורים עדיין נמחקים ביצירת קישור חדש).';
  end if;
end
$cron$;
