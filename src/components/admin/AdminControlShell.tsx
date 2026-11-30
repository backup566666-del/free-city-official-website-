import { Link } from "@tanstack/react-router";
import {
  Activity,
  Award,
  Bell,
  ChevronRight,
  Coins,
  CreditCard,
  FileBarChart2,
  Gavel,
  LayoutDashboard,
  Mail,
  Menu,
  MessageSquareWarning,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import logoEmblem from "@/assets/images/freecity_logo_emblem_1795942597308.jpg";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ADMIN_SIDEBAR_SECTIONS,
  getVisibleAdminSections,
  type AdminCallerContext,
  type AdminPresenceStatus,
  type AdminSectionId,
  type MemberNotification,
} from "@/lib/admin";
import { formatFirestoreDate } from "@/lib/firebase";
import { cn } from "@/lib/utils";

const SECTION_ICONS: Record<AdminSectionId, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  members: Users,
  citizens: Award,
  admins: UserCog,
  moderation: MessageSquareWarning,
  discipline: Gavel,
  payments: CreditCard,
  topups: Coins,
  requests: ShieldAlert,
  communications: Mail,
  reports: FileBarChart2,
  audit_logs: Activity,
  settings: Settings,
};

const PRESENCE_META: Record<
  AdminPresenceStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  online: { label: "Online", dotClass: "bg-emerald-400", textClass: "text-emerald-300" },
  busy: { label: "Busy", dotClass: "bg-amber-400", textClass: "text-amber-300" },
  offline: { label: "Offline", dotClass: "bg-zinc-500", textClass: "text-zinc-400" },
};

