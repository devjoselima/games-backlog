import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { igdbQuery, imagemIgdb } from "./igdb.server";

export type CalendarRadarSource =
  | "wishlist_release"
  | "owned_dlc"
  | "global_hype";

export type ReleaseFormatKind =
  | "game"
  | "dlc"
  | "expansion"
  | "remake"
  | "remaster";

export type CalendarRadarRelease = {
  igdbId: number;
  titulo: string;
  imagem: string | null;
  dataIso: string;
  isDlc: boolean;
  formatKind: ReleaseFormatKind;
  formatLabel: string;
  parentGameId: number | null;
  parentGameName: string | null;
  plataformas: string[];
  generos: string[];
  notaIgdb: number | null;
  hypes: number;
  source: CalendarRadarSource;
};

export type CalendarMilestoneDetails = {
  igdbId: number;
  titulo: string;
  imagem: string | null;
  imagemAlta: string | null;
  formatKind: ReleaseFormatKind;
  formatLabel: string;
  isDlc: boolean;
  parentGameName: string | null;
  sinopse: string | null;
  generos: string[];
  plataformas: string[];
  desenvolvedoras: string[];
  publishers: string[];
  notaIgdb: number | null;
  notaCritica: number | null;
  totalAvaliacoes: number;
  dataLancamentoIso: string | null;
};

type IgdbReleaseRadarRow = {
  id: number;
  name: string;
  summary?: string;
  first_release_date?: number;
  hypes?: number;
  total_rating?: number;
  total_rating_count?: number;
  game_type?: number;
  parent_game?: { id: number; name?: string } | number;
  cover?: { id: number; image_id: string };
  genres?: { id: number; name: string }[];
  platforms?: { id: number; abbreviation?: string; name?: string }[];
  release_dates?: { id: number; date?: number; date_format?: number }[];
};

type IgdbCoverLookupRow = {
  id: number;
  game?: number;
  image_id?: string;
};

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const RADAR_FIELDS =
  "fields name, first_release_date, hypes, total_rating, total_rating_count, game_type, parent_game.id, parent_game.name, cover.image_id, genres.name, platforms.abbreviation, release_dates.date, release_dates.date_format;";

function sanitizeIgdbIdList(raw: unknown, maxLen: number): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  for (const val of raw) {
    const num = Math.floor(Number(val));
    if (Number.isFinite(num) && num > 0 && num < 10_000_000) {
      seen.add(num);
      if (seen.size >= maxLen) break;
    }
  }
  return [...seen].sort((a, b) => a - b);
}

function sanitizeCoverIdList(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const val of raw) {
    const clean = String(val ?? "")
      .trim()
      .toLowerCase();
    if (/^[a-z0-9]{4,24}$/.test(clean)) {
      seen.add(clean);
      if (seen.size >= maxLen) break;
    }
  }
  return [...seen].sort();
}

/**
 * Resolve apenas datas exatas (`date_format === 0`, i.e., YYYY-MM-DD confirmado)
 * dentro da janela [startUnix, endUnix), filtrando placeholders TBD (ex.: 31/Dez).
 */
function resolveExactRangeDateIso(
  row: IgdbReleaseRadarRow,
  startUnix: number,
  endUnix: number,
): string | null {
  if (Array.isArray(row.release_dates) && row.release_dates.length > 0) {
    const exactInRange = row.release_dates
      .filter(
        (rd) =>
          rd.date_format === 0 &&
          typeof rd.date === "number" &&
          rd.date >= startUnix &&
          rd.date < endUnix,
      )
      .map((rd) => rd.date as number);

    if (exactInRange.length === 0) return null;

    const chosen =
      row.first_release_date && exactInRange.includes(row.first_release_date)
        ? row.first_release_date
        : Math.min(...exactInRange);

    return new Date(chosen * 1000).toISOString().slice(0, 10);
  }

  if (
    typeof row.first_release_date === "number" &&
    row.first_release_date >= startUnix &&
    row.first_release_date < endUnix
  ) {
    const iso = new Date(row.first_release_date * 1000).toISOString().slice(0, 10);
    if (!iso.endsWith("-12-31")) return iso;
  }

  return null;
}

