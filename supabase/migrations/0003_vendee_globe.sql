-- Offing : Vendée Globe par étapes (édition mensuelle)
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run
-- Les chronos des étapes vont dans bests (day = 1er du mois de l'édition, course = vg1…vg5, cls = imoca).

-- Palmarès : podium au cumulé des 5 étapes de chaque édition, archivé par le cron le mois suivant
create table if not exists public.vg_podiums (
  edition     date not null,
  rank        smallint not null check (rank between 1 and 3),
  player_id   uuid references public.players(id) on delete set null,
  name        text not null,
  time_s      integer not null check (time_s > 0),
  created_at  timestamptz not null default now(),
  primary key (edition, rank)
);
create index if not exists vg_podiums_player on public.vg_podiums (player_id, rank);
alter table public.vg_podiums enable row level security;
revoke all on public.vg_podiums from anon, authenticated;

-- Ménage : une édition du Vendée Globe dure un mois (clé = 1er du mois) → chronos gardés 70 jours, journaux 45 jours
create or replace function public.purge_old(p_keep_days integer default 30)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update bests set log = null where log is not null and course not like 'vg%' and day < current_date - 14;
  update bests set log = null where log is not null and course like 'vg%' and day < current_date - 45;
  delete from bests where (course not like 'vg%' and day < current_date - p_keep_days)
                       or (course like 'vg%' and day < current_date - 70);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.purge_old from public, anon, authenticated;
