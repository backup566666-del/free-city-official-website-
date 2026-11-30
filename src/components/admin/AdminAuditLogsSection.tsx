import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { ScrollText, Search, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { fetchUnifiedAuditLogsClient } from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";

export function AdminAuditLogsSection({ user }: { user: User }) {
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"all" | "admin_control" | "topup_ledger">("all");

  const logsQuery = useQuery({
    queryKey: ["admin-audit-logs", user.uid],
    queryFn: () => fetchUnifiedAuditLogsClient(user, 200),
  });

  const logs = useMemo(() => logsQuery.data ?? [], [logsQuery.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (sourceFilter !== "all" && log.source !== sourceFilter) return false;
      if (!q) return true;
      return [
        log.action,
        log.actorEmail,
        log.targetLabel ?? "",
        log.referenceId ?? "",
        log.summary,
      ].some((v) => v.toLowerCase().includes(q));
    });
  }, [logs, search, sourceFilter]);

  return (
    <div className="glass-obsidian space-y-4 rounded-2xl border border-white/12 p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
            <ScrollText className="h-5 w-5 text-electric" /> Activity Logs (Immutable)
          </h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" /> Strictly append-only audit
            trail. Logs cannot be edited or deleted through the UI or API.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Actor, action, ref, target..."
              className="pl-9"
            />
          </div>
          <select
            aria-label="Filter log source"
            value={sourceFilter}
            onChange={(e) =>
              setSourceFilter(e.target.value as "all" | "admin_control" | "topup_ledger")
            }
            className="h-10 rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
          >
            <option value="all">All Sources</option>
            <option value="admin_control">Administration Control</option>
            <option value="topup_ledger">Top-Up Ledger</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full min-w-[920px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              <th className="px-3 py-3">Timestamp</th>
              <th className="px-3 py-3">Source</th>
              <th className="px-3 py-3">Action</th>
              <th className="px-3 py-3">Actor</th>
              <th className="px-3 py-3">Target / Ref</th>
              <th className="px-3 py-3">Result</th>
              <th className="px-3 py-3">Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {logsQuery.isPending ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                  Loading immutable audit logs…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                  No audit log entries match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((log) => (
                <tr key={log.logId} className="hover:bg-white/[0.02]">
                  <td className="px-3 py-2.5 font-mono whitespace-nowrap text-zinc-400 tabular-nums">
                    {formatFirestoreDate(log.performedAt)}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-300">{log.source}</td>
                  <td className="px-3 py-2.5 font-mono font-bold text-electric">{log.action}</td>
                  <td className="px-3 py-2.5">
                    <p className="text-foreground">{log.actorEmail}</p>
                    <p className="text-[10px] text-zinc-400">{log.actorRole}</p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-300">
                    {log.targetLabel ?? log.referenceId ?? "—"}
                    {log.previousState && log.newState ? (
                      <span className="block text-[10px] text-muted-foreground">
                        {log.previousState} → {log.newState}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 font-mono uppercase text-emerald-300">{log.result}</td>
                  <td className="px-3 py-2.5 text-zinc-200">{log.summary}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
