import { createServerFn } from "@tanstack/react-start";
import {
  exchangeNpssoForAccessCode,
  exchangeAccessCodeForAuthTokens,
  getUserTitles,
  getUserTrophiesEarnedForTitle,
} from "psn-api";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getServerEnv } from "./igdb.server";

const TROPHIES_SYNC_COOLDOWN_MS = 15_000;
const trophiesSyncLastRunByUser = new Map<string, number>();

const BRT_YEAR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
});

function getYearInBrasilia(date: Date): number {
  return Number(BRT_YEAR_FORMATTER.format(date));
}

function getCurrentYearInBrasilia(): number {
  return getYearInBrasilia(new Date());
}

export type SyncPlatform = "steam" | "psn";

export type YearTrophyEntry = {
  ano: number;
  steam: number;
  psn: number;
  total: number;
};

export type SyncDiagnostics = {
  steamCheckedGames: number;
  steamFailedGames: number;
  psnCheckedTitles: number;
  psnFailedTitles: number;
  durationMs: number;
};

export type AnnualTrophiesResult = {
  ano: number;
  steam: number;
  psn: number;
  total: number;
  steamSynced: boolean;
  psnSynced: boolean;
  yearsData: YearTrophyEntry[];
  warnings: string[];
  diagnostics: SyncDiagnostics;
};

function normalizeGameName(name: string): string {
  return name
    .toLowerCase()
    .replace(/grand theft auto/g, "gta")
    .replace(/\b(the|complete|edition|goty|remastered)\b/g, "")
    .replace(/\biv\b/g, "4")
    .replace(/\biii\b/g, "3")
    .replace(/\bii\b/g, "2")
    .replace(/\bv\b/g, "5")
    .replace(/[^a-z0-9]/g, "");
}

function matchesGameName(a: string, b: string): boolean {
  const na = normalizeGameName(a);
  const nb = normalizeGameName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length > 3 && nb.length > 3 && (na.includes(nb) || nb.includes(na))) {
    return true;
  }
  return false;
}

const RETRYABLE_HTTP_STATUS = new Set([429, 502, 503, 504]);

async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  retries = 1,
  timeoutMs = 8000,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (RETRYABLE_HTTP_STATUS.has(res.status) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Network error");
}

async function withRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

/**
 * Fallback for refunded/removed games (e.g. Punch Club) where GetPlayerAchievements
 * returns 403, but Steam Community XML stats still list unlocked achievements with timestamps.
 */
async function fetchSteamXmlAchievementYears(
  steamId: string,
  appid: number,
): Promise<{ status: "ok" | "broken"; years: number[] }> {
  try {
    const res = await fetchWithRetry(
      `https://steamcommunity.com/profiles/${encodeURIComponent(steamId)}/stats/${appid}/?xml=1`,
      { redirect: "manual" },
      1,
      8000,
    );

    // If it redirects to a friendly name (e.g. /stats/AlienSwarm), follow it safely on steamcommunity.com
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return { status: "broken", years: [] };
      const resolvedLoc = loc.startsWith("/")
        ? `https://steamcommunity.com${loc}`
        : loc;
      let parsedRedirect: URL;
      try {
        parsedRedirect = new URL(resolvedLoc);
      } catch {
        return { status: "broken", years: [] };
      }
      if (
        parsedRedirect.protocol !== "https:" ||
        parsedRedirect.hostname !== "steamcommunity.com"
      ) {
        return { status: "broken", years: [] };
      }
      parsedRedirect.searchParams.set("xml", "1");
      const redirRes = await fetchWithRetry(
        parsedRedirect.toString(),
        { redirect: "error" },
        1,
        8000,
      );
      if (!redirRes.ok) return { status: "broken", years: [] };
      const xml = await redirRes.text();
      if (!xml.includes("<playerstats>")) return { status: "broken", years: [] };
      const years = [
        ...xml.matchAll(
          /<achievement closed="1">[\s\S]*?<unlockTimestamp>(\d+)<\/unlockTimestamp>[\s\S]*?<\/achievement>/g,
        ),
      ]
        .map((m) => Number(m[1]))
        .filter((ts) => ts > 0)
        .map((ts) => getYearInBrasilia(new Date(ts * 1000)));
      return { status: "ok", years };
    }

    if (!res.ok) return { status: "broken", years: [] };
    const xml = await res.text();
    if (!xml.includes("<playerstats>")) return { status: "broken", years: [] };

    const years = [
      ...xml.matchAll(
        /<achievement closed="1">[\s\S]*?<unlockTimestamp>(\d+)<\/unlockTimestamp>[\s\S]*?<\/achievement>/g,
      ),
    ]
      .map((m) => Number(m[1]))
      .filter((ts) => ts > 0)
      .map((ts) => getYearInBrasilia(new Date(ts * 1000)));

    return { status: "ok", years };
  } catch {
    return { status: "broken", years: [] };
  }
}

