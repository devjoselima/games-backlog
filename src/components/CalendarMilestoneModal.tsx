import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  AlertTriangle,
  Award,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Gamepad2,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Puzzle,
  Rocket,
  Sparkles,
  Star,
  Trash2,
  Trophy,
} from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  PlatformLogoBadge,
  PlatformPlatinumBadge,
} from "@/components/PlatformBadges";
import {
  extractIgdbImageId,
  formatEstimate,
  formatGameStatus,
  formatRating,
} from "@/lib/games";
import { getCalendarMilestoneDetails } from "@/lib/calendar.functions";
import { getGameModalDetails } from "@/lib/game-details.server";
import { translateGenres } from "@/routes/index";
import type {
  CalendarEvent,
  HltbCollisionWarning,
  UnifiedCalendarItem,
} from "@/lib/calendar";
import type { CalendarRadarRelease } from "@/lib/calendar.functions";

type CalendarMilestoneModalProps = {
  item: UnifiedCalendarItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  todayIso: string;
  collisionWarning?: HltbCollisionWarning | null;
  isSavingRadar?: boolean;
  onQuickSaveRadar?: (release: CalendarRadarRelease) => void;
  onToggleSavedDone?: (event: CalendarEvent) => void;
  onEditSaved?: (event: CalendarEvent) => void;
  onDeleteSaved?: (event: CalendarEvent) => void;
};

function formatCountdown(dateIso: string, todayIso: string): string {
  const diff = differenceInCalendarDays(parseISO(dateIso), parseISO(todayIso));
  if (diff === 0) return "Hoje";
  if (diff === 1) return "Amanhã";
  if (diff === -1) return "Ontem";
  if (diff > 1) return `Em ${diff} dias`;
  return `Há ${Math.abs(diff)} dias`;
}

function getHighResCover(url?: string | null): string | null {
  if (!url) return null;
  return url.replace(
    /\/t_(?:cover_big|cover_small|thumb|logo_med)\//i,
    "/t_cover_big_2x/",
  );
}

