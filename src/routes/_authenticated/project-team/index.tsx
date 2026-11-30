import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { signOut } from "firebase/auth";
import { ShieldAlert } from "lucide-react";
import { ProjectTeamShell } from "@/components/project-team/ProjectTeamShell";
import { PtAccountsSection } from "@/components/project-team/PtAccountsSection";
import { PtAnalyticsSection } from "@/components/project-team/PtAnalyticsSection";
import { PtBankSection } from "@/components/project-team/PtBankSection";
import { PtGameOpsSection } from "@/components/project-team/PtGameOpsSection";
import { PtOverviewSection } from "@/components/project-team/PtOverviewSection";
import { PtProductsSection } from "@/components/project-team/PtProductsSection";
import { PtProjectsSection } from "@/components/project-team/PtProjectsSection";
import { PtRbacSection } from "@/components/project-team/PtRbacSection";
import { PtSecurityLogsSection } from "@/components/project-team/PtSecurityLogsSection";
import { PtSettingsSection } from "@/components/project-team/PtSettingsSection";
import { PtWebsiteSection } from "@/components/project-team/PtWebsiteSection";
import { Button } from "@/components/ui/button";
import { auth } from "@/lib/firebase";
import { fetchProjectTeamMe } from "@/lib/project-team-client";
import { PROJECT_TEAM_MODULES, type ProjectTeamModuleId } from "@/lib/rbac";

const VALID_MODULES = new Set<ProjectTeamModuleId>(PROJECT_TEAM_MODULES.map((m) => m.id));

export const Route = createFileRoute("/_authenticated/project-team/")({
  validateSearch: (search: Record<string, unknown>): { module?: ProjectTeamModuleId } => {
    const raw = typeof search.module === "string" ? search.module.trim() : "";
    if (VALID_MODULES.has(raw as ProjectTeamModuleId)) {
      return { module: raw as ProjectTeamModuleId };
    }
    return {};
  },
  head: () => ({
    meta: [
      { title: "Project Team Control Center — Free City Organization" },
      {
        name: "description",
        content:
          "Private Free City executive Project Team workspace for infrastructure, treasury, RBAC, and operations.",
      },
    ],
  }),
  component: ProjectTeamPage,
});

function ProjectTeamPage() {
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  const meQuery = useQuery({
    queryKey: ["project-team-me", user.uid],
    queryFn: () => fetchProjectTeamMe(user),
    retry: false,
  });

  if (meQuery.isPending) {
    return (
      <div className="min-h-screen bg-[#090d16] p-8 text-slate-200">
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="h-14 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />
          <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />
        </div>
      </div>
    );
  }

  if (meQuery.isError || !meQuery.data || !meQuery.data.projectTeamDashboardAllowed) {
    const errMsg =
      meQuery.error instanceof Error
        ? meQuery.error.message
        : "Your account does not hold active Project Team access.";
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090d16] px-4 text-slate-100">
        <div className="max-w-md space-y-4 rounded-xl border border-rose-500/40 bg-[#0f1623] p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold text-slate-50">Project Team Access Denied</h1>
          <p className="text-sm text-slate-400">{errMsg}</p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Button asChild variant="outline" className="border-slate-700 text-xs">
              <Link to="/dashboard">Member Portal</Link>
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="text-xs"
              onClick={async () => {
                await signOut(auth);
                await navigate({ to: "/login", replace: true });
              }}
            >
              Sign Out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const rbac = meQuery.data;
  const visible = rbac.visibleProjectTeamModules;
  const requested = search.module;
  const activeModule: ProjectTeamModuleId =
    requested && visible.includes(requested) ? requested : (visible[0] ?? "overview");

  function handleSelectModule(nextModule: ProjectTeamModuleId) {
    void navigate({
      search: () => ({ module: nextModule }),
      replace: true,
    });
  }

  return (
    <ProjectTeamShell
      user={user}
      rbac={rbac}
      activeModule={activeModule}
      onSelectModule={handleSelectModule}
    >
      {activeModule === "overview" && (
        <PtOverviewSection user={user} onNavigateModule={handleSelectModule} />
      )}
      {activeModule === "accounts" && <PtAccountsSection user={user} rbac={rbac} />}
      {activeModule === "rbac" && <PtRbacSection user={user} rbac={rbac} />}
      {activeModule === "settings" && <PtSettingsSection user={user} rbac={rbac} />}
      {activeModule === "bank" && <PtBankSection user={user} rbac={rbac} />}
      {activeModule === "website" && <PtWebsiteSection user={user} rbac={rbac} />}
      {activeModule === "projects" && <PtProjectsSection user={user} rbac={rbac} />}
      {activeModule === "products" && <PtProductsSection user={user} rbac={rbac} />}
      {activeModule === "game_ops" && <PtGameOpsSection user={user} rbac={rbac} />}
      {activeModule === "analytics" && <PtAnalyticsSection user={user} />}
      {activeModule === "security" && <PtSecurityLogsSection user={user} rbac={rbac} />}
    </ProjectTeamShell>
  );
}
