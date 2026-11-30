import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ReceiptViewerModal } from "@/components/payments/ReceiptViewerModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hasAdminPermission, type AdminCallerContext } from "@/lib/admin";
import {
  assignTopUpOrderAdminClient,
  fetchAdminTopUpOrdersClient,
  resendTopUpReceiptAdminClient,
  updateTopUpOrderStatusAdminClient,
} from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";
import { formatPriceMinor } from "@/lib/payments";
import {
  formatDeliveryCountdown,
  isOrderOverdue,
  type DeliveryOrderRecord,
  type OrderDeliveryStatus,
} from "@/lib/topup-system";
import { cn } from "@/lib/utils";

export function AdminTopUpSection({ user, caller }: { user: User; caller: AdminCallerContext }) {
  const queryClient = useQueryClient();
  const canManageTopUps = hasAdminPermission(caller.permissions, "topups.manage");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [evidenceDrafts, setEvidenceDrafts] = useState<Record<string, string>>({});
  const [notesDrafts, setNotesDrafts] = useState<Record<string, string>>({});
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptRef, setReceiptRef] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const ordersQuery = useQuery({
    queryKey: ["admin-topups", user.uid, search, statusFilter, overdueOnly],
    queryFn: () =>
      fetchAdminTopUpOrdersClient(user, {
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
        overdueOnly,
      }),
  });

  async function refreshTopUps() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-topups", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-overview", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", user.uid] }),
    ]);
  }

  async function handleAssign(order: DeliveryOrderRecord) {
    setBusyKey(`assign:${order.orderId}`);
    try {
      await assignTopUpOrderAdminClient(user, order.orderId);
      await refreshTopUps();
      toast.success(`Assigned ${order.paymentReference} to ${user.email}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not assign order.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleStatusChange(order: DeliveryOrderRecord, nextStatus: OrderDeliveryStatus) {
    const evidence = (evidenceDrafts[order.orderId] ?? order.deliveryEvidence ?? "").trim();
    const notes = (notesDrafts[order.orderId] ?? order.adminNotes ?? "").trim();
    setBusyKey(`status:${order.orderId}:${nextStatus}`);
    try {
      const res = await updateTopUpOrderStatusAdminClient(user, order.orderId, {
        deliveryStatus: nextStatus,
        ...(evidence ? { deliveryEvidence: evidence } : {}),
        ...(notes ? { adminNotes: notes } : {}),
        ...(nextStatus === "Failed" || nextStatus === "Refunded"
          ? { reason: notes || `${nextStatus} updated by admin ${user.email ?? user.uid}` }
          : {}),
      });
      await refreshTopUps();
      if (nextStatus === "Delivered") {
        toast.success(
          `Confirmed ${order.paymentReference} Delivered. Discord DM status: ${res.deliveryDmStatus ?? "processed"}.`,
        );
      } else {
        toast.success(`Updated ${order.paymentReference} to ${nextStatus}.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update delivery status.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleResend(order: DeliveryOrderRecord, channel: "email" | "discord_dm") {
    setBusyKey(`resend:${order.orderId}:${channel}`);
    try {
      const updated = await resendTopUpReceiptAdminClient(user, order.orderId, channel);
      await refreshTopUps();
      const state = channel === "email" ? updated.emailStatus : updated.discordDmStatus;
      toast.success(
        `Receipt ${channel === "email" ? "Email" : "Discord DM"} (${order.paymentReference}): ${state}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not resend receipt.");
    } finally {
      setBusyKey(null);
    }
  }

  const orders = ordersQuery.data?.orders ?? [];
  const receiptsByRef = ordersQuery.data?.receiptsByRef ?? {};
  const stats = ordersQuery.data?.stats ?? {
    total: 0,
    awaitingDelivery: 0,
    processing: 0,
    delivered: 0,
    overdue: 0,
  };

  return (
    <div className="space-y-5">
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <ClipboardList className="h-5 w-5 text-gold" /> Top-Up Management (24h Delivery Queue)
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Manage Paystack top-up orders, SLA countdowns, Discord DM delivery notices, and
              printable receipts.
            </p>
          </div>
          <Button type="button" variant="gold" size="sm" onClick={() => void refreshTopUps()}>
            <RefreshCw className={cn("h-3.5 w-3.5", ordersQuery.isFetching && "animate-spin")} />
            Refresh Queue
          </Button>
        </div>

        <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <dt className="text-[11px] font-bold uppercase text-muted-foreground">Total Orders</dt>
            <dd className="mt-1 font-display text-xl font-black tabular-nums">{stats.total}</dd>
          </div>
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3">
            <dt className="text-[11px] font-bold uppercase text-amber-300">Awaiting</dt>
            <dd className="mt-1 font-display text-xl font-black text-amber-300 tabular-nums">
              {stats.awaitingDelivery}
            </dd>
          </div>
          <div className="rounded-xl border border-electric/30 bg-electric/10 p-3">
            <dt className="text-[11px] font-bold uppercase text-electric">Processing</dt>
            <dd className="mt-1 font-display text-xl font-black text-electric tabular-nums">
              {stats.processing}
            </dd>
          </div>
          <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3">
            <dt className="text-[11px] font-bold uppercase text-emerald-300">Delivered</dt>
            <dd className="mt-1 font-display text-xl font-black text-emerald-300 tabular-nums">
              {stats.delivered}
            </dd>
          </div>
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3">
            <dt className="text-[11px] font-bold uppercase text-destructive">Overdue (&gt;24h)</dt>
            <dd className="mt-1 font-display text-xl font-black text-destructive tabular-nums">
              {stats.overdue}
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex flex-col justify-between gap-3 xl:flex-row xl:items-center">
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-1">
            {(
              ["all", "Awaiting Delivery", "Processing", "Delivered", "Failed", "Refunded"] as const
            ).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={cn(
                  "cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px] font-bold uppercase transition-colors",
                  statusFilter === status
                    ? "bg-neon/25 text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {status === "all" ? "All Statuses" : status}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative w-64">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="FC-ID, Discord ID, FC-TXN..."
                className="pl-9"
              />
            </div>
            <Button
              type="button"
              variant={overdueOnly ? "destructive" : "glass"}
              size="sm"
              onClick={() => setOverdueOnly((v) => !v)}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              {overdueOnly ? "Overdue Only" : "Show Overdue"}
            </Button>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {ordersQuery.isPending ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Loading top-up delivery queue…
            </p>
          ) : orders.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No delivery orders match the current criteria.
            </p>
          ) : (
            orders.map((order) => {
              const receipt = receiptsByRef[order.paymentReference];
              const overdue = isOrderOverdue(order, nowMs);
              const countdown = formatDeliveryCountdown(
                order.deliveryDeadline,
                order.deliveryStatus,
                nowMs,
              );
              const canFulfill =
                canManageTopUps &&
                order.paymentStatus === "successful" &&
                order.deliveryStatus !== "Delivered" &&
                order.deliveryStatus !== "Refunded";

              return (
                <article
                  key={order.orderId}
                  className={cn(
                    "space-y-3 rounded-xl border p-4",
                    overdue
                      ? "border-destructive/55 bg-destructive/[0.04]"
                      : "border-white/10 bg-white/[0.02]",
                  )}
                >
                  <div className="flex flex-col justify-between gap-3 lg:flex-row">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-black uppercase text-foreground">
                          {order.purchasedItems}
                        </span>
                        <span className="font-mono text-xs text-electric">
                          {order.paymentReference}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-400">
                          {order.freeCityPlayerId ?? order.inGameAccountId}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {order.memberEmail} · Created {formatFirestoreDate(order.createdAt)} ·
                        Assigned: {order.assignedAdminEmail ?? "Unassigned"}
                      </p>
                    </div>
                    <div className="text-left lg:text-right">
                      <p className="font-display text-lg font-black text-amber-300 tabular-nums">
                        {formatPriceMinor(order.amountMinor, order.currency)}
                      </p>
                      <p className="text-xs font-bold text-foreground">{order.deliveryStatus}</p>
                      <p className="flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums lg:justify-end">
                        <Clock className="h-3 w-3" /> {countdown}
                      </p>
                    </div>
                  </div>

                  {canFulfill && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <Input
                        value={evidenceDrafts[order.orderId] ?? order.deliveryEvidence ?? ""}
                        onChange={(e) =>
                          setEvidenceDrafts((p) => ({ ...p, [order.orderId]: e.target.value }))
                        }
                        placeholder="Delivery evidence (optional)"
                      />
                      <Input
                        value={notesDrafts[order.orderId] ?? order.adminNotes ?? ""}
                        onChange={(e) =>
                          setNotesDrafts((p) => ({ ...p, [order.orderId]: e.target.value }))
                        }
                        placeholder="Admin notes (optional)"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 border-t border-white/10 pt-2.5">
                    {canFulfill && (
                      <>
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleAssign(order)}
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Assign to Me
                        </Button>
                        {order.deliveryStatus !== "Processing" && (
                          <Button
                            type="button"
                            variant="glass"
                            size="sm"
                            disabled={busyKey !== null}
                            onClick={() => void handleStatusChange(order, "Processing")}
                          >
                            Mark Processing
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="neon"
                          size="sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleStatusChange(order, "Delivered")}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Delivered
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleStatusChange(order, "Failed")}
                        >
                          <XCircle className="h-3.5 w-3.5" /> Mark Failed
                        </Button>
                      </>
                    )}

                    {receipt && (
                      <>
                        {canManageTopUps && (
                          <>
                            <Button
                              type="button"
                              variant="glass"
                              size="sm"
                              disabled={busyKey !== null}
                              onClick={() => void handleResend(order, "email")}
                            >
                              <Mail className="h-3.5 w-3.5" /> Resend Email
                            </Button>
                            <Button
                              type="button"
                              variant="glass"
                              size="sm"
                              disabled={busyKey !== null}
                              onClick={() => void handleResend(order, "discord_dm")}
                            >
                              <MessageSquare className="h-3.5 w-3.5" /> Resend Discord DM
                            </Button>
                          </>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setReceiptRef(order.paymentReference);
                            setReceiptOpen(true);
                          }}
                        >
                          <FileText className="h-3.5 w-3.5" /> Receipt / PDF
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      <ReceiptViewerModal
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        user={user}
        reference={receiptRef}
        receiptPathPrefix="/api/admin/payments/receipts"
      />
    </div>
  );
}