function classifyGameFormat(gameType?: number): {
  isDlc: boolean;
  formatKind: ReleaseFormatKind;
  formatLabel: string;
} {
  if (gameType === 1) {
    return { isDlc: true, formatKind: "dlc", formatLabel: "DLC" };
  }
  if (gameType === 2 || gameType === 4) {
    return { isDlc: true, formatKind: "expansion", formatLabel: "Expansão" };
  }
  if (gameType === 8) {
    return { isDlc: false, formatKind: "remake", formatLabel: "Remake" };
  }
  if (gameType === 9) {
    return { isDlc: false, formatKind: "remaster", formatLabel: "Remaster" };
  }
  return { isDlc: false, formatKind: "game", formatLabel: "Jogo" };
}

function mapRowsToRadarReleases(
  rows: Iterable<IgdbReleaseRadarRow>,
  startUnix: number,
  endUnix: number,
  ownedSet: Set<number>,
  wishlistSet: Set<number>,
): CalendarRadarRelease[] {
  const results: CalendarRadarRelease[] = [];

  for (const row of rows) {
    const dataIso = resolveExactRangeDateIso(row, startUnix, endUnix);
    if (!dataIso) continue;

    const { isDlc, formatKind, formatLabel } = classifyGameFormat(row.game_type);
    const parentGameId =
      typeof row.parent_game === "object" && row.parent_game?.id
        ? row.parent_game.id
        : typeof row.parent_game === "number"
          ? row.parent_game
          : null;
    const parentGameName =
      typeof row.parent_game === "object" && row.parent_game?.name
        ? row.parent_game.name
        : null;

    let source: CalendarRadarSource = "global_hype";
    if (wishlistSet.has(row.id)) {
      source = "wishlist_release";
    } else if (isDlc && parentGameId && ownedSet.has(parentGameId)) {
      source = "owned_dlc";
    }

    const plataformas = Array.from(
      new Set(
        (row.platforms ?? [])
          .map((p) => p.abbreviation || p.name || "")
          .filter(Boolean),
      ),
    ).slice(0, 5);

    const generos = Array.from(
      new Set((row.genres ?? []).map((g) => g.name).filter(Boolean)),
    );

    results.push({
      igdbId: row.id,
      titulo: row.name,
      imagem: row.cover?.image_id
        ? imagemIgdb(row.cover.image_id, "cover_big")
        : null,
      dataIso,
      isDlc,
      formatKind,
      formatLabel,
      parentGameId,
      parentGameName,
      plataformas,
      generos,
      notaIgdb:
        typeof row.total_rating === "number"
          ? Math.round(row.total_rating)
          : null,
      hypes: row.hypes ?? 0,
      source,
    });
  }

  const sourcePriority: Record<CalendarRadarSource, number> = {
    wishlist_release: 3,
    owned_dlc: 2,
    global_hype: 1,
  };

  results.sort((a, b) => {
    const prioDiff = sourcePriority[b.source] - sourcePriority[a.source];
    if (prioDiff !== 0) return prioDiff;
    if (b.hypes !== a.hypes) return b.hypes - a.hypes;
    return a.dataIso.localeCompare(b.dataIso);
  });

  return results;
}

/**
 * 1) Radar Pessoal ("Meus jogos"):
 * Carregado UMA ÚNICA VEZ para toda a janela multi-anual (2024..2032),
 * sem disparar nenhuma requisição ao trocar de mês ou ano no calendário!
 * Também resolve automaticamente jogos antigos da coleção via `cover.image_id`.
 */
