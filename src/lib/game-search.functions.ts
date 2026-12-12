import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { igdbQuery, imagemIgdb } from "./igdb.server";

export type GameSuggestion = {
  id: string;
  nome: string;
  imagem: string | null;
  genero: string | null;
  dataLancamentoIso?: string | null;
  isDlc?: boolean;
  parentGameName?: string | null;
};

export type CatalogGame = {
  id: string;
  nome: string;
  imagem: string | null;
  genero: string | null;
  anoLancamento: number | null;
  dataLancamentoIso: string | null;
  notaIgdb: number | null;
};

export type CatalogSortBy = "popularity" | "rating" | "release" | "name";

type IgdbCatalogRow = {
  id: number;
  name: string;
  cover?: { id: number; image_id: string };
  genres?: { id: number; name: string }[];
  first_release_date?: number;
  total_rating?: number;
  total_rating_count?: number;
  game_type?: number;
  parent_game?: { id: number; name?: string } | number;
  version_parent?: number;
  alternative_names?: { id: number; name: string }[];
  release_dates?: { id: number; date?: number; date_format?: number }[];
};

const COMMON_ALIASES: Record<string, string> = {
  gta5: "Grand Theft Auto V",
  "gta 5": "Grand Theft Auto V",
  gtav: "Grand Theft Auto V",
  gta4: "Grand Theft Auto IV",
  "gta 4": "Grand Theft Auto IV",
  gtasa: "Grand Theft Auto: San Andreas",
  "gta sa": "Grand Theft Auto: San Andreas",
  rdr2: "Red Dead Redemption 2",
  "rdr 2": "Red Dead Redemption 2",
  rdr: "Red Dead Redemption",
  tlou: "The Last of Us",
  tlou1: "The Last of Us",
  tlou2: "The Last of Us Part II",
  "tlou 2": "The Last of Us Part II",
  re2: "Resident Evil 2",
  "re 2": "Resident Evil 2",
  re3: "Resident Evil 3",
  "re 3": "Resident Evil 3",
  re4: "Resident Evil 4",
  "re 4": "Resident Evil 4",
  re7: "Resident Evil 7: Biohazard",
  "re 7": "Resident Evil 7: Biohazard",
  re8: "Resident Evil Village",
  "re 8": "Resident Evil Village",
  remake: "Resident Evil",
  "resident evil hd": "Resident Evil",
  "resident evil hd remaster": "Resident Evil",
  "resident evil remaster": "Resident Evil",
  "resident evil 1": "Resident Evil",
  re1: "Resident Evil",
  gow: "God of War",
  botw: "The Legend of Zelda: Breath of the Wild",
  totk: "The Legend of Zelda: Tears of the Kingdom",
  tw3: "The Witcher 3: Wild Hunt",
  "witcher 3": "The Witcher 3: Wild Hunt",
  bg3: "Baldur's Gate 3",
  "bg 3": "Baldur's Gate 3",
  cs2: "Counter-Strike 2",
  csgo: "Counter-Strike: Global Offensive",
  ds1: "Dark Souls",
  ds2: "Dark Souls II",
  ds3: "Dark Souls III",
  ff7: "Final Fantasy VII",
  ff14: "Final Fantasy XIV",
  ff15: "Final Fantasy XV",
  ff16: "Final Fantasy XVI",
  kh1: "Kingdom Hearts",
  kh2: "Kingdom Hearts II",
  kh3: "Kingdom Hearts III",
  hm1: "Hotline Miami",
  hm2: "Hotline Miami 2: Wrong Number",
};

const ROMAN_TO_ARABIC: Array<[RegExp, string]> = [
  [/\bxvi\b/g, "16"],
  [/\bxv\b/g, "15"],
  [/\bxiv\b/g, "14"],
  [/\bxiii\b/g, "13"],
  [/\bxii\b/g, "12"],
  [/\bxi\b/g, "11"],
  [/\bix\b/g, "9"],
  [/\bviii\b/g, "8"],
  [/\bvii\b/g, "7"],
  [/\bvi\b/g, "6"],
  [/\biv\b/g, "4"],
  [/\biii\b/g, "3"],
  [/\bii\b/g, "2"],
];

