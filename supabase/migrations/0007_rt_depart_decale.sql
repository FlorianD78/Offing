-- Offing : course temps réel, avant le premier départ (4 janvier 2027)
-- 1. Correctif : les points du journal « à l'endroit » (ordre 'p', lot 6) étaient refusés par la contrainte de rt_orders :
--    tout enregistrement de journal échouait. On autorise 'p'.
-- 2. Départ décalé : jusqu'à 2 h après le départ, un joueur peut encore s'inscrire s'il reste une place ;
--    son bateau quitte la ligne à start_t (secondes de course), son temps reste compté depuis le départ officiel.
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run

alter table public.rt_orders drop constraint if exists rt_orders_kind_check;
alter table public.rt_orders add constraint rt_orders_kind_check check (kind in ('c', 'm', 'x', 'p'));

alter table public.rt_entries add column if not exists start_t integer check (start_t is null or start_t >= 0);

drop function if exists public.rt_join(text, uuid, jsonb, timestamptz);
create or replace function public.rt_join(p_race text, p_player uuid, p_kit jsonb, p_now timestamptz, p_late_t integer default null)
returns table (status text, pos integer)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r record; cur record; n integer; ch integer;
begin
  select * into r from rt_races where id = p_race for update;
  if not found then raise exception 'course inconnue' using errcode = 'RT002'; end if;
  if r.status = 'closed' or (r.status <> 'open' and p_now < r.start_at) then raise exception 'inscriptions fermées' using errcode = 'RT001'; end if;
  -- course partie (statut open ou running) : départ décalé jusqu'à 2 h après le départ, s'il reste une place (pas de liste d'attente)
  if p_now >= r.start_at then
    if p_late_t is null or p_now >= r.start_at + interval '2 hours' then raise exception 'inscriptions fermées' using errcode = 'RT001'; end if;
    select * into cur from rt_entries e where e.race_id = p_race and e.player_id = p_player;
    if found then return query select cur.status, 0; return; end if;
    select count(*) into ch from rt_changes c where c.race_id = p_race and c.player_id = p_player and c.at > p_now - interval '1 hour';
    if ch >= 5 then raise exception 'trop de changements' using errcode = 'RT003'; end if;
    insert into rt_changes (race_id, player_id, at) values (p_race, p_player, p_now);
    select count(*) into n from rt_entries e where e.race_id = p_race and e.status = 'in';
    if n >= r.places then raise exception 'course complète' using errcode = 'RT005'; end if;
    insert into rt_entries (race_id, player_id, status, joined_at, kit, tokens_at, start_t) values (p_race, p_player, 'in', p_now, p_kit, p_now, p_late_t);
    return query select 'in'::text, 0;
    return;
  end if;
  if r.status <> 'open' then raise exception 'inscriptions fermées' using errcode = 'RT001'; end if;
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
revoke execute on function public.rt_join from public, anon, authenticated;

-- Vérification : doit afficher les 4 types d'ordre et la nouvelle colonne
select pg_get_constraintdef(oid) as types_ordre from pg_constraint where conname = 'rt_orders_kind_check';
select column_name from information_schema.columns where table_name = 'rt_entries' and column_name = 'start_t';
