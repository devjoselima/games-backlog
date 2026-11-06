import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronUp,
  ChevronsUp,
  Clock,
  GripVertical,
  ListOrdered,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trophy,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatEstimate, isBacklogStatus, updateQueuePositions, type Game } from "@/lib/games";
import { EditGameModal } from "@/components/EditGameModal";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/** Ações da fila de prioridade ("Minha fila"), com atualização otimista do cache. */
export function useBacklogQueueActions(queue: Game[], playingCount = 0) {
  const queryClient = useQueryClient();

  const applyLocal = (patch: Map<string, Partial<Game>>) => {
    queryClient.setQueryData<Game[]>(["games"], (old) =>
      old ? old.map((g) => (patch.has(g.id) ? { ...g, ...patch.get(g.id) } : g)) : old,
    );
  };

  const persist = async (updates: Array<{ id: string; fila_posicao: number | null }>) => {
    try {
      await updateQueuePositions(updates);
    } catch (err: any) {
      toast.error("Erro ao salvar a fila: " + (err?.message ?? ""));
      queryClient.invalidateQueries({ queryKey: ["games"] });
    }
  };

  /** Reescreve as posições 1..N da fila na ordem dada, salvando só o que mudou. */
  const commitOrder = async (
    ordered: Game[],
    extra: Array<{ id: string; fila_posicao: number | null }> = [],
  ) => {
    const updates = [
      ...ordered
        .map((g, idx) => ({ id: g.id, fila_posicao: idx + 1, prev: g.fila_posicao }))
        .filter((u) => u.prev !== u.fila_posicao)
        .map(({ id, fila_posicao }) => ({ id, fila_posicao })),
      ...extra,
    ];
    if (updates.length === 0) return;
    applyLocal(new Map(updates.map((u) => [u.id, { fila_posicao: u.fila_posicao }])));
    await persist(updates);
  };

  const move = async (gameId: string, targetIndex: number) => {
    const from = queue.findIndex((g) => g.id === gameId);
    if (from === -1) return;
    const to = Math.max(0, Math.min(queue.length - 1, targetIndex));
    if (to === from) return;
    const reordered = [...queue];
    const [moved] = reordered.splice(from, 1);
    reordered.splice(to, 0, moved);
    await commitOrder(reordered);
  };

  const add = async (game: Game, position: "end" | "top" = "end") => {
    if (queue.some((g) => g.id === game.id)) return;
    const ordered = position === "top" ? [game, ...queue] : [...queue, game];
    await commitOrder(ordered);
    const displayRank =
      position === "top" ? playingCount + 1 : playingCount + ordered.length;
    toast.success(`${game.nome} adicionado à fila (#${displayRank})`);
  };

  const remove = async (game: Game) => {
    const rest = queue.filter((g) => g.id !== game.id);
    await commitOrder(rest, [{ id: game.id, fila_posicao: null }]);
  };

  const startPlaying = async (game: Game, onSeePlaying?: () => void) => {
    const rest = queue.filter((g) => g.id !== game.id);
    applyLocal(new Map([[game.id, { status: "Jogando", fila_posicao: null }]]));
    const { error } = await supabase
      .from("jogos")
      .update({ status: "Jogando", fila_posicao: null } as any)
      .eq("id", game.id);
    if (error) {
      toast.error("Erro ao mover jogo: " + error.message);
      queryClient.invalidateQueries({ queryKey: ["games"] });
      return;
    }
    if (rest.length !== queue.length) await commitOrder(rest);
    toast.success(`${game.nome} movido para Jogando!`, {
      action: onSeePlaying ? { label: "Ver", onClick: onSeePlaying } : undefined,
    });
  };

  const pauseToQueue = async (game: Game) => {
    // Retorna o jogo de "Jogando" para "Quero jogar" e coloca na 1ª posição da fila do backlog
    applyLocal(
      new Map<string, Partial<Game>>([
        [game.id, { status: "Quero jogar", fila_posicao: 1 }],
        ...queue.map((g, idx): [string, Partial<Game>] => [
          g.id,
          { fila_posicao: idx + 2 },
        ]),
      ]),
    );
    const { error } = await supabase
      .from("jogos")
      .update({ status: "Quero jogar", fila_posicao: 1 } as any)
      .eq("id", game.id);
    if (error) {
      toast.error("Erro ao retornar jogo para a fila: " + error.message);
      queryClient.invalidateQueries({ queryKey: ["games"] });
      return;
    }
    const shifts = queue
      .map((g, idx) => ({ id: g.id, fila_posicao: idx + 2, prev: g.fila_posicao }))
      .filter((u) => u.prev !== u.fila_posicao)
      .map(({ id, fila_posicao }) => ({ id, fila_posicao }));
    if (shifts.length > 0) {
      await persist(shifts);
    }
    toast.success(`${game.nome} voltou para a fila do backlog!`);
  };

  return { move, add, remove, startPlaying, pauseToQueue };
}

