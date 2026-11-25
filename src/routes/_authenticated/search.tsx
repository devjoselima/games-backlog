import { createFileRoute, Link } from "@tanstack/react-router";
import { infiniteQueryOptions, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownUp,
  ArrowLeft,
  CheckCircle2,
  Flag,
  Gamepad2,
  Hourglass,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";

import { AppHeader } from "@/components/AppHeader";
import { EditGameModal } from "@/components/EditGameModal";
import { LogGameModal } from "@/components/LogGameModal";
import { LazyCoverImage, Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  gamesQuery,
  isCompletedStatus,
  type Game,
} from "@/lib/games";
import {
  searchCatalogGames,
  type CatalogSortBy,
} from "@/lib/game-search.functions";
import { translateGenres } from "@/routes/index";

export const catalogInfiniteQueryOptions = (
  termo: string,
  sortBy: CatalogSortBy,
) =>
  infiniteQueryOptions({
    queryKey: ["catalog-search-infinite", termo, sortBy],
    queryFn: ({ pageParam = 1 }) =>
      searchCatalogGames({
        data: {
          termo,
          sortBy,
          page: pageParam,
        },
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length >= 16 ? allPages.length + 1 : undefined,
    staleTime: 15 * 60 * 1000,
  });

export const Route = createFileRoute("/_authenticated/search")({
  head: () => ({
    meta: [
      { title: "Buscar Jogos | Backlog de games" },
      {
        name: "description",
        content: "Explore e busque jogos populares na IGDB para adicionar à sua coleção.",
      },
    ],
  }),
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(gamesQuery);
    void queryClient.prefetchInfiniteQuery(catalogInfiniteQueryOptions("", "popularity"));
    return null;
  },
  component: SearchGamesPage,
});

type CollectionFilter = "all" | "owned" | "played" | "unowned";

function normalizeTitle(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function extractIgdbImageId(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(/\/t_[^/]+\/([a-z0-9]+)\.(?:jpg|jpeg|png|webp)/i);
  return match ? match[1].toLowerCase() : null;
}

function SearchGamesPage() {
  const { data: userGames = [] } = useQuery(gamesQuery);
  const [inputValue, setInputValue] = useState("");
  const [debouncedTerm, setDebouncedTerm] = useState("");
  const [sortBy, setSortBy] = useState<CatalogSortBy>("popularity");
  const [collectionFilter, setCollectionFilter] = useState<CollectionFilter>("all");
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const trimmed = inputValue.trim();
    if (trimmed === "") {
      setDebouncedTerm("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedTerm(trimmed);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [inputValue]);

  const {
    data,
    isLoading,
    isFetching,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
  } = useInfiniteQuery(catalogInfiniteQueryOptions(debouncedTerm, sortBy));

  const catalogGames = useMemo(() => {
    const seen = new Set<string>();
    const list = [];
    for (const pageItems of data?.pages ?? []) {
      for (const item of pageItems) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          list.push(item);
        }
      }
    }
    return list;
  }, [data]);

  // IntersectionObserver para rolagem infinita automática
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasNextPage || isFetchingNextPage || isLoading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
          void fetchNextPage();
        }
      },
      { rootMargin: "450px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, isLoading, catalogGames.length]);

  // Associa cada item do catálogo ao jogo do usuário:
  // 1º pelo ID da capa da IGDB (diferencia Original vs Remake vs Remaster com mesmo nome)
  // 2º pelo nome normalizado apenas se a capa do usuário não for de outra versão presente na lista
  const matchedOwnedByCatalogId = useMemo(() => {
    const userByCoverId = new Map<string, Game>();
    const userByNormName = new Map<string, Game[]>();

    for (const g of userGames) {
      const coverId = extractIgdbImageId(g.imagem);
      if (coverId) {
        userByCoverId.set(coverId, g);
      }
      const norm = normalizeTitle(g.nome);
      const list = userByNormName.get(norm) ?? [];
      list.push(g);
      userByNormName.set(norm, list);
    }

    const catalogCoverIds = new Set(
      catalogGames
        .map((c) => extractIgdbImageId(c.imagem))
        .filter((id): id is string => Boolean(id)),
    );

    const catalogCountByNormName = new Map<string, number>();
    for (const c of catalogGames) {
      const norm = normalizeTitle(c.nome);
      catalogCountByNormName.set(norm, (catalogCountByNormName.get(norm) ?? 0) + 1);
    }

    const result = new Map<string, Game>();
    const claimedUserGameIds = new Set<string>();

    // Passo 1: Match exato por image_id da capa da IGDB
    for (const item of catalogGames) {
      const itemCoverId = extractIgdbImageId(item.imagem);
      if (itemCoverId && userByCoverId.has(itemCoverId)) {
        const g = userByCoverId.get(itemCoverId)!;
        result.set(item.id, g);
        claimedUserGameIds.add(g.id);
      }
    }

    // Passo 2: Fallback por nome apenas quando só existe 1 versão no catálogo (ou a capa do usuário não bateu com outra versão da lista)
    for (const item of catalogGames) {
      if (result.has(item.id)) continue;
      const norm = normalizeTitle(item.nome);
      const candidates = (userByNormName.get(norm) ?? []).filter(
        (g) => !claimedUserGameIds.has(g.id),
      );
      if (candidates.length === 0) continue;

      const sameNameCountInCatalog = catalogCountByNormName.get(norm) ?? 1;
      for (const candidate of candidates) {
        const candCoverId = extractIgdbImageId(candidate.imagem);
        // Se a capa do jogo do usuário pertence a outra versão que está no catálogo, não associa à versão errada
        if (candCoverId && catalogCoverIds.has(candCoverId)) {
          continue;
        }
        // Se há múltiplas versões homônimas no catálogo (ex: Resident Evil 1996, 2002, 2014) e o jogo do usuário tem capa própria diferente, não triplica
        if (sameNameCountInCatalog > 1 && candCoverId) {
          continue;
        }
        result.set(item.id, candidate);
        claimedUserGameIds.add(candidate.id);
        break;
      }
    }

    return result;
  }, [userGames, catalogGames]);

  const displayedGames = useMemo(() => {
    return catalogGames.filter((item) => {
      const owned = matchedOwnedByCatalogId.get(item.id);
      if (collectionFilter === "owned") return Boolean(owned);
      if (collectionFilter === "played") {
        return Boolean(
          owned && (isCompletedStatus(owned.status) || owned.status === "Jogando"),
        );
      }
      if (collectionFilter === "unowned") return !owned;
      return true;
    });
  }, [catalogGames, matchedOwnedByCatalogId, collectionFilter]);

  const toggleFilter = (target: CollectionFilter) => {
    setCollectionFilter((prev) => (prev === target ? "all" : target));
  };

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />

      <main className="mx-auto max-w-6xl space-y-5 px-5 py-6">
        {/* Topo estilo YGP: ← Buscar + Aba Jogos */}
        <header className="border-b border-border">
          <div className="flex items-center gap-3 pb-3">
            <Link
              to="/"
              title="Voltar"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <h1 className="font-display text-lg font-bold text-foreground">Buscar</h1>
          </div>

          {/* Aba Jogos com indicador inferior */}
          <div className="flex items-center">
            <div className="relative inline-flex items-center gap-2 px-6 py-3 text-xs font-bold text-foreground">
              <span>Jogos</span>
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary shadow-[0_0_10px_#f43f5e]" />
            </div>
          </div>
        </header>

        {/* Barra de Busca + Filtros e Ordenação (igual ao vídeo) */}
        <section className="space-y-3">
          {/* Input de Busca Full-Width */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Buscar jogos..."
              className="h-11 w-full rounded-xl border border-border bg-surface pl-10 pr-10 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground transition-colors focus:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary"
            />
            {isFetching && !isLoading ? (
              <Loader2 className=" absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary" />
            ) : inputValue ? (
              <button
                type="button"
                onClick={() => setInputValue("")}
                title="Limpar busca"
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>

          {/* Linha de Filtros (esquerda) + Ordenação por Popularidade (direita) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => toggleFilter("played")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-all cursor-pointer ${
                  collectionFilter === "played"
                    ? "border-primary/50 bg-primary/15 text-primary"
                    : "border-border bg-surface text-muted-foreground hover:border-border/80 hover:text-foreground"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Jogados
              </button>

              <button
                type="button"
                onClick={() => toggleFilter("owned")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-all cursor-pointer ${
                  collectionFilter === "owned"
                    ? "border-primary/50 bg-primary/15 text-primary"
                    : "border-border bg-surface text-muted-foreground hover:border-border/80 hover:text-foreground"
                }`}
              >
                <Gamepad2 className="h-3.5 w-3.5" />
                Na coleção
              </button>

              <button
                type="button"
                onClick={() => toggleFilter("unowned")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-all cursor-pointer ${
                  collectionFilter === "unowned"
                    ? "border-primary/50 bg-primary/15 text-primary"
                    : "border-border bg-surface text-muted-foreground hover:border-border/80 hover:text-foreground"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Ainda não tenho
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Select
                value={sortBy}
                onValueChange={(val) => {
                  setSortBy(val as CatalogSortBy);
                }}
              >
                <SelectTrigger className="h-8 w-[160px] rounded-lg border-border bg-surface text-xs font-medium">
                  <div className="flex items-center gap-1.5">
                    <ArrowDownUp className="h-3.5 w-3.5 text-primary" />
                    <SelectValue placeholder="Ordenar" />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="popularity">Popularidade</SelectItem>
                  <SelectItem value="rating">Nota IGDB</SelectItem>
                  <SelectItem value="release">Lançamento</SelectItem>
                  <SelectItem value="name">Nome (A–Z)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>

        {/* Grade de Cards (reaproveitando o visual dos nossos cards com animação em cascata) */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {isLoading ? (
            Array.from({ length: 15 }).map((_, idx) => (
              <div
                key={idx}
                className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface"
              >
                <Skeleton className="aspect-[264/374] w-full rounded-none" />
                <div className="p-3">
                  <Skeleton className="h-4 w-4/5" />
                </div>
              </div>
            ))
          ) : displayedGames.length === 0 ? (
            <div className="panel col-span-full flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground">
              <Gamepad2 className="h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">
                Nenhum jogo encontrado para esta busca.
              </p>
              {(inputValue || collectionFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setInputValue("");
                    setCollectionFilter("all");
                  }}
                  className="mt-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
                >
                  Limpar busca e filtros
                </button>
              )}
            </div>
          ) : (
            displayedGames.map((item, idx) => {
              const ownedGame = matchedOwnedByCatalogId.get(item.id);
              const capa = item.imagem || ownedGame?.imagem || null;
              const translatedGenre = translateGenres(item.genero);

              // Se o usuário já possui o jogo na coleção, reaproveita o card com EditGameModal e badge em alto destaque
              if (ownedGame) {
                const statusBorderClass =
                  ownedGame.status === "Platinado"
                    ? "border-sky-400/70 ring-1 ring-sky-400/25 hover:border-sky-300"
                    : ownedGame.status === "Zerado"
                      ? "border-primary/70 ring-1 ring-primary/25 hover:border-primary"
                      : ownedGame.status === "Jogando"
                        ? "border-emerald-400/70 ring-1 ring-emerald-400/25 hover:border-emerald-300"
                        : "border-amber-400/70 ring-1 ring-amber-400/25 hover:border-amber-300";

                return (
                  <EditGameModal
                    key={`${debouncedTerm}-${sortBy}-${collectionFilter}-${item.id}`}
                    jogo={ownedGame}
                    capa={capa}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      style={{ animationDelay: `${(idx % 20) * 35}ms` }}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).click();
                        }
                      }}
                      className={`animate-card-enter group relative flex flex-col overflow-hidden rounded-xl border bg-surface transition-all duration-300 hover:-translate-y-1 hover:shadow-xl text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${statusBorderClass}`}
                    >
                      <div className="relative aspect-[264/374] w-full overflow-hidden bg-surface-2">
                        <LazyCoverImage
                          src={capa}
                          alt={ownedGame.nome}
                          fallbackText={ownedGame.nome}
                          className="transition-transform duration-300 group-hover:scale-105"
                        />

                        <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/70 to-transparent" />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 to-transparent" />

                        {ownedGame.plataforma && (
                          <span className="absolute right-2 top-2 rounded-md border border-white/15 bg-black/85 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-md backdrop-blur-sm">
                            {ownedGame.plataforma}
                          </span>
                        )}

                        {ownedGame.status === "Platinado" ? (
                          <span
                            className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md border border-sky-200/70 bg-sky-400 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-black shadow-[0_2px_14px_rgba(56,189,248,0.65)]"
                            title="Platinado na sua coleção"
                          >
                            <Trophy className="h-3.5 w-3.5 stroke-[2.5]" />
                            Platinado
                          </span>
                        ) : ownedGame.status === "Zerado" ? (
                          <span
                            className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md border border-rose-300/60 bg-primary px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white shadow-[0_2px_14px_rgba(244,63,94,0.65)]"
                            title="Zerado na sua coleção"
                          >
                            <Flag className="h-3.5 w-3.5 stroke-[2.5]" />
                            Zerado
                          </span>
                        ) : ownedGame.status === "Jogando" ? (
                          <span
                            className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md border border-emerald-200/70 bg-emerald-400 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-black shadow-[0_2px_14px_rgba(52,211,153,0.65)]"
                            title="Jogando agora"
                          >
                            <Gamepad2 className="h-3.5 w-3.5 stroke-[2.5]" />
                            Jogando
                          </span>
                        ) : (
                          <span
                            className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md border border-amber-200/70 bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-black shadow-[0_2px_14px_rgba(251,191,36,0.65)]"
                            title="No seu Backlog"
                          >
                            <Hourglass className="h-3.5 w-3.5 stroke-[2.5]" />
                            Backlog
                          </span>
                        )}
                      </div>

                      <div className="flex flex-1 flex-col justify-center p-3">
                        <h3
                          className="line-clamp-2 font-display text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-primary"
                          title={ownedGame.nome}
                        >
                          {ownedGame.nome}
                        </h3>
                      </div>
                    </div>
                  </EditGameModal>
                );
              }

              // Jogo do catálogo IGDB ainda não cadastrado na coleção -> abre LogGameModal pré-preenchido
              return (
                <LogGameModal
                  key={`${debouncedTerm}-${sortBy}-${collectionFilter}-${item.id}`}
                  initialGame={{
                    nome: item.nome,
                    imagem: item.imagem,
                    genero: translatedGenre !== "Outros" ? translatedGenre.split(",")[0].trim() : "",
                    status: "Quero jogar",
                  }}
                  stayOnPage
                >
                  <div
                    role="button"
                    tabIndex={0}
                    style={{ animationDelay: `${(idx % 20) * 35}ms` }}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        (e.currentTarget as HTMLElement).click();
                      }
                    }}
                    className="animate-card-enter group relative flex flex-col overflow-hidden rounded-xl border border-border bg-surface transition-all duration-300 hover:-translate-y-1 hover:border-primary/50 hover:shadow-[0_10px_28px_-12px_rgba(244,63,94,0.35)] text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <div className="relative aspect-[264/374] w-full overflow-hidden bg-surface-2">
                      <LazyCoverImage
                        src={capa}
                        alt={item.nome}
                        fallbackText={item.nome}
                        className="transition-transform duration-300 group-hover:scale-105"
                      />

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 to-transparent" />

                      <div className="absolute inset-x-0 bottom-0 flex items-center justify-start p-2 transition-opacity duration-200 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                        <span className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
                          <Plus className="h-3 w-3" />
                          Adicionar
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col justify-center p-3">
                      <h3
                        className="line-clamp-2 font-display text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-primary"
                        title={item.nome}
                      >
                        {item.nome}
                      </h3>
                    </div>
                  </div>
                </LogGameModal>
              );
            })
          )}

          {isFetchingNextPage &&
            Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={`next-skeleton-${idx}`}
                className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface"
              >
                <Skeleton className="aspect-[264/374] w-full rounded-none" />
                <div className="p-3">
                  <Skeleton className="h-4 w-4/5" />
                </div>
              </div>
            ))}
        </div>

        {/* Sentinela de Rolagem Infinita */}
        <div ref={loadMoreRef} className="flex flex-col items-center justify-center py-6">
          {isFetchingNextPage ? (
            <div className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span>Carregando mais jogos…</span>
            </div>
          ) : !isLoading && !hasNextPage && displayedGames.length > 0 ? (
            <span className="text-xs text-muted-foreground/60">
              Fim dos resultados ({displayedGames.length}{" "}
              {displayedGames.length === 1 ? "jogo exibido" : "jogos exibidos"})
            </span>
          ) : null}
        </div>
      </main>
    </div>
  );
}
