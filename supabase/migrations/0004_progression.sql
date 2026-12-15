-- Offing : progression (niveaux, succès, missions) et badge affiché dans les classements
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run
alter table public.players
  add column if not exists prog     jsonb,        -- progression du joueur (points, succès, compteurs, missions, collection), synchronisée entre appareils
  add column if not exists prog_at  timestamptz,  -- date de la dernière progression envoyée
  add column if not exists badge    jsonb;        -- { lv: niveau, st: étoiles de prestige, ti: titre choisi } montré à côté du pseudo
