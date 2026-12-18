-- Offing : course en temps réel (Brest → La Corogne) — inscriptions, ordres datés, journal de pilote, positions calculées toutes les 5 min
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run
-- Accès : uniquement via la fonction Vercel /api/race (clé secrète). RLS activée sans policy = aucun accès avec la clé publique.

-- Une édition de course. status : open (inscriptions) → running (après le départ) → closed (ligne fermée)
create table if not exists public.rt_races (
  id          text primary key,
  course      text not null,
  cls         text not null,
  ver         integer not null,               -- version du moteur de la course (RT_VER du jeu)
  start_at    timestamptz not null,
  closes_at   timestamptz,                    -- fermeture de la ligne (null = pas encore fixée)
  places      integer not null default 150,
  status      text not null default 'open' check (status in ('open', 'running', 'closed')),
  tick_until  timestamptz,                    -- calcul en cours jusqu'à cette heure (évite deux calculs simultanés)
  created_at  timestamptz not null default now()
);

-- Inscrits ('in') et liste d'attente ('wait', par ordre d'inscription) ; réserve d'ordres anti-spam par joueur
create table if not exists public.rt_entries (
  race_id        text not null references public.rt_races(id) on delete cascade,
  player_id      uuid not null references public.players(id) on delete cascade,
  status         text not null check (status in ('in', 'wait')),
  joined_at      timestamptz not null default now(),
  seq            bigserial,                   -- ordre d'inscription (départage la liste d'attente)
  kit            jsonb,                       -- 3 voiles choisies avant le départ
  journal        jsonb,                       -- journal de pilote tel qu'affiché dans le jeu
  journal_at     timestamptz,
  tokens         real not null default 6,     -- réserve d'ordres : 6 au plus, +1 toutes les 10 s
  tokens_at      timestamptz not null default now(),
  strikes        integer not null default 0,  -- dépassements dans la fenêtre de 10 min
  strike_at      timestamptz,
  blocked_until  timestamptz,                 -- ordres bloqués 5 min après 3 dépassements
  primary key (race_id, player_id)
);
create index if not exists rt_entries_wait on public.rt_entries (race_id, status, seq);

-- Inscriptions et désinscriptions (5 par heure au plus)
create table if not exists public.rt_changes (
  race_id    text not null,
  player_id  uuid not null,
  at         timestamptz not null default now()
);
create index if not exists rt_changes_recent on public.rt_changes (player_id, race_id, at);

-- Ordres datés par le serveur, en secondes de course. source : live (jeu ouvert) ou journal (points programmés)
create table if not exists public.rt_orders (
  id          bigserial primary key,
  race_id     text not null references public.rt_races(id) on delete cascade,
  player_id   uuid not null references public.players(id) on delete cascade,
  t           integer not null,
  kind        text not null check (kind in ('c', 'm', 'x')),
  data        jsonb,
  source      text not null check (source in ('live', 'journal')),
  created_at  timestamptz not null default now()
);
create index if not exists rt_orders_t on public.rt_orders (race_id, t);
create index if not exists rt_orders_player on public.rt_orders (race_id, player_id, source, t);

-- Dernier état calculé de chaque bateau (+ trace : un point toutes les 10 min de course)
create table if not exists public.rt_states (
  race_id     text not null references public.rt_races(id) on delete cascade,
  player_id   uuid not null references public.players(id) on delete cascade,
  t           integer not null,
  state       jsonb not null,
  finished    boolean not null default false,
  finish_s    integer,
  pens        integer not null default 0,
  dtf         real,
  trace       jsonb not null default '[]'::jsonb,
  updated_at  timestamptz not null default now(),
  primary key (race_id, player_id)
);

-- Flotte servie au jeu et à la carto live (une ligne par course, réécrite à chaque calcul)
create table if not exists public.rt_fleet (
  race_id  text primary key references public.rt_races(id) on delete cascade,
  t        integer not null,
  at       timestamptz not null,
  boats    jsonb not null
);

alter table public.rt_races   enable row level security;
alter table public.rt_entries enable row level security;
alter table public.rt_changes enable row level security;
alter table public.rt_orders  enable row level security;
alter table public.rt_states  enable row level security;
alter table public.rt_fleet   enable row level security;
revoke all on public.rt_races, public.rt_entries, public.rt_changes, public.rt_orders, public.rt_states, public.rt_fleet from anon, authenticated;

