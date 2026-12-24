-- Offing : date de la première course temps réel Brest → La Corogne
-- Départ le lundi 4 janvier 2027 à 21 h (Paris) = 20 h UTC.
-- Fermeture de la ligne le mercredi 6 janvier 2027 à 15 h (Paris) = 42 h après le départ
-- (temps de référence 36 h 23 au routage conseillé × 1,15, arrondi).
-- Corrige aussi rt_save : après une panne, le rattrapage se fait en plusieurs appels au même pas de calcul ;
-- la flotte publique (carto live, bateaux en jeu) est maintenant réécrite à chaque appel, pas seulement au premier.
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run
update public.rt_races
   set start_at  = '2027-01-04 20:00:00+00',
       closes_at = '2027-01-06 14:00:00+00'
 where id = 'brest-corogne-1' and status = 'open';

-- (la date ne change que si la course n'a pas encore démarré)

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
    on conflict (race_id) do update set t = excluded.t, at = excluded.at, boats = excluded.boats where rt_fleet.t <= excluded.t; -- même pas de calcul : rattrapage en plusieurs appels après une panne
  update rt_races set tick_until = null, status = coalesce(p_status, status) where id = p_race;
  return n;
end $$;

revoke execute on function public.rt_save from public, anon, authenticated;

-- Vérification : doit afficher le départ et la fermeture ci-dessus
select id, status, start_at at time zone 'Europe/Paris' as depart_paris, closes_at at time zone 'Europe/Paris' as fermeture_paris
  from public.rt_races where id = 'brest-corogne-1';
