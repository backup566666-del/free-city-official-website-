import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { signOut, type User } from "firebase/auth";
import {
  Bell,
  ChevronDown,
  ExternalLink,
  LogOut,
  Menu,
  Search,
  Settings,
  UserRound,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DASHBOARD_NAV_ITEMS, type DashboardNavItem } from "./nav-items";
import freeCityEmblem from "@/assets/images/freecity_logo_emblem_1795942597308.jpg";
import { DiscordButton } from "@/components/site/DiscordButton";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  auth,
  fetchDiscordConnection,
  fetchMemberApplications,
  fetchPublishedEvents,
  formatFirestoreDate,
} from "@/lib/firebase";
import { DISCORD_INVITE_URL } from "@/lib/site-links";
import { cn } from "@/lib/utils";

function userInitials(user: User): string {
  const source = user.displayName || user.email || "FC";
  return source
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function isNavItemActive(pathname: string, to: DashboardNavItem["to"]): boolean {
  if (to === "/dashboard") {
    return pathname === "/dashboard" || pathname === "/dashboard/";
  }
  return pathname === to || pathname.startsWith(`${to}/`);
}

function SidebarBrandLogo() {
  const [logoFailed, setLogoFailed] = useState(false);

  return (
    <Link
      to="/"
      className="group flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {!logoFailed && (
        <img
          src={freeCityEmblem}
          alt="Free City Organization crest"
          width={38}
          height={38}
          onError={() => setLogoFailed(true)}
          className="h-9 w-9 shrink-0 rounded-xl border border-gold/50 object-cover shadow-gold transition-transform duration-300 group-hover:scale-105"
        />
      )}
      <div className="min-w-0">
        <span className="block truncate font-display text-2xl font-black uppercase tracking-[0.24em] text-foreground transition-colors group-hover:text-electric">
          Free City
        </span>
        <span className="block text-[10px] font-bold uppercase tracking-[0.28em] text-gold">
          Member Portal
        </span>
      </div>
    </Link>
  );
}