export const getPersonalCalendarRadar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: {
      ownedIgdbIds?: number[];
      wishlistIgdbIds?: number[];
      ownedCoverIds?: string[];
      wishlistCoverIds?: string[];
    }) => ({
      ownedIgdbIds: sanitizeIgdbIdList(input?.ownedIgdbIds, 500),
      wishlistIgdbIds: sanitizeIgdbIdList(input?.wishlistIgdbIds, 300),
      ownedCoverIds: sanitizeCoverIdList(input?.ownedCoverIds, 400),
      wishlistCoverIds: sanitizeCoverIdList(input?.wishlistCoverIds, 250),
    }),
  )
  .handler(async ({ data }): Promise<CalendarRadarRelease[]> => {
    try {
      const ownedSet = new Set<number>(data.ownedIgdbIds);
      const wishlistSet = new Set<number>(data.wishlistIgdbIds);

      const allCoverIds = Array.from(
        new Set([...data.ownedCoverIds, ...data.wishlistCoverIds]),
      );

      if (allCoverIds.length > 0) {
        const quoted = allCoverIds.map((c) => `"${c}"`).join(",");
        const coverRows = await igdbQuery<IgdbCoverLookupRow>(
          "covers",
          `fields game, image_id; where image_id = (${quoted}); limit 500;`,
          TWENTY_FOUR_HOURS_MS,
        );
        const ownedCoverSet = new Set(data.ownedCoverIds);
        const wishlistCoverSet = new Set(data.wishlistCoverIds);

        for (const row of coverRows ?? []) {
          const gid = row?.game;
          const cid = row?.image_id?.toLowerCase();
          if (!gid || !cid) continue;
          if (ownedCoverSet.has(cid)) ownedSet.add(gid);
          if (wishlistCoverSet.has(cid)) wishlistSet.add(gid);
        }
      }

      if (ownedSet.size === 0 && wishlistSet.size === 0) {
        return [];
      }

      const startUnix = Math.floor(Date.UTC(2024, 0, 1, 0, 0, 0) / 1000);
      const endUnix = Math.floor(Date.UTC(2033, 0, 1, 0, 0, 0) / 1000);

      const ownedIds = [...ownedSet].slice(0, 500);
      const wishlistIds = [...wishlistSet].slice(0, 300);

      const [ownedDlcRows, wishlistRows] = await Promise.all([
        ownedIds.length > 0
          ? igdbQuery<IgdbReleaseRadarRow>(
              "games",
              `${RADAR_FIELDS} where first_release_date >= ${startUnix} & first_release_date < ${endUnix} & game_type = (1, 2, 4) & parent_game = (${ownedIds.join(",")}); sort first_release_date asc; limit 120;`,
              SIX_HOURS_MS,
            )
          : Promise.resolve(null),
        wishlistIds.length > 0
          ? igdbQuery<IgdbReleaseRadarRow>(
              "games",
              `${RADAR_FIELDS} where first_release_date >= ${startUnix} & first_release_date < ${endUnix} & id = (${wishlistIds.join(",")}); sort first_release_date asc; limit 120;`,
              SIX_HOURS_MS,
            )
          : Promise.resolve(null),
      ]);

      const merged = new Map<number, IgdbReleaseRadarRow>();
      for (const r of wishlistRows ?? []) {
        if (r?.id) merged.set(r.id, r);
      }
      for (const r of ownedDlcRows ?? []) {
        if (r?.id && !merged.has(r.id)) merged.set(r.id, r);
      }

      return mapRowsToRadarReleases(
        merged.values(),
        startUnix,
        endUnix,
        ownedSet,
        wishlistSet,
      );
    } catch {
      return [];
    }
  });

/**
 * 2) Radar Anual de Destaques ("Destaques"):
 * Só é chamado se o usuário alternar para a visão "Destaques", e traz O ANO INTEIRO
 * (todos os 12 meses de uma só vez, cacheado por 6h), evitando requisições ao mudar de mês!
 */
export const getYearlyGlobalRadar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { year: number }) => {
    const nowYear = new Date().getFullYear();
    const rawYear = Math.floor(Number(input?.year ?? nowYear));
    const year =
      Number.isFinite(rawYear) && rawYear >= 2005 && rawYear <= 2035
        ? rawYear
        : nowYear;
    return { year };
  })
  .handler(async ({ data }): Promise<CalendarRadarRelease[]> => {
    const { year } = data;
    const startUnix = Math.floor(Date.UTC(year, 0, 1, 0, 0, 0) / 1000);
    const endUnix = Math.floor(Date.UTC(year + 1, 0, 1, 0, 0, 0) / 1000);

    const body =
      year < 2026
        ? `${RADAR_FIELDS} where first_release_date >= ${startUnix} & first_release_date < ${endUnix} & cover != null & version_parent = null & game_type = (0, 1, 2, 4, 8, 9) & total_rating_count >= 35; sort total_rating_count desc; limit 200;`
        : `${RADAR_FIELDS} where first_release_date >= ${startUnix} & first_release_date < ${endUnix} & cover != null & version_parent = null & game_type = (0, 1, 2, 4, 8, 9) & hypes >= 6; sort hypes desc; limit 220;`;

    try {
      const rows = await igdbQuery<IgdbReleaseRadarRow>(
        "games",
        body,
        SIX_HOURS_MS,
      );
      return mapRowsToRadarReleases(
        rows ?? [],
        startUnix,
        endUnix,
        new Set(),
        new Set(),
      );
    } catch {
      return [];
    }
  });

