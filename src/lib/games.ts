import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { PsnTrophyBreakdown } from "./game-details.server";

export type { PsnTrophyBreakdown };

export type Game = {
  id: string;
  igdb_id?: number | null;
  nome: string;
  genero: string | null;
  plataforma: string | null;
  status: string;
  ano_jogado: number | null;
  data_zerado: string | null;
  data_platinado: string | null;
  nota: number | null;
  horas_jogadas: number | null;
  ordem: number | null;
  fila_posicao: number | null;
  created_at: string;
  imagem: string | null;
  tempo_zerar: number | null;
  tempo_platinar: number | null;
  trofeus_obtidos: number | null;
  trofeus_totais: number | null;
  trofeus_psn: PsnTrophyBreakdown | null;
};

/** Extrai o image_id único da capa da IGDB (ex: "co6bo0" do RE4 Remake vs "co2wk8" do RE4 2005). */
export function extractIgdbImageId(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(/\/t_[^/]+\/([a-z0-9]+)\.(?:jpg|jpeg|png|webp)/i);
  return match ? match[1].toLowerCase() : null;
}

export function normalizeGameTitle(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Verifica se um jogo da coleção do usuário corresponde exatamente a um item da IGDB.
 * Prioriza `igdb_id` e o `image_id` único da capa da IGDB (evitando confundir jogos homônimos
 * como Resident Evil 4 de 2005 vs Resident Evil 4 Remake de 2023).
 */
export function isSameIgdbGame(
  userGame: Pick<Game, "igdb_id" | "imagem" | "nome">,
  catalogItem: { id?: string | number | null; imagem?: string | null; nome: string },
): boolean {
  if (
    userGame.igdb_id !== null &&
    userGame.igdb_id !== undefined &&
    catalogItem.id !== null &&
    catalogItem.id !== undefined
  ) {
    return String(userGame.igdb_id) === String(catalogItem.id);
  }

  const userCoverId = extractIgdbImageId(userGame.imagem);
  const itemCoverId = extractIgdbImageId(catalogItem.imagem);
  if (userCoverId && itemCoverId) {
    return userCoverId === itemCoverId;
  }

  // Só usa fallback por nome se o jogo salvo pelo usuário não tiver nem igdb_id nem capa da IGDB
  if (!userCoverId) {
    return normalizeGameTitle(userGame.nome) === normalizeGameTitle(catalogItem.nome);
  }

  return false;
}

const LOCAL_DETAILS_CACHE_KEY = "games_details_cache_v2_hltb";
const LOCAL_GAMES_SNAPSHOT_KEY = "games_list_snapshot_v1";
const LOCAL_TROPHIES_SNAPSHOT_KEY = "annual_trophies_snapshot_v1";

export function readGamesSnapshot(): Game[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_GAMES_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Game[]) : null;
  } catch {
    return null;
  }
}

export function writeGamesSnapshot(games: Game[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_GAMES_SNAPSHOT_KEY, JSON.stringify(games));
  } catch {
    // ignore storage quota errors
  }
}

export function readTrophiesSnapshot(): AnnualTrophies[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_TROPHIES_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AnnualTrophies[]) : null;
  } catch {
    return null;
  }
}

export function writeTrophiesSnapshot(trophies: AnnualTrophies[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_TROPHIES_SNAPSHOT_KEY, JSON.stringify(trophies));
  } catch {
    // ignore storage quota errors
  }
}

export function clearGamesLocalCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LOCAL_GAMES_SNAPSHOT_KEY);
    window.localStorage.removeItem(LOCAL_TROPHIES_SNAPSHOT_KEY);
  } catch {
    // ignore
  }
}

type CachedGameDetails = {
  tempo_zerar?: number | null;
  tempo_platinar?: number | null;
  trofeus_obtidos?: number | null;
  trofeus_totais?: number | null;
  trofeus_psn?: PsnTrophyBreakdown | null;
};

