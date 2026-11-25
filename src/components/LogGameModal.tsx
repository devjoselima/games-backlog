import { useState, useEffect, useRef, useMemo } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import {
  AlertTriangle,
  CalendarIcon,
  Clock,
  Flag,
  Gamepad2,
  Hourglass,
  ListOrdered,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Star,
  Tag,
  Trophy,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  PLATFORM_OPTIONS,
  gamesQuery,
  getBacklogQueue,
  isSameIgdbGame,
  updateQueuePositions,
} from "@/lib/games";
import { searchGames } from "@/lib/game-search.functions";
import { getGameModalDetails } from "@/lib/game-details.server";
import { translateGenres } from "@/routes/index";
import { useNavigate } from "@tanstack/react-router";

const vazio = {
  nome: "",
  genero: "",
  plataforma: "",
  status: "Zerado",
  data_zerado: "",
  data_platinado: "",
  nota: "",
  horas_jogadas: "",
};

export type InitialLogGame = {
  igdbId?: number | null;
  nome: string;
  imagem?: string | null;
  genero?: string | null;
  status?: string;
};

function getHighResCover(url?: string | null): string | null {
  if (!url) return null;
  return url.replace(
    /\/t_(?:cover_big|cover_small|thumb|logo_med)\//i,
    "/t_cover_big_2x/",
  );
}

const STATUS_CARDS = [
  {
    value: "Quero jogar",
    label: "Backlog",
    Icon: Hourglass,
    activeClass: "border-amber-400 bg-amber-500/15 text-amber-400 shadow-sm",
  },
  {
    value: "Jogando",
    label: "Jogando",
    Icon: Gamepad2,
    activeClass: "border-emerald-400 bg-emerald-500/15 text-emerald-400 shadow-sm",
  },
  {
    value: "Zerado",
    label: "Zerado",
    Icon: Flag,
    activeClass: "border-primary bg-primary/15 text-primary shadow-sm",
  },
  {
    value: "Platinado",
    label: "Platinado",
    Icon: Trophy,
    activeClass: "border-platinum bg-platinum/15 text-platinum shadow-sm",
  },
] as const;

