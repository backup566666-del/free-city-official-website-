import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Award,
  Coins,
  CreditCard,
  Gavel,
  Mail,
  MessageSquareWarning,
  ShieldAlert,
  UserCog,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  hasAdminPermission,
  type AdminCallerContext,
  type AdminPermissionKey,
  type AdminSectionId,
} from "@/lib/admin";
import type { AdminOverviewResponse } from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";
import { cn } from "@/lib/utils";

type AdminOverviewSectionProps = {
  caller: AdminCallerContext;
  overview: AdminOverviewResponse | undefined;
  isLoading: boolean;
  onNavigateSection: (section: AdminSectionId) => void;
};

export function AdminOverviewSection({
  caller,
  overview,
  isLoading,
  onNavigateSection,
}: AdminOverviewSectionProps) {
  const stats = overview?.stats;
  const showFinancial = hasAdminPermission(caller.permissions, "reports.financial");

  const allQuickActions: Array<{
    section: AdminSectionId;
    label: string;
    detail: string;
    perm: AdminPermissionKey;
    icon: typeof Users;
  }> = [
    {
      section: "members",
      label: "Search All Members",
      detail: "Open 9-tab member dossiers & IDs",
      perm: "members.view",
      icon: Users,
    },
    {
      section: "citizens",
      label: "Verify Citizens",
      detail: "Review character & citizen apps",
      perm: "citizens.view",
      icon: Award,
    },
    {
      section: "moderation",
      label: "Moderation Queues",
      detail: "Review flagged posts & accounts",
      perm: "moderation.view",
      icon: MessageSquareWarning,
    },
    {
      section: "discipline",
      label: "Disciplinary Center",
      detail: "Warnings, strikes, suspensions",
      perm: "discipline.view",
      icon: Gavel,
    },
    {
      section: "topups",
      label: "24h Top-Up Queue",
      detail: "Verify & deliver player orders",
      perm: "topups.view",
      icon: Coins,
    },
    {
      section: "payments",
      label: "Payments & Refunds",
      detail: "Receipts & Paystack refunds",
      perm: "payments.view",
      icon: CreditCard,
    },
    {
      section: "requests",
      label: "Requests & Appeals",
      detail: "Process escalated member appeals",
      perm: "requests.view",
      icon: ShieldAlert,
    },
    {
      section: "admins",
      label: "Administrator Roster",
      detail: "Appointments & role permissions",
      perm: "admins.view",
      icon: UserCog,
    },
    {
      section: "communications",
      label: "Official Email Hub",
      detail: "Official templates & member email",
      perm: "communications.view",
      icon: Mail,
    },
  ];
  const quickActions = allQuickActions.filter((a) =>
    hasAdminPermission(caller.permissions, a.perm),
  );

  const metricCards = [
    {
      label: "Registered Members",
      value: stats?.totalMembers ?? 0,
      sub: `${stats?.suspendedOrBannedAccounts ?? 0} restricted/suspended`,
      accent: "text-foreground",
    },
    {
      label: "Verified In-Game Citizens",
      value: stats?.verifiedCitizens ?? 0,
      sub: `${stats?.pendingCitizenApplications ?? 0} pending applications`,
      accent: "text-electric",
    },
    {
      label: "Open Moderation Cases",
      value: Math.max(
        0,
        (stats?.moderationReportsReceived ?? 0) - (stats?.moderationReportsResolved ?? 0),
      ),
      sub: `${stats?.moderationReportsResolved ?? 0} resolved cases`,
      accent: "text-amber-300",
    },
    {
      label: "Active Warnings & Strikes",
      value: stats?.activeWarningsAndStrikes ?? 0,
      sub: `${stats?.disciplinaryActionsTotal ?? 0} lifetime logged`,
      accent: "text-neon-pink",
    },
    {
      label: "Pending 24h Top-Ups",
      value: stats?.pendingTopUpsCount ?? 0,
      sub: `${stats?.completedTopUpsCount ?? 0} delivered`,
      accent: "text-gold",
    },
    ...(showFinancial
      ? [
          {
            label: "Verified Payments",
            value: stats?.paymentsSuccessfulCount ?? 0,
            sub: `${stats?.refundsProcessedCount ?? 0} refunds processed`,
            accent: "text-emerald-300",
          },
        ]
      : [
          {
            label: "Active Staff Team",
            value: (stats?.activeAdministrators ?? 0) + (stats?.activeModerators ?? 0),
            sub: `${stats?.activeAdministrators ?? 0} admins · ${stats?.activeModerators ?? 0} moderators`,
            accent: "text-emerald-300",
          },
        ]),
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5 md:p-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.26em] text-gold">
              Internal Operations Overview
            </p>
            <h2 className="mt-1 font-display text-3xl font-black uppercase tracking-wide text-foreground">
              Welcome back, {caller.username}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Active appointment:{" "}
              <span className="font-semibold text-foreground">{caller.roleLabel}</span>
              {" · "}
              All actions executed here are permanently recorded in the audit ledger.
            </p>
          </div>
          {hasAdminPermission(caller.permissions, "reports.view") && (
            <Button
              type="button"
              variant="gold"
              size="default"
              className="shrink-0 whitespace-nowrap"
              onClick={() => onNavigateSection("reports")}
            >
              Open Full Reports
            </Button>
          )}
        </div>
      </div>

      {/* KPI Metrics Row */}
      {isLoading && !stats ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-2xl border border-white/10 bg-white/[0.02]"
            />
          ))}
        </div>
      ) : (
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {metricCards.map((card) => (
            <div
              key={card.label}
              className="rounded-2xl border border-white/12 bg-[#0a0714]/85 p-4"
            >
              <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                {card.label}
              </dt>
              <dd
                className={cn("mt-1.5 font-display text-3xl font-black tabular-nums", card.accent)}
              >
                {card.value}
              </dd>
              <p className="mt-1 text-xs text-zinc-400">{card.sub}</p>
            </div>
          ))}
        </dl>
      )}

      {/* System Alerts */}
      {overview && overview.systemAlerts.length > 0 && (
        <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
          <div className="flex items-center gap-2 border-b border-white/10 pb-3">
            <AlertTriangle className="h-4 w-4 text-amber-300" />
            <h3 className="font-display text-xl font-extrabold uppercase tracking-wide">
              Important System Alerts
            </h3>
          </div>
          <div className="mt-3 grid gap-2.5 md:grid-cols-2">
            {overview.systemAlerts.map((alert) => (
              <div
                key={alert.id}
                className={cn(
                  "flex items-start justify-between gap-3 rounded-xl border p-3.5 text-xs",
                  alert.severity === "critical"
                    ? "border-destructive/50 bg-destructive/10"
                    : alert.severity === "warning"
                      ? "border-amber-400/35 bg-amber-500/5"
                      : "border-electric/30 bg-electric/5",
                )}
              >
                <div className="min-w-0">
                  <p className="font-bold text-foreground">{alert.title}</p>
                  <p className="mt-0.5 text-zinc-300">{alert.detail}</p>
                </div>
                {caller.visibleSections.includes(alert.section as AdminSectionId) && (
                  <Button
                    type="button"
                    variant="glass"
                    size="sm"
                    className="shrink-0 whitespace-nowrap"
                    onClick={() => onNavigateSection(alert.section as AdminSectionId)}
                  >
                    Open
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Actions */}
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
          Quick Actions
        </h3>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {quickActions.map((qa) => {
            const Icon = qa.icon;
            return (
              <button
                key={qa.section}
                type="button"
                onClick={() => onNavigateSection(qa.section)}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-left transition-colors hover:border-electric/60 hover:bg-electric/5"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-electric">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-foreground">
                      {qa.label}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {qa.detail}
                    </span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-zinc-400" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Pending Requests + Recent Activities */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide">
              <ShieldAlert className="h-5 w-5 text-gold" /> Pending Requests &amp; Appeals
            </h3>
            {hasAdminPermission(caller.permissions, "requests.view") && (
              <button
                type="button"
                onClick={() => onNavigateSection("requests")}
                className="cursor-pointer text-xs font-bold uppercase tracking-[0.16em] text-gold hover:underline"
              >
                Review Queue →
              </button>
            )}
          </div>
          {!overview || overview.pendingRequests.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              No pending administrative requests or member appeals right now.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-white/10">
              {overview.pendingRequests.map((req) => (
                <li
                  key={req.requestId}
                  className="flex items-start justify-between gap-3 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-foreground">{req.title}</p>
                    <p className="mt-0.5 text-zinc-300">
                      {req.category.replace(/_/g, " ").toUpperCase()} · {req.requesterEmail}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] font-semibold uppercase text-amber-300">
                    {req.status.replace("_", " ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide">
              <Activity className="h-5 w-5 text-electric" /> Recent Administrative Activity
            </h3>
            {hasAdminPermission(caller.permissions, "audit_logs.view") && (
              <button
                type="button"
                onClick={() => onNavigateSection("audit_logs")}
                className="cursor-pointer text-xs font-bold uppercase tracking-[0.16em] text-electric hover:underline"
              >
                Full Logs →
              </button>
            )}
          </div>
          {!overview || overview.recentActivities.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              No recent administrative or ledger audit events recorded yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-white/10">
              {overview.recentActivities.map((log) => (
                <li key={log.logId} className="flex items-start justify-between gap-3 py-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">{log.summary}</p>
                    <p className="mt-0.5 text-zinc-400">
                      {log.actorEmail} ({log.actorRole})
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-400 tabular-nums">
                    {formatFirestoreDate(log.performedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
