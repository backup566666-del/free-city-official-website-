import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { CheckCircle2, Search, ShieldAlert } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createOrResolvePtSecurityAlert,
  fetchPtSecurityAndAuditLogs,
} from "@/lib/project-team-client";
import { hasProjectTeamModulePermission, type CallerRbacContext } from "@/lib/rbac";

export function PtSecurityLogsSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canCreate = hasProjectTeamModulePermission(rbac, "security", "create");
  const canEdit = hasProjectTeamModulePermission(rbac, "security", "edit");

  const [filter, setFilter] = useState("");
  const [alertTitle, setAlertTitle] = useState("");
  const [alertSeverity, setAlertSeverity] = useState<"critical" | "warning" | "info">("warning");
  const [alertDetail, setAlertDetail] = useState("");

  const secQuery = useQuery({
    queryKey: ["pt-security", user.uid],
    queryFn: () => fetchPtSecurityAndAuditLogs(user),
  });

  if (secQuery.isPending || !secQuery.data) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />;
  }

  const { rbacLogs, adminLogs, alerts } = secQuery.data;
  const q = filter.trim().toLowerCase();

  const unifiedLogs = [
    ...rbacLogs.map((r) => ({
      id: r.logId,
      timestamp: r.createdAt,
      channel: "RBAC",
      action: r.actionType,
      actor: r.actorEmail,
      summary: r.summary,
    })),
    ...adminLogs.map((a) => ({
      id: a.logId,
      timestamp: a.performedAt,
      channel: "ADMIN",
      action: a.action,
      actor: a.actorEmail,
      summary: a.summary,
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .filter(
      (item) =>
        !q ||
        item.action.toLowerCase().includes(q) ||
        item.actor.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q),
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">Security &amp; Audit Logs</h2>
          <p className="mt-1 text-sm text-slate-400">
            Role changes, permission modifications, administrative actions, security alerts, and
            system events.
          </p>
        </div>
        <div className="relative w-64">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter logs by actor, action..."
            className="border-slate-700 bg-[#0f1623] pl-9 text-xs"
          />
        </div>
      </div>

      {/* Security Alerts */}
      <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-4 text-xs">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <ShieldAlert className="h-4 w-4 text-amber-400" /> Security Alerts ({alerts.length})
        </h3>
        {canCreate && (
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              await createOrResolvePtSecurityAlert(user, {
                severity: alertSeverity,
                category: "security_incident",
                title: alertTitle,
                detail: alertDetail,
              });
              setAlertTitle("");
              setAlertDetail("");
              toast.success("Security alert recorded.");
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["pt-security", user.uid] }),
                queryClient.invalidateQueries({ queryKey: ["pt-overview", user.uid] }),
              ]);
            }}
            className="grid gap-3 sm:grid-cols-4"
          >
            <Input
              placeholder="Alert title"
              value={alertTitle}
              onChange={(e) => setAlertTitle(e.target.value)}
              className="border-slate-700 bg-slate-900"
              required
            />
            <select
              value={alertSeverity}
              onChange={(e) => setAlertSeverity(e.target.value as never)}
              className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3"
            >
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
            <Input
              placeholder="Detail / affected resource"
              value={alertDetail}
              onChange={(e) => setAlertDetail(e.target.value)}
              className="border-slate-700 bg-slate-900"
            />
            <Button type="submit" className="bg-amber-600 text-xs text-white hover:bg-amber-500">
              Record Security Alert
            </Button>
          </form>
        )}

        <div className="space-y-2">
          {alerts.length === 0 ? (
            <p className="text-slate-400">No active or past security alerts recorded.</p>
          ) : (
            alerts.map((al) => (
              <div
                key={al.alertId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3"
              >
                <div>
                  <p className="font-mono text-[11px] uppercase text-amber-300">
                    [{al.severity}] · {al.resolved ? "RESOLVED" : "OPEN"}
                  </p>
                  <p className="font-semibold text-slate-100">{al.title}</p>
                  <p className="text-slate-400">{al.detail}</p>
                </div>
                {canEdit && !al.resolved && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-emerald-500/40 text-xs text-emerald-300"
                    onClick={async () => {
                      await createOrResolvePtSecurityAlert(user, {
                        alertId: al.alertId,
                        resolve: true,
                      });
                      await queryClient.invalidateQueries({ queryKey: ["pt-security", user.uid] });
                      toast.success("Security alert resolved.");
                    }}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Unified Chronological Audit Log */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0f1623]">
        <table className="w-full min-w-[820px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/60 text-[11px] uppercase text-slate-400">
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Channel</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {unifiedLogs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  No audit events match your search.
                </td>
              </tr>
            ) : (
              unifiedLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-cyan-300">{log.channel}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-200">{log.action}</td>
                  <td className="px-4 py-2.5 text-slate-300">{log.actor}</td>
                  <td className="px-4 py-2.5 text-slate-300">{log.summary}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
