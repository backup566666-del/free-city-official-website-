import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Download } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { fetchPtAnalytics } from "@/lib/project-team-client";

export function PtAnalyticsSection({ user }: { user: User }) {
  const analyticsQuery = useQuery({
    queryKey: ["pt-analytics", user.uid],
    queryFn: () => fetchPtAnalytics(user),
  });

  function exportJsonReport() {
    if (!analyticsQuery.data) return;
    const blob = new Blob([JSON.stringify(analyticsQuery.data.analytics, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `freecity-analytics-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (analyticsQuery.isPending || !analyticsQuery.data) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />;
  }

  const a = analyticsQuery.data.analytics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">Analytics &amp; Executive Reports</h2>
          <p className="mt-1 text-sm text-slate-400">
            Account, financial, project, and audit telemetry derived strictly from live database
            collections.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={exportJsonReport}
          className="border-slate-700 bg-slate-900 text-xs text-slate-200"
        >
          <Download className="h-3.5 w-3.5" /> Export JSON Report
        </Button>
      </div>

      {/* Real Totals */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["Accounts", a.totals.accounts.toLocaleString()],
          ["Discord Linked", a.totals.discordLinkedAccounts.toLocaleString()],
          ["Transactions", a.totals.totalTransactions.toLocaleString()],
          ["Verified Revenue", `₦${(a.totals.successfulRevenueMinor / 100).toLocaleString()}`],
          [
            "Total Audit Events",
            (a.totals.rbacAuditEvents + a.totals.adminAuditEvents).toLocaleString(),
          ],
        ].map(([label, val]) => (
          <div key={label} className="rounded-xl border border-slate-800 bg-[#0f1623] p-4">
            <p className="text-xs text-slate-400">{label}</p>
            <p className="mt-1.5 font-mono text-xl font-semibold text-slate-100 tabular-nums">
              {val}
            </p>
          </div>
        ))}
      </div>

      {/* Real Revenue Chart & Registration Chart */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-100">
            Daily Verified Revenue (NGN)
          </h3>
          {a.revenueSeries.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-400">
              No completed payment records available yet to chart.
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={a.revenueSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      borderColor: "#334155",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="revenueNgn" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-100">
            Account Registrations by Date
          </h3>
          {a.registrationSeries.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-400">
              No dated registration records available yet.
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={a.registrationSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      borderColor: "#334155",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="registrations" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Breakdown Tables */}
      <div className="grid gap-6 lg:grid-cols-2 text-xs">
        <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-2">
          <h3 className="text-sm font-semibold text-slate-100">Account Status Breakdown</h3>
          {a.accountBreakdown.map((item) => (
            <div
              key={item.name}
              className="flex justify-between border-b border-slate-800/70 py-1.5"
            >
              <span className="text-slate-300">{item.name}</span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {item.value}
              </span>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-2">
          <h3 className="text-sm font-semibold text-slate-100">Project Tasks Breakdown</h3>
          {a.taskBreakdown.map((item) => (
            <div
              key={item.name}
              className="flex justify-between border-b border-slate-800/70 py-1.5"
            >
              <span className="text-slate-300">{item.name}</span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {item.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
