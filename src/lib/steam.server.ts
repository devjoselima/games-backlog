import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getServerEnv } from "./igdb.server";

const STEAM_SYNC_COOLDOWN_MS = 20_000;
const steamSyncLastRunByUser = new Map<string, number>();

function normalizeName(name: string): string {
  let n = name.toLowerCase();
  n = n.replace(/grand theft auto/g, 'gta');
  n = n.replace(/\b(the|complete|edition|goty|remastered|director'?s\s*cut|full\s*burst|definitive)\b/g, '');
  n = n.replace(/\bpart\s+i\b/g, 'part 1');
  n = n.replace(/\bviii\b/g, '8');
  n = n.replace(/\bvii\b/g, '7');
  n = n.replace(/\bvi\b/g, '6');
  n = n.replace(/\biv\b/g, '4');
  n = n.replace(/\biii\b/g, '3');
  n = n.replace(/\bii\b/g, '2');
  n = n.replace(/\bv\b/g, '5');
  return n.replace(/[^a-z0-9]/g, '');
}

function normalizeMainTitle(name: string): string {
  const mainPart = name.split(/\s*[:–—]\s*|\s+-\s+/)[0] || name;
  return normalizeName(mainPart);
}

function extractNumbers(normalized: string): string {
  return (normalized.match(/\d+/g) || []).join(',');
}

function scoreMatch(localName: string, steamName: string): number {
  const normLocal = normalizeName(localName);
  const normSteam = normalizeName(steamName);
  if (!normLocal || !normSteam) return 0;
  if (normLocal === normSteam) return 100;

  const mainLocal = normalizeMainTitle(localName);
  const mainSteam = normalizeMainTitle(steamName);
  if (extractNumbers(mainLocal) !== extractNumbers(mainSteam)) {
    return 0;
  }

  if (mainLocal && mainSteam && mainLocal === mainSteam) {
    return 90 - Math.min(20, Math.abs(normLocal.length - normSteam.length));
  }

  if (
    normLocal.length > 3 &&
    normSteam.length > 3 &&
    (normSteam.includes(normLocal) || normLocal.includes(normSteam))
  ) {
    if (extractNumbers(normLocal) !== extractNumbers(normSteam)) return 0;
    const longer = normLocal.length >= normSteam.length ? normLocal : normSteam;
    const shorter = normLocal.length >= normSteam.length ? normSteam : normLocal;
    const idx = longer.indexOf(shorter);
    const nextChar = longer[idx + shorter.length];
    if (nextChar && /\d/.test(nextChar)) return 0;
    return 60 - Math.min(40, Math.abs(normLocal.length - normSteam.length));
  }
  return 0;
}

export type SyncResult = {
  id: string;
  horas_jogadas?: number;
  status?: string;
  steamName?: string;
  trofeus_obtidos?: number | null;
  trofeus_totais?: number | null;
};

export const syncSteamLibrary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: {
      steamId: string;
      localGames: {
        id: string;
        nome: string;
        status: string;
        horas_jogadas: number | null;
        trofeus_obtidos?: number | null;
        trofeus_totais?: number | null;
      }[];
    }) => {
      const steamId = String(input?.steamId ?? "").trim();
      if (!/^\d{17}$/.test(steamId)) {
        throw new Error("Steam ID inválido. Informe um SteamID64 com 17 dígitos.");
      }
      const localGames = Array.isArray(input?.localGames)
        ? input.localGames.slice(0, 500)
        : [];
      return { steamId, localGames };
    },
  )
  .handler(async ({ data, context }): Promise<SyncResult[]> => {
    const now = Date.now();
    const lastRun = steamSyncLastRunByUser.get(context.userId) ?? 0;
    const remainingMs = STEAM_SYNC_COOLDOWN_MS - (now - lastRun);
    if (remainingMs > 0) {
      const secs = Math.ceil(remainingMs / 1000);
      throw new Error(`Aguarde ${secs}s antes de sincronizar a Steam novamente.`);
    }
    steamSyncLastRunByUser.set(context.userId, now);

    const { steamId, localGames } = data;
    const apiKey = getServerEnv("STEAM_API_KEY");
    if (!apiKey) {
      steamSyncLastRunByUser.delete(context.userId);
      throw new Error("STEAM_API_KEY não configurada no servidor.");
    }

    const inputJson = encodeURIComponent(
      JSON.stringify({
        steamid: steamId,
        include_appinfo: true,
        include_played_free_games: true,
        include_free_sub: true,
        include_family_licenses: true,
        include_all_free_games: true,
        skip_unvetted_apps: false,
      }),
    );
    const ownedGamesRes = await fetch(
      `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(apiKey)}&input_json=${inputJson}`
    );
    
    if (!ownedGamesRes.ok) {
      throw new Error("Não foi possível acessar a biblioteca da Steam. Verifique se o Steam ID está correto e o perfil é Público.");
    }

    const ownedData = await ownedGamesRes.json();
    const steamGames = ownedData?.response?.games || [];
    if (steamGames.length === 0) return [];

    // Resolve os matches localmente primeiro e depois busca conquistas em lotes paralelos (I3)
    const matchedEntries: Array<{
      localGame: (typeof localGames)[number];
      match: { appid: number; name: string; playtime_forever: number };
    }> = [];

    for (const localGame of localGames) {
      const candidates = steamGames
        .filter((sg: any) => sg.name && scoreMatch(localGame.nome, sg.name) > 0)
        .sort(
          (a: any, b: any) =>
            scoreMatch(localGame.nome, b.name) -
            scoreMatch(localGame.nome, a.name),
        );
      const match = candidates[0];
      if (match) {
        matchedEntries.push({ localGame, match });
      }
    }

    const updates: SyncResult[] = [];
    const batchSize = 6;

    for (let i = 0; i < matchedEntries.length; i += batchSize) {
      const batch = matchedEntries.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async ({ localGame, match }): Promise<SyncResult | null> => {
          const horasJogadas = Math.floor(match.playtime_forever / 60);
          let novoStatus = localGame.status;
          let trofeusObtidos: number | null = localGame.trofeus_obtidos ?? null;
          let trofeusTotais: number | null = localGame.trofeus_totais ?? null;

          try {
            let achRes: Response | null = null;
            for (let attempt = 0; attempt <= 1; attempt++) {
              try {
                const res = await fetch(
                  `https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v0001/?appid=${match.appid}&key=${encodeURIComponent(apiKey)}&steamid=${encodeURIComponent(steamId)}`,
                  { signal: AbortSignal.timeout(8000) },
                );
                if (
                  (res.status === 429 || res.status >= 500) &&
                  attempt === 0
                ) {
                  await new Promise((r) => setTimeout(r, 500));
                  continue;
                }
                achRes = res;
                break;
              } catch {
                if (attempt === 0) {
                  await new Promise((r) => setTimeout(r, 500));
                }
              }
            }

            if (achRes && achRes.ok) {
              const achData = await achRes.json();
              const achievements = achData?.playerstats?.achievements || [];
              if (achievements.length > 0) {
                const unlocked = achievements.filter(
                  (a: any) => a.achieved === 1,
                ).length;
                trofeusObtidos = unlocked;
                trofeusTotais = achievements.length;
                if (
                  unlocked === achievements.length &&
                  novoStatus !== "Platinado"
                ) {
                  novoStatus = "Platinado";
                }
              }
            }
          } catch {
            // ignore individual game achievement fetch errors
          }

          // Skip if nothing changed
          if (
            horasJogadas === localGame.horas_jogadas &&
            novoStatus === localGame.status &&
            trofeusObtidos === (localGame.trofeus_obtidos ?? null) &&
            trofeusTotais === (localGame.trofeus_totais ?? null)
          ) {
            return null;
          }

          return {
            id: localGame.id,
            horas_jogadas: horasJogadas,
            status: novoStatus,
            steamName: match.name,
            trofeus_obtidos: trofeusObtidos,
            trofeus_totais: trofeusTotais,
          };
        }),
      );

      for (const item of batchResults) {
        if (item) updates.push(item);
      }
    }

    return updates;
  });
