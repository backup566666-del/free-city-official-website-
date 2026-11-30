import { Link, useNavigate } from "@tanstack/react-router";
import { signOut, type User } from "firebase/auth";
import {
  Activity,
  BarChart3,
  Building,
  Cog,
  FolderKanban,
  Gamepad2,
  Globe,
  Landmark,
  LogOut,
  Menu,
  Package,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { auth } from "@/lib/firebase";
import { PROJECT_TEAM_MODULES, type CallerRbacContext, type ProjectTeamModuleId } from "@/lib/rbac";
import { cn } from "@/lib/utils";

const PT_ICONS: Record<ProjectTeamModuleId, typeof Activity> = {
  overview: Activity,
  accounts: Users,
  rbac: ShieldCheck,
  settings: Cog,
  bank: Landmark,
  website: Globe,
  projects: FolderKanban,
  products: Package,
  game_ops: Gamepad2,
  analytics: BarChart3,
  security: ShieldAlert,
};

type ProjectTeamShellProps = {
  user: User;
  rbac: CallerRbacContext;
  activeModule: ProjectTeamModuleId;
  onSelectModule: (moduleId: ProjectTeamModuleId) => void;
  children: ReactNode;
};

export function ProjectTeamShell({
  user,
  rbac,
  activeModule,
  onSelectModule,
  children,
}: ProjectTeamShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  const visibleModules = PROJECT_TEAM_MODULES.filter((m) =>
    rbac.visibleProjectTeamModules.includes(m.id),
  );
  const activeMeta = PROJECT_TEAM_MODULES.find((m) => m.id === activeModule);

  async function handleSignOut() {
    await signOut(auth);
    await navigate({ to: "/login", replace: true });
  }

  const navContent = (
    <nav aria-label="Project Team modules" className="space-y-1">
      {visibleModules.map((mod) => {
        const Icon = PT_ICONS[mod.id];
        const isActive = mod.id === activeModule;
        return (
          <button
            key={mod.id}
            type="button"
            onClick={() => {
              onSelectModule(mod.id);
              setMobileOpen(false);
            }}
            className={cn(
              "flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors",
              isActive
                ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border border-transparent text-slate-300 hover:bg-slate-800/70 hover:text-slate-100",
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{mod.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 antialiased">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#0b111d]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 lg:hidden"
              aria-label="Toggle Project Team navigation"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
              <Building className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="font-mono uppercase tracking-wider text-emerald-400">
                  Free City Corp
                </span>
                <span>/</span>
                <span className="truncate font-medium text-slate-200">
                  {activeMeta?.label ?? "Overview"}
                </span>
              </div>
              <h1 className="truncate text-sm font-semibold tracking-tight text-slate-50">
                Project Team Control Center
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {rbac.adminDashboardAllowed && (
              <Link
                to="/admin"
                className="hidden rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800 sm:inline-flex"
              >
                Admin Center
              </Link>
            )}
            {rbac.memberDashboardAllowed && (
              <Link
                to="/dashboard"
                className="hidden rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800 sm:inline-flex"
              >
                Citizen Portal
              </Link>
            )}
            <div className="hidden rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-right md:block">
              <p className="max-w-[180px] truncate text-xs font-medium text-slate-100">
                {user.email}
              </p>
              <p className="max-w-[180px] truncate font-mono text-[11px] text-emerald-400">
                {rbac.isDesignatedOwner ? "Project Owner" : rbac.roleNames.join(", ")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 transition-colors hover:border-rose-500/40 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="mx-auto flex max-w-[1600px] gap-6 px-4 py-6 lg:px-6">
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="sticky top-20 space-y-4 rounded-xl border border-slate-800 bg-[#0f1623] p-3">
            <div className="border-b border-slate-800 px-2 pb-3">
              <p className="font-mono text-[11px] uppercase tracking-widest text-slate-400">
                Environment
              </p>
              <p className="mt-1 text-xs font-semibold text-slate-100">
                Internal Project Operations
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {visibleModules.length} of {PROJECT_TEAM_MODULES.length} modules enabled
              </p>
            </div>
            {navContent}
          </div>
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm lg:hidden">
            <div className="h-full w-72 overflow-y-auto border-r border-slate-800 bg-[#0b111d] p-4">
              <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Project Team
                </span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-300"
                  aria-label="Close navigation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {navContent}
            </div>
          </div>
        )}

        <main className="min-w-0 flex-1 space-y-6">{children}</main>
      </div>
    </div>
  );
}