function normalizeForScore(str: string): string {
  let s = str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [regex, replacement] of ROMAN_TO_ARABIC) {
    s = s.replace(regex, replacement);
  }
  return s;
}

function extractNumbers(str: string): string {
  return (str.match(/\d+/g) || []).join(",");
}

function scoreCandidate(row: IgdbCatalogRow, rawQuery: string, expandedQuery: string): number {
  const normQuery = normalizeForScore(expandedQuery);
  const normRaw = normalizeForScore(rawQuery);
  const normName = normalizeForScore(row.name);
  const mainTitleOnly = normalizeForScore(row.name.split(/[:\-–—]/)[0] || row.name);
  const altNames = (row.alternative_names ?? []).map((a) => normalizeForScore(a.name));

  let score = 0;

  const matchesExact =
    normName === normQuery ||
    normName === normRaw ||
    mainTitleOnly === normQuery ||
    altNames.some((alt) => alt === normQuery || alt === normRaw);

  const matchesPrefix =
    normName.startsWith(normQuery) ||
    normName.startsWith(normRaw) ||
    altNames.some((alt) => alt.startsWith(normQuery) || alt.startsWith(normRaw));

  const queryTokens = normQuery.split(" ").filter((t) => t.length >= 2 || /\d/.test(t));
  const nameWords = new Set(normName.split(" "));
  const allTokensExactWords =
    queryTokens.length > 0 && queryTokens.every((t) => nameWords.has(t));
  const allTokensSubstring =
    queryTokens.length > 0 &&
    queryTokens.every(
      (t) => normName.includes(t) || altNames.some((alt) => alt.includes(t)),
    );

  if (matchesExact) {
    score += 1200;
  } else if (matchesPrefix) {
    score += 650;
  } else if (allTokensExactWords) {
    score += 450;
  } else if (allTokensSubstring) {
    score += 240;
  }

  // Validação de número de sequência
  const queryNums = extractNumbers(normQuery);
  const titleNums = extractNumbers(mainTitleOnly);
  if (queryNums) {
    if (titleNums === queryNums) {
      score += 320;
    } else if (normName.includes(queryNums)) {
      score += 140;
    } else {
      score -= 350;
    }
  } else if (titleNums) {
    score -= 30;
  }

  // Penaliza bundles/packs/edições longas
  if (/\b(bundle|pack|soundtrack|season pass|episode|demo|mod)\b/i.test(row.name)) {
    score -= 450;
  }
  score -= Math.min(120, Math.max(0, normName.length - normQuery.length) * 2);

  // Se o usuário digitou "remake" ou "remaster" / "hd", dá bônus direto pelo game_type (8=Remake, 9=Remaster)
  if (/\bremake\b/i.test(rawQuery) && row.game_type === 8) {
    score += 500;
  }
  if (/\b(remaster|remastered|hd)\b/i.test(rawQuery) && row.game_type === 9) {
    score += 500;
  }

  // Peso forte de Popularidade Real na IGDB (total_rating_count + total_rating)
  const ratingCount = row.total_rating_count ?? 0;
  if (ratingCount > 0) {
    score += Math.log10(ratingCount + 1) * 320;
  }
  if (row.total_rating && ratingCount >= 10) {
    score += row.total_rating * 0.6;
  }

  return score;
}

function extractExactReleaseIso(row: IgdbCatalogRow): string | null {
  if (Array.isArray(row.release_dates) && row.release_dates.length > 0) {
    const exactDates = row.release_dates
      .filter((rd) => rd.date_format === 0 && typeof rd.date === "number" && rd.date > 0)
      .map((rd) => rd.date as number);
    if (exactDates.length === 0) return null;
    const chosen =
      row.first_release_date && exactDates.includes(row.first_release_date)
        ? row.first_release_date
        : Math.min(...exactDates);
    return new Date(chosen * 1000).toISOString().slice(0, 10);
  }
  if (row.first_release_date && row.first_release_date > 0) {
    const iso = new Date(row.first_release_date * 1000).toISOString().slice(0, 10);
    if (!iso.endsWith("-12-31")) return iso;
  }
  return null;
}