export function CalendarMilestoneModal({
  item,
  open,
  onOpenChange,
  todayIso,
  collisionWarning,
  isSavingRadar = false,
  onQuickSaveRadar,
  onToggleSavedDone,
  onEditSaved,
  onDeleteSaved,
}: CalendarMilestoneModalProps) {
  const baseInfo = useMemo(() => {
    if (!item) return null;

    if (item.kind === "saved") {
      const ev = item.event;
      const linked = item.linkedGame;
      return {
        titulo: ev.titulo,
        imagem: ev.imagem ?? linked?.imagem ?? null,
        igdbId: ev.igdb_id ?? linked?.igdb_id ?? null,
        coverId: extractIgdbImageId(ev.imagem ?? linked?.imagem),
        isDlc: ev.is_dlc,
        initialFormatLabel: ev.is_dlc ? "DLC" : "Jogo",
        plataforma: ev.plataforma ?? linked?.plataforma ?? null,
        knownMainHours: item.estimatedHours ?? linked?.tempo_zerar ?? null,
        knownCompHours: linked?.tempo_platinar ?? null,
        knownGenres: linked?.genero ?? null,
        knownNotaIgdb: null,
      };
    }

    if (item.kind === "radar") {
      const rel = item.release;
      return {
        titulo: rel.titulo,
        imagem: rel.imagem,
        igdbId: rel.igdbId,
        coverId: extractIgdbImageId(rel.imagem),
        isDlc: rel.isDlc,
        initialFormatLabel: rel.formatLabel || (rel.isDlc ? "DLC" : "Jogo"),
        plataforma: null,
        knownMainHours: null,
        knownCompHours: null,
        knownGenres: rel.generos?.length ? rel.generos.join(", ") : null,
        knownNotaIgdb: rel.notaIgdb ?? null,
      };
    }

    const g = item.game;
    return {
      titulo: g.nome,
      imagem: g.imagem,
      igdbId: g.igdb_id ?? null,
      coverId: extractIgdbImageId(g.imagem),
      isDlc: false,
      initialFormatLabel: "Jogo",
      plataforma: g.plataforma,
      knownMainHours: g.tempo_zerar ?? null,
      knownCompHours: g.tempo_platinar ?? null,
      knownGenres: g.genero ?? null,
      knownNotaIgdb: null,
    };
  }, [item]);

  const { data: igdbDetails, isFetching: isLoadingIgdb } = useQuery({
    queryKey: [
      "calendar-milestone-igdb-pt",
      baseInfo?.igdbId ?? "none",
      baseInfo?.coverId ?? "none",
      baseInfo?.titulo ?? "",
    ],
    queryFn: () =>
      getCalendarMilestoneDetails({
        data: {
          igdbId: baseInfo?.igdbId,
          coverId: baseInfo?.coverId,
          titulo: baseInfo?.titulo ?? "",
        },
      }),
    enabled: open && Boolean(baseInfo?.titulo),
    staleTime: 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const isFutureMilestone = Boolean(
    (item && item.dateIso > todayIso) ||
      (igdbDetails?.dataLancamentoIso && igdbDetails.dataLancamentoIso > todayIso),
  );

  const needsHltbLookup =
    open &&
    Boolean(baseInfo?.titulo) &&
    !baseInfo?.isDlc &&
    !isFutureMilestone &&
    (baseInfo?.knownMainHours === null || baseInfo?.knownCompHours === null);

  const { data: hltbDetails, isFetching: isLoadingHltb } = useQuery({
    queryKey: ["calendar-milestone-hltb", baseInfo?.titulo ?? ""],
    queryFn: () =>
      getGameModalDetails({
        data: {
          nome: baseInfo?.titulo ?? "",
          imagem: baseInfo?.imagem,
          igdbId: baseInfo?.igdbId,
          needTimeToBeat: true,
          includeAchievements: false,
        },
      }),
    enabled: needsHltbLookup,
    staleTime: 60 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  if (!item || !baseInfo) return null;

  const displayCover =
    igdbDetails?.imagemAlta ??
    getHighResCover(baseInfo.imagem) ??
    igdbDetails?.imagem ??
    baseInfo.imagem;

  const formatLabel = igdbDetails?.formatLabel ?? baseInfo.initialFormatLabel;
  const isDlcOrExp = igdbDetails?.isDlc ?? baseInfo.isDlc;

  const mainHours =
    baseInfo.knownMainHours ?? hltbDetails?.timeToBeat?.mainHours ?? null;
  const compHours =
    baseInfo.knownCompHours ?? hltbDetails?.timeToBeat?.completionistHours ?? null;

  const parentGameName =
    igdbDetails?.parentGameName ??
    (item.kind === "radar" ? item.release.parentGameName : null);

  const platforms =
    igdbDetails?.plataformas && igdbDetails.plataformas.length > 0
      ? igdbDetails.plataformas
      : item.kind === "radar"
        ? item.release.plataformas
        : baseInfo.plataforma
          ? [baseInfo.plataforma]
          : [];

  const genresText =
    igdbDetails?.generos && igdbDetails.generos.length > 0
      ? translateGenres(igdbDetails.generos.join(", "))
      : baseInfo.knownGenres
        ? translateGenres(baseInfo.knownGenres)
        : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border bg-[#0D0D14] p-0 text-foreground sm:max-w-xl">
        {/* Banner Cinematográfico */}
        <div className="relative overflow-hidden border-b border-border/70 bg-[#14111B]">
          {displayCover && (
            <img
              src={displayCover}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-20 blur-md"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0D0D14] via-[#0D0D14]/75 to-transparent" />

          <div className="relative flex flex-col gap-4 p-5 pt-6 sm:flex-row sm:items-end">
            {/* Poster 2:3 */}
            <div className="h-36 w-24 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-surface shadow-2xl sm:h-40 sm:w-28">
              {displayCover ? (
                <img
                  src={displayCover}
                  alt={baseInfo.titulo}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                  <Gamepad2 className="h-8 w-8" />
                </div>
              )}
            </div>

            {/* Badges + Título + Data do Marco */}
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                    isDlcOrExp
                      ? "border-violet-400/50 bg-violet-500/25 text-violet-200"
                      : formatLabel === "Remake" || formatLabel === "Remaster"
                        ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                        : "border-white/20 bg-white/10 text-white"
                  }`}
                >
                  {isDlcOrExp ? (
                    <Puzzle className="h-2.5 w-2.5" />
                  ) : (
                    <Gamepad2 className="h-2.5 w-2.5" />
                  )}
                  {formatLabel}
                </span>

                {item.kind === "saved" && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      item.event.tipo === "release"
                        ? "bg-primary/25 text-rose-200"
                        : "bg-emerald-500/25 text-emerald-200"
                    }`}
                  >
                    {item.event.tipo === "release" ? (
                      <Rocket className="h-2.5 w-2.5" />
                    ) : (
                      <Gamepad2 className="h-2.5 w-2.5" />
                    )}
                    {item.event.tipo === "release"
                      ? "Estreia Agendada"
                      : "Dia Planejado p/ Jogar"}
                  </span>
                )}

                {item.kind === "radar" && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      item.release.source === "wishlist_release"
                        ? "bg-amber-400/25 text-amber-200"
                        : item.release.source === "owned_dlc"
                          ? "bg-violet-500/25 text-violet-200"
                          : "bg-primary/20 text-rose-200"
                    }`}
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    {item.release.source === "wishlist_release"
                      ? "No seu Backlog"
                      : item.release.source === "owned_dlc"
                        ? "DLC de Meus jogos"
                        : "Radar IGDB"}
                  </span>
                )}

                {item.kind === "history" && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      item.milestone === "platinado"
                        ? "bg-sky-400/25 text-sky-200"
                        : "bg-emerald-500/25 text-emerald-200"
                    }`}
                  >
                    <Trophy className="h-2.5 w-2.5" />
                    {item.bothSameDay
                      ? "Zerado & Platinado"
                      : item.milestone === "platinado"
                        ? "Platinado"
                        : "Zerado"}
                  </span>
                )}

                {baseInfo.plataforma && (
                  <PlatformLogoBadge plataforma={baseInfo.plataforma} size="sm" />
                )}
              </div>

              <DialogTitle className="font-display text-lg font-extrabold leading-tight text-foreground sm:text-xl">
                {baseInfo.titulo}
              </DialogTitle>

              <DialogDescription className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground/90">
                  <CalendarDays className="h-3.5 w-3.5 text-primary" />
                  {format(parseISO(item.dateIso), "dd 'de' MMMM 'de' yyyy", {
                    locale: ptBR,
                  })}
                </span>
                <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold text-foreground">
                  {formatCountdown(item.dateIso, todayIso)}
                </span>
              </DialogDescription>
            </div>

            {item.kind === "history" && item.milestone === "platinado" && (
              <PlatformPlatinumBadge
                plataforma={item.game.plataforma}
                className="self-start sm:self-end"
              />
            )}
          </div>
        </div>

        {/* Corpo da Modal */}
        <div className="space-y-4 px-5 py-4">
          {/* Vínculo com Jogo Base quando for DLC / Expansão */}
          {parentGameName && (
            <div className="flex items-center gap-2.5 rounded-xl border border-violet-500/35 bg-violet-500/10 px-3.5 py-2.5 text-xs text-violet-200">
              <Layers className="h-4 w-4 shrink-0 text-violet-300" />
              <span>
                Conteúdo para o jogo base: <strong>{parentGameName}</strong>
              </span>
            </div>
          )}

          {/* SOBRE (em Português, logo no topo da modal!) */}
          {isLoadingIgdb ? (
            <div className="space-y-2 rounded-xl border border-border/70 bg-surface-2/35 p-3.5">
              <Skeleton className="h-3.5 w-24 rounded" />
              <Skeleton className="h-14 w-full rounded-lg" />
            </div>
          ) : igdbDetails?.sinopse ? (
            <div className="space-y-1.5 rounded-xl border border-border/70 bg-surface-2/35 p-3.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-primary/90">
                Sobre {isDlcOrExp ? "a Expansão / DLC" : "o Jogo"}
              </h4>
              <p className="max-h-40 overflow-y-auto pr-1 text-xs leading-relaxed text-foreground/90">
                {igdbDetails.sinopse}
              </p>
            </div>
          ) : null}

          {/* Bloco Pessoal: Conquista Histórica (Zerado / Platinado) */}
          {item.kind === "history" && (
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-sky-400/25 bg-[#101823] p-3.5 sm:grid-cols-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Sua Nota
                </p>
                <p className="mt-0.5 inline-flex items-center gap-1 text-sm font-extrabold text-amber-300">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {formatRating(item.game.nota)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Horas Jogadas
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-foreground">
                  {item.game.horas_jogadas !== null &&
                  item.game.horas_jogadas !== undefined
                    ? `${item.game.horas_jogadas}h`
                    : "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Troféus / Conquistas
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-foreground">
                  {item.game.trofeus_obtidos !== null &&
                  item.game.trofeus_totais
                    ? `${item.game.trofeus_obtidos}/${item.game.trofeus_totais}`
                    : "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Status Atual
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-sky-300">
                  {formatGameStatus(item.game.status)}
                </p>
              </div>
            </div>
          )}

          {/* Observação pessoal & Alerta de Colisão HLTB (para eventos salvos) */}
          {item.kind === "saved" && item.event.nota_lembrete && (
            <div className="rounded-xl border border-border bg-surface-2/60 px-3.5 py-2.5 text-xs text-foreground/90">
              <span className="font-bold text-muted-foreground">
                Sua anotação:{" "}
              </span>
              “{item.event.nota_lembrete}”
            </div>
          )}

          {collisionWarning && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                collisionWarning.severity === "critical"
                  ? "border-primary/45 bg-primary/10 text-rose-200"
                  : "border-amber-400/45 bg-amber-500/10 text-amber-200"
              }`}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>{collisionWarning.releaseTitle}</strong> estreia{" "}
                {collisionWarning.daysUntilRelease === 1
                  ? "no dia seguinte"
                  : `${collisionWarning.daysUntilRelease} dias depois`}{" "}
                — zerar antes exigiria ritmo de ~
                <strong>
                  {String(collisionWarning.hoursPerDayNeeded).replace(".", ",")}
                  h/dia
                </strong>
                .
              </span>
            </div>
          )}

          {/* Métricas: se ainda não lançou, não exibe tempos vazios do HLTB */}
          {isFutureMilestone ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/35 bg-primary/10 px-3.5 py-2.5 text-xs text-rose-100">
              <span className="inline-flex items-center gap-2 font-semibold">
                <Rocket className="h-4 w-4 shrink-0 text-primary" />
                Ainda não lançado · estreia prevista em{" "}
                <strong>
                  {format(
                    parseISO(igdbDetails?.dataLancamentoIso ?? item.dateIso),
                    "dd/MM/yyyy",
                  )}
                </strong>
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-border/80 bg-surface-2/50 p-3">
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Clock className="h-3 w-3 text-emerald-400" />
                  Campanha
                </p>
                <p className="mt-1 text-sm font-extrabold text-foreground">
                  {isLoadingHltb && !mainHours
                    ? "..."
                    : formatEstimate(mainHours)}
                </p>
              </div>

              <div className="rounded-xl border border-border/80 bg-surface-2/50 p-3">
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Award className="h-3 w-3 text-sky-400" />
                  100% / Platina
                </p>
                <p className="mt-1 text-sm font-extrabold text-foreground">
                  {isLoadingHltb && !compHours
                    ? "..."
                    : formatEstimate(compHours)}
                </p>
              </div>

              <div className="rounded-xl border border-border/80 bg-surface-2/50 p-3">
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Star className="h-3 w-3 text-amber-400" />
                  Nota IGDB
                </p>
                <p className="mt-1 text-sm font-extrabold text-foreground">
                  {igdbDetails?.notaIgdb
                    ? `${igdbDetails.notaIgdb}/100`
                    : igdbDetails?.notaCritica
                      ? `${igdbDetails.notaCritica}/100`
                      : baseInfo.knownNotaIgdb
                        ? `${baseInfo.knownNotaIgdb}/100`
                        : isLoadingIgdb
                          ? "..."
                          : "—"}
                </p>
              </div>
            </div>
          )}

          {/* Estúdio, Gêneros e Plataformas */}
          <div className="space-y-2.5 rounded-xl border border-border/70 bg-surface-2/35 p-3.5 text-xs">
            {(igdbDetails?.desenvolvedoras?.length ||
              igdbDetails?.publishers?.length) ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {igdbDetails.desenvolvedoras.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Building2 className="h-3.5 w-3.5 text-primary/80" />
                    Estúdio:{" "}
                    <strong className="text-foreground">
                      {igdbDetails.desenvolvedoras.join(", ")}
                    </strong>
                  </span>
                )}
                {igdbDetails.publishers.length > 0 && (
                  <span className="text-muted-foreground">
                    Publisher:{" "}
                    <strong className="text-foreground">
                      {igdbDetails.publishers.join(", ")}
                    </strong>
                  </span>
                )}
              </div>
            ) : isLoadingIgdb ? (
              <Skeleton className="h-4 w-2/3 rounded" />
            ) : null}

            {genresText && (
              <p className="text-muted-foreground">
                Gêneros: <strong className="text-foreground">{genresText}</strong>
              </p>
            )}

            {platforms.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {platforms.map((plat) => (
                  <span
                    key={plat}
                    className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-semibold text-foreground/90"
                  >
                    {plat}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Rodapé de Ações Contextuais */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
            {item.kind === "radar" && onQuickSaveRadar ? (
              <Button
                type="button"
                size="sm"
                disabled={isSavingRadar}
                onClick={() => {
                  onQuickSaveRadar(item.release);
                  onOpenChange(false);
                }}
                className="bg-primary text-xs font-bold text-white shadow-[0_0_16px_rgba(244,63,94,0.35)] hover:bg-primary/90"
              >
                {isSavingRadar ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                )}
                Salvar Lembrete de Estreia
              </Button>
            ) : item.kind === "saved" ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {onToggleSavedDone && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onToggleSavedDone(item.event);
                      onOpenChange(false);
                    }}
                    className="h-8 bg-surface-2 text-xs"
                  >
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-400" />
                    {item.event.concluido ? "Reabrir" : "Concluir"}
                  </Button>
                )}
                {onEditSaved && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onOpenChange(false);
                      onEditSaved(item.event);
                    }}
                    className="h-8 bg-surface-2 text-xs"
                  >
                    <Pencil className="mr-1.5 h-3.5 w-3.5" />
                    Editar
                  </Button>
                )}
                {onDeleteSaved && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      onDeleteSaved(item.event);
                      onOpenChange(false);
                    }}
                    className="h-8 text-xs text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                    Excluir
                  </Button>
                )}
              </div>
            ) : (
              <span />
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="ml-auto text-xs text-muted-foreground hover:text-foreground"
            >
              Fechar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
