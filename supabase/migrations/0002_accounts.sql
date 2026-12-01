-- Comptes joueurs : pseudo + mot de passe, sessions par appareil, livrée attachée au compte
alter table public.players
  add column if not exists pass_hash   text,                         -- scrypt$N$r$p$sel$empreinte (null = profil sans mot de passe)
  add column if not exists sessions    text[] not null default '{}', -- empreintes SHA-256 des jetons de connexion (un par appareil, 10 max)
  add column if not exists login_fails smallint not null default 0,  -- échecs de connexion consécutifs
  add column if not exists login_lock  timestamptz,                  -- connexion bloquée jusqu'à
  add column if not exists livery      jsonb,                        -- { liv: { classe: [traits] }, sails: { classe: { couleurs } } }
  add column if not exists livery_at   timestamptz;                  -- date de la dernière modification (côté joueur)
