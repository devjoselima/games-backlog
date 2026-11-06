-- Posição do jogo na fila de prioridade ("Minha fila") do backlog.
-- NULL = jogo não está na fila.
ALTER TABLE public.jogos ADD COLUMN IF NOT EXISTS fila_posicao integer;

CREATE INDEX IF NOT EXISTS jogos_user_fila_posicao_idx
  ON public.jogos (user_id, fila_posicao)
  WHERE fila_posicao IS NOT NULL;
