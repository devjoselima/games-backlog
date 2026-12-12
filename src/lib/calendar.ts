import { queryOptions } from "@tanstack/react-query";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert, TablesUpdate } from "@/integrations/supabase/types";
import { normalizeGameTitle, type Game } from "./games";
import type { CalendarRadarRelease, CalendarRadarSource } from "./calendar.functions";

export type CalendarEventType = "release" | "play_plan";

export type CalendarEvent = Omit<Tables<"calendario_eventos">, "tipo"> & {
  tipo: CalendarEventType;
};

export type SavedCalendarItem = {
  kind: "saved";
  key: string;
  dateIso: string;
  event: CalendarEvent;
  linkedGame: Game | null;
  estimatedHours: number | null;
};

export type RadarCalendarItem = {
  kind: "radar";
  key: string;
  dateIso: string;
  release: CalendarRadarRelease;
};

export type HistoryCalendarItem = {
  kind: "history";
  key: string;
  dateIso: string;
  milestone: "zerado" | "platinado";
  bothSameDay: boolean;
  game: Game;
};

export type UnifiedCalendarItem =
  | SavedCalendarItem
  | RadarCalendarItem
  | HistoryCalendarItem;

export type HltbCollisionWarning = {
  releaseTitle: string;
  releaseDateIso: string;
  daysUntilRelease: number;
  estimatedHours: number;
  hoursPerDayNeeded: number;
  severity: "tight" | "critical";
};

export async function fetchCalendarEvents(): Promise<CalendarEvent[]> {
  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData.session?.user?.id;
  if (!uid) return [];

  const { data, error } = await supabase
    .from("calendario_eventos")
    .select("*")
    .eq("user_id", uid)
    .order("data_evento", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data ?? []) as CalendarEvent[];
}

export const calendarEventsQuery = queryOptions({
  queryKey: ["calendar-events"],
  queryFn: fetchCalendarEvents,
  staleTime: 5 * 60 * 1000,
});

export async function createCalendarEvent(
  input: Omit<TablesInsert<"calendario_eventos">, "user_id">,
): Promise<CalendarEvent> {
  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData.session?.user?.id;
  if (!uid) throw new Error("Sessão expirada. Faça login novamente.");

  const { data, error } = await supabase
    .from("calendario_eventos")
    .insert({ ...input, user_id: uid })
    .select("*")
    .single();

  if (error) throw error;
  return data as CalendarEvent;
}

export async function updateCalendarEvent(
  id: string,
  patch: TablesUpdate<"calendario_eventos">,
): Promise<CalendarEvent> {
  const { data, error } = await supabase
    .from("calendario_eventos")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) throw error;
  return data as CalendarEvent;
}

export async function deleteCalendarEvent(id: string): Promise<void> {
  const { error } = await supabase
    .from("calendario_eventos")
    .delete()
    .eq("id", id);

  if (error) throw error;
}

export function toSmallIgdbCover(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace("/t_cover_big/", "/t_cover_small/");
}

/**
 * Converte a coleção do usuário em eventos históricos de Zerado / Platinado (Incremento I3).
 * Quando um jogo foi zerado e platinado no mesmo dia, consolida em um único marco `platinado`
 * com `bothSameDay: true` para evitar cartões duplicados na mesma célula.
 */
export function buildHistoryItemsFromGames(games: Game[]): HistoryCalendarItem[] {
  const items: HistoryCalendarItem[] = [];

  for (const game of games) {
    const dZerado = game.data_zerado?.slice(0, 10) || null;
    const dPlatinado = game.data_platinado?.slice(0, 10) || null;

    if (dZerado && dPlatinado && dZerado === dPlatinado) {
      items.push({
        kind: "history",
        key: `hist-plat-${game.id}-${dPlatinado}`,
        dateIso: dPlatinado,
        milestone: "platinado",
        bothSameDay: true,
        game,
      });
      continue;
    }

    if (dPlatinado) {
      items.push({
        kind: "history",
        key: `hist-plat-${game.id}-${dPlatinado}`,
        dateIso: dPlatinado,
        milestone: "platinado",
        bothSameDay: false,
        game,
      });
    }

    if (dZerado) {
      items.push({
        kind: "history",
        key: `hist-zer-${game.id}-${dZerado}`,
        dateIso: dZerado,
        milestone: "zerado",
        bothSameDay: false,
        game,
      });
    }
  }

  return items;
}