function initialsFromCaller(caller: AdminCallerContext): string {
  const source = caller.username || caller.displayName || caller.email || "FC";
  const parts = source
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

type AdminControlShellProps = {
  caller: AdminCallerContext;
  activeSection: AdminSectionId;
  onSelectSection: (section: AdminSectionId) => void;
  onChangePresence: (next: AdminPresenceStatus) => void;
  updatingPresence?: boolean;
  unreadNotificationsCount?: number;
  notifications?: MemberNotification[];
  children: ReactNode;
};

export function AdminControlShell({
  caller,
  activeSection,
  onSelectSection,
  onChangePresence,
  updatingPresence = false,
  unreadNotificationsCount = 0,
  notifications = [],
  children,
}: AdminControlShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [clockLabel, setClockLabel] = useState<string>(() =>
    new Date().toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  );

  useEffect(() => {
    const id = setInterval(() => {
      setClockLabel(
        new Date().toLocaleString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const visibleSections = getVisibleAdminSections(caller.permissions);
  const presenceMeta = PRESENCE_META[caller.presenceStatus] ?? PRESENCE_META.online;
  const activeMeta = ADMIN_SIDEBAR_SECTIONS.find((s) => s.id === activeSection);

  const navList = (
    <nav aria-label="Administration Control Center sections" className="space-y-1">
      {visibleSections.map((sec) => {
        const Icon = SECTION_ICONS[sec.id];
        const isActive = activeSection === sec.id;
        return (
          <button
            key={sec.id}
            type="button"
            onClick={() => {
              onSelectSection(sec.id);
              setMobileNavOpen(false);
            }}
            className={cn(
              "flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors",
              isActive
                ? "border border-electric/50 bg-electric/15 text-foreground"
                : "border border-transparent text-zinc-300 hover:border-white/10 hover:bg-white/[0.04] hover:text-foreground",
            )}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Icon
                className={cn("h-4 w-4 shrink-0", isActive ? "text-electric" : "text-zinc-400")}
                aria-hidden="true"
              />
              <span className="truncate">{sec.label}</span>
            </span>
            {isActive && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-electric" />}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#06040b] text-foreground">
      {/* Top Administration Control Bar */}
      <header className="sticky top-0 z-40 border-b border-white/12 bg-[#080511]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] text-foreground lg:hidden"
              aria-label="Toggle administration navigation"
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <img
              src={logoEmblem}
              alt="Free City Organization"
              className="h-10 w-10 shrink-0 rounded-xl border border-gold/40 object-cover"
            />

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.26em] text-gold">
                  Free City
                </span>
                <span className="hidden text-xs text-white/30 sm:inline">/</span>
                <span className="hidden truncate text-xs font-semibold text-electric sm:inline">
                  {activeMeta?.label ?? "Overview"}
                </span>
              </div>
              <h1 className="truncate font-display text-xl font-black uppercase tracking-wide text-foreground sm:text-2xl">
                Administration Control Center
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            {/* Live Date & Time */}
            <div
              className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-xs text-zinc-300 tabular-nums xl:flex"
              aria-label="Current system date and time"
            >
              <span>{clockLabel}</span>
            </div>

            {/* Online / Busy / Offline Presence Selector */}
            <div className="hidden items-center gap-2 rounded-xl border border-white/12 bg-white/[0.03] px-2.5 py-1.5 sm:flex">
              <span
                className={cn("h-2 w-2 shrink-0 rounded-full", presenceMeta.dotClass)}
                aria-hidden="true"
              />
              <select
                aria-label="Administrator presence status"
                value={caller.presenceStatus}
                disabled={updatingPresence}
                onChange={(e) => onChangePresence(e.target.value as AdminPresenceStatus)}
                className={cn(
                  "cursor-pointer bg-transparent text-xs font-bold focus:outline-none",
                  presenceMeta.textClass,
                )}
              >
                <option value="online" className="bg-[#0e091f] text-emerald-300">
                  Online
                </option>
                <option value="busy" className="bg-[#0e091f] text-amber-300">
                  Busy
                </option>
                <option value="offline" className="bg-[#0e091f] text-zinc-400">
                  Offline
                </option>
              </select>
            </div>

            {/* Notification Center */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  className="relative h-10 shrink-0 px-3"
                  aria-label="Administration notifications"
                >
                  <Bell className="h-4 w-4 text-gold" />
                  {unreadNotificationsCount > 0 && (
                    <span className="ml-1 font-mono text-xs font-bold text-gold tabular-nums">
                      {unreadNotificationsCount}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-80 border-white/15 bg-[#0e091f] p-4 text-foreground"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-gold">
                    Notification Center
                  </p>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {notifications.length} items
                  </span>
                </div>
                {notifications.length === 0 ? (
                  <p className="py-5 text-center text-xs text-muted-foreground">
                    No direct admin notices right now.
                  </p>
                ) : (
                  <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
                    {notifications.map((n) => (
                      <li
                        key={n.notificationId}
                        className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5 text-xs"
                      >
                        <p className="font-semibold text-foreground">{n.title}</p>
                        <p className="mt-0.5 text-zinc-300">{n.message}</p>
                        <p className="mt-1 font-mono text-[10px] text-muted-foreground tabular-nums">
                          {formatFirestoreDate(n.createdAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </PopoverContent>
            </Popover>

            {/* Admin Identity Chip */}
            <div className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-white/[0.03] px-2.5 py-1.5">
              {caller.avatarUrl ? (
                <img
                  src={caller.avatarUrl}
                  alt={caller.username}
                  className="h-8 w-8 shrink-0 rounded-lg border border-gold/40 object-cover"
                />
              ) : (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gold/40 bg-gold/15 font-display text-xs font-black text-gold">
                  {initialsFromCaller(caller)}
                </div>
              )}
              <div className="hidden min-w-0 md:block">
                <p className="max-w-[140px] truncate text-xs font-bold text-foreground">
                  {caller.username}
                </p>
                <p className="max-w-[160px] truncate text-[11px] font-semibold text-gold">
                  {caller.roleLabel}
                </p>
              </div>
            </div>

            {caller.isDesignatedOwner && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-10 shrink-0 whitespace-nowrap border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
              >
                <Link to="/project-team">Project Team</Link>
              </Button>
            )}

            <Button asChild variant="glass" size="sm" className="h-10 shrink-0 whitespace-nowrap">
              <Link to="/dashboard">Member Portal</Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Main Two-Column Control Center */}
      <div className="mx-auto flex max-w-[1600px] gap-6 px-4 py-6 lg:px-6">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="sticky top-24 space-y-4 rounded-2xl border border-white/12 bg-[#0a0714]/90 p-3.5">
            <div className="border-b border-white/10 px-2 pb-3">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.22em] text-electric">
                <ShieldCheck className="h-3.5 w-3.5" /> Assigned Clearance
              </p>
              <p className="mt-1 text-xs font-bold text-foreground">{caller.roleLabel}</p>
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                {caller.permissions.length} active permissions · {visibleSections.length} sections
              </p>
            </div>
            {navList}
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm lg:hidden">
            <div className="h-full w-72 overflow-y-auto border-r border-white/15 bg-[#080511] p-4">
              <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-gold">
                    Control Navigation
                  </p>
                  <p className="text-xs font-semibold text-foreground">{caller.roleLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="cursor-pointer rounded-lg border border-white/15 p-1.5 text-zinc-300"
                  aria-label="Close navigation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {navList}
            </div>
          </div>
        )}

        {/* Section Content */}
        <main className="min-w-0 flex-1 space-y-6">{children}</main>
      </div>
    </div>
  );
}