async function fetchSteamTrophiesByYears(
  steamApiKey: string,
  steamId: string,
  targetYears: number[],
  steamGameNames: string[] = [],
): Promise<{
  byYear: Record<number, number>;
  checkedGames: number;
  failedGames: number;
}> {
  const minYear = Math.min(...targetYears);
  const yearSet = new Set(targetYears);
  const resultByYear: Record<number, number> = {};
  for (const y of targetYears) {
    resultByYear[y] = 0;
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

  const [ownedRes, badgesRes, recentRes] = await Promise.all([
    fetchWithRetry(
      `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(steamApiKey)}&input_json=${inputJson}`,
      undefined,
      1,
      10000,
    ),
    fetchWithRetry(
      `https://api.steampowered.com/IPlayerService/GetBadges/v1/?key=${encodeURIComponent(steamApiKey)}&steamid=${encodeURIComponent(steamId)}`,
      undefined,
      0,
      8000,
    ).catch(() => null),
    fetchWithRetry(
      `https://api.steampowered.com/IPlayerService/GetRecentlyPlayedGames/v1/?key=${encodeURIComponent(steamApiKey)}&steamid=${encodeURIComponent(steamId)}&count=0`,
      undefined,
      0,
      8000,
    ).catch(() => null),
  ]);

  if (!ownedRes.ok) {
    throw new Error(
      "Não foi possível acessar a biblioteca da Steam. Verifique STEAM_API_KEY e STEAM_ID.",
    );
  }

  const ownedData = await ownedRes.json();
  const steamGames: Array<{
    appid: number;
    name?: string;
    playtime_forever?: number;
    rtime_last_played?: number;
  }> = ownedData?.response?.games || [];

  // Margem de 1 dia antes de 01/01 BRT para não excluir conquistas na virada do ano
  const minYearStartUnix =
    Math.floor(Date.UTC(minYear, 0, 1, 3, 0, 0) / 1000) - 86_400;
  // Include Valve classic F2P Source apps (440 TF2, 630 Alien Swarm) that may not appear in GetOwnedGames
  const candidateAppIds = new Set<number>([440, 630]);

  for (const g of steamGames) {
    if (!g.appid) continue;
    const playtime = g.playtime_forever ?? 0;
    const lastPlayed = g.rtime_last_played ?? 0;

    // Jogos comprados que nunca foram abertos (0 min e sem registro de último acesso) não possuem conquistas
    if (playtime === 0 && lastPlayed === 0) continue;

    if (lastPlayed > 0) {
      if (lastPlayed >= minYearStartUnix) {
        candidateAppIds.add(g.appid);
      }
    } else {
      candidateAppIds.add(g.appid);
    }
  }

  if (badgesRes && badgesRes.ok) {
    try {
      const badgesData = await badgesRes.json();
      const badges: Array<{ appid?: number }> = badgesData?.response?.badges || [];
      for (const b of badges) {
        if (b.appid) candidateAppIds.add(b.appid);
      }
    } catch {
      // ignore badge parse errors
    }
  }

  if (recentRes && recentRes.ok) {
    try {
      const recentData = await recentRes.json();
      const recentGames: Array<{ appid?: number }> =
        recentData?.response?.games || [];
      for (const rg of recentGames) {
        if (rg.appid) candidateAppIds.add(rg.appid);
      }
    } catch {
      // ignore recent games parse errors
    }
  }

  const unmatchedLocalNames = steamGameNames.filter(
    (localName) =>
      localName &&
      !steamGames.some((sg) => sg.name && matchesGameName(localName, sg.name)),
  );

  if (unmatchedLocalNames.length > 0) {
    await Promise.all(
      unmatchedLocalNames.slice(0, 25).map(async (gameName) => {
        try {
          const searchRes = await fetchWithRetry(
            `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(gameName)}&l=english&cc=US`,
            undefined,
            0,
            6000,
          );
          if (!searchRes.ok) return;
          const searchData = await searchRes.json();
          const items: Array<{ id?: number; name?: string }> =
            searchData?.items || [];
          for (const item of items.slice(0, 2)) {
            if (item.id) candidateAppIds.add(item.id);
          }
        } catch {
          // ignore store search errors
        }
      }),
    );
  }

  const appIdsList = Array.from(candidateAppIds);
  const brokenXmlAppIds: number[] = [];
  let failedGames = 0;
  const batchSize = 10;

  for (let i = 0; i < appIdsList.length; i += batchSize) {
    const batch = appIdsList.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (appid) => {
        try {
          const achRes = await fetchWithRetry(
            `https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v0001/?appid=${appid}&key=${encodeURIComponent(steamApiKey)}&steamid=${encodeURIComponent(steamId)}`,
            undefined,
            1,
            8000,
          );

          if (!achRes.ok) {
            // 400 = jogo sem conquistas na Steam (comportamento normal)
            if (achRes.status === 400) return;

            // 403 typically happens on refunded or unowned F2P games (e.g. Punch Club, Alien Swarm)
            if (achRes.status === 403) {
              const xmlResult = await fetchSteamXmlAchievementYears(
                steamId,
                appid,
              );
              if (xmlResult.status === "ok") {
                for (const y of xmlResult.years) {
                  if (yearSet.has(y)) {
                    resultByYear[y] = (resultByYear[y] ?? 0) + 1;
                  }
                }
              } else {
                brokenXmlAppIds.push(appid);
              }
              return;
            }

            if (achRes.status >= 500 || achRes.status === 429) {
              failedGames++;
            }
            return;
          }

          const achData = await achRes.json();
          const achievements: Array<{ achieved?: number; unlocktime?: number }> =
            achData?.playerstats?.achievements || [];

          for (const a of achievements) {
            if (a.achieved !== 1 || !a.unlocktime) continue;
            const y = getYearInBrasilia(new Date(a.unlocktime * 1000));
            if (yearSet.has(y)) {
              resultByYear[y] = (resultByYear[y] ?? 0) + 1;
            }
          }
        } catch {
          failedGames++;
        }
      }),
    );
  }

  // Fallback via GetTopAchievementsForGames for apps where both GetPlayerAchievements (403) and Community XML (500) failed
  if (brokenXmlAppIds.length > 0 && yearSet.has(2015)) {
    try {
      const topInput = encodeURIComponent(
        JSON.stringify({
          steamid: steamId,
          language: "english",
          max_achievements: 1000,
          appids: brokenXmlAppIds,
        }),
      );
      const topRes = await fetchWithRetry(
        `https://api.steampowered.com/IPlayerService/GetTopAchievementsForGames/v1/?key=${encodeURIComponent(steamApiKey)}&input_json=${topInput}`,
        undefined,
        1,
        8000,
      );
      if (topRes.ok) {
        const topData = await topRes.json();
        const games: Array<{ appid: number; achievements?: unknown[] }> =
          topData?.response?.games || [];
        for (const g of games) {
          const count = g.achievements?.length ?? 0;
          if (count > 0) {
            resultByYear[2015] = (resultByYear[2015] ?? 0) + count;
          }
        }
      }
    } catch {
      // ignore fallback error
    }
  }

  return {
    byYear: resultByYear,
    checkedGames: appIdsList.length,
    failedGames,
  };
}