export function LogGameModal({
  children,
  initialGame,
  stayOnPage = false,
}: {
  children: React.ReactNode;
  initialGame?: InitialLogGame;
  stayOnPage?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(vazio);
  const [suggestionsOpen, setSugestoesAbertas] = useState(false);
  const [search, setBusca] = useState("");
  const [selectedCover, setCapaSelecionada] = useState<string | null>(null);
  const [selectedIgdbId, setSelectedIgdbId] = useState<number | null>(null);
  const [searchTerm, setTermoBusca] = useState("");
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [filaOpcao, setFilaOpcao] = useState<"none" | "end" | "top">("none");
  const [timeEstimate, setTimeEstimate] = useState<{
    tempo_zerar: number | null;
    tempo_platinar: number | null;
  }>({ tempo_zerar: null, tempo_platinar: null });
  const [loadingTime, setLoadingTime] = useState(false);

  const blurTimerRef = useRef<number | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: games = [] } = useQuery({
    ...gamesQuery,
    enabled: open,
  });

  useEffect(() => {
    if (open && initialGame) {
      setForm({
        ...vazio,
        nome: initialGame.nome,
        genero: initialGame.genero || "",
        status: initialGame.status || "Quero jogar",
      });
      setCapaSelecionada(initialGame.imagem ?? null);
      setSelectedIgdbId(initialGame.igdbId ?? null);
      setBusca("");
      setSugestoesAbertas(false);
    } else if (!open) {
      setTimeEstimate({ tempo_zerar: null, tempo_platinar: null });
      setLoadingTime(false);
    }
  }, [open, initialGame]);

  // Busca estimativa HLTB (Zerar / Platinar) automaticamente ao selecionar um jogo
  useEffect(() => {
    if (!open || !form.nome.trim()) {
      setTimeEstimate({ tempo_zerar: null, tempo_platinar: null });
      return;
    }
    let cancelled = false;
    setLoadingTime(true);
    void (async () => {
      try {
        const res = await getGameModalDetails({
          data: {
            nome: form.nome.trim(),
            imagem: selectedCover,
            plataforma: form.plataforma || null,
            includeAchievements: false,
            needTimeToBeat: true,
          },
        });
        if (!cancelled && res.timeToBeat) {
          setTimeEstimate({
            tempo_zerar: res.timeToBeat.mainHours,
            tempo_platinar: res.timeToBeat.completionistHours,
          });
        }
      } catch {
        // ignore HLTB errors
      } finally {
        if (!cancelled) setLoadingTime(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, form.nome, selectedCover]);

  const duplicatedGame = form.nome
    ? games.find((g) =>
        isSameIgdbGame(g, {
          id: selectedIgdbId,
          imagem: selectedCover,
          nome: form.nome,
        }),
      )
    : null;

  useEffect(() => {
    const trimmed = search.trim();
    if (!trimmed) {
      setTermoBusca("");
      return;
    }
    const t = window.setTimeout(() => setTermoBusca(trimmed), 220);
    return () => window.clearTimeout(t);
  }, [search]);

  const {
    data: suggestionsPages,
    isFetching: isSearching,
    isFetchingNextPage: isFetchingNextSuggestions,
    hasNextPage: hasMoreSuggestions,
    fetchNextPage: fetchMoreSuggestions,
  } = useInfiniteQuery({
    queryKey: ["search-games-infinite", searchTerm],
    queryFn: ({ pageParam = 1 }) =>
      searchGames({ data: { termo: searchTerm, page: pageParam } }),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length >= 10 ? allPages.length + 1 : undefined,
    enabled: open && searchTerm.length >= 2,
    staleTime: 15 * 60 * 1000,
  });

  const suggestions = useMemo(() => {
    const seen = new Set<string>();
    const list = [];
    for (const pageItems of suggestionsPages?.pages ?? []) {
      for (const item of pageItems) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          list.push(item);
        }
      }
    }
    return list;
  }, [suggestionsPages]);

  useEffect(() => {
    setFocusedIndex(-1);
  }, [searchTerm, search]);

  const set = (k: keyof typeof vazio) => (v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  const selectSuggestion = (s: {
    id: string;
    nome: string;
    genero: string | null;
    imagem: string | null;
  }) => {
    const translated = translateGenres(s.genero);
    const primaryGenre =
      translated !== "Outros" ? translated.split(",")[0].trim() : s.genero || "";
    set("nome")(s.nome);
    set("genero")(primaryGenre);
    setCapaSelecionada(s.imagem ?? null);
    setSelectedIgdbId(Number(s.id) || null);
    setSugestoesAbertas(false);
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const { data: sessao } = await supabase.auth.getSession();
      const uid = sessao.session?.user?.id;
      if (!uid) throw new Error("Sessão expirada. Faça login novamente.");

      const isConcluido = form.status === "Zerado" || form.status === "Platinado";
      const isPlatinado = form.status === "Platinado";
      const isJogando = form.status === "Jogando";
      const dataZeradoFinal = isConcluido ? form.data_zerado || null : null;
      const dataPlatinadoFinal = isPlatinado ? form.data_platinado || null : null;
      const dataReferencia = dataPlatinadoFinal || dataZeradoFinal;
      const anoJogadoFinal = dataReferencia
        ? Number(dataReferencia.split("-")[0])
        : null;
      const notaFinal =
        isConcluido && form.nota ? Number(form.nota.replace(",", ".")) : null;
      const horasFinal =
        (isConcluido || isJogando) && form.horas_jogadas
          ? Number(form.horas_jogadas.replace(",", "."))
          : null;

      const payload: {
        user_id: string;
        igdb_id?: number | null;
        nome: string;
        genero?: string | null;
        plataforma?: string | null;
        status: string;
        data_zerado?: string | null;
        data_platinado?: string | null;
        ano_jogado?: number | null;
        nota?: number | null;
        horas_jogadas?: number | null;
        imagem?: string | null;
        fila_posicao?: number | null;
        tempo_zerar?: number | null;
        tempo_platinar?: number | null;
      } = {
        user_id: uid,
        igdb_id: selectedIgdbId,
        nome: form.nome.trim(),
        genero: form.genero || null,
        plataforma: form.plataforma || null,
        status: form.status,
        data_zerado: dataZeradoFinal,
        data_platinado: dataPlatinadoFinal,
        ano_jogado: anoJogadoFinal,
        nota: notaFinal,
        horas_jogadas: horasFinal,
        imagem: selectedCover,
        tempo_zerar: timeEstimate.tempo_zerar,
        tempo_platinar: timeEstimate.tempo_platinar,
      };

      if (form.status === "Quero jogar" && filaOpcao !== "none") {
        const queue = getBacklogQueue(games);
        if (filaOpcao === "top") {
          payload.fila_posicao = 1;
          await updateQueuePositions(
            queue.map((g, idx) => ({ id: g.id, fila_posicao: idx + 2 })),
          );
        } else {
          const max = queue.reduce((acc, g) => Math.max(acc, g.fila_posicao ?? 0), 0);
          payload.fila_posicao = max + 1;
        }
      }

      const { error } = await supabase.from("jogos").insert(payload);
      if (error) {
        if (
          error.message?.includes("igdb_id") ||
          error.message?.includes("data_platinado") ||
          error.message?.includes("fila_posicao") ||
          error.message?.includes("tempo_") ||
          (error as any).code === "42703"
        ) {
          delete payload.igdb_id;
          delete payload.data_platinado;
          delete payload.fila_posicao;
          delete payload.tempo_zerar;
          delete payload.tempo_platinar;
          const retry = await supabase.from("jogos").insert(payload);
          if (retry.error) throw retry.error;
        } else {
          throw error;
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["games"] });
      toast.success("Game cadastrado na coleção!");
      setForm({ ...vazio });
      setBusca("");
      setCapaSelecionada(null);
      setSelectedIgdbId(null);
      setFilaOpcao("none");
      setOpen(false);
      if (!stayOnPage) {
        navigate({ to: "/profile" });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const highResCapa = getHighResCover(selectedCover);
  const todayIso = () => format(new Date(), "yyyy-MM-dd");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-[560px] w-[95vw] border-border bg-background p-6 gap-0 overflow-visible">
        <form
          className="flex flex-col gap-4 w-full"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.nome.trim()) {
              toast.error("Selecione um jogo na lista");
              return;
            }
            if (form.status === "Platinado" && !form.data_platinado) {
              toast.error("Informe a data em que o jogo foi platinado");
              return;
            }
            createMutation.mutate();
          }}
        >
          {/* Se o jogo já foi selecionado (ou veio pré-preenchido da tela Buscar): Layout Hero v3 igual ao EditGameModal */}
          {form.nome ? (
            <div className="flex items-start gap-4">
              <div className="w-28 sm:w-32 aspect-[3/4] shrink-0 overflow-hidden rounded-xl border border-border/80 bg-surface-2 shadow-lg">
                {highResCapa ? (
                  <img
                    src={highResCapa}
                    alt={form.nome}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center p-2 text-center font-display text-xs font-semibold text-muted-foreground">
                    {form.nome}
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                <DialogHeader className="text-left pr-6">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                      <Plus className="h-2.5 w-2.5" />
                      Adicionar Jogo
                    </span>
                    {form.genero && (
                      <span className="inline-flex items-center gap-1 truncate rounded-md border border-border bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        <Tag className="h-2.5 w-2.5 shrink-0" />
                        <span className="truncate">{translateGenres(form.genero)}</span>
                      </span>
                    )}
                  </div>
                  <DialogTitle
                    className="mt-1 text-lg sm:text-xl font-bold line-clamp-2 leading-tight text-foreground"
                    title={form.nome}
                  >
                    {form.nome}
                  </DialogTitle>
                </DialogHeader>

                {/* Cards de Tempo Estimado (HowLongToBeat) */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center gap-2.5 rounded-lg border border-border/80 bg-surface-2/70 px-2.5 py-2">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-ember/15 text-ember">
                      <Clock className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-muted-foreground leading-none">
                        Zerar
                      </p>
                      {loadingTime ? (
                        <Skeleton className="mt-1 h-4 w-12" />
                      ) : (
                        <p className="mt-1 text-sm font-semibold text-foreground leading-none">
                          {timeEstimate.tempo_zerar !== null
                            ? `~${String(timeEstimate.tempo_zerar).replace(".", ",")}h`
                            : "—"}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 rounded-lg border border-border/80 bg-surface-2/70 px-2.5 py-2">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-platinum/15 text-platinum">
                      <Trophy className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-muted-foreground leading-none">
                        Platinar
                      </p>
                      {loadingTime ? (
                        <Skeleton className="mt-1 h-4 w-12" />
                      ) : (
                        <p className="mt-1 text-sm font-semibold text-foreground leading-none">
                          {timeEstimate.tempo_platinar !== null
                            ? `~${String(timeEstimate.tempo_platinar).replace(".", ",")}h`
                            : "—"}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => {
                      set("nome")("");
                      setCapaSelecionada(null);
                      setSelectedIgdbId(null);
                      setBusca("");
                      setSugestoesAbertas(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Trocar jogo
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Passo 1: Busca do Jogo com Capas Verticais 3:4 */
            <div className="space-y-3">
              <DialogHeader className="text-left">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary">
                  <span className="h-3.5 w-1 rounded-full bg-primary shadow-[0_0_8px_#f43f5e]" />
                  <span>Novo Registro</span>
                </div>
                <DialogTitle className="text-xl font-bold text-foreground">
                  Adicionar jogo à coleção
                </DialogTitle>
              </DialogHeader>

              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  id="nome"
                  type="text"
                  autoComplete="off"
                  autoFocus
                  value={search}
                  onChange={(e) => {
                    setBusca(e.target.value);
                    setSugestoesAbertas(true);
                  }}
                  onFocus={() => setSugestoesAbertas(true)}
                  onBlur={() => {
                    if (blurTimerRef.current !== null)
                      window.clearTimeout(blurTimerRef.current);
                    blurTimerRef.current = window.setTimeout(
                      () => setSugestoesAbertas(false),
                      200,
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !form.nome && search) {
                      e.preventDefault();
                    }
                    if (!suggestionsOpen || suggestions.length === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setFocusedIndex((prev) =>
                        prev < suggestions.length - 1 ? prev + 1 : prev,
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setFocusedIndex((prev) => (prev > 0 ? prev - 1 : prev));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const picked =
                        focusedIndex >= 0 && focusedIndex < suggestions.length
                          ? suggestions[focusedIndex]
                          : suggestions[0];
                      if (picked) selectSuggestion(picked);
                    }
                  }}
                  placeholder="Digite o nome do jogo (ex: Resident Evil 4, GTA V, Zelda)..."
                  className="h-11 w-full rounded-xl border border-border bg-surface-2 pl-10 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
                {isSearching ? (
                  <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary" />
                ) : search ? (
                  <button
                    type="button"
                    onClick={() => setBusca("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}

                {suggestionsOpen &&
                (isSearching || suggestions.length > 0 || searchTerm.length >= 2) ? (
                  <div
                    onScroll={(e) => {
                      const el = e.currentTarget;
                      if (
                        hasMoreSuggestions &&
                        !isFetchingNextSuggestions &&
                        el.scrollTop + el.clientHeight >= el.scrollHeight - 70
                      ) {
                        void fetchMoreSuggestions();
                      }
                    }}
                    className="absolute z-50 mt-1.5 max-h-72 w-full overflow-y-auto overflow-x-hidden rounded-xl border border-border bg-popover p-1.5 shadow-2xl"
                  >
                    {isSearching && suggestions.length === 0 ? (
                      <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        <span>Buscando na IGDB…</span>
                      </div>
                    ) : !isSearching && suggestions.length === 0 ? (
                      <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                        Nenhum jogo encontrado para "{searchTerm}".
                      </p>
                    ) : null}

                    {suggestions.map((s, idx) => {
                      const alreadyOwned = games.find((g) => isSameIgdbGame(g, s));
                      return (
                        <button
                          key={s.id}
                          type="button"
                          ref={(el) => {
                            if (el && focusedIndex === idx) {
                              el.scrollIntoView({ block: "nearest" });
                            }
                          }}
                          className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            focusedIndex === idx
                              ? "bg-surface-2 text-foreground"
                              : "hover:bg-surface-2/80"
                          }`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => selectSuggestion(s)}
                        >
                          {s.imagem ? (
                            <img
                              src={s.imagem}
                              alt={s.nome}
                              loading="lazy"
                              className="h-12 w-9 shrink-0 rounded-md border border-border/60 object-cover shadow-sm"
                            />
                          ) : (
                            <span className="h-12 w-9 shrink-0 rounded-md bg-surface" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p
                              className="truncate font-display text-sm font-semibold text-foreground"
                              title={s.nome}
                            >
                              {s.nome}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {translateGenres(s.genero)}
                            </p>
                          </div>
                          {alreadyOwned && (
                            <span className="shrink-0 rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                              {alreadyOwned.status}
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {isFetchingNextSuggestions && (
                      <div className="flex items-center justify-center gap-2 py-2.5 text-[11px] text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                        <span>Carregando mais jogos…</span>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {duplicatedGame && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Você já possui <strong>{duplicatedGame.nome}</strong> cadastrado como{" "}
                <strong>{duplicatedGame.status}</strong>.
              </span>
            </div>
          )}

          {/* Seletor Visual de Status (Pílulas Interativas v3) */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Status</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STATUS_CARDS.map(({ value, label, Icon, activeClass }) => {
                const active = form.status === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      set("status")(value);
                      if (
                        value === "Platinado" &&
                        !form.data_platinado &&
                        form.data_zerado
                      ) {
                        set("data_platinado")(form.data_zerado);
                      }
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all cursor-pointer ${
                      active
                        ? activeClass
                        : "border-border bg-surface-2/60 text-muted-foreground hover:border-border/80 hover:bg-surface-2 hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Seletor Visual de Plataforma (1 clique) */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Plataforma</Label>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {PLATFORM_OPTIONS.map((p) => {
                const active = form.plataforma === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => set("plataforma")(active ? "" : p)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? "border-primary bg-primary/15 text-primary shadow-sm"
                        : "border-border bg-surface-2/60 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Campos condicionais para Zerado */}
          {form.status === "Zerado" && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/80 bg-surface-2/40 p-3.5 sm:grid-cols-3">
              <div className="flex flex-col space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Zerado em</Label>
                  <button
                    type="button"
                    onClick={() => set("data_zerado")(todayIso())}
                    className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Hoje
                  </button>
                </div>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={`h-9 justify-start bg-surface-2 px-3 text-left text-xs font-normal ${
                        !form.data_zerado ? "text-muted-foreground" : ""
                      }`}
                    >
                      <CalendarIcon className="mr-2 h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {form.data_zerado
                          ? format(new Date(form.data_zerado + "T12:00:00"), "dd/MM/yyyy")
                          : "Selecione"}
                      </span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={
                        form.data_zerado
                          ? new Date(form.data_zerado + "T12:00:00")
                          : undefined
                      }
                      onSelect={(d) => set("data_zerado")(d ? format(d, "yyyy-MM-dd") : "")}
                      initialFocus
                    />
                    {form.data_zerado && (
                      <div className="flex justify-end border-t border-border p-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => set("data_zerado")("")}
                        >
                          Limpar data
                        </Button>
                      </div>
                    )}
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nota" className="flex items-center gap-1 text-xs">
                  <Star className="h-3 w-3 text-amber-400" />
                  Nota (0–10)
                </Label>
                <Input
                  id="nota"
                  inputMode="decimal"
                  placeholder="Ex: 9,5"
                  value={form.nota}
                  onChange={(e) => set("nota")(e.target.value)}
                  className="h-9 bg-surface-2 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="horas" className="flex items-center gap-1 text-xs">
                  <Clock className="h-3 w-3 text-muted-foreground" />
                  Horas jogadas
                </Label>
                <Input
                  id="horas"
                  inputMode="decimal"
                  placeholder="Ex: 42"
                  value={form.horas_jogadas}
                  onChange={(e) => set("horas_jogadas")(e.target.value)}
                  className="h-9 bg-surface-2 text-xs"
                />
              </div>
            </div>
          )}

          {/* Campos condicionais para Platinado */}
          {form.status === "Platinado" && (
            <div className="space-y-3 rounded-xl border border-border/80 bg-surface-2/40 p-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Zerado em</Label>
                    <button
                      type="button"
                      onClick={() => set("data_zerado")(todayIso())}
                      className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Hoje
                    </button>
                  </div>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={`h-9 justify-start bg-surface-2 px-3 text-left text-xs font-normal ${
                          !form.data_zerado ? "text-muted-foreground" : ""
                        }`}
                      >
                        <CalendarIcon className="mr-2 h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {form.data_zerado
                            ? format(
                                new Date(form.data_zerado + "T12:00:00"),
                                "dd/MM/yyyy",
                              )
                            : "Selecione"}
                        </span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={
                          form.data_zerado
                            ? new Date(form.data_zerado + "T12:00:00")
                            : undefined
                        }
                        onSelect={(d) =>
                          set("data_zerado")(d ? format(d, "yyyy-MM-dd") : "")
                        }
                        initialFocus
                      />
                      {form.data_zerado && (
                        <div className="flex justify-end border-t border-border p-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => set("data_zerado")("")}
                          >
                            Limpar data
                          </Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="flex flex-col space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">
                      Platinado em <span className="text-destructive">*</span>
                    </Label>
                    <button
                      type="button"
                      onClick={() => set("data_platinado")(todayIso())}
                      className="text-[10px] font-semibold text-platinum hover:underline cursor-pointer"
                    >
                      Hoje
                    </button>
                  </div>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={`h-9 justify-start bg-surface-2 px-3 text-left text-xs font-normal ${
                          !form.data_platinado ? "text-muted-foreground" : ""
                        }`}
                      >
                        <CalendarIcon className="mr-2 h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {form.data_platinado
                            ? format(
                                new Date(form.data_platinado + "T12:00:00"),
                                "dd/MM/yyyy",
                              )
                            : "Selecione"}
                        </span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={
                          form.data_platinado
                            ? new Date(form.data_platinado + "T12:00:00")
                            : undefined
                        }
                        onSelect={(d) =>
                          set("data_platinado")(d ? format(d, "yyyy-MM-dd") : "")
                        }
                        initialFocus
                      />
                      {form.data_platinado && (
                        <div className="flex justify-end border-t border-border p-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => set("data_platinado")("")}
                          >
                            Limpar data
                          </Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="nota" className="flex items-center gap-1 text-xs">
                    <Star className="h-3 w-3 text-amber-400" />
                    Nota (0–10)
                  </Label>
                  <Input
                    id="nota"
                    inputMode="decimal"
                    placeholder="Ex: 10"
                    value={form.nota}
                    onChange={(e) => set("nota")(e.target.value)}
                    className="h-9 bg-surface-2 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="horas" className="flex items-center gap-1 text-xs">
                    <Clock className="h-3 w-3 text-muted-foreground" />
                    Horas jogadas
                  </Label>
                  <Input
                    id="horas"
                    inputMode="decimal"
                    placeholder="Ex: 65"
                    value={form.horas_jogadas}
                    onChange={(e) => set("horas_jogadas")(e.target.value)}
                    className="h-9 bg-surface-2 text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Campo condicional para Jogando */}
          {form.status === "Jogando" && (
            <div className="rounded-xl border border-border/80 bg-surface-2/40 p-3.5 space-y-1.5">
              <Label htmlFor="horas" className="flex items-center gap-1 text-xs">
                <Clock className="h-3 w-3 text-emerald-400" />
                Horas jogadas até o momento
              </Label>
              <Input
                id="horas"
                inputMode="decimal"
                placeholder="Ex: 12"
                value={form.horas_jogadas}
                onChange={(e) => set("horas_jogadas")(e.target.value)}
                className="h-9 bg-surface-2 text-xs"
              />
            </div>
          )}

          {/* Campo condicional para Quero jogar (Backlog) */}
          {form.status === "Quero jogar" && (
            <div className="rounded-xl border border-border/80 bg-surface-2/40 p-3.5 space-y-2">
              <Label className="flex items-center gap-1.5 text-xs">
                <ListOrdered className="h-3.5 w-3.5 text-amber-400" />
                Posição na Minha fila
              </Label>
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-surface-2 p-1">
                {(
                  [
                    { value: "none", label: "Não adicionar" },
                    { value: "end", label: "Fim da fila" },
                    { value: "top", label: "Topo (#1)" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFilaOpcao(opt.value)}
                    className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      filaOpcao === opt.value
                        ? opt.value === "none"
                          ? "bg-background text-foreground shadow-sm"
                          : "bg-amber-400 text-black shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              className="flex-1 border-border bg-surface-2 text-xs font-semibold hover:bg-surface"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="flex-[2] text-xs font-bold shadow-[0_0_16px_rgba(244,63,94,0.3)]"
              disabled={createMutation.isPending || !form.nome.trim()}
            >
              {createMutation.isPending ? "Salvando…" : "Salvar na Coleção"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
