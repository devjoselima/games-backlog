import { useState, useEffect, useRef, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import {
  Award,
  CalendarDays,
  CalendarIcon,
  CheckCircle2,
  Clock,
  Loader2,
  Medal,
  RefreshCw,
  Rocket,
  Sparkles,
  Trash2,
  Trophy,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  PLATFORM_OPTIONS,
  STATUS_OPTIONS,
  formatGameStatus,
  normalizeGameTitle,
  saveGameDetailsToDb,
  type Game,
  type PsnTrophyBreakdown,
} from "@/lib/games";
import { getGameModalDetails, type GameReleaseInfo } from "@/lib/game-details.server";
import { calendarEventsQuery, createCalendarEvent } from "@/lib/calendar";

function getHighResCover(url?: string | null): string | null {
  if (!url) return null;
  return url.replace(
    /\/t_(?:cover_big|cover_small|thumb|logo_med)\//i,
    "/t_cover_big_2x/",
  );
}

export function EditGameModal({
  jogo,
  capa,
  children,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: {
  jogo: Game;
  capa?: string | null;
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const highResCapa = getHighResCover(capa ?? jogo.imagem);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOnOpenChange) controlledOnOpenChange(next);
    if (controlledOpen === undefined) setInternalOpen(next);
  };
  const [form, setForm] = useState({
    plataforma: jogo.plataforma || "",
    status: jogo.status || "Zerado",
    data_zerado: jogo.data_zerado || (jogo.ano_jogado && jogo.status !== "Platinado" ? `${jogo.ano_jogado}-01-01` : ""),
    data_platinado:
      jogo.data_platinado ||
      (jogo.status === "Platinado"
        ? (jogo.data_zerado || (jogo.ano_jogado ? `${jogo.ano_jogado}-01-01` : ""))
        : ""),
    nota: jogo.nota ? String(jogo.nota) : "",
    horas_jogadas: jogo.horas_jogadas ? String(jogo.horas_jogadas) : "",
  });

  const [details, setDetails] = useState<{
    tempo_zerar: number | null;
    tempo_platinar: number | null;
    trofeus_obtidos: number | null;
    trofeus_totais: number | null;
    trofeus_psn: PsnTrophyBreakdown | null;
  }>({
    tempo_zerar: jogo.tempo_zerar ?? null,
    tempo_platinar: jogo.tempo_platinar ?? null,
    trofeus_obtidos: jogo.trofeus_obtidos ?? null,
    trofeus_totais: jogo.trofeus_totais ?? null,
    trofeus_psn: jogo.trofeus_psn ?? null,
  });
  const [loadingTime, setLoadingTime] = useState(false);
  const [loadingTrophies, setLoadingTrophies] = useState(false);
  const [releaseInfo, setReleaseInfo] = useState<GameReleaseInfo | null>(null);
  const wasOpenRef = useRef(false);
  const queryClient = useQueryClient();

  const { data: calendarEvents = [] } = useQuery({
    ...calendarEventsQuery,
    enabled: open,
  });

  const existingCalendarReminder = useMemo(() => {
    const normTitle = normalizeGameTitle(jogo.nome);
    return (
      calendarEvents.find(
        (ev) =>
          ev.tipo === "release" &&
          ((jogo.igdb_id && ev.igdb_id === jogo.igdb_id) ||
            ev.jogo_id === jogo.id ||
            (normTitle && normalizeGameTitle(ev.titulo) === normTitle)),
      ) ?? null
    );
  }, [calendarEvents, jogo.id, jogo.igdb_id, jogo.nome]);

  const addToCalendarMutation = useMutation({
    mutationFn: (dateIso: string) =>
      createCalendarEvent({
        data_evento: dateIso,
        tipo: "release",
        is_dlc: Boolean(releaseInfo?.isDlc),
        titulo: jogo.nome,
        imagem: jogo.imagem ?? capa ?? null,
        igdb_id: jogo.igdb_id ?? releaseInfo?.igdbId ?? null,
        jogo_id: jogo.id,
        plataforma: form.plataforma || jogo.plataforma || null,
        nota_lembrete: "Adicionado pela modal do jogo",
      }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["calendar-personal-radar"] });
      toast.success(
        `Estreia agendada no Calendário para ${format(new Date(saved.data_evento + "T12:00:00"), "dd/MM/yyyy")}!`,
      );
    },
    onError: (e: Error) => toast.error(e.message || "Não foi possível adicionar ao calendário."),
  });

  const showTrophiesSection =
    form.status === "Jogando" || form.status === "Zerado" || form.status === "Platinado";
  const supportsTrophiesPlatform =
    form.plataforma === "PSN" || form.plataforma === "Steam";

  const fetchAndPersistDetails = async (opts: {
    forceTime?: boolean;
    forceTrophies?: boolean;
    plataformaAtual?: string;
    statusAtual?: string;
  }) => {
    const plat = opts.plataformaAtual ?? form.plataforma;
    const st = opts.statusAtual ?? form.status;
    const canShowTrophies =
      (st === "Jogando" || st === "Zerado" || st === "Platinado") &&
      (plat === "PSN" || plat === "Steam");

    const needTime =
      Boolean(opts.forceTime) ||
      (details.tempo_zerar === null && details.tempo_platinar === null);
    const needAch =
      canShowTrophies &&
      (Boolean(opts.forceTrophies) ||
        details.trofeus_totais === null ||
        (plat === "PSN" && !details.trofeus_psn));

    if (!needTime && !needAch) return;

    if (needTime) {
      setLoadingTime(true);
    }
    if (needAch) {
      setLoadingTrophies(true);
    }

    try {
      const res = await getGameModalDetails({
        data: {
          nome: jogo.nome,
          imagem: jogo.imagem ?? capa ?? null,
          igdbId: jogo.igdb_id ?? null,
          plataforma: plat || null,
          includeAchievements: needAch,
          needTimeToBeat: needTime,
          forceRefreshAchievements: Boolean(opts.forceTrophies),
        },
      });

      if (res.release !== undefined) {
        setReleaseInfo(res.release ?? null);
      }

      const patch: Partial<typeof details> = {};
      if (needTime && !res.release?.isUnreleased && res.timeToBeat) {
        patch.tempo_zerar = res.timeToBeat.mainHours;
        patch.tempo_platinar = res.timeToBeat.completionistHours;
      }
      if (needAch && res.achievements) {
        patch.trofeus_obtidos = res.achievements.unlocked;
        patch.trofeus_totais = res.achievements.total;
        patch.trofeus_psn = res.achievements.breakdown ?? null;
      }

      if (Object.keys(patch).length > 0) {
        setDetails((prev) => ({ ...prev, ...patch }));
        await saveGameDetailsToDb(jogo.id, patch);
        queryClient.setQueryData<Game[]>(["games"], (old) =>
          old ? old.map((g) => (g.id === jogo.id ? { ...g, ...patch } : g)) : old,
        );
      }
    } catch {
      // silent fallback
    } finally {
      if (needTime) setLoadingTime(false);
      if (needAch) setLoadingTrophies(false);
    }
  };

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const initialForm = {
      plataforma: jogo.plataforma || "",
      status: jogo.status || "Zerado",
      data_zerado:
        jogo.data_zerado ||
        (jogo.ano_jogado && jogo.status !== "Platinado" ? `${jogo.ano_jogado}-01-01` : ""),
      data_platinado:
        jogo.data_platinado ||
        (jogo.status === "Platinado"
          ? jogo.data_zerado || (jogo.ano_jogado ? `${jogo.ano_jogado}-01-01` : "")
          : ""),
      nota: jogo.nota ? String(jogo.nota) : "",
      horas_jogadas: jogo.horas_jogadas ? String(jogo.horas_jogadas) : "",
    };
    setForm(initialForm);
    setDetails({
      tempo_zerar: jogo.tempo_zerar ?? null,
      tempo_platinar: jogo.tempo_platinar ?? null,
      trofeus_obtidos: jogo.trofeus_obtidos ?? null,
      trofeus_totais: jogo.trofeus_totais ?? null,
      trofeus_psn: jogo.trofeus_psn ?? null,
    });

    const canShowTrophies =
      (initialForm.status === "Jogando" ||
        initialForm.status === "Zerado" ||
        initialForm.status === "Platinado") &&
      (initialForm.plataforma === "PSN" || initialForm.plataforma === "Steam");

    // Sempre atualiza silenciosamente em background os tempos do HowLongToBeat (e troféus quando aplicável)
    // para manter jogos recém-lançados ou atualizados sempre sincronizados sem travar a UI
    void fetchAndPersistDetails({
      plataformaAtual: initialForm.plataforma,
      statusAtual: initialForm.status,
      forceTime: true,
      forceTrophies: canShowTrophies,
    });
  }, [open, jogo]);

  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const atualizar = useMutation({
    mutationFn: async () => {
      const isConcluido = form.status === "Zerado" || form.status === "Platinado";
      const isPlatinado = form.status === "Platinado";
      const isJogando = form.status === "Jogando";
      const dataZeradoFinal = isConcluido ? (form.data_zerado || null) : null;
      const dataPlatinadoFinal = isPlatinado ? (form.data_platinado || null) : null;
      const dataReferencia = dataPlatinadoFinal || dataZeradoFinal;
      const anoJogadoFinal = dataReferencia ? Number(dataReferencia.split("-")[0]) : (isConcluido ? jogo.ano_jogado : null);
      const notaFinal = isConcluido && form.nota ? Number(form.nota.replace(",", ".")) : null;
      const horasFinal = (isConcluido || isJogando) && form.horas_jogadas ? Number(form.horas_jogadas.replace(",", ".")) : null;

      const payload: {
        plataforma?: string | null;
        status?: string;
        data_zerado?: string | null;
        data_platinado?: string | null;
        ano_jogado?: number | null;
        nota?: number | null;
        horas_jogadas?: number | null;
        fila_posicao?: number | null;
      } = {
        plataforma: form.plataforma || null,
        status: form.status,
        data_zerado: dataZeradoFinal,
        data_platinado: dataPlatinadoFinal,
        ano_jogado: anoJogadoFinal,
        nota: notaFinal,
        horas_jogadas: horasFinal,
      };

      // Se o jogo saiu do backlog ("Quero jogar" / "Pausado"), limpa sua posição na fila
      if (form.status !== "Quero jogar" && form.status !== "Pausado" && jogo.fila_posicao !== null) {
        payload.fila_posicao = null;
      }

      const { error } = await supabase
        .from("jogos")
        .update(payload)
        .eq("id", jogo.id);
      if (error) {
        if (
          error.message?.includes("data_platinado") ||
          error.message?.includes("fila_posicao") ||
          (error as any).code === "42703"
        ) {
          delete payload.data_platinado;
          delete payload.fila_posicao;
          const retry = await supabase.from("jogos").update(payload).eq("id", jogo.id);
          if (retry.error) throw retry.error;
        } else {
          throw error;
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["games"] });
      toast.success("Game atualizado!");
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const excluir = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("jogos").delete().eq("id", jogo.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["games"] });
      toast.success("Game excluído!");
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {children ? <DialogTrigger asChild>{children}</DialogTrigger> : null}
      <DialogContent className="sm:max-w-[540px] bg-background p-6 gap-0 border-border">
        <form
          className="flex flex-col gap-4 w-full"
          onSubmit={(e) => {
            e.preventDefault();
            if (form.status === "Platinado" && !form.data_platinado) {
              toast.error("Informe a data em que o jogo foi platinado");
              return;
            }
            atualizar.mutate();
          }}
        >
          {/* Topo: Capa 3:4 à esquerda + (Título, Tempo Zerar/Platinar e Status/Plataforma) à direita */}
          <div className="flex items-start gap-4">
            {highResCapa && (
              <div className="w-28 sm:w-32 aspect-[3/4] shrink-0 rounded-lg overflow-hidden border border-border/80 bg-surface-2 shadow-md">
                <img
                  src={highResCapa}
                  alt={jogo.nome}
                  className="h-full w-full object-cover"
                />
              </div>
            )}
            <div className="flex-1 min-w-0 flex flex-col gap-2.5">
              <DialogHeader className="text-left pr-6">
                <DialogTitle className="text-lg sm:text-xl font-bold line-clamp-2 leading-tight" title={jogo.nome}>
                  {jogo.nome}
                </DialogTitle>
              </DialogHeader>

              {/* Jogo ainda não lançado -> aviso + botão Adicionar no Calendário (sem consultar HLTB) */}
              {releaseInfo?.isUnreleased ? (
                <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/10 p-3">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/20 text-primary">
                      <Rocket className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-rose-100">
                        Jogo ainda não lançado
                      </p>
                      <p className="mt-0.5 text-[11px] text-rose-200/85">
                        {releaseInfo.releaseDateIso
                          ? `Lançamento previsto para ${format(
                              new Date(releaseInfo.releaseDateIso + "T12:00:00"),
                              "dd/MM/yyyy",
                            )}`
                          : releaseInfo.releaseLabel
                            ? `Lançamento previsto: ${releaseInfo.releaseLabel}`
                            : "Data oficial de lançamento ainda não definida (TBD)"}
                      </p>
                    </div>
                  </div>

                  {existingCalendarReminder ? (
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      No Calendário (
                      {format(
                        new Date(existingCalendarReminder.data_evento + "T12:00:00"),
                        "dd/MM/yyyy",
                      )}
                      )
                    </div>
                  ) : releaseInfo.releaseDateIso ? (
                    <button
                      type="button"
                      disabled={addToCalendarMutation.isPending}
                      onClick={() =>
                        addToCalendarMutation.mutate(releaseInfo.releaseDateIso!)
                      }
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white shadow-[0_0_14px_rgba(244,63,94,0.35)] transition-all hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
                    >
                      {addToCalendarMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CalendarDays className="h-3.5 w-3.5" />
                      )}
                      Adicionar no Calendário
                    </button>
                  ) : (
                    <div className="space-y-1">
                      <button
                        type="button"
                        disabled
                        title="Aguardando confirmação da data oficial de lançamento"
                        className="inline-flex w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-border/70 bg-surface-2/60 px-3 py-1.5 text-xs font-semibold text-muted-foreground opacity-70"
                      >
                        <CalendarDays className="h-3.5 w-3.5" />
                        Adicionar no Calendário
                      </button>
                      <p className="text-[10px] text-muted-foreground">
                        Disponível assim que a data exata de estreia for confirmada.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                /* Cards de Tempo (Zerar / Platinar) logo abaixo do título */
                <div className="relative grid grid-cols-2 gap-2">
                  <div className="flex items-center gap-2.5 rounded-lg border border-border/80 bg-surface-2/70 px-2.5 py-2">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-ember/15 text-ember">
                      <Clock className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-muted-foreground leading-none">
                        Zerar
                      </p>
                      {loadingTime && details.tempo_zerar === null ? (
                        <Skeleton className="mt-1 h-4 w-12" />
                      ) : (
                        <p className="mt-1 text-sm font-semibold text-foreground leading-none">
                          {details.tempo_zerar !== null
                            ? `~${String(details.tempo_zerar).replace(".", ",")}h`
                            : "—"}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1 rounded-lg border border-border/80 bg-surface-2/70 px-2.5 py-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-platinum/15 text-platinum">
                        <Trophy className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-muted-foreground leading-none">
                          Platinar
                        </p>
                        {loadingTime && details.tempo_platinar === null ? (
                          <Skeleton className="mt-1 h-4 w-12" />
                        ) : (
                          <p className="mt-1 text-sm font-semibold text-foreground leading-none">
                            {details.tempo_platinar !== null
                              ? `~${String(details.tempo_platinar).replace(".", ",")}h`
                              : "—"}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void fetchAndPersistDetails({ forceTime: true })}
                      disabled={loadingTime}
                      className="rounded p-1 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-50 cursor-pointer shrink-0"
                      title="Atualizar tempos do HowLongToBeat"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingTime ? "animate-spin text-ember" : ""}`} />
                    </button>
                  </div>
                </div>
              )}

              {/* Status e Plataforma preenchendo a base ao lado da capa */}
              <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                <div className="space-y-1">
                  <Label className="text-xs">Status</Label>
                  <Select
                    value={form.status}
                    onValueChange={(val) => {
                      set("status")(val);
                      if (val === "Platinado" && !form.data_platinado && form.data_zerado) {
                        set("data_platinado")(form.data_zerado);
                      }
                      if (val === "Jogando" || val === "Zerado" || val === "Platinado") {
                        void fetchAndPersistDetails({
                          statusAtual: val,
                          forceTrophies: true,
                        });
                      }
                    }}
                  >
                    <SelectTrigger className="bg-surface-2 h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUS_OPTIONS.map((s) => (
                        <SelectItem key={s} value={s}>
                          {formatGameStatus(s)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Plataforma</Label>
                  <Select
                    value={form.plataforma}
                    disabled={form.status === "Zerado" || form.status === "Platinado"}
                    onValueChange={(val) => {
                      set("plataforma")(val);
                      if (val === "PSN" || val === "Steam") {
                        void fetchAndPersistDetails({
                          plataformaAtual: val,
                          forceTrophies: val !== jogo.plataforma,
                        });
                      }
                    }}
                  >
                    <SelectTrigger className="bg-surface-2 h-9">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {PLATFORM_OPTIONS.map((p) => (
                        <SelectItem key={p} value={p}>{p}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          {/* Seção 2: Progresso de Troféus / Conquistas (Largura total abaixo do topo) */}
          {showTrophiesSection && supportsTrophiesPlatform && (
            <div className="rounded-lg border border-border/80 bg-surface-2/60 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Award className="h-3.5 w-3.5 text-ember" />
                  <span>
                    {form.plataforma === "PSN" ? "Troféus PSN" : "Conquistas Steam"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {loadingTrophies && details.trofeus_totais === null ? (
                    <Skeleton className="h-4 w-24" />
                  ) : details.trofeus_totais !== null && details.trofeus_totais > 0 ? (
                    <span className="text-xs font-semibold text-foreground">
                      {details.trofeus_obtidos ?? 0} / {details.trofeus_totais}{" "}
                      <span className="text-muted-foreground font-normal">
                        ({Math.min(100, Math.round(((details.trofeus_obtidos ?? 0) / details.trofeus_totais) * 100))}%)
                      </span>
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">Sem dados</span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void fetchAndPersistDetails({
                        forceTrophies: true,
                        forceTime: true,
                      })
                    }
                    disabled={loadingTrophies}
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-50"
                    title="Atualizar progresso de troféus"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingTrophies ? "animate-spin text-ember" : ""}`} />
                  </button>
                </div>
              </div>

              {loadingTrophies && details.trofeus_totais === null ? (
                <Skeleton className="mt-2 h-2 w-full rounded-full" />
              ) : (
                details.trofeus_totais !== null &&
                details.trofeus_totais > 0 && (
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-background/80">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        (details.trofeus_obtidos ?? 0) >= details.trofeus_totais
                          ? "bg-platinum"
                          : "bg-ember"
                      }`}
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(((details.trofeus_obtidos ?? 0) / details.trofeus_totais) * 100),
                        )}%`,
                      }}
                    />
                  </div>
                )
              )}

              {/* Incremento I2: Quebra por raridade quando for PSN */}
              {form.plataforma === "PSN" && details.trofeus_psn && (
                <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                  <div className="flex items-center justify-between rounded border border-sky-400/20 bg-sky-500/10 px-2 py-1 text-[11px]">
                    <span className="flex items-center gap-1 font-medium text-sky-300" title="Platina">
                      <Sparkles className="h-3 w-3 shrink-0" />
                      <span>Plat.</span>
                    </span>
                    <span className="font-semibold text-foreground">
                      {details.trofeus_psn.platinum.earned}/{details.trofeus_psn.platinum.total}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded border border-amber-400/20 bg-amber-500/10 px-2 py-1 text-[11px]">
                    <span className="flex items-center gap-1 font-medium text-amber-300" title="Ouro">
                      <Trophy className="h-3 w-3 shrink-0" />
                      <span>Ouro</span>
                    </span>
                    <span className="font-semibold text-foreground">
                      {details.trofeus_psn.gold.earned}/{details.trofeus_psn.gold.total}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded border border-slate-300/20 bg-slate-400/10 px-2 py-1 text-[11px]">
                    <span className="flex items-center gap-1 font-medium text-slate-300" title="Prata">
                      <Medal className="h-3 w-3 shrink-0" />
                      <span>Prata</span>
                    </span>
                    <span className="font-semibold text-foreground">
                      {details.trofeus_psn.silver.earned}/{details.trofeus_psn.silver.total}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded border border-orange-500/20 bg-orange-500/10 px-2 py-1 text-[11px]">
                    <span className="flex items-center gap-1 font-medium text-orange-300" title="Bronze">
                      <Medal className="h-3 w-3 shrink-0" />
                      <span>Bronze</span>
                    </span>
                    <span className="font-semibold text-foreground">
                      {details.trofeus_psn.bronze.earned}/{details.trofeus_psn.bronze.total}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {form.status === "Zerado" && (
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5 flex flex-col pt-1">
                <Label>Zerado em</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={`justify-start text-left font-normal bg-surface-2 px-3 ${!form.data_zerado ? "text-muted-foreground" : ""}`}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                      <span className="truncate">{form.data_zerado ? format(new Date(form.data_zerado + "T12:00:00"), "dd/MM/yyyy") : "Selecione"}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={form.data_zerado ? new Date(form.data_zerado + "T12:00:00") : undefined}
                      onSelect={(d) => set("data_zerado")(d ? format(d, "yyyy-MM-dd") : "")}
                      initialFocus
                    />
                    {form.data_zerado && (
                      <div className="p-2 border-t border-border flex justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-xs h-7 text-muted-foreground hover:text-foreground"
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
                <Label htmlFor="nota">Nota</Label>
                <Input
                  id="nota"
                  inputMode="decimal"
                  placeholder="0–10"
                  value={form.nota}
                  onChange={(e) => set("nota")(e.target.value)}
                  className="bg-surface-2"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="horas">Horas</Label>
                <Input
                  id="horas"
                  inputMode="decimal"
                  placeholder="0"
                  value={form.horas_jogadas}
                  onChange={(e) => set("horas_jogadas")(e.target.value)}
                  className="bg-surface-2"
                />
              </div>
            </div>
          )}

          {form.status === "Platinado" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5 flex flex-col pt-1">
                  <Label>Zerado em</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={`justify-start text-left font-normal bg-surface-2 px-3 ${!form.data_zerado ? "text-muted-foreground" : ""}`}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                        <span className="truncate">{form.data_zerado ? format(new Date(form.data_zerado + "T12:00:00"), "dd/MM/yyyy") : "Selecione"}</span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={form.data_zerado ? new Date(form.data_zerado + "T12:00:00") : undefined}
                        onSelect={(d) => set("data_zerado")(d ? format(d, "yyyy-MM-dd") : "")}
                        initialFocus
                      />
                      {form.data_zerado && (
                        <div className="p-2 border-t border-border flex justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-xs h-7 text-muted-foreground hover:text-foreground"
                            onClick={() => set("data_zerado")("")}
                          >
                            Limpar data
                          </Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="space-y-1.5 flex flex-col pt-1">
                  <Label>
                    Platinado em <span className="text-destructive">*</span>
                  </Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={`justify-start text-left font-normal bg-surface-2 px-3 ${!form.data_platinado ? "text-muted-foreground" : ""}`}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                        <span className="truncate">{form.data_platinado ? format(new Date(form.data_platinado + "T12:00:00"), "dd/MM/yyyy") : "Selecione"}</span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={form.data_platinado ? new Date(form.data_platinado + "T12:00:00") : undefined}
                        onSelect={(d) => set("data_platinado")(d ? format(d, "yyyy-MM-dd") : "")}
                        initialFocus
                      />
                      {form.data_platinado && (
                        <div className="p-2 border-t border-border flex justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-xs h-7 text-muted-foreground hover:text-foreground"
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
                  <Label htmlFor="nota">Nota</Label>
                  <Input
                    id="nota"
                    inputMode="decimal"
                    placeholder="0–10"
                    value={form.nota}
                    onChange={(e) => set("nota")(e.target.value)}
                    className="bg-surface-2"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="horas">Horas</Label>
                  <Input
                    id="horas"
                    inputMode="decimal"
                    placeholder="0"
                    value={form.horas_jogadas}
                    onChange={(e) => set("horas_jogadas")(e.target.value)}
                    className="bg-surface-2"
                  />
                </div>
              </div>
            </>
          )}

          {form.status === "Jogando" && (
            <div className="space-y-1.5">
              <Label htmlFor="horas">Horas</Label>
              <Input
                id="horas"
                inputMode="decimal"
                placeholder="0"
                value={form.horas_jogadas}
                onChange={(e) => set("horas_jogadas")(e.target.value)}
                className="bg-surface-2"
              />
            </div>
          )}

            <div className="mt-1 flex gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1 border-red-500/50 text-red-500 hover:bg-red-500/10 hover:text-red-500"
                disabled={excluir.isPending || atualizar.isPending}
                onClick={() => excluir.mutate()}
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Excluir
              </Button>
              <Button type="submit" className="flex-1" disabled={excluir.isPending || atualizar.isPending}>
                {atualizar.isPending ? "Salvando…" : "Salvar"}
              </Button>
            </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