function readLocalDetailsCache(): Record<string, CachedGameDetails> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_DETAILS_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function writeLocalDetailsCache(gameId: string, patch: CachedGameDetails) {
  if (typeof window === "undefined") return;
  try {
    const current = readLocalDetailsCache();
    current[gameId] = { ...(current[gameId] || {}), ...patch };
    window.localStorage.setItem(LOCAL_DETAILS_CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
}

function mergeWithLocalDetails(rows: any[]): Game[] {
  const cache = readLocalDetailsCache();
  return rows.map((g: any) => {
    const local = cache[g.id];
    return {
      ...g,
      data_platinado: g.data_platinado ?? null,
      fila_posicao: g.fila_posicao ?? null,
      tempo_zerar: g.tempo_zerar ?? local?.tempo_zerar ?? null,
      tempo_platinar: g.tempo_platinar ?? local?.tempo_platinar ?? null,
      trofeus_obtidos: g.trofeus_obtidos ?? local?.trofeus_obtidos ?? null,
      trofeus_totais: g.trofeus_totais ?? local?.trofeus_totais ?? null,
      trofeus_psn: g.trofeus_psn ?? local?.trofeus_psn ?? null,
    } as Game;
  });
}

export async function saveGameDetailsToDb(
  gameId: string,
  patch: CachedGameDetails,
): Promise<void> {
  writeLocalDetailsCache(gameId, patch);
  const { error } = await supabase
    .from("jogos")
    .update(patch as any)
    .eq("id", gameId);
  if (error) {
    // Column might not be migrated on remote DB yet; local cache already holds the data
  }
}

export const isBacklogStatus = (s: string) => s === "Quero jogar" || s === "Pausado";

/** Jogos do backlog que estão na fila do usuário, ordenados por posição (#1 primeiro). */
export function getBacklogQueue(list: Game[]): Game[] {
  return list
    .filter((g) => isBacklogStatus(g.status) && g.fila_posicao !== null && g.fila_posicao !== undefined)
    .sort((a, b) => {
      const diff = (a.fila_posicao as number) - (b.fila_posicao as number);
      if (diff !== 0) return diff;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
}

/** Jogos em andamento ("Jogando"), que sempre abrem a fila: mais horas jogadas primeiro. */
export function getPlayingForQueue(list: Game[]): Game[] {
  return list
    .filter((g) => g.status === "Jogando")
    .sort((a, b) => {
      const ha = a.horas_jogadas !== null && a.horas_jogadas !== undefined ? Number(a.horas_jogadas) : -1;
      const hb = b.horas_jogadas !== null && b.horas_jogadas !== undefined ? Number(b.horas_jogadas) : -1;
      if (hb !== ha) return hb - ha;
      return a.nome.localeCompare(b.nome, "pt-BR");
    });
}

export async function updateQueuePositions(
  updates: Array<{ id: string; fila_posicao: number | null }>,
): Promise<void> {
  if (updates.length === 0) return;
  const results = await Promise.all(
    updates.map(({ id, fila_posicao }) =>
      supabase.from("jogos").update({ fila_posicao } as any).eq("id", id),
    ),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) {
    throw failed.error;
  }
}

export const STATUS_OPTIONS = ["Quero jogar", "Jogando", "Zerado", "Platinado"] as const;

export function formatGameStatus(status: string | null | undefined): string {
  if (!status) return "—";
  return status === "Quero jogar" ? "Backlog" : status;
}
export const PLATFORM_OPTIONS = ["PSN", "Steam", "Xbox", "Nintendo", "Epic", "Outra"] as const;
export const GENERO_OPCOES = [
  "Ação",
  "Aventura",
  "Puzzle",
  "Casual",
  "Terror",
  "Survival Horror",
  "Soulslike",
  "FPS",
  "RPG",
  "Plataforma 2D",
  "Corrida",
  "Outros",
] as const;

export async function fetchGames(): Promise<Game[]> {
  const { data, error } = await supabase
    .from("jogos")
    .select(
      "id, igdb_id, nome, genero, plataforma, status, ano_jogado, data_zerado, data_platinado, nota, horas_jogadas, ordem, fila_posicao, created_at, imagem, tempo_zerar, tempo_platinar, trofeus_obtidos, trofeus_totais, trofeus_psn",
    )
    .order("data_zerado", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) {
    if (
      error.message?.includes("igdb_id") ||
      error.message?.includes("tempo_zerar") ||
      error.message?.includes("fila_posicao") ||
      error.message?.includes("trofeus_") ||
      error.message?.includes("data_platinado") ||
      (error as any).code === "42703"
    ) {
      const fallbackWithoutIgdbId = await supabase
        .from("jogos")
        .select(
          "id, nome, genero, plataforma, status, ano_jogado, data_zerado, data_platinado, nota, horas_jogadas, ordem, fila_posicao, created_at, imagem, tempo_zerar, tempo_platinar, trofeus_obtidos, trofeus_totais, trofeus_psn",
        )
        .order("data_zerado", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false });
      if (!fallbackWithoutIgdbId.error) {
        const merged = mergeWithLocalDetails(fallbackWithoutIgdbId.data ?? []);
        writeGamesSnapshot(merged);
        return merged;
      }
      const fallbackWithPlatinum = await supabase
        .from("jogos")
        .select(
          "id, nome, genero, plataforma, status, ano_jogado, data_zerado, data_platinado, nota, horas_jogadas, ordem, created_at, imagem",
        )
        .order("data_zerado", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false });
      if (!fallbackWithPlatinum.error) {
        const merged = mergeWithLocalDetails(fallbackWithPlatinum.data ?? []);
        writeGamesSnapshot(merged);
        return merged;
      }

      const fallback = await supabase
        .from("jogos")
        .select(
          "id, nome, genero, plataforma, status, ano_jogado, data_zerado, nota, horas_jogadas, ordem, created_at, imagem",
        )
        .order("data_zerado", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false });
      if (fallback.error) throw fallback.error;
      const merged = mergeWithLocalDetails(fallback.data ?? []);
      writeGamesSnapshot(merged);
      return merged;
    }
    throw error;
  }
  const merged = mergeWithLocalDetails(data ?? []);
  writeGamesSnapshot(merged);
  return merged;
}

export const gamesQuery = queryOptions({
  queryKey: ["games"],
  queryFn: fetchGames,
  staleTime: 5 * 60 * 1000,
});

export function formatRating(nota: number | null) {
  if (nota === null || nota === undefined) return "—";
  return nota.toFixed(1).replace(".", ",").replace(",0", "");
}

export const isCompletedStatus = (s: string) => s === "Zerado" || s === "Platinado";

export type AnnualTrophies = {
  ano: number;
  total: number;
  steam: number;
  psn: number;
  updated_at?: string;
};

export async function fetchAnnualTrophies(ano: number): Promise<AnnualTrophies | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  const user = sessionData.session?.user;
  const uid = user?.id;
  if (!uid) return null;

  const { data, error } = await supabase
    .from("trofeus_anuais")
    .select("ano, total, steam, psn, updated_at")
    .eq("user_id", uid)
    .eq("ano", ano)
    .maybeSingle();

  if (error) {
    const fallbackMeta = user?.user_metadata?.[`trofeus_${ano}`];
    if (fallbackMeta) return fallbackMeta as AnnualTrophies;
    return null;
  }

  if (data) return data as AnnualTrophies;

  const fallbackMeta = user?.user_metadata?.[`trofeus_${ano}`];
  return (fallbackMeta as AnnualTrophies) ?? null;
}

export const annualTrophiesQuery = (ano: number) =>
  queryOptions({
    queryKey: ["annual-trophies", ano],
    queryFn: () => fetchAnnualTrophies(ano),
    staleTime: 5 * 60 * 1000,
  });

export async function fetchAllAnnualTrophies(): Promise<AnnualTrophies[]> {
  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData.session?.user?.id;
  if (!uid) return [];

  const { data, error } = await supabase
    .from("trofeus_anuais")
    .select("ano, total, steam, psn, updated_at")
    .eq("user_id", uid)
    .order("ano", { ascending: false });

  if (error || !data) return [];
  const rows = data as AnnualTrophies[];
  writeTrophiesSnapshot(rows);
  return rows;
}

export const allAnnualTrophiesQuery = queryOptions({
  queryKey: ["annual-trophies", "all"],
  queryFn: fetchAllAnnualTrophies,
  staleTime: 5 * 60 * 1000,
});

export function formatEstimate(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || hours <= 0) return "—";
  const value = hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10;
  return `~${String(value).replace(".", ",")}h`;
}
