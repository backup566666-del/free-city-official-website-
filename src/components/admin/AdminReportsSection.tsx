import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { BarChart3, Download, Lock } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hasAdminPermission, type AdminCallerContext } from "@/lib/admin";
import { downloadAdminReportCsvClient, fetchAdminReportsClient } from "@/lib/admin-client";
import { formatPriceMinor, type SupportedCurrency } from "@/lib/payments";

export function AdminReportsSection({ user, caller }: { user: User; caller: AdminCallerContext }) {
  const canExport = hasAdminPermission(caller.permissions, "reports.export");

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [exporting, setExporting] = useState(false);

  const reportsQuery = useQuery({
    queryKey: ["admin-reports", user.uid, fromDate, toDate],
    queryFn: () =>
      fetchAdminReportsClient(user, {
        ...(fromDate ? { from: `${fromDate}T00:00:00.000Z` } : {}),
        ...(toDate ? { to: `${toDate}T23:59:59.999Z` } : {}),
      }),
  });

  const report = reportsQuery.data?.report;
  const financialIncluded = reportsQuery.data?.financialIncluded ?? false;

  async function handleCsvExport() {
    setExporting(true);
    try {
      await downloadAdminReportCsvClient(user, {
        ...(fromDate ? { from: `${fromDate}T00:00:00.000Z` } : {}),
        ...(toDate ? { to: `${toDate}T23:59:59.999Z` } : {}),
      });
      toast.success("Downloaded CSV administration report.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export CSV.");
    } finally {
      setExporting(false);
    }
  }

  function handleJsonExport() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `freecity-admin-report-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  return (
    <div className="space-y-5">
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <BarChart3 className="h-5 w-5 text-electric" /> Reports &amp; Analytics
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Operational, moderation, citizenship, and role-gated financial analytics computed from
              authoritative server records.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div>
              <Label className="text-[10px] uppercase">From Date</Label>
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="mt-1 h-9 text-xs"
              />
            </div>
            <div>
              <Label className="text-[10px] uppercase">To Date</Label>
              <Input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="mt-1 h-9 text-xs"
              />
            </div>
            {canExport && (
              <>
                <Button
                  type="button"
                  variant="gold"
                  size="sm"
                  disabled={exporting}
                  onClick={() => void handleCsvExport()}
                >
                  <Download className="h-3.5 w-3.5" /> {exporting ? "Exporting…" : "CSV"}
                </Button>
                <Button
                  type="button"
                  variant="glass"
                  size="sm"
                  disabled={!report}
                  onClick={handleJsonExport}
                >
                  <Download className="h-3.5 w-3.5" /> JSON
                </Button>
              </>
            )}
          </div>
        </div>

        {reportsQuery.isPending || !report ? (
          <p className="py-10 text-center text-xs text-muted-foreground">
            Generating server report snapshot…
          </p>
        ) : (
          <div className="mt-5 space-y-4">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <dt className="text-[11px] uppercase text-muted-foreground">Total Members</dt>
                <dd className="mt-1 font-display text-2xl font-black tabular-nums">
                  {report.metrics.totalMembers}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <dt className="text-[11px] uppercase text-muted-foreground">Verified Citizens</dt>
                <dd className="mt-1 font-display text-2xl font-black text-emerald-300 tabular-nums">
                  {report.metrics.verifiedCitizens}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <dt className="text-[11px] uppercase text-muted-foreground">
                  Moderation Reports (Resolved / Total)
                </dt>
                <dd className="mt-1 font-display text-2xl font-black text-electric tabular-nums">
                  {report.metrics.moderationReportsResolved} /{" "}
                  {report.metrics.moderationReportsReceived}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <dt className="text-[11px] uppercase text-muted-foreground">
                  Active Warnings &amp; Strikes
                </dt>
                <dd className="mt-1 font-display text-2xl font-black text-amber-300 tabular-nums">
                  {report.metrics.activeWarningsAndStrikes}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <dt className="text-[11px] uppercase text-muted-foreground">Suspended / Banned</dt>
                <dd className="mt-1 font-display text-2xl font-black text-destructive tabular-nums">
                  {report.metrics.suspendedOrBannedAccounts}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <dt className="text-[11px] uppercase text-muted-foreground">
                  Active Admins / Moderators
                </dt>
                <dd className="mt-1 font-display text-2xl font-black tabular-nums">
                  {report.metrics.activeAdministrators} / {report.metrics.activeModerators}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <dt className="text-[11px] uppercase text-muted-foreground">Pending Top-Ups</dt>
                <dd className="mt-1 font-display text-2xl font-black text-amber-300 tabular-nums">
                  {report.metrics.pendingTopUpsCount}
                </dd>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                <dt className="text-[11px] uppercase text-muted-foreground">Completed Top-Ups</dt>
                <dd className="mt-1 font-display text-2xl font-black text-emerald-300 tabular-nums">
                  {report.metrics.completedTopUpsCount}
                </dd>
              </div>
            </dl>

            {/* Financial Revenue Strip */}
            {financialIncluded ? (
              <div className="rounded-xl border border-gold/30 bg-gold/[0.04] p-4">
                <h3 className="font-display text-sm font-black uppercase text-gold">
                  Financial Revenue &amp; Refund Summary
                </h3>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  <div>
                    <p className="text-[11px] text-muted-foreground uppercase">
                      Successful Payments
                    </p>
                    <p className="font-display text-xl font-black tabular-nums">
                      {report.metrics.paymentsSuccessfulCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground uppercase">Refunds Processed</p>
                    <p className="font-display text-xl font-black tabular-nums">
                      {report.metrics.refundsProcessedCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground uppercase">
                      Revenue by Currency
                    </p>
                    {Object.entries(report.metrics.totalRevenueMinorByCurrency).length === 0 ? (
                      <p className="font-mono text-sm text-zinc-400">No revenue in window</p>
                    ) : (
                      Object.entries(report.metrics.totalRevenueMinorByCurrency).map(
                        ([cur, minor]) => (
                          <p
                            key={cur}
                            className="font-mono text-sm font-bold text-amber-300 tabular-nums"
                          >
                            {formatPriceMinor(minor, cur as SupportedCurrency)}
                          </p>
                        ),
                      )
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-3.5 text-xs text-muted-foreground">
                <Lock className="h-4 w-4 text-zinc-400" />
                Financial revenue and refund totals require the Financial Reports permission.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
