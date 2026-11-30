import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Landmark,
  ShieldAlert,
  Users,
} from "lucide-react";
import { fetchProjectTeamOverview } from "@/lib/project-team-client";
import type { ProjectTeamModuleId } from "@/lib/rbac";

function formatNgn(minor: number): string {
  return `₦${(minor / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function PtOverviewSection({
  user,
  onNavigateModule,
}: {
  user: User;
  onNavigateModule: (mod: ProjectTeamModuleId) => void;
}) {
  const overviewQuery = useQuery({
    queryKey: ["pt-overview", user.uid],
    queryFn: () => fetchProjectTeamOverview(user),
  });

  if (overviewQuery.isPending) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]"
          />
        ))}
      </div>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-5 text-sm text-rose-200">
        {overviewQuery.error instanceof Error
          ? overviewQuery.error.message
          : "Could not load Project Team overview."}
      </div>
    );
  }

  const { metrics, recentActivities, notifications, systemStatus } = overviewQuery.data;

  const kpis = [
    {
      label: "Total Registered Accounts",
      value: metrics.totalAccounts.toLocaleString(),
      sub: `${metrics.activeAccounts} active · ${metrics.suspendedAccounts} suspended`,
      icon: Users,
      mod: "accounts" as ProjectTeamModuleId,
    },
    {
      label: "Total Revenue",
      value: formatNgn(metrics.totalRevenueMinor),
      sub: `Available balance: ${formatNgn(metrics.availableBalanceMinor)}`,
      icon: Landmark,
      mod: "bank" as ProjectTeamModuleId,
    },
    {
      label: "Transactions",
      value: metrics.totalTransactions.toLocaleString(),
      sub: `${metrics.pendingPaymentsCount} pending (${formatNgn(metrics.pendingPaymentsMinor)})`,
      icon: Clock,
      mod: "bank" as ProjectTeamModuleId,
    },
    {
      label: "Project Progress",
      value: `${metrics.projectProgressPct}%`,
      sub: `${metrics.tasksDone} done · ${metrics.tasksOpen} open · ${metrics.openBugs} open bugs`,
      icon: CheckCircle2,
      mod: "projects" as ProjectTeamModuleId,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-50">
            Executive Operations Overview
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Live metrics aggregated directly from platform accounts, Free City Bank, and project
            records.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0f1623] px-3 py-1.5 text-xs">
          <span
            className={
              metrics.serverStatus === "online"
                ? "h-2 w-2 rounded-full bg-emerald-400"
                : "h-2 w-2 rounded-full bg-amber-400"
            }
          />
          <span className="font-mono uppercase text-slate-300">Server: {metrics.serverStatus}</span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigateModule(kpi.mod)}
              className="group cursor-pointer rounded-xl border border-slate-800 bg-[#0f1623] p-5 text-left transition-colors hover:border-emerald-500/40"
            >
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>{kpi.label}</span>
                <Icon className="h-4 w-4 text-slate-500 group-hover:text-emerald-400" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-slate-50 tabular-nums">
                {kpi.value}
              </p>
              <p className="mt-1 flex items-center justify-between text-xs text-slate-400">
                <span className="truncate">{kpi.sub}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
              </p>
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Notifications & System Status */}
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <AlertTriangle className="h-4 w-4 text-amber-400" /> Important Notifications
            </h3>
            <div className="mt-3 space-y-2.5">
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No active operational alerts or pending items.
                </p>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onNavigateModule(n.moduleId as ProjectTeamModuleId)}
                    className="w-full cursor-pointer rounded-lg border border-slate-800 bg-slate-900/80 p-3 text-left transition-colors hover:border-slate-700"
                  >
                    <p className="text-xs font-semibold text-slate-100">{n.title}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{n.detail}</p>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ShieldAlert className="h-4 w-4 text-emerald-400" /> Infrastructure Status
            </h3>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                <dt className="text-slate-400">Firebase Project</dt>
                <dd className="font-mono text-slate-200">{systemStatus.firestoreProjectId}</dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                <dt className="text-slate-400">Paystack Gateway</dt>
                <dd
                  className={
                    systemStatus.paystackConfigured
                      ? "font-mono text-emerald-400"
                      : "font-mono text-amber-400"
                  }
                >
                  {systemStatus.paystackConfigured ? "Configured" : "Not configured"}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                <dt className="text-slate-400">Discord Integration</dt>
                <dd
                  className={
                    systemStatus.discordConfigured
                      ? "font-mono text-emerald-400"
                      : "font-mono text-amber-400"
                  }
                >
                  {systemStatus.discordConfigured ? "Configured" : "Not configured"}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Official Email</dt>
                <dd
                  className={
                    systemStatus.emailConfigured
                      ? "font-mono text-emerald-400"
                      : "font-mono text-amber-400"
                  }
                >
                  {systemStatus.emailConfigured ? "Configured" : "Not configured"}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Recent Platform Activity */}
        <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Recent Platform Activity</h3>
            <button
              type="button"
              onClick={() => onNavigateModule("security")}
              className="cursor-pointer text-xs font-medium text-emerald-400 hover:underline"
            >
              View Audit Logs
            </button>
          </div>
          {recentActivities.length === 0 ? (
            <p className="mt-4 text-xs text-slate-400">
              No recorded role changes or operational audit entries yet.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Source</th>
                    <th className="py-2 pr-3">Actor</th>
                    <th className="py-2">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {recentActivities.map((act) => (
                    <tr key={act.id}>
                      <td className="py-2.5 pr-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {new Date(act.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3 font-mono uppercase text-emerald-400">
                        {act.source}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-200">{act.actorEmail}</td>
                      <td className="py-2.5 text-slate-300">{act.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
