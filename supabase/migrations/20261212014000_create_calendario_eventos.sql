CREATE TABLE IF NOT EXISTS public.calendario_eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  data_evento date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('release', 'play_plan')),
  is_dlc boolean NOT NULL DEFAULT false,
  titulo text NOT NULL,
  imagem text,
  igdb_id integer,
  jogo_id uuid REFERENCES public.jogos(id) ON DELETE SET NULL,
  plataforma text,
  tempo_estimado numeric(6,1),
  nota_lembrete text,
  concluido boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS calendario_eventos_user_data_idx
  ON public.calendario_eventos (user_id, data_evento);

REVOKE ALL ON public.calendario_eventos FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendario_eventos TO authenticated;
GRANT ALL ON public.calendario_eventos TO service_role;

ALTER TABLE public.calendario_eventos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuários veem seus próprios eventos do calendário" ON public.calendario_eventos;
DROP POLICY IF EXISTS "Usuários inserem seus próprios eventos do calendário" ON public.calendario_eventos;
DROP POLICY IF EXISTS "Usuários atualizam seus próprios eventos do calendário" ON public.calendario_eventos;
DROP POLICY IF EXISTS "Usuários apagam seus próprios eventos do calendário" ON public.calendario_eventos;

CREATE POLICY "Usuários veem seus próprios eventos do calendário"
  ON public.calendario_eventos FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Usuários inserem seus próprios eventos do calendário"
  ON public.calendario_eventos FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Usuários atualizam seus próprios eventos do calendário"
  ON public.calendario_eventos FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Usuários apagam seus próprios eventos do calendário"
  ON public.calendario_eventos FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS calendario_eventos_updated_at ON public.calendario_eventos;
CREATE TRIGGER calendario_eventos_updated_at
  BEFORE UPDATE ON public.calendario_eventos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
