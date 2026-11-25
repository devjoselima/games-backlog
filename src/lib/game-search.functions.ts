import { createServerFn } from "@tanstack/react-start";
import { igdbQuery, imagemIgdb } from "./igdb.server";

export type GameSuggestion = {
  id: string;
  nome: string;
  imagem: string | null;
  genero: string | null;
};

export type CatalogGame = {
  id: string;
  nome: string;
  imagem: string | null;
  genero: string | null;
  anoLancamento: number | null;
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
};

export const searchGames = createServerFn({ method: "GET" })
  .validator((input: { termo: string }) => ({
    termo: String(input?.termo ?? "").slice(0, 80),
  }))
  .handler(async ({ data }): Promise<GameSuggestion[]> => {
    const termo = data.termo.trim();
    if (termo.length < 2) return [];

    try {
      const termoEscapado = termo.replace(/"/g, "");
      const body = `search "${termoEscapado}"; fields name, cover.image_id, genres.name; limit 15;`;

      const resultados = await igdbQuery<IgdbCatalogRow>("games", body);

      if (!resultados) return [];

      return resultados.map((j) => ({
        id: String(j.id),
        nome: j.name,
        imagem: j.cover?.image_id ? imagemIgdb(j.cover.image_id, "cover_big") : null,
        genero:
          j.genres && j.genres.length > 0 ? j.genres.map((g) => g.name).join(", ") : null,
      }));
    } catch {
      return [];
    }
  });

export const searchCatalogGames = createServerFn({ method: "GET" })
  .validator(
    (input: { termo?: string; sortBy?: CatalogSortBy; page?: number }) => ({
      termo: String(input?.termo ?? "").trim().slice(0, 80),
      sortBy: (input?.sortBy ?? "popularity") as CatalogSortBy,
      page: Math.max(1, Number(input?.page ?? 1)),
    }),
  )
  .handler(async ({ data }): Promise<CatalogGame[]> => {
    const { termo, sortBy, page } = data;
    const limit = 20;
    const offset = (page - 1) * limit;

    try {
      let body = "";
      if (termo.length >= 2) {
        const termoEscapado = termo.replace(/"/g, "");
        body = `search "${termoEscapado}"; fields name, cover.image_id, genres.name, first_release_date, total_rating, total_rating_count; where cover != null; limit ${limit}; offset ${offset};`;
      } else {
        const nowUnix = Math.floor(Date.now() / 1000);
        let whereClause = "where cover != null & total_rating_count != null";
        let sortClause = "sort total_rating_count desc;";

        if (sortBy === "rating") {
          whereClause = "where cover != null & total_rating != null & total_rating_count >= 50";
          sortClause = "sort total_rating desc;";
        } else if (sortBy === "release") {
          whereClause = `where cover != null & first_release_date != null & first_release_date <= ${nowUnix} & total_rating_count >= 5`;
          sortClause = "sort first_release_date desc;";
        } else if (sortBy === "name") {
          whereClause = "where cover != null & total_rating_count >= 150";
          sortClause = "sort name asc;";
        }

        body = `fields name, cover.image_id, genres.name, first_release_date, total_rating, total_rating_count; ${whereClause}; ${sortClause} limit ${limit}; offset ${offset};`;
      }

      const resultados = await igdbQuery<IgdbCatalogRow>("games", body);
      if (!resultados) return [];

      let rows = [...resultados];
      if (termo.length >= 2) {
        if (sortBy === "popularity") {
          rows.sort((a, b) => (b.total_rating_count ?? 0) - (a.total_rating_count ?? 0));
        } else if (sortBy === "rating") {
          rows.sort((a, b) => (b.total_rating ?? 0) - (a.total_rating ?? 0));
        } else if (sortBy === "release") {
          rows.sort((a, b) => (b.first_release_date ?? 0) - (a.first_release_date ?? 0));
        } else if (sortBy === "name") {
          rows.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        }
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
        notaIgdb:
          j.total_rating !== undefined && j.total_rating !== null
            ? Math.round(j.total_rating) / 10
            : null,
      }));
    } catch {
      return [];
    }
  });