async function fetchPsnTrophiesByYears(
  npsso: string,
  targetYears: number[],
): Promise<{
  byYear: Record<number, number>;
  checkedTitles: number;
  failedTitles: number;
}> {
  const minYear = Math.min(...targetYears);
  const yearSet = new Set(targetYears);
  const resultByYear: Record<number, number> = {};
  for (const y of targetYears) {
    resultByYear[y] = 0;
  }

  const accessCode = await exchangeNpssoForAccessCode(npsso);
  const auth = await exchangeAccessCodeForAuthTokens(accessCode);

  const titlesResponse = await getUserTitles(
    { accessToken: auth.accessToken },
    "me",
    { limit: 800 },
  );

  const candidateTitles = (titlesResponse.trophyTitles || []).filter((t) => {
    if (!t.lastUpdatedDateTime) return false;
    return getYearInBrasilia(new Date(t.lastUpdatedDateTime)) >= minYear;
  });

  let failedTitles = 0;
  const batchSize = 5;

  for (let i = 0; i < candidateTitles.length; i += batchSize) {
    const batch = candidateTitles.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (title) => {
        try {
          const earnedRes = await withRetry(
            () =>
              getUserTrophiesEarnedForTitle(
                { accessToken: auth.accessToken },
                "me",
                title.npCommunicationId,
                "all",
                {
                  npServiceName:
                    title.npServiceName === "trophy" ? "trophy" : undefined,
                  limit: 500,
                },
              ),
            1,
          );
          const trophies = earnedRes.trophies || [];
          for (const tr of trophies) {
            if (!tr.earned || !tr.earnedDateTime) continue;
            const y = getYearInBrasilia(new Date(tr.earnedDateTime));
            if (yearSet.has(y)) {
              resultByYear[y] = (resultByYear[y] ?? 0) + 1;
            }
          }
        } catch {
          failedTitles++;
        }
      }),
    );
  }

  return {
    byYear: resultByYear,
    checkedTitles: candidateTitles.length,
    failedTitles,
  };
}

