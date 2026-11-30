import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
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
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ReceiptViewerModal } from "@/components/payments/ReceiptViewerModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatFirestoreDate, isAdminUser } from "@/lib/firebase";
import { formatPriceMinor } from "@/lib/payments";
import {
  assignAdminOrderClient,
  fetchAdminDeliveryOrdersClient,
  fetchAdminTopUpAuditLogsClient,
  resendOrderReceiptClient,
  updateAdminOrderStatusClient,
} from "@/lib/payments-client";
import {
  formatDeliveryCountdown,
  isOrderOverdue,
  type DeliveryOrderRecord,
  type OrderDeliveryStatus,
} from "@/lib/topup-system";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/admin-orders")({
  head: () => ({
    meta: [
      { title: "Admin Top-Up & 24h Delivery Queue — Free City Organization" },
      {
        name: "description",
        content:
          "Manage verified Free City Paystack top-up orders, 24-hour delivery SLA fulfillment, Discord DM notifications, receipts, and immutable audit logs.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminOrdersPage,
});

function AdminOrdersPage() {
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const isAdmin = isAdminUser(user);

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
    queryKey: ["admin-delivery-orders", user.uid, search, statusFilter, overdueOnly],
    enabled: isAdmin,
    queryFn: () =>
      fetchAdminDeliveryOrdersClient(user, {
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
        overdueOnly,
      }),
  });

  const auditLogsQuery = useQuery({
    queryKey: ["admin-topup-audit-logs", user.uid],
    enabled: isAdmin,
    queryFn: () => fetchAdminTopUpAuditLogsClient(user, 60),
  });

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-delivery-orders", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-topup-audit-logs", user.uid] }),
    ]);
  }

  async function handleAssign(order: DeliveryOrderRecord) {
    setBusyKey(`assign:${order.orderId}`);
    try {
      await assignAdminOrderClient(user, order.orderId);
      await refreshAll();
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
      const res = await updateAdminOrderStatusClient(user, order.orderId, {
        deliveryStatus: nextStatus,
        ...(evidence ? { deliveryEvidence: evidence } : {}),
        ...(notes ? { adminNotes: notes } : {}),
        ...(nextStatus === "Failed" || nextStatus === "Refunded"
          ? { reason: notes || `${nextStatus} updated by admin ${user.email ?? user.uid}` }
          : {}),
      });
      await refreshAll();
      if (nextStatus === "Delivered") {
        toast.success(
          `Confirmed ${order.paymentReference} Delivered. Discord DM status: ${res.deliveryDmStatus ?? "processed"}.`,
        );
      } else {
        toast.success(`Updated ${order.paymentReference} to ${nextStatus}.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not update status to ${nextStatus}.`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleResend(order: DeliveryOrderRecord, channel: "email" | "discord_dm") {
    setBusyKey(`resend:${order.orderId}:${channel}`);
    try {
      const updatedReceipt = await resendOrderReceiptClient(user, order.orderId, channel);
      await refreshAll();
      const channelState =
        channel === "email" ? updatedReceipt.emailStatus : updatedReceipt.discordDmStatus;
      toast.success(
        `Receipt ${channel === "email" ? "Email" : "Discord DM"} result for ${order.paymentReference}: ${channelState}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not resend receipt.");
    } finally {
      setBusyKey(null);
    }
  }

  if (!isAdmin) {
    return (
      <section className="space-y-6 pb-12">
        <div className="glass-obsidian rounded-3xl border border-destructive/50 p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-destructive" />
          <h1 className="mt-3 font-display text-2xl font-black uppercase text-foreground">
            Administrator Access Required
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Only authorized Free City administrators can manage delivery orders and top-up audit
            logs.
          </p>
          <Button asChild variant="glass" size="lg" className="mt-5">
            <Link to="/dashboard">Return to Dashboard</Link>
          </Button>
        </div>
      </section>
    );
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
  const auditLogs = auditLogsQuery.data ?? [];

  return (
    <section className="space-y-8 pb-12">
      {/* Admin Header & KPI Strip */}
      <div className="animate-fade-up glass-obsidian rounded-3xl border border-gold/35 p-6 md:p-8">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.35em] text-gold">
              Free City Operations Console
            </p>
            <h1 className="hero-title mt-2 flex items-center gap-3 font-display text-3xl font-black uppercase leading-[0.95] md:text-5xl">
              <ClipboardList className="h-8 w-8 shrink-0 text-gold" /> Top-Up &amp; Delivery Queue
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Search verified Paystack orders by Discord ID, permanent FC-ID, FC-TXN reference, or
              email. Confirming delivery updates the ledger, timestamps completion, and sends the
              player an automated Discord DM confirmation.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Button
              type="button"
              variant="gold"
              size="default"
              className="min-h-[42px]"
              onClick={() => void refreshAll()}
            >
              <RefreshCw
                className={cn(
                  "h-4 w-4",
                  (ordersQuery.isFetching || auditLogsQuery.isFetching) && "animate-spin",
                )}
              />
              Refresh Queue
            </Button>
            <Button asChild variant="glass" size="default" className="min-h-[42px]">
              <Link to="/admin">Control Center</Link>
            </Button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <dl className="mt-6 grid gap-3 border-t border-glass-border pt-6 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Total Orders
            </dt>
            <dd className="mt-1 font-display text-2xl font-black text-foreground tabular-nums">
              {stats.total}
            </dd>
          </div>
          <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">
              Awaiting Delivery
            </dt>
            <dd className="mt-1 font-display text-2xl font-black text-amber-300 tabular-nums">
              {stats.awaitingDelivery}
            </dd>
          </div>
          <div className="rounded-2xl border border-electric/35 bg-electric/10 p-4">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-electric">
              Processing
            </dt>
            <dd className="mt-1 font-display text-2xl font-black text-electric tabular-nums">
              {stats.processing}
            </dd>
          </div>
          <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-4">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-300">
              Delivered
            </dt>
            <dd className="mt-1 font-display text-2xl font-black text-emerald-300 tabular-nums">
              {stats.delivered}
            </dd>
          </div>
          <div className="rounded-2xl border border-destructive/45 bg-destructive/10 p-4">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-destructive">
              Overdue (&gt;24h)
            </dt>
            <dd className="mt-1 font-display text-2xl font-black text-destructive tabular-nums">
              {stats.overdue}
            </dd>
          </div>
        </dl>
      </div>

      {/* Filters & Order Management Queue */}
      <div className="animate-fade-up glass rounded-3xl border border-glass-border p-6 md:p-8">
        <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-center">
          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-glass-border bg-background/60 p-1.5">
            {(
              ["all", "Awaiting Delivery", "Processing", "Delivered", "Failed", "Refunded"] as const
            ).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={cn(
                  "min-h-[38px] cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold uppercase tracking-[0.12em] whitespace-nowrap transition-colors",
                  statusFilter === status
                    ? "bg-neon/25 text-foreground shadow-neon"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {status === "all" ? "All Statuses" : status}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search FC-ID, Discord ID, FC-TXN, email…"
                className="h-10 rounded-xl border-glass-border bg-background/80 pl-9 text-sm"
              />
            </div>

            <Button
              type="button"
              variant={overdueOnly ? "destructive" : "glass"}
              size="default"
              className="min-h-[40px] shrink-0"
              onClick={() => setOverdueOnly((v) => !v)}
            >
              <AlertTriangle className="h-4 w-4" />
              {overdueOnly ? "Showing Overdue Only" : "Overdue (>24h)"}
            </Button>
          </div>
        </div>

        {ordersQuery.isPending && orders.length === 0 ? (
          <div className="mt-6 space-y-3">
            <div className="h-32 animate-pulse rounded-2xl border border-glass-border" />
            <div className="h-32 animate-pulse rounded-2xl border border-glass-border" />
          </div>
        ) : orders.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-glass-border bg-white/[0.02] p-8 text-center text-sm text-muted-foreground">
            No delivery orders match your current search or filter criteria.
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {orders.map((order) => {
              const receipt = receiptsByRef[order.paymentReference];
              const overdue = isOrderOverdue(order, nowMs);
              const countdown = formatDeliveryCountdown(
                order.deliveryDeadline,
                order.deliveryStatus,
                nowMs,
              );
              const isFinalDelivered = order.deliveryStatus === "Delivered";
              const canFulfill =
                order.paymentStatus === "successful" &&
                order.deliveryStatus !== "Delivered" &&
                order.deliveryStatus !== "Refunded";

              return (
                <article
                  key={order.orderId}
                  className={cn(
                    "space-y-4 rounded-2xl border p-5",
                    overdue
                      ? "border-destructive/60 bg-destructive/[0.05]"
                      : isFinalDelivered
                        ? "border-emerald-400/35 bg-emerald-500/[0.03]"
                        : "border-glass-border bg-white/[0.02]",
                  )}
                >
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-display text-xl font-black uppercase tracking-wide text-foreground">
                          {order.purchasedItems}
                        </span>
                        <span className="font-mono text-xs font-bold text-electric">
                          {order.paymentReference}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {order.orderId}
                        </span>
                      </div>

                      <div className="grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
                        <span>
                          Permanent Player ID:{" "}
                          <strong className="font-mono text-foreground">
                            {order.freeCityPlayerId ?? "Not linked"}
                          </strong>
                        </span>
                        <span>
                          In-Game Account ID:{" "}
                          <strong className="font-mono text-foreground">
                            {order.inGameAccountId}
                          </strong>
                        </span>
                        <span>
                          Discord ID:{" "}
                          <strong className="font-mono text-foreground">
                            {order.discordUserId
                              ? `${order.discordUsername ? `@${order.discordUsername} · ` : ""}${order.discordUserId}`
                              : "Not linked"}
                          </strong>
                        </span>
                        <span>
                          Member Email:{" "}
                          <strong className="text-foreground">{order.memberEmail}</strong>
                        </span>
                        <span>
                          Created:{" "}
                          <strong className="text-foreground tabular-nums">
                            {formatFirestoreDate(order.createdAt)}
                          </strong>
                        </span>
                        <span>
                          Assigned Staff:{" "}
                          <strong className="text-foreground">
                            {order.assignedAdminEmail ?? "Unassigned"}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0 space-y-1 text-left lg:text-right">
                      <p className="font-display text-2xl font-black text-amber-300 tabular-nums">
                        {formatPriceMinor(order.amountMinor, order.currency)}
                      </p>
                      <p className="text-xs font-bold text-foreground">
                        Payment: {order.paymentStatus.toUpperCase()} · Status:{" "}
                        <span
                          className={cn(
                            overdue
                              ? "text-destructive"
                              : isFinalDelivered
                                ? "text-emerald-300"
                                : "text-amber-300",
                          )}
                        >
                          {order.deliveryStatus}
                        </span>
                      </p>
                      <p
                        className={cn(
                          "flex items-center gap-1 text-xs tabular-nums lg:justify-end",
                          overdue ? "font-bold text-destructive" : "text-muted-foreground",
                        )}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        {countdown}
                      </p>
                    </div>
                  </div>

                  {/* Receipt Channel Badges & Delivery Details */}
                  {receipt && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-glass-border/60 pt-3 text-xs text-muted-foreground">
                      <span>
                        Receipt ID: <code className="text-foreground">{receipt.receiptId}</code>
                      </span>
                      <span>
                        Email:{" "}
                        <strong className="text-foreground">
                          {receipt.emailStatus === "pending_config"
                            ? "Queued"
                            : receipt.emailStatus}
                        </strong>
                      </span>
                      <span>
                        Discord DM:{" "}
                        <strong className="text-foreground">
                          {receipt.discordDmStatus === "not_configured"
                            ? "Unavailable"
                            : receipt.discordDmStatus}
                        </strong>
                      </span>
                      {receipt.deliveryConfirmationDmStatus && (
                        <span>
                          Delivery DM:{" "}
                          <strong className="text-emerald-300">
                            {receipt.deliveryConfirmationDmStatus === "not_configured"
                              ? "Unavailable"
                              : receipt.deliveryConfirmationDmStatus}
                          </strong>
                        </span>
                      )}
                    </div>
                  )}

                  {/* Evidence & Notes Inputs for Fulfillment */}
                  {canFulfill ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Input
                        value={evidenceDrafts[order.orderId] ?? order.deliveryEvidence ?? ""}
                        onChange={(e) =>
                          setEvidenceDrafts((prev) => ({
                            ...prev,
                            [order.orderId]: e.target.value,
                          }))
                        }
                        maxLength={300}
                        placeholder="Delivery evidence / ledger ref (optional)"
                        className="h-10 rounded-xl border-glass-border bg-background/80 text-xs"
                      />
                      <Input
                        value={notesDrafts[order.orderId] ?? order.adminNotes ?? ""}
                        onChange={(e) =>
                          setNotesDrafts((prev) => ({
                            ...prev,
                            [order.orderId]: e.target.value,
                          }))
                        }
                        maxLength={400}
                        placeholder="Admin notes / reason (optional)"
                        className="h-10 rounded-xl border-glass-border bg-background/80 text-xs"
                      />
                    </div>
                  ) : (
                    (order.deliveryEvidence || order.adminNotes || order.deliveredAt) && (
                      <div className="rounded-xl border border-glass-border/70 bg-black/30 px-3.5 py-2.5 text-xs text-zinc-300">
                        {order.deliveredAt && (
                          <p>
                            Delivered by{" "}
                            <strong className="text-foreground">
                              {order.deliveredByEmail ?? order.deliveredByUid ?? "Admin"}
                            </strong>{" "}
                            on {formatFirestoreDate(order.deliveredAt)}
                          </p>
                        )}
                        {order.deliveryEvidence && <p>Evidence: {order.deliveryEvidence}</p>}
                        {order.adminNotes && <p>Notes: {order.adminNotes}</p>}
                      </div>
                    )
                  )}

                  {/* Admin Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-glass-border/60 pt-3">
                    {canFulfill && (
                      <>
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          className="min-h-[38px]"
                          disabled={busyKey !== null}
                          onClick={() => void handleAssign(order)}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          {busyKey === `assign:${order.orderId}` ? "Assigning…" : "Assign to Me"}
                        </Button>

                        {order.deliveryStatus !== "Processing" && (
                          <Button
                            type="button"
                            variant="glass"
                            size="sm"
                            className="min-h-[38px]"
                            disabled={busyKey !== null}
                            onClick={() => void handleStatusChange(order, "Processing")}
                          >
                            <Clock className="h-3.5 w-3.5" />
                            Mark Processing
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="neon"
                          size="sm"
                          className="min-h-[38px]"
                          disabled={busyKey !== null}
                          onClick={() => void handleStatusChange(order, "Delivered")}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {busyKey === `status:${order.orderId}:Delivered`
                            ? "Confirming…"
                            : "Confirm Delivered"}
                        </Button>

                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="min-h-[38px]"
                          disabled={busyKey !== null}
                          onClick={() => void handleStatusChange(order, "Failed")}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Mark Failed
                        </Button>
                      </>
                    )}

                    {(order.paymentStatus === "successful" || isFinalDelivered) &&
                      order.deliveryStatus !== "Refunded" && (
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          className="min-h-[38px]"
                          disabled={busyKey !== null}
                          onClick={() => void handleStatusChange(order, "Refunded")}
                        >
                          Mark Refunded
                        </Button>
                      )}

                    {receipt && (
                      <>
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          className="min-h-[38px]"
                          disabled={busyKey !== null}
                          onClick={() => void handleResend(order, "email")}
                        >
                          <Mail className="h-3.5 w-3.5" />
                          {busyKey === `resend:${order.orderId}:email`
                            ? "Sending…"
                            : "Resend Email"}
                        </Button>
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          className="min-h-[38px]"
                          disabled={busyKey !== null}
                          onClick={() => void handleResend(order, "discord_dm")}
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          {busyKey === `resend:${order.orderId}:discord_dm`
                            ? "Sending…"
                            : "Resend Discord DM"}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="min-h-[38px]"
                          onClick={() => {
                            setReceiptRef(order.paymentReference);
                            setReceiptOpen(true);
                          }}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Receipt / PDF
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Immutable Top-Up Audit Logs */}
      <div className="animate-fade-up glass rounded-3xl border border-glass-border p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2.5 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground">
              <ShieldCheck className="h-6 w-6 text-electric" /> Top-Up &amp; Fulfillment Audit Log
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Append-only server record of Paystack verifications, receipt dispatches, assignments,
              manual delivery confirmations, and refunds.
            </p>
          </div>
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            Showing latest {auditLogs.length} entries
          </span>
        </div>

        {auditLogsQuery.isPending && auditLogs.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">Loading audit logs…</p>
        ) : auditLogs.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">No audit events recorded yet.</p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-glass-border text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  <th className="py-2.5 pr-4">Timestamp</th>
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Reference</th>
                  <th className="px-3 py-2.5">Actor</th>
                  <th className="py-2.5 pl-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-glass-border/60">
                {auditLogs.map((log) => (
                  <tr key={log.logId} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pr-4 whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatFirestoreDate(log.performedAt)}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-electric">
                      {log.action}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-foreground">
                      {log.paymentReference}
                    </td>
                    <td className="px-3 py-2.5 text-zinc-300">
                      {log.actorEmail} ({log.actorRole})
                    </td>
                    <td className="py-2.5 pl-3 text-foreground">
                      {log.summary}
                      {log.details ? (
                        <span className="ml-1.5 text-muted-foreground">· {log.details}</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ReceiptViewerModal
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        user={user}
        reference={receiptRef}
      />
    </section>
  );
}
