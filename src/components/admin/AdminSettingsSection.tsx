import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Bot, Lock, RefreshCw, Settings, ShieldCheck } from "lucide-react";
import { AdminAiControlsCard } from "@/components/ai/AdminAiControlsCard";
import { AdminPaystackControlsCard } from "@/components/payments/AdminPaystackControlsCard";
import { Button } from "@/components/ui/button";
import {
  ADMIN_PERMISSION_META,
  ADMIN_ROLE_LABELS,
  ADMIN_ROLE_PRESETS,
  ALL_ADMIN_PERMISSION_KEYS,
  hasAdminPermission,
  type AdminCallerContext,
  type AdminRoleKey,
} from "@/lib/admin";
import { fetchAdminIntegrationStatusClient } from "@/lib/admin-client";

const ROLE_ORDER: AdminRoleKey[] = [
  "founder",
  "head_administrator",
  "finance_administrator",
  "website_moderator",
];

export function AdminSettingsSection({ user, caller }: { user: User; caller: AdminCallerContext }) {
  const isTechnicalOperator = caller.isDesignatedOwner === true;

  const statusQuery = useQuery({
    queryKey: ["admin-integration-status", user.uid],
    enabled: isTechnicalOperator,
    queryFn: () => fetchAdminIntegrationStatusClient(user, false),
  });

  async function runLiveProbe() {
    if (!isTechnicalOperator) return;
    await fetchAdminIntegrationStatusClient(user, true);
    await statusQuery.refetch();
  }

  return (
    <div className="space-y-5">
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
          <Settings className="h-5 w-5 text-electric" /> Administration Settings
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {isTechnicalOperator
            ? "Role permissions overview and restricted technical operator controls."
            : "Administrative role permissions overview and platform governance rules."}
        </p>
      </div>

      {/* Infrastructure & Gateway Controls — Strictly Designated Technical Operator Only */}
      {isTechnicalOperator ? (
        <>
          <AdminPaystackControlsCard user={user} apiBase="/api/admin/paystack" />

          <AdminAiControlsCard user={user} settingsUrl="/api/admin/ai/settings" />

          <div className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase">
                <Bot className="h-5 w-5 text-electric" /> Community Sync &amp; Discord Service
              </h3>
              <Button type="button" variant="glass" size="sm" onClick={() => void runLiveProbe()}>
                <RefreshCw className="h-3.5 w-3.5" /> Test Live Connection
              </Button>
            </div>
            {statusQuery.data ? (
              <div className="grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <p className="text-muted-foreground uppercase">Sync Service</p>
                  <p className="mt-1 font-mono font-bold text-foreground">
                    {statusQuery.data.botApiConfigured ? "Ready" : "Offline"}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <p className="text-muted-foreground uppercase">Discord Sign-In</p>
                  <p className="mt-1 font-mono font-bold text-foreground">
                    {statusQuery.data.oauthConfigured ? "Ready" : "Unavailable"}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <p className="text-muted-foreground uppercase">Live Connection</p>
                  <p className="mt-1 font-mono font-bold text-electric">
                    {statusQuery.data.botApiReachable === null
                      ? "Not tested"
                      : statusQuery.data.botApiReachable
                        ? "Online"
                        : "Unreachable"}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Checking service status…</p>
            )}
          </div>
        </>
      ) : (
        <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.02] p-5 text-xs text-muted-foreground">
          <Lock className="h-4 w-4 shrink-0 text-gold" />
          <span>
            Payment gateway credentials, AI provider keys, and platform infrastructure settings are
            managed exclusively by the designated technical operator.
          </span>
        </div>
      )}

      {/* Default RBAC Role Matrix Reference */}
      <div className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5">
        <h3 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase">
          <ShieldCheck className="h-5 w-5 text-gold" /> RBAC Default Role Permission Matrix
        </h3>
        <p className="text-xs text-muted-foreground">
          Website Moderators do not receive payment administration, refund approval, official email
          credentials, administrator appointment, or financial analytics unless explicitly granted
          by the Founder.
        </p>

        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold uppercase text-muted-foreground">
                <th className="px-3 py-2.5">Permission</th>
                {ROLE_ORDER.map((role) => (
                  <th key={role} className="px-3 py-2.5 text-center">
                    {ADMIN_ROLE_LABELS[role]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {ALL_ADMIN_PERMISSION_KEYS.map((key) => (
                <tr key={key}>
                  <td className="px-3 py-2 text-zinc-200">{ADMIN_PERMISSION_META[key].label}</td>
                  {ROLE_ORDER.map((role) => (
                    <td key={role} className="px-3 py-2 text-center font-mono">
                      {ADMIN_ROLE_PRESETS[role].includes(key) ? (
                        <span className="text-emerald-300">Allow</span>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