/** Menu lateral "Minha fila": jogos em andamento no topo + fila do backlog ordenada. */
export function BacklogQueueDrawer({
  queue,
  playing,
  allGames = [],
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onSeePlaying,
  showFloatingButton = true,
}: {
  queue: Game[];
  /** Jogos em "Jogando" (já ordenados), fixos no topo da fila. */
  playing: Game[];
  /** Lista completa de jogos para adicionar à fila. */
  allGames?: Game[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSeePlaying?: () => void;
  showFloatingButton?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const onOpenChange = controlledOnOpenChange ?? setInternalOpen;

  const offset = playing.length;
  const totalCount = offset + queue.length;
  const { move, add, remove, startPlaying, pauseToQueue } = useBacklogQueueActions(
    queue,
    offset,
  );
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [searchGameTerm, setSearchGameTerm] = useState("");

  const resetDrag = () => {
    setDraggedId(null);
    setDragOverId(null);
  };

  const eligibleToAdd = allGames
    .filter(
      (g) =>
        isBacklogStatus(g.status) &&
        !queue.some((q) => q.id === g.id) &&
        !playing.some((p) => p.id === g.id) &&
        (searchGameTerm.trim() === "" ||
          g.nome.toLowerCase().includes(searchGameTerm.toLowerCase().trim())),
    )
    .slice(0, 15);

  const totalZerar =
    playing.reduce(
      (acc, g) => acc + Math.max((g.tempo_zerar ?? 0) - Number(g.horas_jogadas ?? 0), 0),
      0,
    ) + queue.reduce((acc, g) => acc + (g.tempo_zerar ?? 0), 0);

  return (
    <>
      {showFloatingButton && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          title="Abrir minha fila"
          className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 rounded-full bg-amber-400 px-4 py-3 text-sm font-bold text-black shadow-lg shadow-amber-500/20 transition-transform hover:scale-105 hover:bg-amber-300 active:scale-95 cursor-pointer"
        >
          <ListOrdered className="h-4 w-4" />
          <span className="hidden sm:inline">Minha fila</span>
          <span className="rounded-full bg-black/80 px-1.5 text-[11px] tabular-nums text-amber-400">
            {totalCount}
          </span>
        </button>
      )}

      <Sheet
        open={open}
        onOpenChange={(v) => {
          if (!v) {
            resetDrag();
            setIsAdding(false);
            setSearchGameTerm("");
          }
          onOpenChange(v);
        }}
      >
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border px-5 py-4 text-left">
            <SheetTitle className="flex items-center gap-2 font-display">
              <ListOrdered className="h-5 w-5 text-amber-400" />
              Minha fila
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-400">
                {totalCount}
              </span>
            </SheetTitle>
            <SheetDescription className="text-xs">
              Jogos em andamento ficam sempre no topo. Arraste ou use as setas para definir o
              que jogar a seguir.
              {totalZerar > 0 && (
                <span className="mt-1 flex items-center gap-1">
                  <Clock className="h-3 w-3 opacity-70" />
                  {formatEstimate(totalZerar)} para zerar a fila toda
                </span>
              )}
            </SheetDescription>
          </SheetHeader>

          {isAdding && (
            <div className="border-b border-border bg-surface-2/70 p-3 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  autoFocus
                  placeholder="Buscar jogo do backlog para adicionar..."
                  value={searchGameTerm}
                  onChange={(e) => setSearchGameTerm(e.target.value)}
                  className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-amber-400"
                />
                {searchGameTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchGameTerm("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="max-h-48 overflow-y-auto space-y-1">
                {eligibleToAdd.length === 0 ? (
                  <p className="py-3 text-center text-xs text-muted-foreground">
                    {searchGameTerm
                      ? "Nenhum jogo encontrado no backlog."
                      : "Todos os jogos do backlog já estão na fila!"}
                  </p>
                ) : (
                  eligibleToAdd.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between gap-2 rounded-md bg-background/80 px-2 py-1.5 text-xs hover:bg-background"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {g.imagem ? (
                          <img
                            src={g.imagem}
                            alt=""
                            className="h-7 w-5 rounded object-cover shrink-0"
                          />
                        ) : (
                          <div className="h-7 w-5 rounded bg-surface-2 shrink-0" />
                        )}
                        <span className="truncate font-medium text-foreground">{g.nome}</span>
                        {g.plataforma && (
                          <span className="rounded bg-surface-2 px-1 text-[9px] font-bold uppercase text-muted-foreground shrink-0">
                            {g.plataforma}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void add(g, "top")}
                          className="rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-400 hover:bg-amber-400 hover:text-black transition-colors cursor-pointer"
                          title="Adicionar no início da fila do backlog"
                        >
                          Topo
                        </button>
                        <button
                          type="button"
                          onClick={() => void add(g, "end")}
                          className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-black hover:bg-amber-300 transition-colors cursor-pointer"
                          title="Adicionar no fim da fila"
                        >
                          + Fim
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {totalCount === 0 ? (
            <div className="m-5 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-amber-400/30 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">Sua fila está vazia</p>
              <p className="text-xs text-muted-foreground">
                Adicione jogos pelo botão{" "}
                <button
                  type="button"
                  onClick={() => setIsAdding(true)}
                  className="inline-flex items-center gap-0.5 rounded bg-amber-400 px-1.5 py-0.5 font-bold text-black hover:bg-amber-300 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  Adicionar
                </button>{" "}
                ou passando o mouse nos cards do backlog.
              </p>
            </div>
          ) : (
            <ol className="flex-1 space-y-1 overflow-y-auto p-2 pb-20">
              {playing.map((j, idx) => {
                const rank = idx + 1;
                const isTop = rank === 1;
                return (
                  <li
                    key={j.id}
                    className={`group flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
                      isTop
                        ? "border-amber-400/40 bg-amber-500/5"
                        : "border-emerald-500/20 bg-emerald-500/[0.04]"
                    }`}
                  >
                    <Play className="h-4 w-4 shrink-0 fill-emerald-400 text-emerald-400" />
                    <span
                      className={`w-8 shrink-0 rounded-md py-0.5 text-center text-xs font-bold tabular-nums ${
                        isTop ? "bg-amber-400 text-black" : "bg-surface-2 text-muted-foreground"
                      }`}
                    >
                      #{rank}
                    </span>
                    <EditGameModal jogo={j} capa={j.imagem}>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2.5 rounded text-left cursor-pointer"
                        title="Ver detalhes"
                      >
                        {j.imagem ? (
                          <img
                            src={j.imagem}
                            alt=""
                            loading="lazy"
                            draggable={false}
                            className="h-12 w-9 shrink-0 rounded object-cover"
                          />
                        ) : (
                          <span className="h-12 w-9 shrink-0 rounded bg-surface-2" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground group-hover:text-emerald-400">
                            {j.nome}
                          </span>
                          <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            {j.plataforma && (
                              <span className="font-semibold uppercase">{j.plataforma}</span>
                            )}
                            <span
                              className="inline-flex items-center gap-0.5"
                              title="Horas jogadas / tempo p/ zerar"
                            >
                              <Clock className="h-3 w-3 opacity-70" />
                              {j.horas_jogadas ? `${j.horas_jogadas}h` : "0h"}
                              {j.tempo_zerar ? ` / ${formatEstimate(j.tempo_zerar)}` : ""}
                            </span>
                          </span>
                        </span>
                      </button>
                    </EditGameModal>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-400">
                        Jogando
                      </span>
                      <button
                        type="button"
                        onClick={() => void pauseToQueue(j)}
                        title="Voltar para a fila do backlog"
                        className="flex items-center gap-1 rounded-md border border-border bg-surface-2 px-2 py-1 text-[11px] font-medium text-muted-foreground hover:border-amber-400/40 hover:text-amber-400 transition-colors cursor-pointer shadow-sm"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span className="hidden sm:inline">Voltar p/ fila</span>
                      </button>
                    </div>
                  </li>
                );
              })}

              {playing.length > 0 && queue.length > 0 && (
                <li className="flex items-center gap-2 px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  A seguir
                  <span className="h-px flex-1 bg-border" />
                </li>
              )}

              {queue.length === 0 && (
                <li className="mx-2 mt-2 rounded-lg border border-dashed border-amber-400/30 px-3 py-4 text-center text-xs text-muted-foreground">
                  Adicione próximos jogos da fila pelo botão{" "}
                  <button
                    type="button"
                    onClick={() => setIsAdding(true)}
                    className="inline-flex items-center gap-0.5 rounded bg-amber-400 px-1.5 py-0.5 font-bold text-black hover:bg-amber-300 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </li>
              )}

              {queue.map((j, idx) => {
                const rank = offset + idx + 1;
                const isTop = rank === 1;
                const isFirstInQueue = idx === 0;
                const isLast = idx === queue.length - 1;
                const isDragging = draggedId === j.id;
                const isDragOver = dragOverId === j.id && draggedId !== j.id;

                return (
                  <li
                    key={j.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedId(j.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", j.id);
                    }}
                    onDragOver={(e) => {
                      if (!draggedId) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dragOverId !== j.id) setDragOverId(j.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === j.id) setDragOverId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const sourceId = draggedId ?? e.dataTransfer.getData("text/plain");
                      resetDrag();
                      if (sourceId && sourceId !== j.id) void move(sourceId, idx);
                    }}
                    onDragEnd={resetDrag}
                    className={`group flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors ${
                      isTop
                        ? "border-amber-400/40 bg-amber-500/5"
                        : "border-transparent hover:bg-surface-2"
                    } ${isDragging ? "opacity-40" : ""} ${
                      isDragOver ? "border-amber-400 bg-amber-500/10" : ""
                    }`}
                  >
                    <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground/50 active:cursor-grabbing" />

                    <span
                      className={`w-8 shrink-0 rounded-md py-0.5 text-center text-xs font-bold tabular-nums ${
                        isTop ? "bg-amber-400 text-black" : "bg-surface-2 text-muted-foreground"
                      }`}
                    >
                      #{rank}
                    </span>

                    <EditGameModal jogo={j} capa={j.imagem}>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2.5 rounded text-left cursor-pointer"
                        title="Ver detalhes"
                      >
                        {j.imagem ? (
                          <img
                            src={j.imagem}
                            alt=""
                            loading="lazy"
                            draggable={false}
                            className="h-12 w-9 shrink-0 rounded object-cover"
                          />
                        ) : (
                          <span className="h-12 w-9 shrink-0 rounded bg-surface-2" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground group-hover:text-amber-400">
                            {j.nome}
                          </span>
                          <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            {j.plataforma && (
                              <span className="font-semibold uppercase">{j.plataforma}</span>
                            )}
                            <span className="inline-flex items-center gap-0.5" title="Tempo p/ zerar">
                              <Clock className="h-3 w-3 opacity-70" />
                              {formatEstimate(j.tempo_zerar)}
                            </span>
                            <span
                              className="inline-flex items-center gap-0.5"
                              title="Tempo p/ platinar"
                            >
                              <Trophy className="h-3 w-3 opacity-70" />
                              {formatEstimate(j.tempo_platinar)}
                            </span>
                          </span>
                        </span>
                      </button>
                    </EditGameModal>

                    <div className="flex shrink-0 items-center">
                      <div className="flex items-center opacity-100 sm:opacity-40 sm:group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          title="Mover para o início da fila"
                          disabled={isFirstInQueue}
                          onClick={() => void move(j.id, 0)}
                          className="rounded p-1 text-amber-400 transition-colors hover:bg-amber-500/15 disabled:pointer-events-none disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronsUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="Subir uma posição"
                          disabled={isFirstInQueue}
                          onClick={() => void move(j.id, idx - 1)}
                          className="rounded p-1 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground disabled:pointer-events-none disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="Descer uma posição"
                          disabled={isLast}
                          onClick={() => void move(j.id, idx + 1)}
                          className="rounded p-1 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground disabled:pointer-events-none disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="Remover da fila"
                          onClick={() => void remove(j)}
                          className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <button
                        type="button"
                        title="Começar a jogar"
                        onClick={() => void startPlaying(j, onSeePlaying)}
                        className="ml-1 rounded-md bg-emerald-500 p-1.5 text-black transition-colors hover:bg-emerald-400 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-black" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {/* Botão flutuante arredondado (+) no canto inferior direito do menu lateral */}
          <div className="absolute bottom-5 right-5 z-20">
            <button
              type="button"
              onClick={() => setIsAdding((prev) => !prev)}
              className={`flex h-11 w-11 items-center justify-center rounded-full shadow-lg transition-all duration-200 hover:scale-110 active:scale-95 cursor-pointer ${
                isAdding
                  ? "bg-surface-2 text-foreground border border-border hover:bg-muted"
                  : "bg-amber-400 text-black shadow-amber-500/25 hover:bg-amber-300"
              }`}
              title={isAdding ? "Fechar busca" : "Adicionar jogos à fila"}
            >
              {isAdding ? (
                <X className="h-5 w-5" />
              ) : (
                <Plus className="h-5 w-5 stroke-[2.5]" />
              )}
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
