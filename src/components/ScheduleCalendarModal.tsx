import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarIcon,
  Clock,
  Gamepad2,
  Loader2,
  Puzzle,
  Rocket,
  Search,
  Sparkles,
  X,
} from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { PLATFORM_OPTIONS, normalizeGameTitle, type Game } from "@/lib/games";
import { searchGames, type GameSuggestion } from "@/lib/game-search.functions";
import { getGameModalDetails } from "@/lib/game-details.server";
import type { CalendarRadarRelease } from "@/lib/calendar.functions";
import {
  createCalendarEvent,
  detectHltbCollision,
  toSmallIgdbCover,
  updateCalendarEvent,
  type CalendarEvent,
  type CalendarEventType,
} from "@/lib/calendar";

type ScheduleCalendarModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDateIso: string;
  editingEvent?: CalendarEvent | null;
  userGames: Game[];
  events: CalendarEvent[];
  personalRadarReleases: CalendarRadarRelease[];
  onSaved?: (savedDateIso: string) => void;
};

export function ScheduleCalendarModal({
  open,
  onOpenChange,
  defaultDateIso,
  editingEvent,
  userGames,
  events,
  personalRadarReleases,
  onSaved,
}: ScheduleCalendarModalProps) {
  const queryClient = useQueryClient();

  const [tipo, setTipo] = useState<CalendarEventType>("release");
  const [dataEvento, setDataEvento] = useState(defaultDateIso);
  const [titulo, setTitulo] = useState("");
  const [imagem, setImagem] = useState<string | null>(null);
  const [igdbId, setIgdbId] = useState<number | null>(null);
  const [jogoId, setJogoId] = useState<string | null>(null);
  const [isDlc, setIsDlc] = useState(false);
  const [plataforma, setPlataforma] = useState("");
  const [notaLembrete, setNotaLembrete] = useState("");
  const [tempoEstimado, setTempoEstimado] = useState<number | null>(null);
  const [autoDateFilled, setAutoDateFilled] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedTerm, setDebouncedTerm] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [datePopoverOpen, setDatePopoverOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    if (editingEvent) {
      setTipo(editingEvent.tipo);
      setDataEvento(editingEvent.data_evento);
      setTitulo(editingEvent.titulo);
      setImagem(editingEvent.imagem ?? null);
      setIgdbId(editingEvent.igdb_id ?? null);
      setJogoId(editingEvent.jogo_id ?? null);
      setIsDlc(Boolean(editingEvent.is_dlc));
      setPlataforma(editingEvent.plataforma ?? "");
      setNotaLembrete(editingEvent.nota_lembrete ?? "");
      setTempoEstimado(
        editingEvent.tempo_estimado !== null && editingEvent.tempo_estimado !== undefined
          ? Number(editingEvent.tempo_estimado)
          : null,
      );
      setSearchInput(editingEvent.titulo);
    } else {
      setTipo("release");
      setDataEvento(defaultDateIso);
      setTitulo("");
      setImagem(null);
      setIgdbId(null);
      setJogoId(null);
      setIsDlc(false);
      setPlataforma("");
      setNotaLembrete("");
      setTempoEstimado(null);
      setSearchInput("");
    }
    setDebouncedTerm("");
    setShowDropdown(false);
    setAutoDateFilled(false);
  }, [open, editingEvent, defaultDateIso]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed.length < 2) {
      setDebouncedTerm("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedTerm(trimmed);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const { data: suggestions = [], isFetching: isSearching } = useQuery({
    queryKey: ["calendar-game-search", debouncedTerm],
    queryFn: () =>
      searchGames({
        data: { termo: debouncedTerm, page: 1, includeDlcs: true },
      }),
    enabled: open && showDropdown && debouncedTerm.length >= 2,
    staleTime: 10 * 60 * 1000,
  });

  // Busca silenciosa do tempo HLTB quando agendar "Dia para Jogar" de um título ainda sem tempo_zerar
  const shouldFetchHltb =
    open &&
    tipo === "play_plan" &&
    titulo.trim().length >= 2 &&
    tempoEstimado === null;

  const { data: modalDetails, isFetching: isFetchingHltb } = useQuery({
    queryKey: ["calendar-hltb-estimate", titulo.trim()],
    queryFn: () =>
      getGameModalDetails({
        data: {
          nome: titulo.trim(),
          imagem,
          needTimeToBeat: true,
          includeAchievements: false,
        },
      }),
    enabled: shouldFetchHltb,
    staleTime: 30 * 60 * 1000,
  });

  const resolvedHours = useMemo(() => {
    if (tempoEstimado !== null && tempoEstimado > 0) return tempoEstimado;
    if (jogoId) {
      const linked = userGames.find((g) => g.id === jogoId);
      if (linked?.tempo_zerar && Number(linked.tempo_zerar) > 0) {
        return Number(linked.tempo_zerar);
      }
    }
    const fetched = modalDetails?.timeToBeat?.mainHours ?? null;
    return fetched && fetched > 0 ? fetched : null;
  }, [tempoEstimado, jogoId, userGames, modalDetails]);

  const backlogCandidates = useMemo(() => {
    return userGames
      .filter(
        (g) =>
          g.status === "Quero jogar" ||
          g.status === "Pausado" ||
          g.status === "Jogando",
      )
      .sort((a, b) => {
        const pa = a.fila_posicao ?? 9999;
        const pb = b.fila_posicao ?? 9999;
        if (pa !== pb) return pa - pb;
        return a.nome.localeCompare(b.nome, "pt-BR");
      })
      .slice(0, 14);
  }, [userGames]);

  const collisionWarning = useMemo(() => {
    if (tipo !== "play_plan") return null;
    return detectHltbCollision({
      playDateIso: dataEvento,
      estimatedHours: resolvedHours,
      excludeEventId: editingEvent?.id,
      playTitle: titulo,
      events,
      personalRadarReleases,
    });
  }, [
    tipo,
    dataEvento,
    resolvedHours,
    editingEvent?.id,
    titulo,
    events,
    personalRadarReleases,
  ]);

  function handleSelectSuggestion(item: GameSuggestion) {
    const parsedIgdb = Number(item.id);
    const cleanIgdb = Number.isFinite(parsedIgdb) && parsedIgdb > 0 ? parsedIgdb : null;

    const existingInCollection = userGames.find(
      (g) =>
        (cleanIgdb && g.igdb_id === cleanIgdb) ||
        normalizeGameTitle(g.nome) === normalizeGameTitle(item.nome),
    );

    setTitulo(item.nome);
    setSearchInput(item.nome);
    setImagem(item.imagem);
    setIgdbId(cleanIgdb);
    setIsDlc(Boolean(item.isDlc));
    setJogoId(existingInCollection?.id ?? null);

    if (existingInCollection?.plataforma && !plataforma) {
      setPlataforma(existingInCollection.plataforma);
    }

    if (
      existingInCollection?.tempo_zerar &&
      Number(existingInCollection.tempo_zerar) > 0
    ) {
      setTempoEstimado(Number(existingInCollection.tempo_zerar));
    } else {
      setTempoEstimado(null);
    }

    if (tipo === "release" && item.dataLancamentoIso) {
      setDataEvento(item.dataLancamentoIso);
      setAutoDateFilled(true);
    } else {
      setAutoDateFilled(false);
    }

    setShowDropdown(false);
  }

  function handleSelectBacklogGame(game: Game) {
    setTitulo(game.nome);
    setSearchInput(game.nome);
    setImagem(game.imagem);
    setIgdbId(game.igdb_id ?? null);
    setJogoId(game.id);
    setIsDlc(false);
    if (game.plataforma) setPlataforma(game.plataforma);
    setTempoEstimado(
      game.tempo_zerar && Number(game.tempo_zerar) > 0
        ? Number(game.tempo_zerar)
        : null,
    );
    setAutoDateFilled(false);
    setShowDropdown(false);
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleanTitulo = titulo.trim();
      if (!cleanTitulo) {
        throw new Error("Informe o nome do jogo ou DLC.");
      }
      if (!dataEvento || !/^\d{4}-\d{2}-\d{2}$/.test(dataEvento)) {
        throw new Error("Selecione uma data válida.");
      }

      const payload = {
        data_evento: dataEvento,
        tipo,
        is_dlc: isDlc,
        titulo: cleanTitulo.slice(0, 150),
        imagem: imagem || null,
        igdb_id: igdbId,
        jogo_id: jogoId,
        plataforma: plataforma || null,
        tempo_estimado: resolvedHours,
        nota_lembrete: notaLembrete.trim() ? notaLembrete.trim().slice(0, 240) : null,
      };

      if (editingEvent) {
        return updateCalendarEvent(editingEvent.id, payload);
      }
      return createCalendarEvent(payload);
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      toast.success(
        editingEvent
          ? "Agendamento atualizado!"
          : saved.tipo === "release"
            ? "Estreia adicionada ao calendário!"
            : "Dia de jogatina agendado!",
      );
      onSaved?.(saved.data_evento);
      onOpenChange(false);
    },
    onError: (err: any) => {
      toast.error(err?.message || "Não foi possível salvar no calendário.");
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto border-border bg-[#0E0E15] p-0 text-foreground sm:max-w-lg">
        <div className="border-b border-border/80 bg-gradient-to-r from-[#191017] via-[#12121B] to-[#0E0E15] px-5 py-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-extrabold tracking-tight text-foreground">
              <span className="h-4 w-1 rounded-full bg-primary shadow-[0_0_10px_rgba(244,63,94,0.85)]" />
              {editingEvent ? "Editar Agendamento" : "Agendar no Calendário"}
            </DialogTitle>
          </DialogHeader>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4 px-5 py-4"
        >
          {/* Tipo do Lembrete */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">O que deseja marcar?</Label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTipo("release")}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                  tipo === "release"
                    ? "border-primary bg-primary/15 text-foreground shadow-[0_0_18px_rgba(244,63,94,0.18)]"
                    : "border-border bg-surface-2/50 text-muted-foreground hover:border-border/80 hover:text-foreground"
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    tipo === "release"
                      ? "bg-primary text-white"
                      : "bg-surface text-muted-foreground"
                  }`}
                >
                  <Rocket className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold">Estreia / DLC</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    Lançamento aguardado
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTipo("play_plan");
                  setAutoDateFilled(false);
                }}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                  tipo === "play_plan"
                    ? "border-emerald-400/80 bg-emerald-500/15 text-foreground shadow-[0_0_18px_rgba(16,185,129,0.16)]"
                    : "border-border bg-surface-2/50 text-muted-foreground hover:border-border/80 hover:text-foreground"
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    tipo === "play_plan"
                      ? "bg-emerald-500 text-black"
                      : "bg-surface text-muted-foreground"
                  }`}
                >
                  <Gamepad2 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold">Jogar no Dia</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    Reservar data p/ jogar
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Atalho 1-clique do Backlog quando for "Quero Jogar no Dia" */}
          {tipo === "play_plan" && backlogCandidates.length > 0 && !editingEvent && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Escolher rápido da sua fila / backlog
              </Label>
              <div className="flex gap-2 overflow-x-auto pb-1.5">
                {backlogCandidates.map((g) => {
                  const selected = jogoId === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handleSelectBacklogGame(g)}
                      className={`group flex w-20 shrink-0 flex-col items-center gap-1 rounded-xl border p-1.5 text-center transition-all cursor-pointer ${
                        selected
                          ? "border-emerald-400 bg-emerald-500/15"
                          : "border-border/70 bg-surface-2/40 hover:border-emerald-400/50 hover:bg-surface-2"
                      }`}
                    >
                      <div className="relative aspect-[2/3] w-14 overflow-hidden rounded-lg bg-surface">
                        {g.imagem ? (
                          <img
                            src={toSmallIgdbCover(g.imagem) ?? g.imagem}
                            alt={g.nome}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                            <Gamepad2 className="h-4 w-4" />
                          </div>
                        )}
                        {g.fila_posicao !== null && g.fila_posicao !== undefined && (
                          <span className="absolute left-1 top-1 rounded bg-amber-400 px-1 text-[9px] font-extrabold text-black">
                            #{g.fila_posicao}
                          </span>
                        )}
                      </div>
                      <span className="line-clamp-2 text-[10px] font-medium leading-tight text-foreground">
                        {g.nome}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Busca de Jogo ou DLC na IGDB */}
          <div className="relative space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              Jogo ou DLC (busca automática na IGDB)
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(e) => {
                  const v = e.target.value;
                  setSearchInput(v);
                  setTitulo(v);
                  setShowDropdown(true);
                  if (!v.trim()) {
                    setImagem(null);
                    setIgdbId(null);
                    setJogoId(null);
                  }
                }}
                onFocus={() => {
                  if (searchInput.trim().length >= 2) setShowDropdown(true);
                }}
                placeholder={
                  tipo === "release"
                    ? "Ex.: Grand Theft Auto VI, Diablo IV: Lord of Hatred..."
                    : "Busque um jogo ou digite o título..."
                }
                className="h-10 bg-surface-2 pl-9 pr-8 text-xs"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setTitulo("");
                    setImagem(null);
                    setIgdbId(null);
                    setJogoId(null);
                    setTempoEstimado(null);
                    setAutoDateFilled(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {showDropdown && debouncedTerm.length >= 2 && (
              <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-[#13131D] p-1.5 shadow-2xl">
                {isSearching ? (
                  <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                    Buscando jogos e DLCs na IGDB...
                  </div>
                ) : suggestions.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-muted-foreground">
                    Nenhum resultado na IGDB — você pode salvar com o título digitado.
                  </div>
                ) : (
                  suggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectSuggestion(item)}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-surface-2 cursor-pointer"
                    >
                      <div className="h-12 w-9 shrink-0 overflow-hidden rounded bg-surface">
                        {item.imagem ? (
                          <img
                            src={toSmallIgdbCover(item.imagem) ?? item.imagem}
                            alt={item.nome}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                            <Gamepad2 className="h-3.5 w-3.5" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs font-bold text-foreground">
                            {item.nome}
                          </p>
                          {item.isDlc && (
                            <span className="shrink-0 rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-300">
                              DLC
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          {item.parentGameName && (
                            <span className="truncate text-violet-300/80">
                              Jogo base: {item.parentGameName}
                            </span>
                          )}
                          {item.dataLancamentoIso ? (
                            <span className="font-medium text-primary/90">
                              Estreia:{" "}
                              {format(
                                new Date(item.dataLancamentoIso + "T12:00:00"),
                                "dd/MM/yyyy",
                              )}
                            </span>
                          ) : (
                            <span>Data oficial TBD</span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Preview do Jogo Selecionado */}
          {titulo.trim() && (imagem || igdbId || jogoId) && (
            <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-surface-2/50 p-2.5">
              <div className="h-14 w-10 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-surface">
                {imagem ? (
                  <img
                    src={toSmallIgdbCover(imagem) ?? imagem}
                    alt={titulo}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <Gamepad2 className="h-4 w-4" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-foreground">{titulo}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {isDlc && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-violet-500/30 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                      <Puzzle className="h-2.5 w-2.5" />
                      DLC / Expansão
                    </span>
                  )}
                  {tipo === "play_plan" && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      <Clock className="h-2.5 w-2.5 text-emerald-400" />
                      {isFetchingHltb
                        ? "Calculando HLTB..."
                        : resolvedHours
                          ? `~${Math.round(resolvedHours)}h p/ zerar`
                          : "Tempo HLTB indisponível"}
                    </span>
                  )}
                  {autoDateFilled && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                      <Sparkles className="h-2.5 w-2.5" />
                      Data oficial preenchida
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Data + Flag DLC */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                {tipo === "release" ? "Data de Estreia" : "Dia para Jogar"}
              </Label>
              <Popover open={datePopoverOpen} onOpenChange={setDatePopoverOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 w-full justify-start bg-surface-2 px-3 text-left text-xs font-medium"
                  >
                    <CalendarIcon className="mr-2 h-3.5 w-3.5 shrink-0 text-primary" />
                    {dataEvento
                      ? format(new Date(dataEvento + "T12:00:00"), "dd/MM/yyyy")
                      : "Selecionar data"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={
                      dataEvento ? new Date(dataEvento + "T12:00:00") : undefined
                    }
                    onSelect={(d) => {
                      if (d) {
                        setDataEvento(format(d, "yyyy-MM-dd"));
                        setAutoDateFilled(false);
                        setDatePopoverOpen(false);
                      }
                    }}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Formato</Label>
              <button
                type="button"
                onClick={() => setIsDlc((v) => !v)}
                className={`flex h-10 w-full items-center justify-between rounded-xl border px-3 text-xs font-semibold transition-all cursor-pointer ${
                  isDlc
                    ? "border-violet-400/70 bg-violet-500/15 text-violet-200"
                    : "border-border bg-surface-2 text-muted-foreground hover:text-foreground"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Puzzle className="h-3.5 w-3.5" />
                  DLC / Expansão
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    isDlc
                      ? "bg-violet-500 text-white"
                      : "bg-surface text-muted-foreground"
                  }`}
                >
                  {isDlc ? "SIM" : "NÃO"}
                </span>
              </button>
            </div>
          </div>

          {/* Alerta Inteligente de Colisão via HLTB (Incremento I4) */}
          {collisionWarning && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                collisionWarning.severity === "critical"
                  ? "border-primary/45 bg-primary/10 text-rose-200"
                  : "border-amber-500/45 bg-amber-500/10 text-amber-200"
              }`}
            >
              <AlertTriangle
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  collisionWarning.severity === "critical"
                    ? "text-primary"
                    : "text-amber-400"
                }`}
              />
              <div className="leading-relaxed">
                <strong className="font-bold">Janela apertada antes de estreia:</strong>{" "}
                <strong>{collisionWarning.releaseTitle}</strong> lança{" "}
                {collisionWarning.daysUntilRelease === 1
                  ? "no dia seguinte"
                  : `${collisionWarning.daysUntilRelease} dias depois`}{" "}
                (
                {format(
                  new Date(collisionWarning.releaseDateIso + "T12:00:00"),
                  "dd/MM",
                )}
                ). Zerar este jogo (~{collisionWarning.estimatedHours}h no HLTB) a tempo
                exigiria cerca de{" "}
                <strong>
                  {String(collisionWarning.hoursPerDayNeeded).replace(".", ",")}h/dia
                </strong>
                .
              </div>
            </div>
          )}

          {/* Plataforma opcional */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              Plataforma (opcional)
            </Label>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {PLATFORM_OPTIONS.map((p) => {
                const active = plataforma === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPlataforma(active ? "" : p)}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-all cursor-pointer ${
                      active
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-surface-2/60 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nota / Lembrete opcional */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              Observação (opcional)
            </Label>
            <Input
              value={notaLembrete}
              onChange={(e) => setNotaLembrete(e.target.value)}
              maxLength={240}
              placeholder="Ex.: Jogar no Day One, co-op no feriado, pré-load liberado..."
              className="h-9 bg-surface-2 text-xs"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border/70 pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={saveMutation.isPending || !titulo.trim()}
              className="bg-primary px-4 text-xs font-bold text-white shadow-[0_0_16px_rgba(244,63,94,0.35)] hover:bg-primary/90"
            >
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Salvando...
                </>
              ) : editingEvent ? (
                "Salvar alterações"
              ) : (
                "Confirmar no Calendário"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
