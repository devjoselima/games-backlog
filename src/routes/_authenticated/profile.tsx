import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect, useMemo, useRef } from "react";
import { AppHeader } from "@/components/AppHeader";
import {
  gamesQuery,
  formatRating,
  saveGameDetailsToDb,
  getBacklogQueue,
  getPlayingForQueue,
  formatEstimate,
  type Game,
} from "@/lib/games";
import { backfillGamesDetails } from "@/lib/game-details.server";
import { supabase } from "@/integrations/supabase/client";
import {
  Pencil,
  Check,
  X,
  Trophy,
  ArrowLeft,
  CheckCircle2,
  Gamepad2,
  Clock,
  Hourglass,
  Search,
  RefreshCw,
  CalendarDays,
  Star,
  Play,
  ListOrdered,
  Plus,
  RotateCcw,
  LayoutGrid,
  List,
  Flag,
} from "lucide-react";
import { toast } from "sonner";
import { EditGameModal } from "@/components/EditGameModal";
import { BacklogQueueDrawer, useBacklogQueueActions } from "@/components/BacklogQueueDrawer";
import { PlatformLogoBadge, PlatformPlatinumBadge } from "@/components/PlatformBadges";
import { Skeleton, LazyCoverImage } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { syncSteamLibrary } from "@/lib/steam.server";
import { SteamSyncModal, type SyncResultDisplay } from "@/components/SteamSyncModal";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Perfil | Backlog de games" },
      { name: "description", content: "Seu perfil e coleção de games." },
    ],
  }),
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(gamesQuery);
    return null;
  },
  component: Perfil,
});

type TabType = "Backlog" | "Zerados" | "Platinados" | "Jogando";

function getGameYearForTab(game: Game, tab: TabType): number | null {
  if (tab === "Platinados" && game.data_platinado) {
    return Number(game.data_platinado.split("-")[0]);
  }
  if (game.data_zerado) {
    return Number(game.data_zerado.split("-")[0]);
  }
  if (game.data_platinado) {
    return Number(game.data_platinado.split("-")[0]);
  }
  return game.ano_jogado ?? null;
}

