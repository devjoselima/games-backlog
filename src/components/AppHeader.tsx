import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  Home,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  User,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { clearGamesLocalCache } from "@/lib/games";
import { Skeleton } from "@/components/ui/skeleton";

const LogGameModal = lazy(() =>
  import("@/components/LogGameModal").then((m) => ({ default: m.LogGameModal })),
);

export function AppHeader() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [logado, setLogado] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [userName, setUserName] = useState("");
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      setLogado(!!data.session);
      setUserEmail(user?.email || "");
      setUserName(user?.user_metadata?.name || "");
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      const user = session?.user;
      setLogado(!!session);
      setUserEmail(user?.email || "");
      setUserName(user?.user_metadata?.name || "");
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.style.setProperty(
        "--sidebar-width",
        collapsed ? "4.5rem" : "15rem",
      );
    }
  }, [collapsed]);

  async function sair() {
    await queryClient.cancelQueries();
    queryClient.clear();
    clearGamesLocalCache();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const handle = userEmail ? userEmail.split("@")[0] : "gamer";
  const displayName =
    userName || (handle ? handle.charAt(0).toUpperCase() + handle.slice(1) : "Gamer");

  const navItem = (to: string, label: string, Icon: typeof Home) => {
    const active = path === to;
    return (
      <Link
        to={to}
        preload="intent"
        title={collapsed ? label : undefined}
        className={[
          "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all",
          collapsed ? "justify-center px-2" : "",
          active
            ? "bg-surface-2 text-foreground font-semibold shadow-sm"
            : "text-muted-foreground hover:bg-surface/70 hover:text-foreground",
        ].join(" ")}
      >
        {active && (
          <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary shadow-[0_0_10px_#f43f5e]" />
        )}
        <Icon
          className={`h-4 w-4 shrink-0 transition-colors ${
            active ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
          }`}
        />
        {!collapsed && <span>{label}</span>}
      </Link>
    );
  };

  return (
    <>
      {/* Sidebar Lateral Desktop (inspirada no Your Gamer Profile) */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col justify-between border-r border-border bg-[#08080C] transition-all duration-200 md:flex ${
          collapsed ? "w-[4.5rem]" : "w-60"
        }`}
      >
        {/* Topo: Logo + Menu */}
        <div className="flex flex-col gap-6 p-4">
          <Link
            to="/"
            title="Backlog de Games"
            className={`group flex items-center gap-2.5 font-display text-xs font-extrabold uppercase tracking-wider text-foreground transition-colors hover:text-primary ${
              collapsed ? "justify-center" : "px-1 pt-1"
            }`}
          >
            <span className="h-4 w-1 shrink-0 rounded-full bg-primary shadow-[0_0_10px_rgba(244,63,94,0.9)]" />
            {!collapsed && <span className="truncate">Backlog de Games</span>}
          </Link>

          <nav className="flex flex-col gap-1">
            {navItem("/", "Dashboard", Home)}
            {logado && navItem("/profile", "Perfil", User)}
            {logado && navItem("/search", "Buscar", Search)}
            {logado && navItem("/calendar", "Calendário", CalendarDays)}
          </nav>

          {logado && (
            <div className="pt-1">
              <Suspense
                fallback={
                  <Skeleton
                    className={`h-9 rounded-xl ${collapsed ? "w-10 mx-auto" : "w-full"}`}
                  />
                }
              >
                <LogGameModal>
                  <button
                    type="button"
                    title="Adicionar jogo (Log Game)"
                    className={`inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-xs font-bold text-white shadow-[0_0_18px_rgba(244,63,94,0.35)] transition-all hover:bg-primary/90 hover:shadow-[0_0_22px_rgba(244,63,94,0.5)] ${
                      collapsed ? "px-0" : "px-3.5"
                    }`}
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    {!collapsed && <span>Log Game</span>}
                  </button>
                </LogGameModal>
              </Suspense>
            </div>
          )}

          <div className="border-t border-border/60 pt-2">
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              title={collapsed ? "Expandir menu" : "Recolher menu"}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface/70 hover:text-foreground cursor-pointer ${
                collapsed ? "justify-center px-2" : ""
              }`}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4 shrink-0" />
              ) : (
                <>
                  <PanelLeftClose className="h-4 w-4 shrink-0" />
                  <span>Recolher menu</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Rodapé da Sidebar: Card do Usuário */}
        <div className="flex flex-col gap-3 p-3">
          {logado ? (
            <div
              className={`flex items-center justify-between gap-2.5 rounded-xl border border-border bg-[#0E0E15] p-2.5 ${
                collapsed ? "flex-col" : ""
              }`}
            >
              <Link
                to="/profile"
                className="flex min-w-0 items-center gap-2.5"
                title={displayName}
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/10 bg-surface-2">
                  <img
                    src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${userEmail || "gamer"}&backgroundColor=ffdfbf`}
                    alt={displayName}
                    className="h-full w-full object-cover"
                  />
                </div>
                {!collapsed && (
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-foreground">
                      {displayName}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      @{handle}
                    </p>
                  </div>
                )}
              </Link>

              <button
                type="button"
                onClick={sair}
                title="Sair da conta"
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground cursor-pointer shrink-0"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/auth"
              className="flex items-center justify-center rounded-xl bg-primary py-2.5 text-xs font-bold text-white shadow-[0_0_16px_rgba(244,63,94,0.35)] transition-opacity hover:opacity-90"
            >
              {collapsed ? "→" : "Entrar"}
            </Link>
          )}
        </div>
      </aside>

      {/* Topbar Responsiva de 2 Níveis para Mobile (< md) */}
      <header className="sticky top-0 z-30 border-b border-border bg-[#08080C]/95 backdrop-blur-md md:hidden">
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-2 font-display text-xs font-extrabold uppercase tracking-wider text-foreground"
          >
            <span className="h-3.5 w-1 shrink-0 rounded-full bg-primary shadow-[0_0_8px_rgba(244,63,94,0.9)]" />
            <span className="truncate">Backlog de Games</span>
          </Link>

          {logado ? (
            <div className="flex shrink-0 items-center gap-1.5">
              <Suspense fallback={<Skeleton className="h-7 w-16 rounded-lg" />}>
                <LogGameModal>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-bold text-white shadow-[0_0_12px_rgba(244,63,94,0.35)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Log Game
                  </button>
                </LogGameModal>
              </Suspense>
              <button
                type="button"
                onClick={sair}
                title="Sair"
                className="rounded-lg border border-border/70 bg-surface-2/60 p-1.5 text-muted-foreground hover:text-foreground"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <Link
              to="/auth"
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white"
            >
              Entrar
            </Link>
          )}
        </div>

        <nav className="grid grid-cols-4 gap-1 border-t border-border/60 px-2 py-1.5">
          <Link
            to="/"
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
              path === "/"
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Home className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Início</span>
          </Link>
          {logado && (
            <>
              <Link
                to="/profile"
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  path === "/profile"
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <User className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Perfil</span>
              </Link>
              <Link
                to="/search"
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  path === "/search"
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Buscar</span>
              </Link>
              <Link
                to="/calendar"
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  path === "/calendar"
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Agenda</span>
              </Link>
            </>
          )}
        </nav>
      </header>
    </>
  );
}
