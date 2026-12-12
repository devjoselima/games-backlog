-- Etapa 1 (Segurança): Revoga acessos residuais de `anon` e restringe
-- `public.trofeus_anuais` apenas ao próprio usuário autenticado (multi-usuário seguro).

REVOKE ALL ON public.trofeus_anuais FROM anon;
REVOKE ALL ON public.jogos FROM anon;
REVOKE ALL ON public.users FROM anon;

DROP POLICY IF EXISTS "Troféus anuais visíveis para todos" ON public.trofeus_anuais;
DROP POLICY IF EXISTS "Usuários veem seus próprios troféus anuais" ON public.trofeus_anuais;
DROP POLICY IF EXISTS "Usuários autenticados podem apagar seus troféus anuais" ON public.trofeus_anuais;

CREATE POLICY "Usuários veem seus próprios troféus anuais"
  ON public.trofeus_anuais FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Usuários autenticados podem apagar seus troféus anuais"
  ON public.trofeus_anuais FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
