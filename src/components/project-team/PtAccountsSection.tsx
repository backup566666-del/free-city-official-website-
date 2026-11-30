import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Ban, CheckCircle2, Eye, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchProjectTeamAccounts,
  fetchPtAccountDossier,
  updatePtAccountCitizenStatus,
  updatePtAccountStatus,
} from "@/lib/project-team-client";
import type { ProjectTeamAccountRecord } from "@/lib/project-team";
import { hasProjectTeamModulePermission, type CallerRbacContext } from "@/lib/rbac";

export function PtAccountsSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canEdit = hasProjectTeamModulePermission(rbac, "accounts", "edit");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [inspectUid, setInspectUid] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ["pt-accounts", user.uid, search, statusFilter],
    queryFn: () =>
      fetchProjectTeamAccounts(user, {
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      }),
  });

  const dossierQuery = useQuery({
    queryKey: ["pt-account-dossier", user.uid, inspectUid],
    queryFn: () => fetchPtAccountDossier(user, inspectUid!),
    enabled: Boolean(inspectUid),
  });

  const accounts = accountsQuery.data ?? [];

  async function handleAccountStatus(
    account: ProjectTeamAccountRecord,
    nextStatus: "active" | "restricted" | "suspended" | "banned",
  ) {
    try {
      await updatePtAccountStatus(user, account.uid, {
        accountStatus: nextStatus,
        reason: `Account status changed to ${nextStatus} by ${user.email}`,
      });
      toast.success(`Updated ${account.email} to ${nextStatus}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pt-accounts", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["pt-overview", user.uid] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update account status.");
    }
  }

  async function handleCitizenVerification(
    account: ProjectTeamAccountRecord,
    citizenStatus: "verified_citizen" | "revoked",
  ) {
    try {
      await updatePtAccountCitizenStatus(user, account.uid, citizenStatus);
      toast.success(`Updated verification for ${account.email}.`);
      await queryClient.invalidateQueries({ queryKey: ["pt-accounts", user.uid] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update citizen verification.");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">Central Account Management</h2>
          <p className="mt-1 text-sm text-slate-400">
            Inspect registered users, Google &amp; Discord links, verification state, roles, and
            access status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, UID, username, Discord..."
              className="border-slate-700 bg-[#0f1623] pl-9 text-xs text-slate-100"
            />
          </div>
          <select
            aria-label="Filter account status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-700 bg-[#0f1623] px-3 text-xs text-slate-100"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="restricted">Restricted</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0f1623]">
        <table className="w-full min-w-[960px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3">Registered</th>
              <th className="px-4 py-3">Connections</th>
              <th className="px-4 py-3">Roles &amp; Dashboards</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {accountsQuery.isPending ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  Loading registered accounts...
                </td>
              </tr>
            ) : accounts.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No registered accounts match your filters.
                </td>
              </tr>
            ) : (
              accounts.map((acc) => (
                <tr key={acc.uid} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-100">{acc.fullName || acc.username}</p>
                    <p className="text-slate-400">{acc.email}</p>
                    <p className="font-mono text-[11px] text-slate-500">UID: {acc.uid}</p>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-300 tabular-nums">
                    {acc.createdAt ? new Date(acc.createdAt).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-3 space-y-1">
                    <p className="text-slate-200">
                      Google:{" "}
                      <span className="text-emerald-400">{acc.googleLinked ? "Linked" : "No"}</span>
                    </p>
                    <p className="text-slate-300">
                      Discord:{" "}
                      {acc.discordLinked ? (
                        <span className="font-mono text-cyan-300">
                          @{acc.discordUsername || acc.discordUserId}
                        </span>
                      ) : (
                        <span className="text-slate-500">Not linked</span>
                      )}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-100">{acc.rbacRoleNames.join(", ")}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      Env: {acc.dashboards.join(", ")}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono uppercase">
                    <span
                      className={
                        acc.accountStatus === "active"
                          ? "text-emerald-400"
                          : acc.accountStatus === "suspended" || acc.accountStatus === "banned"
                            ? "text-rose-400"
                            : "text-amber-400"
                      }
                    >
                      {acc.accountStatus}
                    </span>
                    <p className="text-[11px] text-slate-400">Citizen: {acc.citizenStatus}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 border-slate-700 bg-slate-900 text-xs"
                        onClick={() => setInspectUid(acc.uid)}
                      >
                        <Eye className="h-3.5 w-3.5" /> Inspect
                      </Button>
                      {canEdit && (
                        <>
                          {acc.citizenStatus !== "verified_citizen" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-300"
                              onClick={() =>
                                void handleCitizenVerification(acc, "verified_citizen")
                              }
                            >
                              <ShieldCheck className="h-3.5 w-3.5" /> Verify
                            </Button>
                          )}
                          {acc.accountStatus === "active" ? (
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => void handleAccountStatus(acc, "suspended")}
                            >
                              <Ban className="h-3.5 w-3.5" /> Suspend
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 border-emerald-500/40 text-xs text-emerald-300"
                              onClick={() => void handleAccountStatus(acc, "active")}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Activate
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Account Security & Activity Dossier Drawer */}
      {inspectUid && (
        <div className="rounded-xl border border-slate-700 bg-[#0f1623] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Account Security &amp; Activity Dossier ({inspectUid})
            </h3>
            <Button type="button" variant="outline" size="sm" onClick={() => setInspectUid(null)}>
              Close
            </Button>
          </div>
          {dossierQuery.isPending ? (
            <p className="text-xs text-slate-400">Loading account dossier...</p>
          ) : dossierQuery.data ? (
            <div className="grid gap-4 md:grid-cols-3 text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-1">
                <p className="font-mono uppercase text-slate-400">Identity &amp; Security</p>
                <p className="text-slate-100">Email: {dossierQuery.data.accountInfo.email}</p>
                <p className="text-slate-300">
                  Status: {dossierQuery.data.accountInfo.accountStatus}
                </p>
                <p className="text-slate-300">
                  Restricted Features:{" "}
                  {dossierQuery.data.accountInfo.restrictedFeatures.join(", ") || "None"}
                </p>
                <p className="text-slate-300">
                  FC-ID: {dossierQuery.data.discordInfo.freeCityPlayerId || "Unassigned"}
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-1">
                <p className="font-mono uppercase text-slate-400">Recent Activity History</p>
                {dossierQuery.data.accountActivity.length === 0 ? (
                  <p className="text-slate-400">No recorded account activity yet.</p>
                ) : (
                  dossierQuery.data.accountActivity.slice(0, 6).map((act) => (
                    <p key={act.logId} className="text-slate-300">
                      [{act.action}] {act.summary}
                    </p>
                  ))
                )}
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-1">
                <p className="font-mono uppercase text-slate-400">Payments &amp; Support</p>
                <p className="text-slate-300">
                  Total Spend: ₦
                  {(dossierQuery.data.paymentHistory.totalSpentMinor / 100).toLocaleString()}
                </p>
                <p className="text-slate-300">
                  Applications: {dossierQuery.data.supportHistory.applications.length}
                </p>
                <p className="text-slate-300">Admin Notes: {dossierQuery.data.adminNotes.length}</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-rose-300">Could not load dossier details.</p>
          )}
        </div>
      )}
    </div>
  );
}
