-- Cenflix – plan oglądania (tylko dla zalogowanych)
-- Uruchom raz w Supabase: SQL Editor → New query → wklej całość → Run.
-- Można uruchomić ponownie: istniejące tabele i dane zostają, reguły dostępu są tworzone od nowa.

-- Plan użytkownika. Na razie strona używa jednego planu na konto, ale tabela pozwala na kilka.
create table if not exists public.plany (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nazwa       text not null default 'Mój plan',
  -- wspólne ustawienia planu: {"jakosc":0,"audio":false,"napisy":false,"bezReklam":false,"mam":["netflix"]}
  ustawienia  jsonb not null default '{}'::jsonb,
  utworzono   timestamptz not null default now(),
  zmieniono   timestamptz not null default now()
);
create index if not exists plany_user on public.plany (user_id);

-- Wpisy w planie: serial + zakres. Wznowienie tego samego serialu to kolejny wpis z tym samym serial_id.
create table if not exists public.plan_pozycje (
  id           uuid primary key default gen_random_uuid(),
  plan_id      uuid not null references public.plany (id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  serial_id    text not null,                       -- id serialu na stronie
  kolejnosc    integer not null default 0,          -- kolejność w planie (przeciąganie)
  od_sezon     integer not null default 1,
  od_odcinek   integer not null default 1,
  do_sezon     integer,                             -- null = domyślny zakres
  do_odcinek   integer,
  start        date,                                -- null = automatycznie, pierwsze wolne miejsce w planie
  profil       text not null default 'binging' check (profil in ('binging', 'daily', 'weekend', 'weekly')),
  sesja        integer not null default 4 check (sesja between 1 and 30),  -- odcinków na blok
  utworzono    timestamptz not null default now(),
  check ((do_sezon is null) = (do_odcinek is null))
);
create index if not exists plan_pozycje_plan on public.plan_pozycje (plan_id, kolejnosc);

-- Reguły dostępu: każdy widzi i zmienia tylko swoje plany.
alter table public.plany enable row level security;
alter table public.plan_pozycje enable row level security;

drop policy if exists "własne plany" on public.plany;
create policy "własne plany" on public.plany
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "własne pozycje" on public.plan_pozycje;
create policy "własne pozycje" on public.plan_pozycje
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.plany p where p.id = plan_id and p.user_id = auth.uid())
  );
