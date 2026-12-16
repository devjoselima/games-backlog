import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { clearGamesLocalCache } from "@/lib/games";

/** Sessão do usuário atual: undefined enquanto carrega, null quando deslogado. */
export function useSessaoUsuario() {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const id = data.session?.user.id ?? null;
      if (!id) clearGamesLocalCache();
      setUserId(id);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id ?? null;
      if (event === "SIGNED_OUT" || !id) clearGamesLocalCache();
      setUserId(id);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return userId;
}
