import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  addMonths,
  differenceInCalendarDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  setMonth,
  setYear,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Gamepad2,
  Info,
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

import { AppHeader } from "@/components/AppHeader";
import { ScheduleCalendarModal } from "@/components/ScheduleCalendarModal";
import { CalendarMilestoneModal } from "@/components/CalendarMilestoneModal";
import {
  PlatformLogoBadge,
  PlatformPlatinumBadge,
} from "@/components/PlatformBadges";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { LazyCoverImage, Skeleton } from "@/components/ui/skeleton";
import { extractIgdbImageId, formatRating, gamesQuery } from "@/lib/games";
import {
  getPersonalCalendarRadar,
  getYearlyGlobalRadar,
  type CalendarRadarRelease,
} from "@/lib/calendar.functions";
import {
  buildUnifiedCalendarMap,
  calendarEventsQuery,
  createCalendarEvent,
  deleteCalendarEvent,
  detectHltbCollision,
  toSmallIgdbCover,
  updateCalendarEvent,
  type CalendarEvent,
  type HltbCollisionWarning,
  type RadarFilterMode,
  type UnifiedCalendarItem,
} from "@/lib/calendar";

export const Route = createFileRoute("/_authenticated/calendar")({
  head: () => ({
    meta: [
      { title: "Calendário Gamer | Backlog de games" },
      {
        name: "description",
        content:
          "Calendário de estreias de jogos e DLCs, planejamento de dias para jogar e histórico de platinas e jogos zerados.",
      },
    ],
  }),
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(gamesQuery);
    void queryClient.prefetchQuery(calendarEventsQuery);
    return null;
  },
  component: GameCalendarPage,
});

const WEEKDAYS_SUN_SAT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const SHORT_MONTHS_PT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

type TransitionDirection = "next" | "prev" | "fade";

function todayLocalIso(): string {
  return format(new Date(), "yyyy-MM-dd");
}

function formatRelativeCountdown(dateIso: string, baseTodayIso: string): string {
  const diff = differenceInCalendarDays(
    parseISO(dateIso),
    parseISO(baseTodayIso),
  );
  if (diff === 0) return "Hoje";
  if (diff === 1) return "Amanhã";
  if (diff === -1) return "Ontem";
  if (diff > 1) return `Em ${diff} dias`;
  return `Há ${Math.abs(diff)} dias`;
}