function formatShortDate(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const parts = dateStr.split("-");
  if (parts.length !== 3) return null;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function Perfil() {
  const queryClient = useQueryClient();
  const { data: games = [], isLoading } = useQuery(gamesQuery);
  const [activeTab, setActiveTab] = useState<TabType>("Backlog");
  const [page, setPage] = useState(1);
  const [yearFilter, setYearFilter] = useState<string>("All");
  const [platformFilter, setPlatformFilter] = useState<string>("All");
  const [textFilter, setTextFilter] = useState<string>("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [queueOpen, setQueueOpen] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [userName, setUserName] = useState("");

  const [isEditingName, setIsEditingName] = useState(false);
  const [editNameValue, setEditNameValue] = useState("");
  const backfilledIdsRef = useRef<Set<string>>(new Set());
  const isBackfillingRef = useRef(false);

  useEffect(() => {
    if (isLoading || games.length === 0 || isBackfillingRef.current) return;

    const hltbMigratedKey = "hltb_time_migrated_v1";
    const needsFullHltbRefresh =
      typeof window !== "undefined" && !window.localStorage.getItem(hltbMigratedKey);

    const pending = games
      .filter((g) => {
        if (backfilledIdsRef.current.has(g.id)) return false;
        const needTime =
          needsFullHltbRefresh || g.tempo_zerar === null || g.tempo_platinar === null;
        const canHaveAch =
          (g.status === "Jogando" || g.status === "Zerado" || g.status === "Platinado") &&
          (g.plataforma === "PSN" || g.plataforma === "Steam");
        const needAchievements =
          canHaveAch && (g.trofeus_totais === null || (g.plataforma === "PSN" && !g.trofeus_psn));
        return needTime || needAchievements;
      })
      .map((g) => {
        const needTime =
          needsFullHltbRefresh || g.tempo_zerar === null || g.tempo_platinar === null;
        const canHaveAch =
          (g.status === "Jogando" || g.status === "Zerado" || g.status === "Platinado") &&
          (g.plataforma === "PSN" || g.plataforma === "Steam");
        const needAchievements =
          canHaveAch && (g.trofeus_totais === null || (g.plataforma === "PSN" && !g.trofeus_psn));
        return {
          id: g.id,
          nome: g.nome,
          imagem: g.imagem,
          plataforma: g.plataforma,
          status: g.status,
          needTime,
          needAchievements,
        };
      });

    if (pending.length === 0) {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(hltbMigratedKey, "1");
      }
      return;
    }

    isBackfillingRef.current = true;
    for (const item of pending) {
      backfilledIdsRef.current.add(item.id);
    }

    void (async () => {
      try {
        const batchSize = 5;
        for (let i = 0; i < pending.length; i += batchSize) {
          const batch = pending.slice(i, i + batchSize);
          const results = await backfillGamesDetails({ data: { games: batch } });
          if (results.length > 0) {
            for (const res of results) {
              const { id, ...patch } = res;
              await saveGameDetailsToDb(id, patch);
            }
            const resultMap = new Map(results.map((r) => [r.id, r]));
            queryClient.setQueryData<Game[]>(["games"], (old) =>
              old
                ? old.map((g) => {
                    const hit = resultMap.get(g.id);
                    if (!hit) return g;
                    const { id: _id, ...patch } = hit;
                    return { ...g, ...patch };
                  })
                : old,
            );
          }
        }
        if (typeof window !== "undefined") {
          window.localStorage.setItem(hltbMigratedKey, "1");
        }
      } catch {
        // ignore background backfill errors
      } finally {
        isBackfillingRef.current = false;
      }
    })();
  }, [games, isLoading, queryClient]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      setUserEmail(user?.email || "usuario@email.com");
      setUserName(user?.user_metadata?.name || "");
    });
  }, []);

  const changeTab = (tab: TabType) => {
    setActiveTab(tab);
    setPage(1);
    setYearFilter("All");
    setPlatformFilter("All");
    setTextFilter("");
  };

  const saveName = async () => {
    const newName = editNameValue.trim();
    if (!newName) {
      toast.error("O nome não pode ser vazio.");
      return;
    }
    try {
      const { error } = await supabase.auth.updateUser({
        data: { name: newName },
      });
      if (error) throw error;
      setUserName(newName);
      setIsEditingName(false);
      toast.success("Nome atualizado com sucesso!");
    } catch (err: any) {
      toast.error("Erro ao atualizar nome: " + err.message);
    }
  };

  const playing = useMemo(
    () => games.filter((j) => j.status === "Jogando"),
    [games],
  );
  const backlog = useMemo(
    () => games.filter((j) => j.status === "Quero jogar" || j.status === "Pausado"),
    [games],
  );
  const backlogQueue = useMemo(() => getBacklogQueue(games), [games]);
  const playingForQueue = useMemo(() => getPlayingForQueue(games), [games]);
  // Jogos em "Jogando" sempre abrem a fila; o backlog enfileirado continua a numeração
  const queueRankMap = useMemo(
    () =>
      new Map(backlogQueue.map((g, idx) => [g.id, playingForQueue.length + idx + 1])),
    [backlogQueue, playingForQueue],
  );
  const queueTotalCount = playingForQueue.length + backlogQueue.length;
  const queueActions = useBacklogQueueActions(backlogQueue, playingForQueue.length);
  const completed = useMemo(
    () =>
      [...games.filter((j) => j.status === "Zerado" || j.status === "Platinado")].sort(
        (a, b) => {
          const dateA = a.data_zerado || a.created_at;
          const dateB = b.data_zerado || b.created_at;
          return new Date(dateB).getTime() - new Date(dateA).getTime();
        },
      ),
    [games],
  );
  const platinum = useMemo(
    () =>
      [...games.filter((j) => j.status === "Platinado")].sort((a, b) => {
        const dateA = a.data_platinado || a.data_zerado || a.created_at;
        const dateB = b.data_platinado || b.data_zerado || b.created_at;
        return new Date(dateB).getTime() - new Date(dateA).getTime();
      }),
    [games],
  );

  const totalHoursAll = useMemo(
    () =>
      Math.round(
        games.reduce((acc, g) => acc + (g.horas_jogadas ? Number(g.horas_jogadas) : 0), 0),
      ),
    [games],
  );

  let gamesToShow = playing;
  if (activeTab === "Backlog") gamesToShow = backlog;
  if (activeTab === "Zerados") gamesToShow = completed;
  if (activeTab === "Platinados") gamesToShow = platinum;

  const availableYears = useMemo(() => {
    const years = new Set(
      gamesToShow
        .map((j) => getGameYearForTab(j, activeTab))
        .filter((y): y is number => Boolean(y)),
    );
    return Array.from(years).sort((a, b) => b - a);
  }, [gamesToShow, activeTab]);

  const availablePlatforms = useMemo(() => {
    const platforms = new Set(
      gamesToShow.map((j) => j.plataforma).filter((p): p is string => Boolean(p)),
    );
    return Array.from(platforms).sort();
  }, [gamesToShow]);

  let filteredGames = gamesToShow;
  if (textFilter.trim() !== "") {
    const lowerTerm = textFilter.toLowerCase();
    filteredGames = filteredGames.filter((j) => j.nome.toLowerCase().includes(lowerTerm));
  }
  if (yearFilter !== "All") {
    filteredGames = filteredGames.filter(
      (j) => String(getGameYearForTab(j, activeTab)) === yearFilter,
    );
  }
  if (platformFilter !== "All") {
    filteredGames = filteredGames.filter((j) => j.plataforma === platformFilter);
  }

  const hasActiveFilters =
    textFilter.trim() !== "" || yearFilter !== "All" || platformFilter !== "All";





  const itemsPerPage = 15;
  const totalPages = Math.ceil(filteredGames.length / itemsPerPage);
  const pagedGames = filteredGames.slice(
    (page - 1) * itemsPerPage,
    page * itemsPerPage,
  );

  const [isSyncingSteam, setIsSyncingSteam] = useState(false);
  const [syncResults, setSyncResults] = useState<SyncResultDisplay[] | null>(null);

  const handleSteamSync = async (steamId: string) => {
    if (!/^\d{17}$/.test(steamId)) {
      toast.error("Steam ID inválido. Ele deve conter exatamente 17 números.");
      return;
    }

    setIsSyncingSteam(true);
    const toastId = toast.loading("Buscando jogos na Steam...");

    try {
      const steamGamesInput = games
        .filter((g) => g.plataforma === "Steam")
        .map((g) => ({
          id: g.id,
          nome: g.nome,
          status: g.status,
          horas_jogadas: g.horas_jogadas,
          trofeus_obtidos: g.trofeus_obtidos,
          trofeus_totais: g.trofeus_totais,
        }));

      if (steamGamesInput.length === 0) {
        toast.dismiss(toastId);
        toast.info(
          "Você não tem nenhum jogo cadastrado com a plataforma 'Steam' no seu backlog.",
        );
        setIsSyncingSteam(false);
        return;
      }

      const updates = await syncSteamLibrary({
        data: { steamId, localGames: steamGamesInput },
      });

      if (updates.length === 0) {
        toast.dismiss(toastId);
        toast.success("Nenhum jogo novo para sincronizar ou nenhum match encontrado.");
        setIsSyncingSteam(false);
        return;
      }

      const displayResults: SyncResultDisplay[] = updates.map((update) => {
        const payload: any = {};
        if (update.horas_jogadas !== undefined)
          payload.horas_jogadas = update.horas_jogadas;
        if (update.status !== undefined) payload.status = update.status;

        return {
          id: update.id,
          localName:
            steamGamesInput.find((g) => g.id === update.id)?.nome || "Desconhecido",
          steamName: update.steamName || "Match Steam",
          horas: update.horas_jogadas || 0,
          platinou: update.status === "Platinado" || payload.status === "Platinado",
          status: payload.status,
          trofeus_obtidos: update.trofeus_obtidos ?? null,
          trofeus_totais: update.trofeus_totais ?? null,
        };
      });

      setSyncResults(displayResults);
      toast.dismiss(toastId);
    } catch (err: any) {
      toast.error("Erro na sincronização: " + err.message, { id: toastId });
    } finally {
      setIsSyncingSteam(false);
    }
  };

  const handleConfirmSync = async (confirmedResults: SyncResultDisplay[]) => {
    const toastId = toast.loading(`Salvando ${confirmedResults.length} jogos...`);
    let count = 0;
    try {
      for (const res of confirmedResults) {
        const payload: any = { horas_jogadas: res.horas };
        if (res.status) payload.status = res.status;
        if (res.trofeus_obtidos !== undefined && res.trofeus_totais !== undefined) {
          payload.trofeus_obtidos = res.trofeus_obtidos;
          payload.trofeus_totais = res.trofeus_totais;
        }
        const { error } = await supabase.from("jogos").update(payload).eq("id", res.id);
        if (error && (error.message?.includes("trofeus_") || (error as any).code === "42703")) {
          delete payload.trofeus_obtidos;
          delete payload.trofeus_totais;
          await supabase.from("jogos").update(payload).eq("id", res.id);
        }
        count++;
      }
      toast.success(`${count} jogos sincronizados com sucesso!`, { id: toastId });
      queryClient.invalidateQueries({ queryKey: ["games"] });
    } catch (err: any) {
      toast.error("Erro ao salvar: " + err.message, { id: toastId });
    }
    setSyncResults(null);
  };

  const getPortrait = (fixedImage: string | null) => fixedImage ?? null;

  const username = userEmail.split("@")[0];
  const name =
    userName || (username ? username.charAt(0).toUpperCase() + username.slice(1) : "Gamer");

  const tabsConfig: Array<{
    id: TabType;
    label: string;
    count: number;
    Icon: typeof Trophy;
    accentColor: string;
    badgeClass: string;
  }> = [
    {
      id: "Backlog",
      label: "Backlog",
      count: backlog.length,
      Icon: Hourglass,
      accentColor: "text-amber-400",
      badgeClass: "bg-amber-500/20 text-amber-400",
    },
    {
      id: "Zerados",
      label: "Zerados",
      count: completed.length,
      Icon: Flag,
      accentColor: "text-primary",
      badgeClass: "bg-primary/20 text-primary",
    },
    {
      id: "Platinados",
      label: "Platinados",
      count: platinum.length,
      Icon: Trophy,
      accentColor: "text-platinum",
      badgeClass: "bg-platinum/20 text-platinum",
    },
    {
      id: "Jogando",
      label: "Jogando",
      count: playing.length,
      Icon: Gamepad2,
      accentColor: "text-emerald-400",
      badgeClass: "bg-emerald-500/20 text-emerald-400",
    },
  ];

  const userPlatforms = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of games) {
      if (g.plataforma) {
        counts.set(g.plataforma, (counts.get(g.plataforma) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  }, [games]);

  return (
    <div className="min-h-screen bg-background">
      <AppHeader />

      <main className="mx-auto max-w-6xl space-y-5 px-5 py-8">
        {/* YGP Unified Profile Hero + Stats Strip + Underline Tabs */}
        <section className="relative overflow-hidden rounded-2xl border border-border bg-[image:var(--gradient-hero)] shadow-2xl">
          {/* Top Bar inside Hero */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-semibold text-muted-foreground backdrop-blur-sm transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Dashboard
            </Link>

            <SteamSyncModal
              onSync={handleSteamSync}
              isSyncing={isSyncingSteam}
              pendingResults={syncResults}
              onConfirm={handleConfirmSync}
              onCancel={() => setSyncResults(null)}
            >
              <button
                type="button"
                disabled={isSyncingSteam}
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-3.5 py-1.5 text-xs font-semibold text-[#66c0f4] shadow-sm backdrop-blur-sm transition-colors hover:border-[#66c0f4]/50 hover:bg-[#1b2838] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncingSteam ? "animate-spin" : ""}`} />
                {isSyncingSteam ? "Sincronizando Steam…" : "Sincronizar steam"}
              </button>
            </SteamSyncModal>
          </div>

          {/* Avatar + Identificação YGP */}
          <div className="flex flex-col gap-6 px-6 py-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-full border-2 border-white/15 bg-surface-2 shadow-2xl ring-4 ring-primary/20">
                <img
                  src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${userEmail}&backgroundColor=ffdfbf`}
                  alt="Avatar"
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="space-y-2">
                {isEditingName ? (
                  <div className="flex items-center justify-center gap-2 sm:justify-start">
                    <input
                      type="text"
                      value={editNameValue}
                      onChange={(e) => setEditNameValue(e.target.value)}
                      className="rounded-md border border-border bg-background px-3 py-1 font-display text-xl font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveName();
                        if (e.key === "Escape") setIsEditingName(false);
                      }}
                    />
                    <button
                      onClick={saveName}
                      className="rounded-md p-2 text-emerald-400 transition-colors hover:bg-emerald-500/10 cursor-pointer"
                      title="Salvar"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setIsEditingName(false)}
                      className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-surface-2 cursor-pointer"
                      title="Cancelar"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="group flex items-center justify-center gap-2.5 sm:justify-start">
                    <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                      {name}
                    </h1>
                    <button
                      onClick={() => {
                        setEditNameValue(name);
                        setIsEditingName(true);
                      }}
                      className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground cursor-pointer"
                      title="Editar nome"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* Platform Badges */}
                {userPlatforms.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
                    {userPlatforms.map((plat) => (
                      <PlatformLogoBadge key={plat} plataforma={plat} size="sm" />
                    ))}
                  </div>
                )}

                {/* Contadores rápidos estilo YGP */}
                <div className="flex flex-wrap items-center justify-center gap-4 pt-0.5 text-xs sm:justify-start">
                  <span>
                    <strong className="font-display font-bold text-foreground">
                      {games.length}
                    </strong>{" "}
                    <span className="text-muted-foreground">Jogos</span>
                  </span>
                  <span>
                    <strong className="font-display font-bold text-foreground">
                      {completed.length}
                    </strong>{" "}
                    <span className="text-muted-foreground">Finalizados</span>
                  </span>
                  <span>
                    <strong className="font-display font-bold text-foreground">
                      {platinum.length}
                    </strong>{" "}
                    <span className="text-muted-foreground">Platinas</span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* YGP Horizontal Stats Bar */}
          <div className="grid grid-cols-2 gap-2 border-t border-border/80 bg-[#0D0D14]/80 px-6 py-3.5 sm:grid-cols-3 md:flex md:flex-wrap md:items-center md:justify-between">
            <div className="flex items-center gap-2 text-xs">
              <Gamepad2 className="h-4 w-4 text-primary" />
              <span className="font-display text-sm font-bold tabular-nums text-foreground">
                {games.length}
              </span>
              <span className="text-muted-foreground">Jogos</span>
            </div>

            <button
              type="button"
              onClick={() => changeTab("Zerados")}
              className="flex items-center gap-2 text-xs transition-opacity hover:opacity-80 cursor-pointer"
            >
              <Flag className="h-4 w-4 text-primary" />
              <span className="font-display text-sm font-bold tabular-nums text-foreground">
                {completed.length}
              </span>
              <span className="text-muted-foreground">Finalizados</span>
            </button>

            <button
              type="button"
              onClick={() => changeTab("Platinados")}
              className="flex items-center gap-2 text-xs transition-opacity hover:opacity-80 cursor-pointer"
            >
              <Trophy className="h-4 w-4 text-platinum" />
              <span className="font-display text-sm font-bold tabular-nums text-foreground">
                {platinum.length}
              </span>
              <span className="text-muted-foreground">Platinas</span>
            </button>

            <button
              type="button"
              onClick={() => changeTab("Backlog")}
              className="flex items-center gap-2 text-xs transition-opacity hover:opacity-80 cursor-pointer"
            >
              <Hourglass className="h-4 w-4 text-amber-400" />
              <span className="font-display text-sm font-bold tabular-nums text-foreground">
                {backlog.length}
              </span>
              <span className="text-muted-foreground">Backlog</span>
            </button>

            <button
              type="button"
              onClick={() => changeTab("Jogando")}
              className="flex items-center gap-2 text-xs transition-opacity hover:opacity-80 cursor-pointer"
            >
              <Gamepad2 className="h-4 w-4 text-emerald-400" />
              <span className="font-display text-sm font-bold tabular-nums text-foreground">
                {playing.length}
              </span>
              <span className="text-muted-foreground">Jogando</span>
            </button>

            <div className="flex items-center gap-2 text-xs">
              <Clock className="h-4 w-4 text-primary" />
              <span className="font-display text-sm font-bold tabular-nums text-foreground">
                {totalHoursAll}h
              </span>
              <span className="text-muted-foreground">Horas</span>
            </div>
          </div>

          {/* YGP Underline Navigation Tabs */}
          <nav className="flex overflow-x-auto border-t border-border/80 bg-[#0A0A10]/95 px-4">
            {tabsConfig.map(({ id, label, count, Icon, badgeClass }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => changeTab(id)}
                  className={`relative inline-flex shrink-0 items-center gap-2 px-5 py-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${isActive ? "text-primary" : ""}`} />
                  <span>{label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                      isActive ? badgeClass : "bg-surface-2 text-muted-foreground"
                    }`}
                  >
                    {count}
                  </span>
                  {isActive && (
                    <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary shadow-[0_0_10px_#f43f5e]" />
                  )}
                </button>
              );
            })}
          </nav>
        </section>

        {/* Barra de Busca e Filtros estilo YGP */}
        <section className="space-y-3">
          {/* Linha 1: Busca full-width + Toggle Grade/Lista */}
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="filter-name"
                type="text"
                placeholder="Buscar jogo na coleção..."
                value={textFilter}
                onChange={(e) => {
                  setTextFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 w-full rounded-xl border border-border bg-surface pl-10 pr-9 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary"
              />
              {textFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setTextFilter("");
                    setPage(1);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  title="Limpar busca"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Botões de visualização Grade / Lista (inspirados no YGP) */}
            <div className="flex items-center rounded-xl border border-border bg-surface p-1">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                title="Visualização em grade"
                className={`rounded-lg p-2 transition-colors cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                title="Visualização em lista detalhada"
                className={`rounded-lg p-2 transition-colors cursor-pointer ${
                  viewMode === "list"
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Linha 2: Filtros em pílula + Minha fila / contador */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {availablePlatforms.length > 0 && (
                <Select
                  value={platformFilter}
                  onValueChange={(val) => {
                    setPlatformFilter(val);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-8 w-[145px] rounded-lg border-border bg-surface text-xs font-medium">
                    <SelectValue placeholder="Plataformas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">Todas plataformas</SelectItem>
                    {availablePlatforms.map((plat) => (
                      <SelectItem key={plat} value={plat}>
                        {plat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {availableYears.length > 0 && (
                <Select
                  value={yearFilter}
                  onValueChange={(val) => {
                    setYearFilter(val);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-8 w-[125px] rounded-lg border-border bg-surface text-xs font-medium">
                    <SelectValue placeholder="Ano" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">Todos os anos</SelectItem>
                    {availableYears.map((year) => (
                      <SelectItem key={year} value={String(year)}>
                        {year}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setTextFilter("");
                    setPlatformFilter("All");
                    setYearFilter("All");
                    setPage(1);
                  }}
                  className="h-8 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground cursor-pointer"
                >
                  Limpar filtros
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-xs text-muted-foreground">
                {filteredGames.length} {filteredGames.length === 1 ? "jogo" : "jogos"}
              </span>
              {activeTab === "Backlog" && !isLoading && (
                <button
                  type="button"
                  onClick={() => setQueueOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-400 transition-colors hover:bg-amber-500/20 cursor-pointer"
                >
                  <ListOrdered className="h-3.5 w-3.5" />
                  Minha fila
                  <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-bold tabular-nums text-black">
                    {queueTotalCount}
                  </span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Minha fila (ordem do usuário) — menu lateral + botão flutuante */}
        <BacklogQueueDrawer
          queue={backlogQueue}
          playing={playingForQueue}
          allGames={games}
          open={queueOpen}
          onOpenChange={setQueueOpen}
          onSeePlaying={() => {
            setQueueOpen(false);
            changeTab("Jogando");
          }}
        />

        {/* Grade ou Lista de Jogos (estilo YGP) */}
        <div
          className={
            viewMode === "list"
              ? "flex flex-col gap-3"
              : "grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
          }
        >
          {isLoading ? (
            Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface"
              >
                <Skeleton className="aspect-[264/374] w-full rounded-none" />
                <div className="space-y-2 p-3">
                  <Skeleton className="h-4 w-4/5" />
                  <div className="flex items-center justify-between pt-2">
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-3 w-10" />
                  </div>
                </div>
              </div>
            ))
          ) : pagedGames.length === 0 ? (
            <div className="panel col-span-full flex flex-col items-center justify-center gap-2 py-16 text-center text-muted-foreground">
              <Gamepad2 className="h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">Nenhum jogo encontrado nesta lista.</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setTextFilter("");
                    setPlatformFilter("All");
                    setYearFilter("All");
                    setPage(1);
                  }}
                  className="mt-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
                >
                  Limpar filtros ativos
                </button>
              )}
            </div>
          ) : (
            pagedGames.map((j, idx) => {
              const capa = getPortrait(j.imagem);
              const dateToDisplay =
                activeTab === "Platinados"
                  ? formatShortDate(j.data_platinado || j.data_zerado)
                  : formatShortDate(j.data_zerado);
              const fallbackYear = getGameYearForTab(j, activeTab);
              const isBacklogTab = activeTab === "Backlog";
              const queueRank = isBacklogTab ? queueRankMap.get(j.id) ?? null : null;
              const hasTrophies =
                j.trofeus_totais !== null &&
                j.trofeus_totais !== undefined &&
                j.trofeus_totais > 0;
              const trophyPct = hasTrophies
                ? Math.min(
                    100,
                    Math.round(((j.trofeus_obtidos ?? 0) / (j.trofeus_totais as number)) * 100),
                  )
                : null;
              const stop = (e: React.SyntheticEvent) => {
                e.stopPropagation();
                e.preventDefault();
              };

              if (viewMode === "list") {
                return (
                  <EditGameModal key={`${activeTab}-${page}-${viewMode}-${j.id}`} jogo={j} capa={capa}>
                    <div
                      role="button"
                      tabIndex={0}
                      style={{ animationDelay: `${idx * 35}ms` }}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          (e.currentTarget as HTMLElement).click();
                        }
                      }}
                      className="animate-card-enter group flex items-center gap-4 rounded-xl border border-border bg-surface p-3.5 text-left transition-all hover:border-primary/50 hover:bg-surface-2/60 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-border bg-surface-2">
                        <LazyCoverImage
                          src={capa}
                          alt={j.nome}
                          fallbackText={j.nome}
                          className="transition-transform duration-300 group-hover:scale-105"
                        />
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        {/* Linha 1: Título + Pílulas de status estilo YGP */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <h3 className="truncate font-display text-sm sm:text-base font-bold text-foreground transition-colors group-hover:text-primary">
                              {j.nome}
                            </h3>

                            {j.status === "Jogando" && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                                <Gamepad2 className="h-3 w-3" />
                                Jogando
                              </span>
                            )}
                            {(j.status === "Zerado" || j.status === "Platinado") && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-primary/35 bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                                <Flag className="h-3 w-3" />
                                Finalizado
                              </span>
                            )}
                            {j.status === "Platinado" && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-platinum/40 bg-platinum/15 px-2 py-0.5 text-[10px] font-bold text-platinum">
                                <Trophy className="h-3 w-3" />
                                Platinado
                              </span>
                            )}
                            {queueRank !== null && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                                <ListOrdered className="h-3 w-3" />#{queueRank}
                              </span>
                            )}
                          </div>

                          {/* Ações rápidas em lista */}
                          {isBacklogTab && (
                            <div className="flex items-center gap-1.5">
                              {queueRank === null && (
                                <button
                                  type="button"
                                  title="Adicionar ao fim da sua fila"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    stop(e);
                                    void queueActions.add(j);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[11px] font-bold text-amber-400 hover:bg-amber-500/25 cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                  Fila
                                </button>
                              )}
                              <button
                                type="button"
                                title="Começar a jogar"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  stop(e);
                                  void queueActions.startPlaying(j, () => changeTab("Jogando"));
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-bold text-white hover:bg-primary/90 cursor-pointer"
                              >
                                <Play className="h-3 w-3 fill-white" />
                                Jogar
                              </button>
                            </div>
                          )}

                          {activeTab === "Jogando" && (
                            <button
                              type="button"
                              title="Voltar para a fila do backlog"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                stop(e);
                                void queueActions.pauseToQueue(j);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-amber-400 hover:text-amber-400 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Fila
                            </button>
                          )}
                        </div>

                        {/* Linha 2: Metadados separados por divisores verticais estilo YGP */}
                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          {j.plataforma && (
                            <PlatformLogoBadge plataforma={j.plataforma} size="sm" />
                          )}

                          {j.status === "Platinado" && (
                            <PlatformPlatinumBadge
                              plataforma={j.plataforma}
                              className="-my-1.5 scale-75"
                            />
                          )}

                          <span className="text-border">|</span>

                          {!isBacklogTab && j.nota !== null && j.nota !== undefined ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-400">
                              <Star className="h-3 w-3 fill-amber-400" />
                              {formatRating(j.nota)}
                            </span>
                          ) : (
                            <span>—</span>
                          )}

                          {hasTrophies && (
                            <>
                              <span className="text-border">|</span>
                              <span className="inline-flex items-center gap-1 font-medium text-foreground/85">
                                <Trophy className="h-3.5 w-3.5 text-primary" />
                                {j.trofeus_obtidos ?? 0}/{j.trofeus_totais}
                              </span>
                            </>
                          )}

                          <span className="text-border">|</span>

                          {isBacklogTab ? (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 opacity-70" />
                              {formatEstimate(j.tempo_zerar)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 opacity-70" />
                              {j.horas_jogadas ? `${j.horas_jogadas}h` : "—"}
                            </span>
                          )}

                          {!isBacklogTab && (dateToDisplay || fallbackYear) && (
                            <>
                              <span className="text-border">|</span>
                              <span className="inline-flex items-center gap-1">
                                <CalendarDays className="h-3.5 w-3.5 opacity-70" />
                                {dateToDisplay || fallbackYear}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Linha 3: Barra de progresso estilo YGP */}
                        {trophyPct !== null && (
                          <div className="flex items-center gap-3 pt-0.5">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-primary to-rose-400 transition-all"
                                style={{ width: `${trophyPct}%` }}
                              />
                            </div>
                            <span className="w-8 text-right text-[11px] font-semibold tabular-nums text-muted-foreground">
                              {trophyPct}%
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </EditGameModal>
                );
              }

              return (
                <EditGameModal key={`${activeTab}-${page}-${viewMode}-${j.id}`} jogo={j} capa={capa}>
                  <div
                    role="button"
                    tabIndex={0}
                    style={{ animationDelay: `${idx * 35}ms` }}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        (e.currentTarget as HTMLElement).click();
                      }
                    }}
                    className={`animate-card-enter group relative flex flex-col overflow-hidden rounded-xl border bg-surface transition-all duration-300 hover:-translate-y-1 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      j.status === "Platinado"
                        ? "border-amber-400/75 shadow-[0_0_18px_-6px_rgba(251,191,36,0.3)] hover:border-amber-300 hover:shadow-[0_10px_28px_-10px_rgba(251,191,36,0.45)]"
                        : "border-border hover:border-primary/50 hover:shadow-[0_10px_28px_-12px_rgba(244,63,94,0.35)]"
                    }`}
                  >
                    <div className="relative aspect-[264/374] w-full overflow-hidden bg-surface-2">
                      <LazyCoverImage
                        src={capa}
                        alt={j.nome}
                        fallbackText={j.nome}
                        className="transition-transform duration-300 group-hover:scale-105"
                      />

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 to-transparent" />

                      {/* Topo Esquerdo: Logo da Plataforma (PSN / Steam) igual à referência */}
                      {j.plataforma && (
                        <PlatformLogoBadge
                          plataforma={j.plataforma}
                          className="absolute left-2 top-2 z-10"
                        />
                      )}

                      {/* Topo Direito: Posição na Fila (no Backlog) ou Nota (nas outras abas quando Platinado) */}
                      {queueRank !== null && (
                        <span
                          className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-md border border-amber-400/50 bg-black/85 px-1.5 py-0.5 text-[10px] font-bold text-amber-400 backdrop-blur-sm"
                          title={`Posição ${queueRank} na sua fila`}
                        >
                          <ListOrdered className="h-3 w-3" />#{queueRank}
                        </span>
                      )}

                      {j.status === "Pausado" && (
                        <span className={`absolute left-2 ${j.plataforma ? "top-10" : "top-2"} z-10 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground backdrop-blur-sm`}>
                          Pausado
                        </span>
                      )}

                      {/* Canto Inferior Direito: Troféu de Platina (PSN) ou Medalhão 100% (Steam) igual à referência */}
                      {j.status === "Platinado" && (
                        <PlatformPlatinumBadge
                          plataforma={j.plataforma}
                          className="absolute bottom-2 right-2 z-10"
                        />
                      )}

                      {activeTab === "Jogando" && (
                        <div className="absolute inset-x-0 bottom-0 flex items-center justify-end gap-1 p-2 transition-opacity duration-200 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                          <button
                            type="button"
                            title="Voltar para a fila do backlog"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              stop(e);
                              void queueActions.pauseToQueue(j);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-black/80 px-2 py-1 text-[11px] font-medium text-white shadow-sm transition-colors hover:border-amber-400 hover:text-amber-400 cursor-pointer backdrop-blur-sm"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Fila
                          </button>
                        </div>
                      )}

                      {isBacklogTab && (
                        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 p-2 transition-opacity duration-200 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                          {queueRank === null ? (
                            <button
                              type="button"
                              title="Adicionar ao fim da sua fila"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                stop(e);
                                void queueActions.add(j);
                              }}
                              className="inline-flex items-center gap-0.5 rounded-md bg-amber-400 px-2 py-1 text-[11px] font-bold text-black shadow-sm transition-colors hover:bg-amber-300 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              Fila
                            </button>
                          ) : (
                            <span />
                          )}
                          <button
                            type="button"
                            title="Começar a jogar"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              stop(e);
                              void queueActions.startPlaying(j, () => changeTab("Jogando"));
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2 py-1 text-[11px] font-bold text-black shadow-sm transition-colors hover:bg-emerald-400 cursor-pointer"
                          >
                            <Play className="h-3 w-3 fill-black" />
                            Jogar
                          </button>
                        </div>
                      )}

                      {!isBacklogTab && j.nota !== null && j.nota !== undefined && (
                        <span
                          className={`absolute ${
                            j.status === "Platinado" ? "right-2 top-2" : "bottom-2 right-2"
                          } z-10 flex items-center gap-1 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-bold text-amber-400 backdrop-blur-sm`}
                        >
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          {formatRating(j.nota)}
                        </span>
                      )}

                      {trophyPct !== null && (
                        <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
                          <div
                            className="h-full bg-gradient-to-r from-primary to-rose-400"
                            style={{ width: `${trophyPct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                      <h3
                        className="line-clamp-2 font-display text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-primary"
                        title={j.nome}
                      >
                        {j.nome}
                      </h3>

                      {isBacklogTab ? (
                        <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                          <span
                            className="inline-flex items-center gap-1"
                            title="Tempo estimado para zerar (HowLongToBeat)"
                          >
                            <Clock className="h-3 w-3 opacity-70" />
                            <span className={j.tempo_zerar ? "font-medium text-foreground/80" : ""}>
                              {formatEstimate(j.tempo_zerar)}
                            </span>
                          </span>
                          <span
                            className="inline-flex items-center gap-1"
                            title="Tempo estimado para platinar (HowLongToBeat)"
                          >
                            <Trophy className="h-3 w-3 text-platinum/80" />
                            <span className={j.tempo_platinar ? "font-medium text-foreground/80" : ""}>
                              {formatEstimate(j.tempo_platinar)}
                            </span>
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="h-3 w-3 opacity-70" />
                            {dateToDisplay || fallbackYear || "—"}
                          </span>

                          {hasTrophies ? (
                            <span className="inline-flex items-center gap-1 font-medium text-rose-300">
                              <Trophy className="h-3 w-3 text-primary" />
                              {j.trofeus_obtidos ?? 0}/{j.trofeus_totais}
                            </span>
                          ) : j.horas_jogadas ? (
                            <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
                              <Clock className="h-3 w-3 opacity-70" />
                              {j.horas_jogadas}h
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </div>
                </EditGameModal>
              );
            })
          )}
        </div>

        {/* Paginação */}
        {totalPages > 1 && (
          <div className="mt-8 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="flex h-9 items-center justify-center rounded-md border border-border bg-surface px-4 text-xs font-semibold shadow-sm transition-colors hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
            >
              Anterior
            </button>
            <span className="text-xs font-medium text-muted-foreground">
              Página <strong className="text-foreground">{page}</strong> de{" "}
              <strong className="text-foreground">{totalPages}</strong>
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="flex h-9 items-center justify-center rounded-md border border-border bg-surface px-4 text-xs font-semibold shadow-sm transition-colors hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
            >
              Próxima
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