-- ---- Inscription : place libre → 'in', sinon liste d'attente. Course verrouillée le temps de l'inscription (pas de 151e place) ----
create or replace function public.rt_join(p_race text, p_player uuid, p_kit jsonb, p_now timestamptz)
returns table (status text, pos integer)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r record; cur record; n integer; ch integer;
begin
  select * into r from rt_races where id = p_race for update;
  if not found then raise exception 'course inconnue' using errcode = 'RT002'; end if;
  if r.status <> 'open' or p_now >= r.start_at then raise exception 'inscriptions fermées' using errcode = 'RT001'; end if;
  select * into cur from rt_entries e where e.race_id = p_race and e.player_id = p_player;
  if found then
    if p_kit is not null then update rt_entries e set kit = p_kit where e.race_id = p_race and e.player_id = p_player; end if;
    return query select cur.status, case when cur.status = 'wait' then (select count(*)::integer from rt_entries e where e.race_id = p_race and e.status = 'wait' and e.seq <= cur.seq) else 0 end;
    return;
  end if;
  select count(*) into ch from rt_changes c where c.race_id = p_race and c.player_id = p_player and c.at > p_now - interval '1 hour';
  if ch >= 5 then raise exception 'trop de changements' using errcode = 'RT003'; end if;
  insert into rt_changes (race_id, player_id, at) values (p_race, p_player, p_now);
  select count(*) into n from rt_entries e where e.race_id = p_race and e.status = 'in';
  if n < r.places then
    insert into rt_entries (race_id, player_id, status, joined_at, kit, tokens_at) values (p_race, p_player, 'in', p_now, p_kit, p_now);
    return query select 'in'::text, 0;
  else
    insert into rt_entries (race_id, player_id, status, joined_at, kit, tokens_at) values (p_race, p_player, 'wait', p_now, p_kit, p_now);
    return query select 'wait'::text, (select count(*)::integer from rt_entries e where e.race_id = p_race and e.status = 'wait');
  end if;
end $$;

-- ---- Désinscription avant le départ : la place libérée va au premier de la liste d'attente ----
create or replace function public.rt_leave(p_race text, p_player uuid, p_now timestamptz)
returns table (removed boolean, promoted uuid)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r record; st text; ch integer; pr uuid;
begin
  select * into r from rt_races where id = p_race for update;
  if not found then raise exception 'course inconnue' using errcode = 'RT002'; end if;
  if r.status <> 'open' or p_now >= r.start_at then raise exception 'inscriptions fermées' using errcode = 'RT001'; end if;
  if not exists (select 1 from rt_entries e where e.race_id = p_race and e.player_id = p_player) then return query select false, null::uuid; return; end if;
  select count(*) into ch from rt_changes c where c.race_id = p_race and c.player_id = p_player and c.at > p_now - interval '1 hour';
  if ch >= 5 then raise exception 'trop de changements' using errcode = 'RT003'; end if;
  insert into rt_changes (race_id, player_id, at) values (p_race, p_player, p_now);
  delete from rt_entries e where e.race_id = p_race and e.player_id = p_player returning e.status into st;
  if st = 'in' then
    select e.player_id into pr from rt_entries e where e.race_id = p_race and e.status = 'wait' order by e.seq limit 1 for update;
    if pr is not null then update rt_entries e set status = 'in' where e.race_id = p_race and e.player_id = pr; end if;
  end if;
  return query select true, pr;
end $$;

-- ---- Ordre du jeu ouvert : réserve de 6, +1 toutes les 10 s ; 3 dépassements en 10 min → ordres bloqués 5 min ----
create or replace function public.rt_order(p_race text, p_player uuid, p_t integer, p_kind text, p_data jsonb, p_now timestamptz)
returns table (ok boolean, retry integer)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare e record; tok real; st integer;
begin
  select * into e from rt_entries x where x.race_id = p_race and x.player_id = p_player for update;
  if not found or e.status <> 'in' then raise exception 'pas inscrit à cette course' using errcode = 'RT004'; end if;
  if e.blocked_until is not null and e.blocked_until > p_now then return query select false, ceil(extract(epoch from e.blocked_until - p_now))::integer; return; end if;
  tok := least(6, e.tokens + extract(epoch from p_now - e.tokens_at) / 10);
  if tok < 1 then
    st := case when e.strike_at is null or e.strike_at <= p_now - interval '10 minutes' then 1 else e.strikes + 1 end;
    update rt_entries x set tokens = tok, tokens_at = p_now, strikes = st, strike_at = case when st = 1 then p_now else e.strike_at end,
           blocked_until = case when st >= 3 then p_now + interval '5 minutes' else null end
     where x.race_id = p_race and x.player_id = p_player;
    return query select false, case when st >= 3 then 300 else ceil((1 - tok) * 10)::integer end; return;
  end if;
  update rt_entries x set tokens = tok - 1, tokens_at = p_now where x.race_id = p_race and x.player_id = p_player;
  insert into rt_orders (race_id, player_id, t, kind, data, source) values (p_race, p_player, p_t, p_kind, p_data, 'live');
  return query select true, 0;