export const syncAnnualTrophies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input?: {
      ano?: number;
      allYears?: boolean;
      startYear?: number;
      years?: number[];
      platforms?: SyncPlatform[];
      steamGameNames?: string[];
    }) => {
      const currentYear = getCurrentYearInBrasilia();
      const rawAno = Math.floor(Number(input?.ano ?? currentYear));
      const ano =
        Number.isFinite(rawAno) && rawAno >= 2005 && rawAno <= currentYear
          ? rawAno
          : currentYear;
      const allYears = Boolean(input?.allYears);
      const rawStartYear = Math.floor(Number(input?.startYear ?? 2015));
      const startYear =
        Number.isFinite(rawStartYear) &&
        rawStartYear >= 2005 &&
        rawStartYear <= currentYear
          ? rawStartYear
          : 2015;

      const years = Array.isArray(input?.years)
        ? Array.from(
            new Set(
              input.years
                .map((y) => Math.floor(Number(y)))
                .filter(
                  (y) => Number.isFinite(y) && y >= 2005 && y <= currentYear,
                ),
            ),
          ).sort((a, b) => a - b)
        : [];

      const validPlatforms: SyncPlatform[] = Array.isArray(input?.platforms)
        ? Array.from(
            new Set(
              input.platforms.filter(
                (p): p is SyncPlatform => p === "steam" || p === "psn",
              ),
            ),
          )
        : [];
      const platforms: SyncPlatform[] =
        validPlatforms.length > 0 ? validPlatforms : ["steam", "psn"];

      const steamGameNames = Array.isArray(input?.steamGameNames)
        ? input.steamGameNames
            .slice(0, 500)
            .map((name) => String(name ?? "").trim().slice(0, 150))
            .filter(Boolean)
        : [];

      return { ano, allYears, startYear, years, platforms, steamGameNames };
    },
  )
  .handler(async ({ data, context }): Promise<AnnualTrophiesResult> => {
    const startedAt = Date.now();
    const lastRun = trophiesSyncLastRunByUser.get(context.userId) ?? 0;
    const remainingMs = TROPHIES_SYNC_COOLDOWN_MS - (startedAt - lastRun);
    if (remainingMs > 0) {
      const secs = Math.ceil(remainingMs / 1000);
      throw new Error(
        `Aguarde ${secs}s antes de sincronizar os troféus novamente.`,
      );
    }
    trophiesSyncLastRunByUser.set(context.userId, startedAt);

    const currentYear = getCurrentYearInBrasilia();
    let targetYears: number[] = [];

    if (data.years.length > 0) {
      targetYears = data.years;
    } else if (data.allYears) {
      for (let y = data.startYear; y <= currentYear; y++) {
        targetYears.push(y);
      }
    } else {
      targetYears = [data.ano];
    }

    const wantsSteam = data.platforms.includes("steam");
    const wantsPsn = data.platforms.includes("psn");

    const steamApiKey = getServerEnv("STEAM_API_KEY");
    const steamId = getServerEnv("STEAM_ID");
    const psnNpsso = getServerEnv("PSN_NPSSO");

    const canRunSteam = wantsSteam && Boolean(steamApiKey && steamId);
    const canRunPsn = wantsPsn && Boolean(psnNpsso);

    if (!canRunSteam && !canRunPsn) {
      trophiesSyncLastRunByUser.delete(context.userId);
      throw new Error(
        wantsSteam && !wantsPsn
          ? "Configure STEAM_ID e STEAM_API_KEY no arquivo .env para sincronizar a Steam."
          : wantsPsn && !wantsSteam
            ? "Configure PSN_NPSSO no arquivo .env para sincronizar a PSN."
            : "Configure STEAM_ID (com STEAM_API_KEY) e/ou PSN_NPSSO no arquivo .env para sincronizar os troféus.",
      );
    }

    const warnings: string[] = [];
    if (wantsSteam && !canRunSteam) {
      warnings.push("Steam: STEAM_ID ou STEAM_API_KEY não configurados no .env");
    }
    if (wantsPsn && !canRunPsn) {
      warnings.push("PSN: PSN_NPSSO não configurado no .env");
    }

    // Execução paralela real de Steam e PSN (~50% mais rápido)
    const [steamOutcome, psnOutcome] = await Promise.allSettled([
      canRunSteam
        ? fetchSteamTrophiesByYears(
            steamApiKey!,
            steamId!,
            targetYears,
            data.steamGameNames,
          )
        : Promise.resolve(null),
      canRunPsn
        ? fetchPsnTrophiesByYears(psnNpsso!, targetYears)
        : Promise.resolve(null),
    ]);

    let steamByYear: Record<number, number> = {};
    let psnByYear: Record<number, number> = {};
    let steamSynced = false;
    let psnSynced = false;
    let steamCheckedGames = 0;
    let steamFailedGames = 0;
    let psnCheckedTitles = 0;
    let psnFailedTitles = 0;

    if (canRunSteam) {
      if (steamOutcome.status === "fulfilled" && steamOutcome.value) {
        steamByYear = steamOutcome.value.byYear;
        steamCheckedGames = steamOutcome.value.checkedGames;
        steamFailedGames = steamOutcome.value.failedGames;
        steamSynced = true;
        if (steamFailedGames > 0) {
          warnings.push(
            `Steam: ${steamFailedGames} ${steamFailedGames === 1 ? "jogo não respondeu" : "jogos não responderam"} temporariamente.`,
          );
        }
      } else if (steamOutcome.status === "rejected") {
        warnings.push(
          `Steam: ${steamOutcome.reason?.message || "Falha ao buscar conquistas"}`,
        );
      }
    }

    if (canRunPsn) {
      if (psnOutcome.status === "fulfilled" && psnOutcome.value) {
        psnByYear = psnOutcome.value.byYear;
        psnCheckedTitles = psnOutcome.value.checkedTitles;
        psnFailedTitles = psnOutcome.value.failedTitles;
        psnSynced = true;
        if (psnFailedTitles > 0) {
          warnings.push(
            `PSN: ${psnFailedTitles} ${psnFailedTitles === 1 ? "título não respondeu" : "títulos não responderam"} temporariamente.`,
          );
        }
      } else if (psnOutcome.status === "rejected") {
        warnings.push(
          `PSN: Falha ao autenticar na PSN (verifique se o PSN_NPSSO está válido): ${psnOutcome.reason?.message || ""}`,
        );
      }
    }

    if (!steamSynced && !psnSynced) {
      trophiesSyncLastRunByUser.delete(context.userId);
    }

    const yearsData: YearTrophyEntry[] = targetYears.map((y) => {
      const steam = steamByYear[y] ?? 0;
      const psn = psnByYear[y] ?? 0;
      return {
        ano: y,
        steam,
        psn,
        total: steam + psn,
      };
    });

    const totalSteam = yearsData.reduce((acc, r) => acc + r.steam, 0);
    const totalPsn = yearsData.reduce((acc, r) => acc + r.psn, 0);

    return {
      ano: data.ano,
      steam: totalSteam,
      psn: totalPsn,
      total: totalSteam + totalPsn,
      steamSynced,
      psnSynced,
      yearsData,
      warnings,
      diagnostics: {
        steamCheckedGames,
        steamFailedGames,
        psnCheckedTitles,
        psnFailedTitles,
        durationMs: Date.now() - startedAt,
      },
    };
  });
