import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { signOut } from "firebase/auth";
import { ShieldAlert } from "lucide-react";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { Button } from "@/components/ui/button";
import { auth } from "@/lib/firebase";
import { fetchRbacMe } from "@/lib/rbac-client";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardLayout,
});

function DashboardLayout() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();

  const rbacQuery = useQuery({
    queryKey: ["rbac-me", user.uid],
    queryFn: () => fetchRbacMe(user),
    retry: false,
  });

  if (rbacQuery.data && !rbacQuery.data.memberDashboardAllowed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090d16] px-4 text-slate-100">
        <div className="max-w-md space-y-4 rounded-xl border border-amber-500/40 bg-[#0f1623] p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold text-slate-50">Citizen Portal Restricted</h1>
          <p className="text-sm text-slate-400">
            Your account holds a Project Team role without Citizen Portal access. Switch to your
            Project Team workspace or ask the Project Owner to grant Member access.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {rbacQuery.data.projectTeamDashboardAllowed && (
              <Button asChild className="bg-emerald-600 text-xs text-white hover:bg-emerald-500">
                <Link to="/project-team">Open Project Team Dashboard</Link>
              </Button>
            )}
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

  return (
    <DashboardShell user={user}>
      <Outlet />
    </DashboardShell>
  );
}