function PortalSearchPopover() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DASHBOARD_NAV_ITEMS;
    return DASHBOARD_NAV_ITEMS.filter(
      (item) => item.label.toLowerCase().includes(q) || item.to.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Search portal"
          title="Search Free City portal"
          className="flex min-h-[42px] min-w-[42px] cursor-pointer items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-foreground transition-colors hover:border-electric/60 hover:text-electric focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="glass-strong w-72 rounded-2xl border border-white/15 p-3 text-foreground sm:w-80"
      >
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page or tool…"
            aria-label="Filter dashboard sections"
            className="h-9 pl-8 text-xs"
          />
        </div>
        <ul className="mt-2.5 max-h-60 space-y-1 overflow-y-auto">
          {matches.length === 0 ? (
            <li className="px-2 py-3 text-xs text-muted-foreground">No matching pages found.</li>
          ) : (
            matches.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setQuery("");
                      navigate({ to: item.to });
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-foreground transition-colors hover:bg-white/10"
                  >
                    <Icon className="h-3.5 w-3.5 text-electric" />
                    <span className="truncate">{item.label}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function NotificationsPopover({
  userId,
  emailVerified,
  disabled = false,
}: {
  userId: string;
  emailVerified: boolean;
  disabled?: boolean;
}) {
  const applicationsQuery = useQuery({
    queryKey: ["applications", userId],
    enabled: !disabled && emailVerified,
    queryFn: () => fetchMemberApplications(userId),
  });
  const eventsQuery = useQuery({
    queryKey: ["published-events"],
    queryFn: fetchPublishedEvents,
  });

  const applications = applicationsQuery.data ?? [];
  const events = eventsQuery.data ?? [];
  const itemCount = applications.length + events.length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Notifications"
          className="relative flex min-h-[42px] min-w-[42px] cursor-pointer items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-foreground transition-colors hover:border-neon-pink/70 hover:text-electric focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Bell className="h-4 w-4" />
          {itemCount > 0 && <span className="sr-only">{itemCount} updates</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="glass-strong w-80 rounded-2xl border border-glass-border p-4 text-foreground"
      >
        <div className="flex items-center justify-between border-b border-glass-border pb-3">
          <p className="font-display text-lg font-extrabold uppercase tracking-wide">
            Notifications
          </p>
          <span className="text-xs text-muted-foreground tabular-nums">{itemCount} updates</span>
        </div>

        <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
          {(emailVerified && applicationsQuery.isPending) || eventsQuery.isPending ? (
            <p className="py-3 text-sm text-muted-foreground">Checking updates…</p>
          ) : itemCount === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">
              You have no notifications yet. Application status updates and published events will
              appear here.
            </p>
          ) : (
            <>
              {applications.slice(0, 3).map((app) => (
                <Link
                  key={app.id}
                  to="/dashboard/applications"
                  className="block rounded-xl border border-glass-border px-3 py-2.5 text-sm transition-colors hover:border-neon-pink/60"
                >
                  <p className="font-semibold text-foreground">{app.characterName}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Application status:{" "}
                    <span className="uppercase text-electric">{app.status}</span> ·{" "}
                    {formatFirestoreDate(app.createdAt)}
                  </p>
                </Link>
              ))}
              {events.slice(0, 3).map((ev) => (
                <Link
                  key={ev.id}
                  to="/dashboard/events"
                  className="block rounded-xl border border-glass-border px-3 py-2.5 text-sm transition-colors hover:border-neon-pink/60"
                >
                  <p className="font-semibold text-foreground">{ev.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Event · {ev.startsAt}</p>
                </Link>
              ))}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function DashboardShell({ user, children }: { user: User; children: ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const connectionQuery = useQuery({
    queryKey: ["discord-connection", user.uid],
    enabled: !signingOut && user.emailVerified === true,
    queryFn: () => fetchDiscordConnection(user.uid),
  });

  // Always close mobile navigation drawer whenever the route changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  const currentNav =
    DASHBOARD_NAV_ITEMS.find((item) => isNavItemActive(pathname, item.to)) ??
    DASHBOARD_NAV_ITEMS[0]!;

  const displayName = user.displayName || user.email || "Member";
  const shortName = user.displayName?.trim().split(/\s+/)[0] || displayName;
  const connection = connectionQuery.data ?? null;
  const headerAvatarUrl = connection?.avatarUrl || user.photoURL || null;

  const accountStatusText =
    user.emailVerified !== true
      ? "Google Signed In · Verify email to unlock Discord & VIP sync"
      : connectionQuery.isPending
        ? "Checking account status…"
        : connection
          ? `Google Signed In · Discord Linked (@${connection.username})`
          : "Google Signed In · Discord Not Connected";

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    setDrawerOpen(false);
    await queryClient.cancelQueries();
    await signOut(auth);
    queryClient.removeQueries();
    navigate({ to: "/login", replace: true });
  }

  return (
    <div className="min-h-[100svh] lg:flex">
      {/* Mobile Slide-Out Navigation Drawer (Preserves Normal Browser Website Experience — No Bottom Nav) */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent
          side="left"
          className="glass-strong flex h-full w-[85vw] max-w-xs flex-col overflow-hidden border-r border-neon/35 p-0 text-foreground"
        >
          <div className="shrink-0 border-b border-glass-border px-5 py-4 pr-12">
            <SheetTitle asChild>
              <div>
                <SidebarBrandLogo />
              </div>
            </SheetTitle>
            <SheetDescription className="sr-only">
              Free City Member Dashboard Navigation
            </SheetDescription>
          </div>

          <nav
            aria-label="Mobile dashboard navigation"
            className="min-h-0 flex-1 overflow-y-auto px-3 py-4"
          >
            <ul className="space-y-1.5">
              {DASHBOARD_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavItemActive(pathname, item.to);
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      onClick={() => setDrawerOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-[46px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition-all",
                        active
                          ? "border-gold/55 bg-gradient-to-r from-neon/25 to-gold/10 text-foreground shadow-neon"
                          : "border-transparent text-muted-foreground hover:border-neon/40 hover:bg-white/5 hover:text-foreground",
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          active ? "text-gold" : "text-muted-foreground",
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="shrink-0 space-y-2 border-t border-glass-border p-3">
            <DiscordButton size="lg" className="w-full rounded-xl text-xs">
              Join Free City Discord
            </DiscordButton>
            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              className="flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-xl border border-glass-border bg-white/5 px-3.5 py-2 text-left text-sm font-semibold text-foreground transition-colors hover:border-destructive/60 hover:bg-destructive/15 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4 shrink-0 text-electric" />
              <span>{signingOut ? "Logging out…" : "Log Out"}</span>
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Desktop Left-Hand Navigation Sidebar */}
      <aside className="glass-strong hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-white/10">
        <div className="border-b border-glass-border px-6 py-5">
          <SidebarBrandLogo />
        </div>

        <nav aria-label="Dashboard navigation" className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <ul className="space-y-1">
            {DASHBOARD_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(pathname, item.to);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-[42px] items-center gap-3 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-all",
                      active
                        ? "border-gold/55 bg-gradient-to-r from-neon/25 to-gold/10 text-foreground shadow-neon"
                        : "border-transparent text-muted-foreground hover:border-neon/40 hover:bg-white/5 hover:text-foreground",
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        active ? "text-gold" : "text-muted-foreground",
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="space-y-2.5 border-t border-glass-border p-4">
          <DiscordButton size="lg" className="w-full rounded-xl text-xs">
            Join Free City Discord
          </DiscordButton>
          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            className="flex min-h-[42px] w-full cursor-pointer items-center gap-3 rounded-xl border border-glass-border bg-white/5 px-3.5 py-2 text-left text-sm font-semibold text-foreground transition-colors hover:border-destructive/60 hover:bg-destructive/15 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4 shrink-0 text-electric" />
            <span>{signingOut ? "Logging out…" : "Log Out"}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar (Top-Left 3-Line Hamburger + Free City Branding + Quick Actions) */}
        <header className="glass-strong sticky top-0 z-40 flex h-14 items-center justify-between gap-2 border-b border-white/10 px-3 lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
              className="flex min-h-[42px] min-w-[42px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-foreground transition-colors hover:border-neon/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-foreground">Welcome, {shortName}</p>
              <p className="truncate text-[11px] text-muted-foreground">
                {currentNav.label} · {connection ? "Discord Linked" : "Google Signed In"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <PortalSearchPopover />
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Official Discord"
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-electric"
            >
              <DiscordIcon className="h-4 w-4" />
            </a>
            <NotificationsPopover userId={user.uid} emailVerified={user.emailVerified === true} />
            <Link
              to="/dashboard/profile"
              aria-label="My Profile"
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full"
            >
              {headerAvatarUrl ? (
                <img
                  src={headerAvatarUrl}
                  alt={`${displayName} avatar`}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-full border border-gold/55 object-cover"
                />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-neon font-display text-sm font-black text-primary-foreground">
                  {userInitials(user)}
                </span>
              )}
            </Link>
          </div>
        </header>

        {/* Desktop Top Bar */}
        <header className="glass-strong sticky top-0 z-30 hidden h-16 items-center justify-between gap-6 border-b border-white/10 px-8 lg:flex">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">
              Welcome back, <span className="text-gradient-neon">{displayName}</span>
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {currentNav.label} · {accountStatusText}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <PortalSearchPopover />
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Official Discord"
              title="Open Free City Discord"
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-electric transition-colors hover:border-electric/60"
            >
              <DiscordIcon className="h-4 w-4" />
            </a>
            <NotificationsPopover
              userId={user.uid}
              emailVerified={user.emailVerified === true}
              disabled={signingOut}
            />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-full border border-white/15 bg-white/[0.04] py-1 pl-1.5 pr-3 text-left transition-colors hover:border-gold/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {headerAvatarUrl ? (
                    <img
                      src={headerAvatarUrl}
                      alt={`${displayName} avatar`}
                      referrerPolicy="no-referrer"
                      className="h-8 w-8 rounded-full border border-gold/50 object-cover"
                    />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-neon font-display text-xs font-black text-primary-foreground">
                      {userInitials(user)}
                    </span>
                  )}
                  <span className="max-w-[160px] truncate text-sm font-semibold text-foreground">
                    {displayName}
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="glass-strong w-64 rounded-2xl border border-glass-border p-1.5 text-foreground"
              >
                <DropdownMenuLabel className="px-2.5 py-2">
                  <p className="truncate text-sm font-semibold text-foreground">{displayName}</p>
                  {user.email && (
                    <p className="truncate text-xs font-normal text-muted-foreground">
                      {user.email}
                    </p>
                  )}
                  <p className="mt-1 truncate text-[11px] font-medium text-electric">
                    {connection ? `Discord: @${connection.username}` : "Discord: Not connected"}
                  </p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-glass-border" />
                <DropdownMenuItem asChild className="cursor-pointer rounded-xl px-2.5 py-2">
                  <Link to="/dashboard/profile">
                    <UserRound className="h-4 w-4 text-electric" /> My Profile
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="cursor-pointer rounded-xl px-2.5 py-2">
                  <Link to="/dashboard/settings">
                    <Settings className="h-4 w-4 text-electric" /> Settings
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="cursor-pointer rounded-xl px-2.5 py-2">
                  <Link to="/">
                    <ExternalLink className="h-4 w-4 text-electric" /> Public Website
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-glass-border" />
                <DropdownMenuItem
                  onClick={handleLogout}
                  disabled={signingOut}
                  className="cursor-pointer rounded-xl px-2.5 py-2 text-destructive focus:text-destructive"
                >
                  <LogOut className="h-4 w-4" /> {signingOut ? "Logging out…" : "Log Out"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Main Viewport */}
        <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 md:px-8 md:py-8">
          {signingOut ? (
            <div className="glass-obsidian rounded-3xl border border-white/12 p-8 text-center text-sm text-muted-foreground">
              Signing out of Free City…
            </div>
          ) : (
            children
          )}
        </div>
      </div>
    </div>
  );
}
