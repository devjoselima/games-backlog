ALTER TABLE public.jogos
  ADD COLUMN IF NOT EXISTS igdb_id integer;

CREATE INDEX IF NOT EXISTS jogos_user_igdb_id_idx
  ON public.jogos (user_id, igdb_id)
  WHERE igdb_id IS NOT NULL;