export type RadarFilterMode = "all" | "personal";

/**
 * Unifica eventos salvos, radar automático da IGDB (I1) e histórico de conquistas (I3),
 * indexados por data (`YYYY-MM-DD`).
 */
export function buildUnifiedCalendarMap(params: {
  events: CalendarEvent[];
  userGames: Game[];
  radarReleases: CalendarRadarRelease[];
  showRadar: boolean;
  radarFilter: RadarFilterMode;
  showHistory: boolean;
}): Map<string, UnifiedCalendarItem[]> {
  const {
    events,
    userGames,
    radarReleases,
    showRadar,
    radarFilter,
    showHistory,
  } = params;

  const map = new Map<string, UnifiedCalendarItem[]>();
  const pushItem = (dateIso: string, item: UnifiedCalendarItem) => {
    const list = map.get(dateIso);
    if (list) list.push(item);
    else map.set(dateIso, [item]);
  };

  const gameById = new Map<string, Game>();
  const gameByIgdbId = new Map<number, Game>();
  const gameByNormName = new Map<string, Game>();

  for (const g of userGames) {
    gameById.set(g.id, g);
    if (g.igdb_id) gameByIgdbId.set(g.igdb_id, g);
    const norm = normalizeGameTitle(g.nome);
    if (norm && !gameByNormName.has(norm)) gameByNormName.set(norm, g);
  }

  const savedIgdbIds = new Set<number>();
  const savedNormTitles = new Set<string>();

  for (const ev of events) {
    if (ev.igdb_id) savedIgdbIds.add(ev.igdb_id);
    const norm = normalizeGameTitle(ev.titulo);
    if (norm) savedNormTitles.add(norm);

    const linkedGame =
      (ev.jogo_id ? gameById.get(ev.jogo_id) : undefined) ??
      (ev.igdb_id ? gameByIgdbId.get(ev.igdb_id) : undefined) ??
      gameByNormName.get(normalizeGameTitle(ev.titulo)) ??
      null;

    const estimatedHours =
      ev.tempo_estimado !== null && ev.tempo_estimado !== undefined
        ? Number(ev.tempo_estimado)
        : linkedGame?.tempo_zerar !== null && linkedGame?.tempo_zerar !== undefined
          ? Number(linkedGame.tempo_zerar)
          : null;

    pushItem(ev.data_evento, {
      kind: "saved",
      key: `saved-${ev.id}`,
      dateIso: ev.data_evento,
      event: ev,
      linkedGame,
      estimatedHours: estimatedHours && estimatedHours > 0 ? estimatedHours : null,
    });
  }

  if (showRadar) {
    for (const rel of radarReleases) {
      if (radarFilter === "personal" && rel.source === "global_hype") {
        continue;
      }
      if (savedIgdbIds.has(rel.igdbId)) continue;
      const norm = normalizeGameTitle(rel.titulo);
      if (norm && savedNormTitles.has(norm)) continue;

      pushItem(rel.dataIso, {
        kind: "radar",
        key: `radar-${rel.igdbId}-${rel.dataIso}`,
        dateIso: rel.dataIso,
        release: rel,
      });
    }
  }

  if (showHistory) {
    for (const hist of buildHistoryItemsFromGames(userGames)) {
      pushItem(hist.dateIso, hist);
    }
  }

  // Ordena itens dentro de cada dia: salvos primeiro, depois radar pessoal, histórico e radar global
  const itemRank = (item: UnifiedCalendarItem): number => {
    if (item.kind === "saved") {
      return item.event.tipo === "release" ? 1 : 2;
    }
    if (item.kind === "radar") {
      const p: Record<CalendarRadarSource, number> = {
        wishlist_release: 3,
        owned_dlc: 4,
        global_hype: 6,
      };
      return p[item.release.source];
    }
    return 5; // history
  };

  for (const list of map.values()) {
    list.sort((a, b) => itemRank(a) - itemRank(b));
  }

  return map;
}