end $$;

-- ---- Journal de pilote : un enregistrement toutes les 30 s au plus ; remplace les points programmés à partir de p_t ----
-- p_pts : [[t, kind, data], …] déjà validés par l'API (200 points au plus)
create or replace function public.rt_journal(p_race text, p_player uuid, p_t integer, p_pts jsonb, p_doc jsonb, p_now timestamptz)
returns table (ok boolean, retry integer)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare e record;
begin
  select * into e from rt_entries x where x.race_id = p_race and x.player_id = p_player for update;
  if not found or e.status <> 'in' then raise exception 'pas inscrit à cette course' using errcode = 'RT004'; end if;
  if e.journal_at is not null and e.journal_at > p_now - interval '30 seconds' then
    return query select false, ceil(30 - extract(epoch from p_now - e.journal_at))::integer; return;
  end if;
  delete from rt_orders o where o.race_id = p_race and o.player_id = p_player and o.source = 'journal' and o.t >= p_t;
  insert into rt_orders (race_id, player_id, t, kind, data, source)
    select p_race, p_player, (x->>0)::integer, x->>1, x->2, 'journal' from jsonb_array_elements(p_pts) x where (x->>0)::integer >= p_t;
  update rt_entries x set journal = p_doc, journal_at = p_now where x.race_id = p_race and x.player_id = p_player;
  return query select true, 0;
end $$;

-- ---- Calcul toutes les 5 min : réservation (un seul calcul à la fois), puis enregistrement en une fois ----
create or replace function public.rt_tick_begin(p_race text, p_now timestamptz)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update rt_races set tick_until = p_now + interval '3 minutes' where id = p_race and (tick_until is null or tick_until < p_now);
  return found;
end $$;

-- p_rows : [{p: joueur, t, s: état, f: arrivé, T: temps d'arrivée, pens, d: distance au but, tr: nouveaux points de trace}, …]
create or replace function public.rt_save(p_race text, p_rows jsonb, p_fleet jsonb, p_t integer, p_status text, p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare n integer;
begin
  insert into rt_states as s (race_id, player_id, t, state, finished, finish_s, pens, dtf, trace, updated_at)
    select p_race, (x->>'p')::uuid, (x->>'t')::integer, x->'s', coalesce((x->>'f')::boolean, false), (x->>'T')::integer, coalesce((x->>'pens')::integer, 0), (x->>'d')::real, coalesce(x->'tr', '[]'::jsonb), p_now
      from jsonb_array_elements(p_rows) x
  on conflict (race_id, player_id) do update
    set t = excluded.t, state = excluded.state, finished = excluded.finished, finish_s = excluded.finish_s, pens = excluded.pens, dtf = excluded.dtf,
        trace = s.trace || excluded.trace, updated_at = excluded.updated_at
    where s.t < excluded.t;            -- jamais de retour en arrière ni de trace en double
  get diagnostics n = row_count;
  insert into rt_fleet (race_id, t, at, boats) values (p_race, p_t, p_now, p_fleet)
    on conflict (race_id) do update set t = excluded.t, at = excluded.at, boats = excluded.boats where rt_fleet.t < excluded.t;
  update rt_races set tick_until = null, status = coalesce(p_status, status) where id = p_race;
  return n;
end $$;

revoke execute on function public.rt_join, public.rt_leave, public.rt_order, public.rt_journal, public.rt_tick_begin, public.rt_save from public, anon, authenticated;

-- ---- Première édition. start_at = 20 h (Paris) le jour de la course ; la date est à fixer, avec la même date dans RT_RACES du jeu ----
insert into public.rt_races (id, course, cls, ver, start_at, closes_at, places)
values ('brest-corogne-1', 'corogne', 'imoca', 1, '2027-01-15 19:00:00+00', '2027-01-17 19:00:00+00', 150)
on conflict (id) do nothing;

-- ---- Calcul toutes les 5 min, lancé par Supabase (sur l'offre Hobby, les tâches planifiées de Vercel ne tournent qu'une fois par jour) ----
-- À activer à la main quand la course approche : Database > Extensions → activer pg_cron et pg_net, puis exécuter
-- (remplacer <CRON_SECRET> par la valeur de la variable CRON_SECRET du projet Vercel) :
--
-- select cron.schedule('offing-rt-tick', '*/5 * * * *', $cron$
--   select net.http_post(
--     url := 'https://offing.vercel.app/api/race?a=tick',
--     headers := jsonb_build_object('authorization', 'Bearer <CRON_SECRET>', 'content-type', 'application/json'),
--     body := '{}'::jsonb, timeout_milliseconds := 60000);
-- $cron$);
--
-- Arrêt après la course : select cron.unschedule('offing-rt-tick');