function capitalizeFirst(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function getShortFormatChipTag(label?: string, isDlc?: boolean): string {
  if (label === "Expansão") return "EXP";
  if (label === "DLC" || isDlc) return "DLC";
  if (label === "Remake") return "RMK";
  if (label === "Remaster") return "RMS";
  return "JOGO";
}

function GameCalendarPage() {
  const queryClient = useQueryClient();
  const todayIso = todayLocalIso();

  const [currentMonthDate, setCurrentMonthDate] = useState<Date>(() =>
    startOfMonth(new Date()),
  );
  const [navDirection, setNavDirection] = useState<TransitionDirection>("fade");
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);

  // Mobile (< 1024px): abre um Bottom Drawer fluido ao tocar em um dia da grade
  const [mobileDayDrawerOpen, setMobileDayDrawerOpen] = useState(false);

  // Modal rica de detalhes ao clicar em qualquer marco
  const [activeMilestone, setActiveMilestone] =
    useState<UnifiedCalendarItem | null>(null);

  // Radar IGDB desativado por padrão; quando ativado, "Meus jogos" vem selecionado
  const [showRadar, setShowRadar] = useState(false);
  const [radarFilter, setRadarFilter] = useState<RadarFilterMode>("personal");
  const [showHistory, setShowHistory] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalDefaultDate, setModalDefaultDate] = useState<string>(todayIso);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [draggedEventId, setDraggedEventId] = useState<string | null>(null);
  const [dragOverDateIso, setDragOverDateIso] = useState<string | null>(null);

  const { data: userGames = [], isLoading: isLoadingGames } = useQuery(gamesQuery);
  const { data: events = [], isLoading: isLoadingEvents } =
    useQuery(calendarEventsQuery);

  const viewedYear = currentMonthDate.getFullYear();

  const [debouncedYear, setDebouncedYear] = useState<number>(viewedYear);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedYear(viewedYear);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [viewedYear]);

  const personalCollectionIds = useMemo(() => {
    const ownedSet = new Set<number>();
    const wishlistSet = new Set<number>();
    const ownedCovers = new Set<string>();
    const wishlistCovers = new Set<string>();

    for (const g of userGames) {
      if (g.igdb_id) {
        ownedSet.add(g.igdb_id);
        if (g.status === "Quero jogar") wishlistSet.add(g.igdb_id);
      } else {
        const cid = extractIgdbImageId(g.imagem);
        if (cid) {
          ownedCovers.add(cid);
          if (g.status === "Quero jogar") wishlistCovers.add(cid);
        }
      }
    }

    const ownedIgdbIds = [...ownedSet].sort((a, b) => a - b);
    const wishlistIgdbIds = [...wishlistSet].sort((a, b) => a - b);
    const ownedCoverIds = [...ownedCovers].sort();
    const wishlistCoverIds = [...wishlistCovers].sort();

    return {
      ownedIgdbIds,
      wishlistIgdbIds,
      ownedCoverIds,
      wishlistCoverIds,
      hasAny:
        ownedIgdbIds.length > 0 ||
        wishlistIgdbIds.length > 0 ||
        ownedCoverIds.length > 0 ||
        wishlistCoverIds.length > 0,
      cacheKey: `${ownedIgdbIds.join(",")}|${wishlistIgdbIds.join(",")}|${ownedCoverIds.join(",")}|${wishlistCoverIds.join(",")}`,
    };
  }, [userGames]);

  // 1) Radar "Meus jogos": 1 ÚNICA requisição para todos os meses/anos
  const {
    data: personalRadarReleases = [],
    isFetching: isFetchingPersonalRadar,
  } = useQuery({
    queryKey: ["calendar-personal-radar", personalCollectionIds.cacheKey],
    queryFn: () =>
      getPersonalCalendarRadar({
        data: {
          ownedIgdbIds: personalCollectionIds.ownedIgdbIds,
          wishlistIgdbIds: personalCollectionIds.wishlistIgdbIds,
          ownedCoverIds: personalCollectionIds.ownedCoverIds,
          wishlistCoverIds: personalCollectionIds.wishlistCoverIds,
        },
      }),
    enabled: showRadar && !isLoadingGames && personalCollectionIds.hasAny,
    staleTime: 2 * 60 * 60 * 1000,
    gcTime: 4 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });

  // 2) Radar "Destaques": traz O ANO INTEIRO sob demanda
  const {
    data: yearlyGlobalReleases = [],
    isFetching: isFetchingGlobalRadar,
  } = useQuery({
    queryKey: ["calendar-yearly-global-radar", debouncedYear],
    queryFn: () =>
      getYearlyGlobalRadar({
        data: { year: debouncedYear },
      }),
    enabled: showRadar && radarFilter === "all",
    staleTime: 2 * 60 * 60 * 1000,
    gcTime: 4 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });

  const isFetchingRadar =
    isFetchingPersonalRadar ||
    (radarFilter === "all" && isFetchingGlobalRadar);

  const combinedRadarReleases = useMemo(() => {
    if (radarFilter === "personal") return personalRadarReleases;
    const byId = new Map<number, CalendarRadarRelease>();
    for (const r of personalRadarReleases) {
      byId.set(r.igdbId, r);
    }
    for (const r of yearlyGlobalReleases) {
      if (!byId.has(r.igdbId)) byId.set(r.igdbId, r);
    }
    return [...byId.values()];
  }, [radarFilter, personalRadarReleases, yearlyGlobalReleases]);

  // Grade Domingo -> Sábado (`weekStartsOn: 0`)
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonthDate);
    const monthEnd = endOfMonth(currentMonthDate);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [currentMonthDate]);

  const itemsByDate = useMemo(
    () =>
      buildUnifiedCalendarMap({
        events,
        userGames,
        radarReleases: combinedRadarReleases,
        showRadar,
        radarFilter,
        showHistory,
      }),
    [
      events,
      userGames,
      combinedRadarReleases,
      showRadar,
      radarFilter,
      showHistory,
    ],
  );

  // KPIs do mês visível
  const monthPrefix = format(currentMonthDate, "yyyy-MM");
  const monthStats = useMemo(() => {
    let releases = 0;
    let playPlans = 0;
    let milestones = 0;
    let personalRadar = 0;

    for (const [dateIso, list] of itemsByDate.entries()) {
      if (!dateIso.startsWith(monthPrefix)) continue;
      for (const item of list) {
        if (item.kind === "saved") {
          if (item.event.tipo === "release") releases++;
          else playPlans++;
        } else if (item.kind === "history") {
          milestones++;
        } else if (
          item.kind === "radar" &&
          item.release.source !== "global_hype"
        ) {
          personalRadar++;
        }
      }
    }
    return { releases, playPlans, milestones, personalRadar };
  }, [itemsByDate, monthPrefix]);

  const selectedDayItems = itemsByDate.get(selectedDateIso) ?? [];

  // Próximos Marcos (unificados em UnifiedCalendarItem para abrir a modal rica ao clicar)
  const upcomingAgenda = useMemo(() => {
    const list: UnifiedCalendarItem[] = [];

    for (const [dateIso, items] of itemsByDate.entries()) {
      if (dateIso < todayIso) continue;
      for (const it of items) {
        if (it.kind === "saved" && !it.event.concluido) {
          list.push(it);
        } else if (
          it.kind === "radar" &&
          it.release.source !== "global_hype"
        ) {
          list.push(it);
        }
      }
    }

    list.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
    return list.slice(0, 6);
  }, [itemsByDate, todayIso]);

  const activeMilestoneCollision = useMemo(() => {
    if (
      !activeMilestone ||
      activeMilestone.kind !== "saved" ||
      activeMilestone.event.tipo !== "play_plan" ||
      activeMilestone.event.concluido
    ) {
      return null;
    }
    return detectHltbCollision({
      playDateIso: activeMilestone.event.data_evento,
      estimatedHours: activeMilestone.estimatedHours,
      excludeEventId: activeMilestone.event.id,
      playTitle: activeMilestone.event.titulo,
      events,
      personalRadarReleases,
    });
  }, [activeMilestone, events, personalRadarReleases]);

  const toggleDoneMutation = useMutation({
    mutationFn: ({ id, concluido }: { id: string; concluido: boolean }) =>
      updateCalendarEvent(id, { concluido }),
    onMutate: async ({ id, concluido }) => {
      await queryClient.cancelQueries({ queryKey: ["calendar-events"] });
      const prev = queryClient.getQueryData<CalendarEvent[]>(["calendar-events"]);
      if (prev) {
        queryClient.setQueryData<CalendarEvent[]>(
          ["calendar-events"],
          prev.map((ev) => (ev.id === id ? { ...ev, concluido } : ev)),
        );
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(["calendar-events"], ctx.prev);
      }
      toast.error("Não foi possível atualizar o status do lembrete.");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    },
  });

  const moveDateMutation = useMutation({
    mutationFn: ({ id, newDateIso }: { id: string; newDateIso: string }) =>
      updateCalendarEvent(id, { data_evento: newDateIso }),
    onMutate: async ({ id, newDateIso }) => {
      await queryClient.cancelQueries({ queryKey: ["calendar-events"] });
      const prev = queryClient.getQueryData<CalendarEvent[]>(["calendar-events"]);
      if (prev) {
        queryClient.setQueryData<CalendarEvent[]>(
          ["calendar-events"],
          prev.map((ev) =>
            ev.id === id ? { ...ev, data_evento: newDateIso } : ev,
          ),
        );
      }
      return { prev };
    },
    onSuccess: (_data, { newDateIso }) => {
      setSelectedDateIso(newDateIso);
      toast.success(
        `Reagendado para ${format(parseISO(newDateIso), "dd/MM/yyyy")}!`,
      );
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(["calendar-events"], ctx.prev);
      }
      toast.error("Não foi possível mover o evento.");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCalendarEvent(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["calendar-events"] });
      const prev = queryClient.getQueryData<CalendarEvent[]>(["calendar-events"]);
      if (prev) {
        queryClient.setQueryData<CalendarEvent[]>(
          ["calendar-events"],
          prev.filter((ev) => ev.id !== id),
        );
      }
      return { prev };
    },
    onSuccess: () => {
      toast.success("Lembrete removido do calendário.");
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(["calendar-events"], ctx.prev);
      }
      toast.error("Não foi possível remover o lembrete.");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    },
  });

  const quickSaveRadarMutation = useMutation({
    mutationFn: (rel: CalendarRadarRelease) =>
      createCalendarEvent({
        data_evento: rel.dataIso,
        tipo: "release",
        is_dlc: rel.isDlc,
        titulo: rel.titulo,
        imagem: rel.imagem,
        igdb_id: rel.igdbId,
        nota_lembrete:
          rel.isDlc && rel.parentGameName
            ? `${rel.formatLabel} de ${rel.parentGameName}`
            : rel.plataformas.length > 0
              ? `Estreia · ${rel.formatLabel} (${rel.plataformas.join(" · ")})`
              : null,
      }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      toast.success(`"${saved.titulo}" salvo nos seus lembretes de estreia!`);
    },
    onError: (err: any) => {
      toast.error(err?.message || "Não foi possível salvar o lembrete.");
    },
  });

  function goToPrevMonth() {
    setNavDirection("prev");
    setCurrentMonthDate((d) => subMonths(d, 1));
  }

  function goToNextMonth() {
    setNavDirection("next");
    setCurrentMonthDate((d) => addMonths(d, 1));
  }

  function jumpToDate(dateIso: string) {
    const parsed = parseISO(dateIso);
    if (!Number.isNaN(parsed.getTime())) {
      const targetMonth = startOfMonth(parsed);
      if (targetMonth.getTime() > currentMonthDate.getTime()) {
        setNavDirection("next");
      } else if (targetMonth.getTime() < currentMonthDate.getTime()) {
        setNavDirection("prev");
      } else {
        setNavDirection("fade");
      }
      setCurrentMonthDate(targetMonth);
      setSelectedDateIso(dateIso);
    }
  }

  function handleDayCellTap(dateIso: string) {
    setSelectedDateIso(dateIso);
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 1023px)").matches
    ) {
      setMobileDayDrawerOpen(true);
    }
  }

  function openNewModal(dateIso: string) {
    setMobileDayDrawerOpen(false);
    setEditingEvent(null);
    setModalDefaultDate(dateIso);
    setModalOpen(true);
  }

  function openEditModal(ev: CalendarEvent) {
    setMobileDayDrawerOpen(false);
    setEditingEvent(ev);
    setModalDefaultDate(ev.data_evento);
    setModalOpen(true);
  }

  function openMilestoneDetails(item: UnifiedCalendarItem) {
    setMobileDayDrawerOpen(false);
    jumpToDate(item.dateIso);
    setActiveMilestone(item);
  }

  const gridAnimClass =
    navDirection === "next"
      ? "animate-calendar-next"
      : navDirection === "prev"
        ? "animate-calendar-prev"
        : "animate-calendar-fade";

  const isLoadingInitial = isLoadingGames || isLoadingEvents;

  const renderDayItemsList = () => {
    if (selectedDayItems.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-border bg-surface-2/30 px-4 py-6 text-center transition-colors hover:border-primary/30">
          <CalendarDays className="mx-auto h-7 w-7 text-muted-foreground/60" />
          <p className="mt-2 text-xs font-semibold text-foreground">
            Nada marcado para este dia
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Adicione um lembrete de estreia/DLC ou reserve esta data para
            começar um jogo do seu backlog.
          </p>
          <button
            type="button"
            onClick={() => openNewModal(selectedDateIso)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-3 py-1.5 text-xs font-bold text-foreground transition-all duration-150 hover:bg-primary hover:text-white active:scale-95 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Marcar jogo neste dia
          </button>
        </div>
      );
    }

    return selectedDayItems.map((item, idx) => {
      const staggerStyle = { animationDelay: `${idx * 45}ms` };

      if (item.kind === "saved") {
        const ev = item.event;
        const collision: HltbCollisionWarning | null =
          ev.tipo === "play_plan" && !ev.concluido
            ? detectHltbCollision({
                playDateIso: ev.data_evento,
                estimatedHours: item.estimatedHours,
                excludeEventId: ev.id,
                playTitle: ev.titulo,
                events,
                personalRadarReleases,
              })
            : null;

        return (
          <div
            key={item.key}
            style={staggerStyle}
            role="button"
            tabIndex={0}
            onClick={() => openMilestoneDetails(item)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openMilestoneDetails(item);
              }
            }}
            className={`animate-day-panel group/card rounded-xl border p-3 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg cursor-pointer ${
              ev.concluido
                ? "border-border/60 bg-surface-2/30 opacity-70"
                : ev.is_dlc
                  ? "border-violet-500/35 bg-[#151221] hover:border-violet-400/60"
                  : ev.tipo === "release"
                    ? "border-primary/35 bg-[#1A1117] hover:border-primary/60"
                    : "border-emerald-500/35 bg-[#101A17] hover:border-emerald-400/60"
            }`}
          >
            <div className="flex gap-3">
              <div className="relative h-22 w-15 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-surface">
                {ev.imagem ? (
                  <LazyCoverImage
                    src={ev.imagem}
                    alt={ev.titulo}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <Gamepad2 className="h-5 w-5" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Tag explícita Jogo vs DLC */}
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                      ev.is_dlc
                        ? "border-violet-400/40 bg-violet-500/20 text-violet-200"
                        : "border-white/15 bg-white/10 text-foreground/90"
                    }`}
                  >
                    {ev.is_dlc ? (
                      <Puzzle className="h-2.5 w-2.5" />
                    ) : (
                      <Gamepad2 className="h-2.5 w-2.5" />
                    )}
                    {ev.is_dlc ? "DLC" : "Jogo"}
                  </span>

                  {ev.tipo === "release" ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-primary/25 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                      <Rocket className="h-2.5 w-2.5" />
                      Estreia
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      <Gamepad2 className="h-2.5 w-2.5" />
                      Dia p/ Jogar
                    </span>
                  )}

                  {ev.plataforma && (
                    <PlatformLogoBadge plataforma={ev.plataforma} size="sm" />
                  )}
                </div>

                <h4
                  className={`mt-1 text-sm font-bold leading-snug group-hover/card:text-primary transition-colors ${
                    ev.concluido
                      ? "line-through text-muted-foreground"
                      : "text-foreground"
                  }`}
                >
                  {ev.titulo}
                </h4>

                {item.estimatedHours && (
                  <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Clock className="h-3 w-3 text-emerald-400" />~
                    {Math.round(item.estimatedHours)}h para zerar (HLTB)
                  </p>
                )}

                {ev.nota_lembrete && (
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    “{ev.nota_lembrete}”
                  </p>
                )}
              </div>
            </div>

            {collision && (
              <div
                className={`mt-2.5 flex items-start gap-2 rounded-lg border p-2 text-[11px] ${
                  collision.severity === "critical"
                    ? "border-primary/40 bg-primary/10 text-rose-200"
                    : "border-amber-400/40 bg-amber-500/10 text-amber-200"
                }`}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <strong>{collision.releaseTitle}</strong> estreia{" "}
                  {collision.daysUntilRelease === 1
                    ? "no dia seguinte"
                    : `${collision.daysUntilRelease} dias depois`}{" "}
                  (~
                  {String(collision.hoursPerDayNeeded).replace(".", ",")}
                  h/dia para zerar antes).
                </span>
              </div>
            )}

            <div
              className="mt-2.5 flex items-center justify-between gap-1 border-t border-white/5 pt-2"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => openMilestoneDetails(item)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground cursor-pointer"
              >
                <Info className="h-3.5 w-3.5" />
                Detalhes
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    toggleDoneMutation.mutate({
                      id: ev.id,
                      concluido: !ev.concluido,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-white/5 hover:text-emerald-300 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {ev.concluido ? "Reabrir" : "Concluir"}
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(ev)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(ev.id)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      }

      if (item.kind === "radar") {
        const rel = item.release;
        const fmtLabel = rel.formatLabel || (rel.isDlc ? "DLC" : "Jogo");

        return (
          <div
            key={item.key}
            style={staggerStyle}
            role="button"
            tabIndex={0}
            onClick={() => openMilestoneDetails(item)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openMilestoneDetails(item);
              }
            }}
            className="animate-day-panel group/card rounded-xl border border-dashed border-amber-400/40 bg-[#15131B] p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-400/75 cursor-pointer"
          >
            <div className="flex gap-3">
              <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-surface">
                {rel.imagem ? (
                  <LazyCoverImage
                    src={rel.imagem}
                    alt={rel.titulo}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <Sparkles className="h-4 w-4" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                {/* Marcação explícita Jogo / DLC / Expansão / Remake ANTES de salvar! */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                      rel.isDlc
                        ? "border-violet-400/45 bg-violet-500/25 text-violet-200"
                        : fmtLabel === "Remake" || fmtLabel === "Remaster"
                          ? "border-amber-400/45 bg-amber-500/20 text-amber-200"
                          : "border-white/20 bg-white/10 text-white"
                    }`}
                  >
                    {rel.isDlc ? (
                      <Puzzle className="h-2.5 w-2.5" />
                    ) : (
                      <Gamepad2 className="h-2.5 w-2.5" />
                    )}
                    {fmtLabel}
                  </span>

                  {rel.source === "wishlist_release" ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      <Sparkles className="h-2.5 w-2.5" />
                      No seu Backlog
                    </span>
                  ) : rel.source === "owned_dlc" ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                      Da sua coleção
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-foreground/85">
                      <Flame className="h-2.5 w-2.5 text-primary" />
                      Destaque
                      {rel.hypes > 0 ? ` · ${rel.hypes}` : ""}
                    </span>
                  )}
                </div>

                <h4 className="mt-1 text-sm font-bold leading-snug text-foreground transition-colors group-hover/card:text-primary">
                  {rel.titulo}
                </h4>

                {rel.parentGameName && (
                  <p className="mt-0.5 text-[11px] text-violet-300/85">
                    Jogo base: {rel.parentGameName}
                  </p>
                )}

                {rel.plataformas.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {rel.plataformas.join(" · ")}
                  </p>
                )}

                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={quickSaveRadarMutation.isPending}
                    onClick={(e) => {
                      e.stopPropagation();
                      quickSaveRadarMutation.mutate(rel);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary/20 px-2.5 py-1 text-[11px] font-bold text-primary transition-all duration-150 hover:bg-primary hover:text-white active:scale-95 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    Salvar Lembrete
                  </button>

                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground group-hover/card:text-foreground">
                    <Info className="h-3 w-3" />
                    Ver sobre
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      }

      // Marco Histórico (Zerado / Platinado)
      const g = item.game;
      const isPlat = item.milestone === "platinado";
      return (
        <div
          key={item.key}
          style={staggerStyle}
          role="button"
          tabIndex={0}
          onClick={() => openMilestoneDetails(item)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openMilestoneDetails(item);
            }
          }}
          className={`animate-day-panel group/card rounded-xl border p-3 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
            isPlat
              ? "border-sky-400/35 bg-[#0F1722] hover:border-sky-400/65"
              : "border-emerald-400/25 bg-[#101818] hover:border-emerald-400/55"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-surface">
              {g.imagem ? (
                <LazyCoverImage
                  src={g.imagem}
                  alt={g.nome}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                  <Trophy className="h-4 w-4" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-foreground/90">
                  <Gamepad2 className="h-2.5 w-2.5" />
                  Jogo
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    isPlat
                      ? "bg-sky-400/20 text-sky-300"
                      : "bg-emerald-500/20 text-emerald-300"
                  }`}
                >
                  <Trophy className="h-2.5 w-2.5" />
                  {item.bothSameDay
                    ? "Zerado & Platinado"
                    : isPlat
                      ? "Platinado"
                      : "Zerado"}
                </span>
                {g.plataforma && (
                  <PlatformLogoBadge plataforma={g.plataforma} size="sm" />
                )}
              </div>

              <h4 className="mt-1 truncate text-sm font-bold text-foreground transition-colors group-hover/card:text-primary">
                {g.nome}
              </h4>

              <div className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
                {g.nota !== null && g.nota !== undefined && (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                    {formatRating(g.nota)}
                  </span>
                )}
                {g.horas_jogadas !== null &&
                  g.horas_jogadas !== undefined && (
                    <span>{g.horas_jogadas}h jogadas</span>
                  )}
              </div>
            </div>

            {isPlat && (
              <PlatformPlatinumBadge
                plataforma={g.plataforma}
                className="shrink-0"
              />
            )}
          </div>
        </div>
      );
    });
  };

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />

      <main className="mx-auto max-w-7xl space-y-4 px-3.5 py-4 sm:space-y-5 sm:px-6 sm:py-6">
        {/* Hero Obsidian v3 */}
        <section
          className="hero-band animate-card-enter relative overflow-hidden p-4 shadow-2xl sm:p-6"
          style={{ animationDelay: "0ms" }}
        >
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />

          <div className="relative flex flex-col justify-between gap-3.5 md:flex-row md:items-center">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary sm:text-[11px]">
                <CalendarDays className="h-3 w-3" />
                Agenda & Radar de Estreias
              </div>
              <h1 className="font-display text-xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                Calendário Gamer
              </h1>
              <p className="max-w-2xl text-xs text-muted-foreground sm:text-sm">
                Acompanhe estreias de jogos e DLCs, reserve os dias em que pretende
                jogar e clique em qualquer marco para ver detalhes completos.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openNewModal(selectedDateIso)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(244,63,94,0.4)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-primary/90 hover:shadow-[0_0_28px_rgba(244,63,94,0.6)] active:scale-95 sm:w-auto cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Agendar Jogo / DLC
              </button>
            </div>
          </div>

          {/* Pílulas de Resumo do Mês */}
          <div className="relative mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-3.5 text-[11px] sm:gap-2 sm:text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 font-semibold text-rose-200">
              <Rocket className="h-3.5 w-3.5 text-primary" />
              {monthStats.releases}{" "}
              {monthStats.releases === 1 ? "estreia salva" : "estreias salvas"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-200">
              <Gamepad2 className="h-3.5 w-3.5 text-emerald-400" />
              {monthStats.playPlans}{" "}
              {monthStats.playPlans === 1 ? "dia planejado" : "dias planejados"}
            </span>
            {showRadar && monthStats.personalRadar > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 font-semibold text-violet-200">
                <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                {monthStats.personalRadar} de Meus jogos
              </span>
            )}
            {showHistory && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 bg-sky-500/10 px-2.5 py-1 font-semibold text-sky-200">
                <Trophy className="h-3.5 w-3.5 text-sky-400" />
                {monthStats.milestones}{" "}
                {monthStats.milestones === 1 ? "conquista" : "conquistas"}
              </span>
            )}
          </div>
        </section>

        {/* Barra de Navegação Mensal + Toggles de Camadas (Responsiva Mobile & Desktop) */}
        <section
          className="panel animate-card-enter flex flex-col justify-between gap-3 p-3 sm:p-3.5 md:flex-row md:items-center"
          style={{ animationDelay: "55ms" }}
        >
          <div className="flex w-full items-center justify-between gap-1.5 md:w-auto md:justify-start sm:gap-2">
            <button
              type="button"
              onClick={goToPrevMonth}
              title="Mês anterior"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2 text-muted-foreground transition-all duration-150 hover:-translate-x-0.5 hover:border-primary/40 hover:text-foreground active:scale-95 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <Popover open={monthPickerOpen} onOpenChange={setMonthPickerOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  title="Escolher mês e ano rapidamente"
                  className="group inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-transparent px-2.5 py-1.5 transition-all hover:border-border hover:bg-surface-2/70 md:min-w-[178px] md:flex-initial cursor-pointer"
                >
                  <h2
                    key={monthPrefix}
                    className={`truncate font-display text-sm font-extrabold tracking-tight text-foreground sm:text-lg ${gridAnimClass}`}
                  >
                    {capitalizeFirst(
                      format(currentMonthDate, "MMMM yyyy", { locale: ptBR }),
                    )}
                  </h2>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground group-data-[state=open]:rotate-180" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="center"
                className="w-64 border-border bg-[#12121B] p-3 text-foreground shadow-2xl"
              >
                <div className="mb-2.5 flex items-center justify-between border-b border-border/70 pb-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNavDirection("prev");
                      setCurrentMonthDate((d) => setYear(d, d.getFullYear() - 1));
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-display text-sm font-extrabold">
                    {viewedYear}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNavDirection("next");
                      setCurrentMonthDate((d) => setYear(d, d.getFullYear() + 1));
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {SHORT_MONTHS_PT.map((label, mIdx) => {
                    const active = currentMonthDate.getMonth() === mIdx;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          setNavDirection("fade");
                          setCurrentMonthDate((d) =>
                            startOfMonth(setMonth(d, mIdx)),
                          );
                          setMonthPickerOpen(false);
                        }}
                        className={`rounded-lg py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? "bg-primary text-white shadow-[0_0_12px_rgba(244,63,94,0.45)]"
                            : "bg-surface-2/60 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>

            <button
              type="button"
              onClick={goToNextMonth}
              title="Próximo mês"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2 text-muted-foreground transition-all duration-150 hover:translate-x-0.5 hover:border-primary/40 hover:text-foreground active:scale-95 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => jumpToDate(todayIso)}
              className="shrink-0 rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs font-bold text-foreground transition-all duration-150 hover:border-primary/50 hover:text-primary active:scale-95 cursor-pointer"
            >
              Hoje
            </button>
          </div>

          {/* Toggles Visuais das Camadas */}
          <div className="flex flex-wrap items-center justify-between gap-2 md:justify-end">
            <div className="inline-flex max-w-full flex-wrap items-center rounded-xl border border-border bg-[#0C0C12] p-1">
              <button
                type="button"
                onClick={() => setShowRadar((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                  showRadar
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {isFetchingRadar ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Radar IGDB
              </button>

              {showRadar && (
                <div className="ml-1 flex items-center gap-0.5 border-l border-border/80 pl-1">
                  <button
                    type="button"
                    onClick={() => setRadarFilter("personal")}
                    title="Mostrar DLCs de jogos da sua coleção e estreias do seu Backlog"
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-all duration-200 sm:px-2.5 cursor-pointer ${
                      radarFilter === "personal"
                        ? "bg-violet-500/25 text-violet-200 shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Meus jogos
                  </button>
                  <button
                    type="button"
                    onClick={() => setRadarFilter("all")}
                    title="Incluir também os lançamentos mais aguardados do ano na IGDB"
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-all duration-200 sm:px-2.5 cursor-pointer ${
                      radarFilter === "all"
                        ? "bg-surface-2 text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Destaques
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all duration-200 active:scale-95 cursor-pointer ${
                showHistory
                  ? "border-sky-400/40 bg-sky-500/15 text-sky-200"
                  : "border-border bg-[#0C0C12] text-muted-foreground hover:text-foreground"
              }`}
            >
              <Trophy className="h-3.5 w-3.5 text-sky-400" />
              Conquistas
            </button>
          </div>
        </section>

        {/* Layout Principal: Grade Mensal + Painel Lateral (Desktop) / Bottom Drawer (Mobile) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Grade do Calendário */}
          <section
            className="panel animate-card-enter overflow-hidden p-2.5 sm:p-4 lg:col-span-8"
            style={{ animationDelay: "110ms" }}
          >
            <div className="mb-1.5 grid grid-cols-7 gap-1 text-center sm:mb-2 sm:gap-1.5">
              {WEEKDAYS_SUN_SAT.map((dayName, idx) => (
                <div
                  key={dayName}
                  className={`py-1 text-[10px] font-extrabold uppercase tracking-wider sm:py-1.5 sm:text-[11px] ${
                    idx === 0 || idx === 6
                      ? "text-primary/85"
                      : "text-muted-foreground"
                  }`}
                >
                  {dayName}
                </div>
              ))}
            </div>

            <div
              key={monthPrefix}
              className={`grid grid-cols-7 gap-1 sm:gap-2 ${gridAnimClass}`}
            >
              {calendarDays.map((day) => {
                const dateIso = format(day, "yyyy-MM-dd");
                const inMonth = isSameMonth(day, currentMonthDate);
                const isToday = dateIso === todayIso;
                const isSelected = dateIso === selectedDateIso;
                const isDragOver = dragOverDateIso === dateIso;
                const dayItems = itemsByDate.get(dateIso) ?? [];

                const heroCover =
                  dayItems.find(
                    (it) =>
                      (it.kind === "saved" && it.event.imagem) ||
                      (it.kind === "radar" &&
                        it.release.source !== "global_hype" &&
                        it.release.imagem) ||
                      (it.kind === "history" && it.game.imagem),
                  ) ?? null;

                const ambientImg =
                  heroCover?.kind === "saved"
                    ? heroCover.event.imagem
                    : heroCover?.kind === "radar"
                      ? heroCover.release.imagem
                      : heroCover?.kind === "history"
                        ? heroCover.game.imagem
                        : null;

                return (
                  <div
                    key={dateIso}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleDayCellTap(dateIso)}
                    onDoubleClick={() => openNewModal(dateIso)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleDayCellTap(dateIso);
                      }
                    }}
                    onDragOver={(e) => {
                      if (!draggedEventId) return;
                      e.preventDefault();
                      if (dragOverDateIso !== dateIso) {
                        setDragOverDateIso(dateIso);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverDateIso === dateIso) {
                        setDragOverDateIso(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverDateIso(null);
                      if (!draggedEventId) return;
                      const dragged = events.find((ev) => ev.id === draggedEventId);
                      setDraggedEventId(null);
                      if (dragged && dragged.data_evento !== dateIso) {
                        moveDateMutation.mutate({
                          id: dragged.id,
                          newDateIso: dateIso,
                        });
                      }
                    }}
                    className={[
                      "group relative flex min-h-[60px] flex-col justify-between overflow-hidden rounded-xl border p-1.5 text-left transition-all duration-200 ease-out active:scale-[0.98] sm:min-h-[124px] sm:p-2 cursor-pointer select-none",
                      inMonth
                        ? "bg-[#111119] text-foreground hover:-translate-y-[1px] hover:shadow-[0_10px_24px_-12px_rgba(244,63,94,0.28)]"
                        : "bg-[#0B0B10]/70 text-muted-foreground/45 opacity-55 hover:opacity-80",
                      isSelected
                        ? "border-primary ring-2 ring-primary/55 bg-[#17131E] shadow-[0_8px_26px_-10px_rgba(244,63,94,0.38)]"
                        : isToday
                          ? "border-primary/60 shadow-[0_0_16px_rgba(244,63,94,0.16)]"
                          : "border-border/80 hover:border-primary/35 hover:bg-surface-2/60",
                      isDragOver
                        ? "border-dashed border-emerald-400 ring-2 ring-emerald-400/50 scale-[1.02]"
                        : "",
                    ].join(" ")}
                  >
                    {ambientImg && inMonth && (
                      <img
                        src={toSmallIgdbCover(ambientImg) ?? ambientImg}
                        alt=""
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.14] blur-md transition-all duration-500 group-hover:scale-110 group-hover:opacity-[0.22]"
                      />
                    )}

                    <div className="relative z-10 flex items-center justify-between">
                      <span
                        className={[
                          "inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-md px-1 text-[11px] font-bold tabular-nums transition-colors duration-150 sm:h-6 sm:min-w-[1.5rem] sm:rounded-lg sm:px-1.5 sm:text-xs",
                          isToday
                            ? "bg-primary text-white shadow-[0_0_10px_rgba(244,63,94,0.75)]"
                            : isSelected
                              ? "bg-primary/20 text-rose-200"
                              : "text-foreground/85 group-hover:text-foreground",
                        ].join(" ")}
                      >
                        {format(day, "d")}
                      </span>

                      <button
                        type="button"
                        title={`Agendar em ${format(day, "dd/MM/yyyy")}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDateIso(dateIso);
                          openNewModal(dateIso);
                        }}
                        className="hidden h-5 w-5 scale-90 items-center justify-center rounded-md border border-white/10 bg-black/65 text-muted-foreground opacity-0 transition-all duration-150 hover:scale-105 hover:border-primary/50 hover:bg-primary hover:text-white group-hover:scale-100 group-hover:opacity-100 sm:inline-flex cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="relative z-10 mt-1 flex flex-col gap-1 sm:mt-1.5">
                      {isLoadingInitial ? (
                        day.getDate() % 9 === 0 && (
                          <Skeleton className="h-4 w-full rounded-md sm:h-5" />
                        )
                      ) : (
                        <>
                          {/* Desktop / Tablet (>= sm): chips com mini-capa + tag Jogo/DLC + clique direto p/ Modal */}
                          <div className="hidden flex-col gap-1 sm:flex">
                            {dayItems.slice(0, 2).map((item) => (
                              <CalendarCellChip
                                key={item.key}
                                item={item}
                                onOpenDetails={() => openMilestoneDetails(item)}
                                onDragStartEvent={(id) => setDraggedEventId(id)}
                                onDragEndEvent={() => {
                                  setDraggedEventId(null);
                                  setDragOverDateIso(null);
                                }}
                              />
                            ))}
                            {dayItems.length > 2 && (
                              <span className="self-start rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-foreground/90 backdrop-blur-sm transition-colors group-hover:bg-white/15">
                                +{dayItems.length - 2} mais
                              </span>
                            )}
                          </div>

                          {/* Mobile (< sm): dots coloridos + contador */}
                          {dayItems.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 sm:hidden">
                              {dayItems.slice(0, 3).map((item) => (
                                <span
                                  key={item.key}
                                  className={`h-1.5 w-1.5 rounded-full ${getDotColorClass(item)}`}
                                />
                              ))}
                              {dayItems.length > 3 && (
                                <span className="text-[9px] font-bold leading-none text-muted-foreground">
                                  +{dayItems.length - 3}
                                </span>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Dica contextual Mobile vs Desktop + Legenda */}
            <p className="mt-2.5 text-center text-[11px] text-muted-foreground lg:hidden">
              Toque em qualquer dia para abrir os marcos e agendar
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                Estreia (Jogo)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
                DLC / Expansão
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                Dia para jogar
              </span>
              {showRadar && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full border border-dashed border-amber-300 bg-amber-400/30" />
                  Radar IGDB ({radarFilter === "personal" ? "Meus jogos" : "Destaques"})
                </span>
              )}
              {showHistory && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                  Zerado / Platinado
                </span>
              )}
            </div>
          </section>

          {/* Coluna Lateral: Agenda do Dia (Desktop lg+) + Próximos Marcos (Sempre visível) */}
          <aside
            className="animate-card-enter space-y-4 lg:col-span-4"
            style={{ animationDelay: "160ms" }}
          >
            {/* No Desktop (lg+) exibe fixo ao lado; no Mobile (< lg) abre em Bottom Drawer ao tocar no dia */}
            <section className="panel hidden overflow-hidden p-4 sm:p-5 lg:block">
              <div key={selectedDateIso} className="animate-day-panel">
                <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-3.5">
                  <div>
                    <span className="inline-flex items-center rounded-md bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                      {formatRelativeCountdown(selectedDateIso, todayIso)}
                    </span>
                    <h3 className="mt-1 font-display text-base font-extrabold text-foreground">
                      {capitalizeFirst(
                        format(parseISO(selectedDateIso), "EEEE, d 'de' MMMM", {
                          locale: ptBR,
                        }),
                      )}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => openNewModal(selectedDateIso)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-primary/40 bg-primary/15 px-2.5 py-1.5 text-xs font-bold text-primary transition-all duration-150 hover:bg-primary hover:text-white active:scale-95 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agendar
                  </button>
                </div>

                <div className="mt-4 space-y-3">{renderDayItemsList()}</div>
              </div>
            </section>

            {/* Card Próximos Marcos (clicável para abrir a Modal de Detalhes) */}
            <section className="panel p-4 sm:p-5">
              <div className="mb-3 flex items-center gap-2">
                <span className="h-4 w-1 rounded-full bg-primary shadow-[0_0_8px_rgba(244,63,94,0.7)]" />
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Próximos Marcos
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Toque em um marco para ver sinopse e detalhes
                  </p>
                </div>
              </div>

              {upcomingAgenda.length === 0 ? (
                <p className="py-3 text-xs text-muted-foreground">
                  Nenhum evento futuro agendado ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {upcomingAgenda.map((entry) => {
                    const title =
                      entry.kind === "saved"
                        ? entry.event.titulo
                        : entry.kind === "radar"
                          ? entry.release.titulo
                          : entry.game.nome;
                    const cover =
                      entry.kind === "saved"
                        ? entry.event.imagem
                        : entry.kind === "radar"
                          ? entry.release.imagem
                          : entry.game.imagem;
                    const isDlc =
                      entry.kind === "saved"
                        ? entry.event.is_dlc
                        : entry.kind === "radar"
                          ? entry.release.isDlc
                          : false;
                    const formatTag =
                      entry.kind === "radar"
                        ? entry.release.formatLabel
                        : isDlc
                          ? "DLC"
                          : "Jogo";
                    const isPlayPlan =
                      entry.kind === "saved" && entry.event.tipo === "play_plan";

                    return (
                      <button
                        key={`up-${entry.key}`}
                        type="button"
                        onClick={() => openMilestoneDetails(entry)}
                        className="flex w-full items-center gap-2.5 rounded-xl border border-border/70 bg-surface-2/40 p-2 text-left transition-all duration-200 hover:translate-x-0.5 hover:border-primary/40 hover:bg-surface-2 active:scale-[0.99] cursor-pointer"
                      >
                        <div className="h-12 w-8 shrink-0 overflow-hidden rounded bg-surface">
                          {cover ? (
                            <img
                              src={toSmallIgdbCover(cover) ?? cover}
                              alt={title}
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
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.2 text-[9px] font-extrabold uppercase ${
                                isDlc
                                  ? "bg-violet-500/25 text-violet-200"
                                  : "bg-white/10 text-foreground/85"
                              }`}
                            >
                              {formatTag}
                            </span>
                            <p className="truncate text-xs font-bold text-foreground">
                              {title}
                            </p>
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {format(parseISO(entry.dateIso), "dd/MM/yyyy")} ·{" "}
                            {isPlayPlan ? "Dia p/ Jogar" : "Estreia"}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            entry.dateIso === todayIso
                              ? "bg-primary text-white"
                              : "bg-surface text-foreground/85"
                          }`}
                        >
                          {formatRelativeCountdown(entry.dateIso, todayIso)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </aside>
        </div>
      </main>

      {/* Bottom Drawer Mobile / Tablet (< 1024px) ao tocar em um dia */}
      <Drawer
        shouldScaleBackground={false}
        open={mobileDayDrawerOpen}
        onOpenChange={setMobileDayDrawerOpen}
      >
        <DrawerContent className="max-h-[85vh] border-border bg-[#0E0E15] text-foreground lg:hidden">
          <DrawerHeader className="flex items-center justify-between gap-2 border-b border-border/70 px-4 pb-3 pt-2 text-left">
            <div>
              <span className="inline-flex items-center rounded-md bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                {formatRelativeCountdown(selectedDateIso, todayIso)}
              </span>
              <DrawerTitle className="mt-1 font-display text-base font-extrabold text-foreground">
                {capitalizeFirst(
                  format(parseISO(selectedDateIso), "EEEE, d 'de' MMMM", {
                    locale: ptBR,
                  }),
                )}
              </DrawerTitle>
              <DrawerDescription className="sr-only">
                Eventos e marcos agendados para o dia selecionado
              </DrawerDescription>
            </div>

            <button
              type="button"
              onClick={() => openNewModal(selectedDateIso)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white shadow-[0_0_16px_rgba(244,63,94,0.35)] active:scale-95 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Agendar
            </button>
          </DrawerHeader>

          <div className="space-y-3 overflow-y-auto px-4 py-4">
            {renderDayItemsList()}
          </div>
        </DrawerContent>
      </Drawer>

      {/* Modal Rica de Informações ao clicar em qualquer Marco */}
      <CalendarMilestoneModal
        item={activeMilestone}
        open={Boolean(activeMilestone)}
        onOpenChange={(open) => {
          if (!open) setActiveMilestone(null);
        }}
        todayIso={todayIso}
        collisionWarning={activeMilestoneCollision}
        isSavingRadar={quickSaveRadarMutation.isPending}
        onQuickSaveRadar={(rel) => quickSaveRadarMutation.mutate(rel)}
        onToggleSavedDone={(ev) =>
          toggleDoneMutation.mutate({ id: ev.id, concluido: !ev.concluido })
        }
        onEditSaved={(ev) => openEditModal(ev)}
        onDeleteSaved={(ev) => deleteMutation.mutate(ev.id)}
      />

      {/* Modal de Agendamento / Edição */}
      <ScheduleCalendarModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        defaultDateIso={modalDefaultDate}
        editingEvent={editingEvent}
        userGames={userGames}
        events={events}
        personalRadarReleases={personalRadarReleases}
        onSaved={(savedDateIso) => jumpToDate(savedDateIso)}
      />
    </div>
  );
}

function getDotColorClass(item: UnifiedCalendarItem): string {
  if (item.kind === "saved") {
    if (item.event.is_dlc) return "bg-violet-400";
    return item.event.tipo === "release" ? "bg-primary" : "bg-emerald-400";
  }
  if (item.kind === "radar") {
    return item.release.isDlc ? "bg-violet-400/85" : "bg-amber-400/85";
  }
  return item.milestone === "platinado" ? "bg-sky-400" : "bg-emerald-300";
}

function CalendarCellChip({
  item,
  onOpenDetails,
  onDragStartEvent,
  onDragEndEvent,
}: {
  item: UnifiedCalendarItem;
  onOpenDetails: () => void;
  onDragStartEvent: (eventId: string) => void;
  onDragEndEvent: () => void;
}) {
  if (item.kind === "saved") {
    const ev = item.event;
    const thumb = toSmallIgdbCover(ev.imagem) ?? ev.imagem;
    const tag =
      ev.tipo === "play_plan" ? "JOGAR" : ev.is_dlc ? "DLC" : "JOGO";
    const toneClass = ev.concluido
      ? "border-border/60 bg-black/50 text-muted-foreground line-through"
      : ev.is_dlc
        ? "border-violet-400/45 bg-violet-950/75 text-violet-100"
        : ev.tipo === "release"
          ? "border-primary/50 bg-rose-950/75 text-rose-100"
          : "border-emerald-400/45 bg-emerald-950/75 text-emerald-100";

    return (
      <div
        draggable
        onClick={(e) => {
          e.stopPropagation();
          onOpenDetails();
        }}
        onDragStart={(e) => {
          e.stopPropagation();
          onDragStartEvent(ev.id);
        }}
        onDragEnd={onDragEndEvent}
        title={`${tag}: ${ev.titulo}`}
        className={`flex items-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-semibold backdrop-blur-sm transition-all duration-150 hover:scale-[1.02] hover:brightness-110 ${toneClass}`}
      >
        {thumb ? (
          <img
            src={thumb}
            alt=""
            className="h-5 w-3.5 shrink-0 rounded-[3px] object-cover"
          />
        ) : ev.tipo === "release" ? (
          <Rocket className="h-3 w-3 shrink-0" />
        ) : (
          <Gamepad2 className="h-3 w-3 shrink-0" />
        )}
        <span className="shrink-0 rounded bg-black/40 px-1 py-0.2 text-[8px] font-extrabold tracking-tight">
          {tag}
        </span>
        <span className="truncate leading-tight">{ev.titulo}</span>
      </div>
    );
  }

  if (item.kind === "radar") {
    const rel = item.release;
    const thumb = toSmallIgdbCover(rel.imagem) ?? rel.imagem;
    const isPersonal = rel.source !== "global_hype";
    const shortTag = getShortFormatChipTag(rel.formatLabel, rel.isDlc);

    return (
      <div
        onClick={(e) => {
          e.stopPropagation();
          onOpenDetails();
        }}
        title={`[${rel.formatLabel}] ${rel.titulo}`}
        className={`flex items-center gap-1 rounded-lg border border-dashed px-1.5 py-1 text-[10px] font-medium backdrop-blur-sm transition-all duration-150 hover:scale-[1.02] hover:brightness-110 ${
          rel.isDlc
            ? "border-violet-400/55 bg-violet-950/55 text-violet-100"
            : isPersonal
              ? "border-amber-400/60 bg-amber-950/55 text-amber-100"
              : "border-white/25 bg-black/60 text-foreground/85"
        }`}
      >
        {thumb ? (
          <img
            src={thumb}
            alt=""
            className="h-5 w-3.5 shrink-0 rounded-[3px] object-cover opacity-90"
          />
        ) : (
          <Sparkles className="h-3 w-3 shrink-0 text-amber-300" />
        )}
        <span
          className={`shrink-0 rounded px-1 py-0.2 text-[8px] font-extrabold tracking-tight ${
            rel.isDlc
              ? "bg-violet-500/35 text-violet-100"
              : "bg-white/15 text-white"
          }`}
        >
          {shortTag}
        </span>
        <span className="truncate leading-tight">{rel.titulo}</span>
      </div>
    );
  }

  const g = item.game;
  const thumb = toSmallIgdbCover(g.imagem) ?? g.imagem;
  const isPlat = item.milestone === "platinado";

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onOpenDetails();
      }}
      title={`${isPlat ? "Platinado" : "Zerado"}: ${g.nome}`}
      className={`flex items-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-semibold backdrop-blur-sm transition-all duration-150 hover:scale-[1.02] hover:brightness-110 ${
        isPlat
          ? "border-sky-400/45 bg-sky-950/75 text-sky-100"
          : "border-teal-400/35 bg-teal-950/70 text-teal-100"
      }`}
    >
      {thumb ? (
        <img
          src={thumb}
          alt=""
          className="h-5 w-3.5 shrink-0 rounded-[3px] object-cover"
        />
      ) : (
        <Trophy className="h-3 w-3 shrink-0" />
      )}
      <span className="shrink-0 rounded bg-black/40 px-1 py-0.2 text-[8px] font-extrabold tracking-tight">
        {isPlat ? "PLAT" : "ZERO"}
      </span>
      <span className="truncate leading-tight">{g.nome}</span>
    </div>
  );
}