/**
 * Detector Inteligente de Colisão via HowLongToBeat (Incremento I4):
 * Verifica se começar um jogo de `estimatedHours` em `playDateIso` conflita com alguma
 * estreia agendada (ou lançamento da lista "Quero jogar" / DLC da coleção) nos dias seguintes.
 */
export function detectHltbCollision(params: {
  playDateIso: string;
  estimatedHours: number | null | undefined;
  excludeEventId?: string;
  playTitle?: string;
  events: CalendarEvent[];
  personalRadarReleases?: CalendarRadarRelease[];
}): HltbCollisionWarning | null {
  const {
    playDateIso,
    estimatedHours,
    excludeEventId,
    playTitle,
    events,
    personalRadarReleases = [],
  } = params;

  const hours = Number(estimatedHours ?? 0);
  if (!playDateIso || !Number.isFinite(hours) || hours < 6) return null;

  let startDate: Date;
  try {
    startDate = parseISO(playDateIso);
    if (Number.isNaN(startDate.getTime())) return null;
  } catch {
    return null;
  }

  const normSelf = playTitle ? normalizeGameTitle(playTitle) : "";
  const upcomingReleases: Array<{ title: string; dateIso: string }> = [];

  for (const ev of events) {
    if (ev.id === excludeEventId) continue;
    if (ev.concluido) continue;
    if (ev.tipo !== "release") continue;
    if (ev.data_evento <= playDateIso) continue;
    if (normSelf && normalizeGameTitle(ev.titulo) === normSelf) continue;
    upcomingReleases.push({ title: ev.titulo, dateIso: ev.data_evento });
  }

  for (const rel of personalRadarReleases) {
    if (rel.source === "global_hype") continue;
    if (rel.dataIso <= playDateIso) continue;
    if (normSelf && normalizeGameTitle(rel.titulo) === normSelf) continue;
    if (
      upcomingReleases.some(
        (u) => normalizeGameTitle(u.title) === normalizeGameTitle(rel.titulo),
      )
    ) {
      continue;
    }
    upcomingReleases.push({ title: rel.titulo, dateIso: rel.dataIso });
  }

  if (upcomingReleases.length === 0) return null;

  upcomingReleases.sort((a, b) => a.dateIso.localeCompare(b.dateIso));

  // Considera ritmo confortável de ~2.2h/dia (janela de até 35 dias à frente)
  const maxWindowDays = Math.min(35, Math.ceil(hours / 2.2));

  let worstCollision: HltbCollisionWarning | null = null;

  for (const rel of upcomingReleases) {
    const relDate = parseISO(rel.dateIso);
    if (Number.isNaN(relDate.getTime())) continue;
    const daysUntil = differenceInCalendarDays(relDate, startDate);
    if (daysUntil < 1 || daysUntil > maxWindowDays) continue;

    const hoursPerDayNeeded = Math.round((hours / daysUntil) * 10) / 10;
    if (hoursPerDayNeeded < 2.2) continue;

    const candidate: HltbCollisionWarning = {
      releaseTitle: rel.title,
      releaseDateIso: rel.dateIso,
      daysUntilRelease: daysUntil,
      estimatedHours: Math.round(hours * 10) / 10,
      hoursPerDayNeeded,
      severity: hoursPerDayNeeded >= 4 ? "critical" : "tight",
    };

    if (
      !worstCollision ||
      candidate.hoursPerDayNeeded > worstCollision.hoursPerDayNeeded
    ) {
      worstCollision = candidate;
    }
  }

  return worstCollision;
}