async function executeHybridIgdbSearch(
  rawTerm: string,
  page = 1,
  pageSize = 20,
  includeDlcs = false,
): Promise<IgdbCatalogRow[]> {
  const cleanRaw = rawTerm.replace(/"/g, "").trim();
  const lowerKey = cleanRaw.toLowerCase();
  const expanded = COMMON_ALIASES[lowerKey] || cleanRaw;
  const escapedExpanded = expanded.replace(/"/g, "");
  const offset = (page - 1) * pageSize;
  // Busca um pequeno buffer extra para compensar itens filtrados por game_type
  const fetchLimit = pageSize + 8;

  const fields = includeDlcs
    ? "fields name, cover.image_id, genres.name, first_release_date, total_rating, total_rating_count, game_type, parent_game.name, release_dates.date, release_dates.date_format;"
    : "fields name, cover.image_id, genres.name, first_release_date, total_rating, total_rating_count, game_type, release_dates.date, release_dates.date_format;";

  // Remove modificadores que não ficam no campo `name` da IGDB (ex: "remake", "remaster", "hd")
  // para evitar o join lento (1000ms+) na tabela `alternative_names` e usar apenas o índice primário `name` (~200ms)
  const strippedForTokens = escapedExpanded
    .replace(/\b(remake|remaster|remastered|hd)\b/gi, " ")
    .trim();
  const baseForTokens = strippedForTokens.length >= 2 ? strippedForTokens : escapedExpanded;

  const tokens = baseForTokens
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 || /\d/.test(t));

  const nameFilters =
    tokens.length > 0
      ? tokens.map((t) => `name ~ *"${t}"*`).join(" & ")
      : `name ~ *"${escapedExpanded}"*`;

  const popularQuery = `${fields} where ${nameFilters} & cover != null & version_parent = null; sort total_rating_count desc; limit ${fetchLimit}; offset ${offset};`;
  const popularRes = await igdbQuery<IgdbCatalogRow>("games", popularQuery, 30 * 60 * 1000);

  const byId = new Map<number, IgdbCatalogRow>();
  for (const item of popularRes ?? []) {
    if (item?.id && item.cover?.image_id) {
      byId.set(item.id, item);
    }
  }

  // Fallback para `search` apenas na página 1 se o índice primário `name ~` não trouxer resultados
  if (page === 1 && byId.size < 3) {
    const fuzzyQuery = `search "${escapedExpanded}"; ${fields} where cover != null & version_parent = null; limit ${fetchLimit};`;
    const fuzzyRes = await igdbQuery<IgdbCatalogRow>("games", fuzzyQuery, 30 * 60 * 1000);
    for (const item of fuzzyRes ?? []) {
      if (item?.id && item.cover?.image_id && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
  }

  // Filtra categorias de ruído (1=DLC exceto quando includeDlcs, 3=Bundle, 5=Mod, 6=Episode, 7=Season, 11=Port, 12=Fork, 13=Pack, 14=Update)
  // e remove Expanded Games (10) quando já existe o jogo base com o mesmo nome
  const excludedTypes = includeDlcs
    ? new Set([3, 5, 6, 7, 11, 12, 13, 14])
    : new Set([1, 3, 5, 6, 7, 11, 12, 13, 14]);
  const mainNameSet = new Set<string>();
  for (const item of byId.values()) {
    if (item.game_type === undefined || item.game_type === 0 || item.game_type === 8 || item.game_type === 9) {
      mainNameSet.add(normalizeForScore(item.name));
    }
  }

  const wantsDlcOrBundle = /\b(dlc|bundle|pack|expansion|mod|episode)\b/i.test(cleanRaw);
  const candidates = [...byId.values()].filter((row) => {
    if (!wantsDlcOrBundle && row.game_type !== undefined && excludedTypes.has(row.game_type)) {
      return false;
    }
    if (row.game_type === 10 && mainNameSet.has(normalizeForScore(row.name))) {
      return false;
    }
    return true;
  });

  candidates.sort(
    (a, b) => scoreCandidate(b, cleanRaw, expanded) - scoreCandidate(a, cleanRaw, expanded),
  );

  return candidates.slice(0, pageSize);
}

const VALID_SORT_BY = new Set<CatalogSortBy>([
  "popularity",
  "rating",
  "release",
  "name",
]);

function clampCatalogPage(rawPage: unknown): number {
  const parsed = Math.floor(Number(rawPage ?? 1));
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(50, parsed);
}

export const searchGames = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { termo: string; page?: number; includeDlcs?: boolean }) => ({
    termo: String(input?.termo ?? "").slice(0, 80),
    page: clampCatalogPage(input?.page),
    includeDlcs: Boolean(input?.includeDlcs),
  }))
  .handler(async ({ data }): Promise<GameSuggestion[]> => {
    const termo = data.termo.trim();
    if (termo.length < 2) return [];

    try {
      const ranked = await executeHybridIgdbSearch(
        termo,
        data.page,
        15,
        data.includeDlcs,
      );
      return ranked.map((j) => {
        const isDlc = j.game_type === 1 || j.game_type === 2 || j.game_type === 4;
        const parentGameName =
          typeof j.parent_game === "object" && j.parent_game?.name
            ? j.parent_game.name
            : null;
        return {
          id: String(j.id),
          nome: j.name,
          imagem: j.cover?.image_id ? imagemIgdb(j.cover.image_id, "cover_big") : null,
          genero:
            j.genres && j.genres.length > 0
              ? j.genres.map((g) => g.name).join(", ")
              : null,
          dataLancamentoIso: extractExactReleaseIso(j),
          isDlc,
          parentGameName,
        };
      });
    } catch {
      return [];
    }
  });

export const searchCatalogGames = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: { termo?: string; sortBy?: CatalogSortBy; page?: number }) => {
      const rawSort = input?.sortBy;
      const sortBy: CatalogSortBy =
        rawSort && VALID_SORT_BY.has(rawSort) ? rawSort : "popularity";
      return {
        termo: String(input?.termo ?? "").trim().slice(0, 80),
        sortBy,
        page: clampCatalogPage(input?.page),
      };
    },
  )
  .handler(async ({ data }): Promise<CatalogGame[]> => {
    const { termo, sortBy, page } = data;
    const limit = 20;
    const offset = (page - 1) * limit;

    try {
      let rows: IgdbCatalogRow[] = [];

      if (termo.length >= 2) {
        const ranked = await executeHybridIgdbSearch(termo, page, limit);
        if (sortBy === "rating") {
          ranked.sort((a, b) => (b.total_rating ?? 0) - (a.total_rating ?? 0));
        } else if (sortBy === "release") {
          ranked.sort((a, b) => (b.first_release_date ?? 0) - (a.first_release_date ?? 0));
        } else if (sortBy === "name") {
          ranked.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        }
        rows = ranked;
      } else {
        const nowUnix = Math.floor(Date.now() / 1000);
        let whereClause =
          "where cover != null & version_parent = null & total_rating_count != null";
        let sortClause = "sort total_rating_count desc;";

        if (sortBy === "rating") {
          whereClause =
            "where cover != null & version_parent = null & total_rating != null & total_rating_count >= 50";
          sortClause = "sort total_rating desc;";
        } else if (sortBy === "release") {
          whereClause = `where cover != null & version_parent = null & first_release_date != null & first_release_date <= ${nowUnix} & total_rating_count >= 5`;
          sortClause = "sort first_release_date desc;";
        } else if (sortBy === "name") {
          whereClause =
            "where cover != null & version_parent = null & total_rating_count >= 150";
          sortClause = "sort name asc;";
        }

        const body = `fields name, cover.image_id, genres.name, first_release_date, total_rating, total_rating_count, release_dates.date, release_dates.date_format; ${whereClause}; ${sortClause} limit ${limit}; offset ${offset};`;
        const resultados = await igdbQuery<IgdbCatalogRow>("games", body, 60 * 60 * 1000);
        rows = resultados ?? [];
      }

      return rows.map((j) => ({
        id: String(j.id),
        nome: j.name,
        imagem: j.cover?.image_id ? imagemIgdb(j.cover.image_id, "cover_big") : null,
        genero:
          j.genres && j.genres.length > 0 ? j.genres.map((g) => g.name).join(", ") : null,
        anoLancamento: j.first_release_date
          ? new Date(j.first_release_date * 1000).getUTCFullYear()
          : null,
        dataLancamentoIso: extractExactReleaseIso(j),
        notaIgdb:
          j.total_rating !== undefined && j.total_rating !== null
            ? Math.round(j.total_rating) / 10
            : null,
      }));
    } catch {
      return [];
    }
  });
