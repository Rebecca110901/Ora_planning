-- Ora Planning — configurare Supabase pentru notificări (etapa 2)
-- Rulează o singură dată în Supabase › SQL Editor.
-- ÎNAINTE de rulare: înlocuiește CODUL_TAU (jos) cu codul tău ORA_ACCESS_CODE.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Abonamentele de notificări ale dispozitivelor (iPhone, iPad)
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);

-- Notificările programate (calculate de aplicație din activitățile tale)
create table if not exists public.scheduled_notifications (
  key text primary key,
  fire_at timestamptz not null,
  title text not null,
  body text not null,
  url text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists scheduled_notifications_due on public.scheduled_notifications (fire_at) where sent_at is null;

-- Cheile de semnare a notificărilor (generate automat de server la prima folosire)
create table if not exists public.app_secrets (
  name text primary key,
  value text not null
);

-- Fără politici: tabelele sunt accesibile DOAR serverului (cheia secretă), nu din browser.
alter table public.push_subscriptions enable row level security;
alter table public.scheduled_notifications enable row level security;
alter table public.app_secrets enable row level security;

-- Curățenie: notificările trimise mai vechi de 14 zile se șterg zilnic.
select cron.schedule('ora-cleanup', '17 3 * * *', $$
  delete from public.scheduled_notifications where sent_at < now() - interval '14 days';
$$);

-- În fiecare minut: serverul Ora trimite notificările ajunse la scadență.
select cron.schedule('ora-push-dispatch', '* * * * *', $$
  select net.http_post(
    url := 'https://ora-planning.vercel.app/api/push/dispatch',
    headers := jsonb_build_object('content-type', 'application/json', 'x-ora-code', 'CODUL_TAU'),
    body := '{}'::jsonb
  );
$$);

-- Proiectele Supabase noi nu mai dau acces automat la tabelele create din SQL.
-- Doar serverul (cheia secretă = rolul service_role) are acces; aplicația publică nu.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.push_subscriptions, public.scheduled_notifications, public.app_secrets to service_role;

-- ===== Backup în cloud (etapa 6, pas 1) =====
create table if not exists public.backup_parts (
  rev text not null,
  part int not null,
  data text not null,
  created_at timestamptz not null default now(),
  primary key (rev, part)
);
create table if not exists public.backup_meta (
  id int primary key,
  rev text not null,
  total int not null,
  updated_at timestamptz not null,
  meta jsonb not null default '{}'::jsonb
);
alter table public.backup_parts enable row level security;
alter table public.backup_meta enable row level security;
grant select, insert, update, delete on public.backup_parts, public.backup_meta to service_role;