type IgdbRichMilestoneRow = {
  id: number;
  name: string;
  summary?: string;
  first_release_date?: number;
  total_rating?: number;
  total_rating_count?: number;
  aggregated_rating?: number;
  game_type?: number;
  parent_game?: { id: number; name?: string } | number;
  cover?: { id: number; image_id: string };
  genres?: { id: number; name: string }[];
  platforms?: { id: number; abbreviation?: string; name?: string }[];
  involved_companies?: {
    id: number;
    developer?: boolean;
    publisher?: boolean;
    company?: { id: number; name: string };
  }[];
  release_dates?: { id: number; date?: number; date_format?: number }[];
};

const ptSynopsisCache = new Map<string, { text: string; expiresAt: number }>();

function normalizeTitleKey(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function looksLikePortuguese(text: string): boolean {
  return (
    /[ãõçáéíóúâêôà]/i.test(text) ||
    /\b(para|uma|como|você|seu|sua|pelos|pelas|mundo|história|aventure|sobre|neste|nesta)\b/i.test(
      text,
    )
  );
}

async function translateToPtBr(englishText: string): Promise<string> {
  // Evita texto gigante desnecessário e aplica timeout curto (1.8s) para nunca travar a modal
  const clipped =
    englishText.length > 900 ? `${englishText.slice(0, 897)}...` : englishText;
  try {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=pt&dt=t&q=${encodeURIComponent(clipped)}`,
      { signal: AbortSignal.timeout(1800) },
    );
    if (!res.ok) return clipped;
    const json = (await res.json()) as Array<Array<[string]>>;
    const translated = (json?.[0] ?? [])
      .map((seg) => (Array.isArray(seg) && seg[0] ? seg[0] : ""))
      .join("")
      .trim();
    return translated || clipped;
  } catch {
    return clipped;
  }
}

async function resolvePortugueseSynopsis(
  gameId: number,
  gameName: string,
  igdbSummary?: string,
): Promise<string | null> {
  const source = igdbSummary?.trim();
  if (!source) return null;

  const cacheKey = `${gameId}::${normalizeTitleKey(gameName)}`;
  const cached = ptSynopsisCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.text;
  }

  const finalSynopsis = looksLikePortuguese(source)
    ? source
    : await translateToPtBr(source);

  if (finalSynopsis) {
    if (ptSynopsisCache.size >= 400) {
      const oldest = ptSynopsisCache.keys().next().value;
      if (oldest) ptSynopsisCache.delete(oldest);
    }
    ptSynopsisCache.set(cacheKey, {
      text: finalSynopsis,
      expiresAt: Date.now() + TWENTY_FOUR_HOURS_MS,
    });
  }

  return finalSynopsis;
}

/**
 * 3) Detalhes Ricos sob Demanda para a Modal de Marcos do Calendário:
 * Busca sinopse em Português (PT-BR), estúdio/publisher, gêneros, plataformas e nota na IGDB.
 */
export const getCalendarMilestoneDetails = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: { igdbId?: number | null; coverId?: string | null; titulo: string }) => {
      const rawId = Number(input?.igdbId ?? 0);
      const igdbId =
        Number.isFinite(rawId) && rawId > 0 && rawId < 10_000_000
          ? Math.floor(rawId)
          : null;
      const rawCover = String(input?.coverId ?? "")
        .trim()
        .toLowerCase();
      const coverId = /^[a-z0-9]{4,24}$/.test(rawCover) ? rawCover : null;
      const titulo = String(input?.titulo ?? "").trim().slice(0, 150);
      return { igdbId, coverId, titulo };
    },
  )
  .handler(async ({ data }): Promise<CalendarMilestoneDetails | null> => {
    const { igdbId, coverId, titulo } = data;
    if (!igdbId && !coverId && titulo.length < 2) return null;

    const detailFields =
      "fields name, summary, first_release_date, total_rating, total_rating_count, aggregated_rating, game_type, parent_game.id, parent_game.name, cover.image_id, genres.name, platforms.abbreviation, platforms.name, involved_companies.developer, involved_companies.publisher, involved_companies.company.name, release_dates.date, release_dates.date_format;";

    try {
      let targetId = igdbId;

      if (!targetId && coverId) {
        const coverLookup = await igdbQuery<IgdbCoverLookupRow>(
          "covers",
          `fields game, image_id; where image_id = "${coverId}"; limit 1;`,
          TWENTY_FOUR_HOURS_MS,
        );
        if (coverLookup?.[0]?.game) {
          targetId = coverLookup[0].game;
        }
      }

      let row: IgdbRichMilestoneRow | undefined;

      if (targetId) {
        const res = await igdbQuery<IgdbRichMilestoneRow>(
          "games",
          `${detailFields} where id = ${targetId}; limit 1;`,
          SIX_HOURS_MS,
        );
        row = res?.[0];
      } else if (titulo.length >= 2) {
        const escaped = titulo.replace(/"/g, "").trim();
        const res = await igdbQuery<IgdbRichMilestoneRow>(
          "games",
          `search "${escaped}"; ${detailFields} where cover != null; limit 5;`,
          SIX_HOURS_MS,
        );
        row = res?.[0];
      }

      if (!row) return null;

      const { isDlc, formatKind, formatLabel } = classifyGameFormat(
        row.game_type,
      );
      const parentGameName =
        typeof row.parent_game === "object" && row.parent_game?.name
          ? row.parent_game.name
          : null;

      const desenvolvedoras: string[] = [];
      const publishers: string[] = [];
      for (const ic of row.involved_companies ?? []) {
        const cname = ic.company?.name;
        if (!cname) continue;
        if (ic.developer && !desenvolvedoras.includes(cname)) {
          desenvolvedoras.push(cname);
        }
        if (ic.publisher && !publishers.includes(cname)) {
          publishers.push(cname);
        }
      }

      const plataformas = Array.from(
        new Set(
          (row.platforms ?? [])
            .map((p) => p.abbreviation || p.name || "")
            .filter(Boolean),
        ),
      ).slice(0, 8);

      const generos = Array.from(
        new Set((row.genres ?? []).map((g) => g.name).filter(Boolean)),
      );

      let dataLancamentoIso: string | null = null;
      const exactDates = (row.release_dates ?? [])
        .filter(
          (rd) =>
            rd.date_format === 0 && typeof rd.date === "number" && rd.date > 0,
        )
        .map((rd) => rd.date as number);
      if (exactDates.length > 0) {
        const chosen =
          row.first_release_date && exactDates.includes(row.first_release_date)
            ? row.first_release_date
            : Math.min(...exactDates);
        dataLancamentoIso = new Date(chosen * 1000).toISOString().slice(0, 10);
      } else if (row.first_release_date && row.first_release_date > 0) {
        const iso = new Date(row.first_release_date * 1000)
          .toISOString()
          .slice(0, 10);
        if (!iso.endsWith("-12-31")) dataLancamentoIso = iso;
      }

      const sinopsePtBr = await resolvePortugueseSynopsis(
        row.id,
        row.name,
        row.summary,
      );

      return {
        igdbId: row.id,
        titulo: row.name,
        imagem: row.cover?.image_id
          ? imagemIgdb(row.cover.image_id, "cover_big")
          : null,
        imagemAlta: row.cover?.image_id
          ? imagemIgdb(row.cover.image_id, "cover_big_2x")
          : null,
        formatKind,
        formatLabel,
        isDlc,
        parentGameName,
        sinopse: sinopsePtBr,
        generos,
        plataformas,
        desenvolvedoras: desenvolvedoras.slice(0, 3),
        publishers: publishers.slice(0, 2),
        notaIgdb:
          typeof row.total_rating === "number"
            ? Math.round(row.total_rating)
            : null,
        notaCritica:
          typeof row.aggregated_rating === "number"
            ? Math.round(row.aggregated_rating)
            : null,
        totalAvaliacoes: row.total_rating_count ?? 0,
        dataLancamentoIso,
      };
    } catch {
      return null;
    }
  });
