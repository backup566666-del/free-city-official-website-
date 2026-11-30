import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Coins,
  Copy,
  Crown,
  Download,
  FileText,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ReceiptViewerModal } from "@/components/payments/ReceiptViewerModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchDiscordConnection,
  fetchMemberDeliveryOrders,
  fetchMemberPaymentReceipts,
  fetchMemberPaymentTransactions,
  fetchMemberPlayerIdentity,
  formatFirestoreDate,
  isAdminUser,
  type PaymentTransactionDoc,
} from "@/lib/firebase";
import {
  formatPaymentMethodLabel,
  formatPriceMinor,
  type PaymentTransactionSummary,
} from "@/lib/payments";
import {
  downloadReceiptPdfClient,
  fetchMemberOrdersAndReceipts,
  fetchMemberTransactionsFromApi,
  verifyTopUpPayment,
} from "@/lib/payments-client";
import {
  DELIVERY_SLA_NOTICE,
  formatDeliveryCountdown,
  isOrderOverdue,
  resolvePaymentPlayerId,
  toIsoStringMaybe,
  type DeliveryOrderRecord,
  type OrderDeliveryStatus,
  type PaymentReceiptRecord,
} from "@/lib/topup-system";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/transactions")({
  head: () => ({
    meta: [
      { title: "Purchase History & Official Receipts — Member Dashboard — Free City Organization" },
      {
        name: "description",
        content:
          "Track your Free City RP top-up orders, live 24-hour delivery SLA countdowns, permanent Player ID, and downloadable Paystack PDF receipts.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TransactionsHistoryPage,
});

type HistoryFilter = "all" | "active_delivery" | "delivered" | "issues";

type MergedHistoryRow = {
  reference: string;
  orderId: string;
  itemName: string;
  catalogType: "fc_topup" | "vip_subscription";
  fcAmount: number;
  amountMinor: number;
  currency: "NGN" | "GHS" | "KES" | "ZAR" | "USD";
  paymentStatus: "pending" | "successful" | "failed" | "refunded";
  deliveryStatus: OrderDeliveryStatus;
  freeCityPlayerId?: string | undefined;
  discordUserId?: string | undefined;
  inGameAccountId: string;
  paymentMethodLabel: string;
  deliveryDeadline?: string | undefined;
  deliveredAt?: string | undefined;
  deliveryEvidence?: string | undefined;
  createdAt: string;
  verifiedAt?: string | undefined;
  receipt?: PaymentReceiptRecord | undefined;
};

function deliveryTone(status: OrderDeliveryStatus, overdue: boolean): string {
  if (overdue) return "text-destructive";
  switch (status) {
    case "Delivered":
      return "text-emerald-300";
    case "Processing":
      return "text-electric";
    case "Awaiting Delivery":
    case "Payment Successful":
      return "text-amber-300";
    case "Failed":
    case "Refunded":
      return "text-destructive";
    default:
      return "text-muted-foreground";
  }
}

function formatReceiptChannelBadge(
  emailStatus: string,
  dmStatus: string,
): { email: string; dm: string } {
  const emailMap: Record<string, string> = {
    sent: "Sent",
    failed: "Failed",
    pending_config: "Queued",
    queued: "Queued",
  };
  const dmMap: Record<string, string> = {
    sent: "Sent",
    dm_disabled: "DMs Disabled",
    not_linked: "Not Linked",
    not_configured: "Unavailable",
    failed: "Failed",
    queued: "Queued",
  };
  return {
    email: emailMap[emailStatus] ?? "Queued",
    dm: dmMap[dmStatus] ?? "Queued",
  };
}

function TransactionsHistoryPage() {
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const isVerified = user.emailVerified === true;
  const isAdmin = isAdminUser(user);

  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [search, setSearch] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [downloadingRef, setDownloadingRef] = useState<string | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [selectedReceiptRef, setSelectedReceiptRef] = useState<string | null>(null);
  const [selectedReceiptObj, setSelectedReceiptObj] = useState<PaymentReceiptRecord | null>(null);
  const [copiedPlayerId, setCopiedPlayerId] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const connectionQuery = useQuery({
    queryKey: ["discord-connection", user.uid],
    enabled: isVerified,
    queryFn: () => fetchDiscordConnection(user.uid).catch(() => null),
  });

  const playerIdentityQuery = useQuery({
    queryKey: ["player-identity", user.uid],
    enabled: isVerified,
    queryFn: () => fetchMemberPlayerIdentity(user.uid).catch(() => null),
  });

  const historyQuery = useQuery({
    queryKey: ["member-orders-and-receipts", user.uid],
    enabled: isVerified,
    queryFn: async () => {
      const [apiOrdersRes, apiTxs, fsTxs, fsOrders, fsReceipts] = await Promise.all([
        fetchMemberOrdersAndReceipts(user).catch(() => ({ orders: [], receipts: [] })),
        fetchMemberTransactionsFromApi(user).catch(() => []),
        fetchMemberPaymentTransactions(user.uid).catch(() => []),
        fetchMemberDeliveryOrders(user.uid).catch(() => []),
        fetchMemberPaymentReceipts(user.uid).catch(() => []),
      ]);

      return {
        orders: [...fsOrders, ...apiOrdersRes.orders],
        receipts: [...fsReceipts, ...apiOrdersRes.receipts],
        transactions: [...fsTxs, ...apiTxs],
      };
    },
  });

  const connection = connectionQuery.data ?? null;
  const resolvedPlayer = resolvePaymentPlayerId({
    freeCityPlayerId:
      playerIdentityQuery.data?.freeCityPlayerId ?? connection?.freeCityPlayerId ?? null,
    discordUserId: connection?.discordUserId,
    userId: user.uid,
  });
  const freeCityPlayerId = resolvedPlayer.id;
  const isPermanentPlayerId = resolvedPlayer.isPermanent;

  const rows = useMemo<MergedHistoryRow[]>(() => {
    const ordersByRef = new Map<string, DeliveryOrderRecord>();
    for (const order of historyQuery.data?.orders ?? []) {
      ordersByRef.set(order.paymentReference, order);
    }

    const receiptsByRef = new Map<string, PaymentReceiptRecord>();
    for (const receipt of historyQuery.data?.receipts ?? []) {
      receiptsByRef.set(receipt.paymentReference, receipt);
    }

    const txByRef = new Map<string, PaymentTransactionDoc | PaymentTransactionSummary>();
    for (const tx of historyQuery.data?.transactions ?? []) {
      txByRef.set(tx.reference, tx);
    }

    const allRefs = new Set<string>([
      ...ordersByRef.keys(),
      ...receiptsByRef.keys(),
      ...txByRef.keys(),
    ]);

    const merged: MergedHistoryRow[] = [];
    for (const ref of allRefs) {
      const tx = txByRef.get(ref);
      const order = ordersByRef.get(ref);
      const receipt = receiptsByRef.get(ref);

      const paymentStatus =
        order?.paymentStatus ??
        tx?.status ??
        (receipt?.paymentStatus === "REFUNDED"
          ? "refunded"
          : receipt?.paymentStatus === "FAILED"
            ? "failed"
            : receipt?.paymentStatus === "SUCCESSFUL"
              ? "successful"
              : "pending");

      const deliveryStatus: OrderDeliveryStatus =
        order?.deliveryStatus ??
        receipt?.deliveryStatus ??
        tx?.orderDeliveryStatus ??
        (paymentStatus === "successful"
          ? "Awaiting Delivery"
          : paymentStatus === "refunded"
            ? "Refunded"
            : paymentStatus === "failed"
              ? "Failed"
              : "Awaiting Payment");

      merged.push({
        reference: ref,
        orderId: order?.orderId ?? receipt?.orderId ?? tx?.orderId ?? `ORD-${ref}`,
        itemName:
          order?.purchasedItems ?? receipt?.itemPurchased ?? tx?.packageName ?? "Free City Top-Up",
        catalogType:
          order?.catalogType ??
          receipt?.catalogType ??
          (tx?.catalogType === "vip_subscription" ? "vip_subscription" : "fc_topup"),
        fcAmount: order?.fcAmount ?? receipt?.fcAmount ?? tx?.fcAmount ?? 0,
        amountMinor: order?.amountMinor ?? receipt?.amountMinor ?? tx?.amountMinor ?? 0,
        currency: order?.currency ?? receipt?.currency ?? tx?.currency ?? "NGN",
        paymentStatus,
        deliveryStatus,
        freeCityPlayerId:
          order?.freeCityPlayerId ??
          receipt?.freeCityPlayerId ??
          tx?.freeCityPlayerId ??
          freeCityPlayerId ??
          undefined,
        discordUserId:
          order?.discordUserId ?? receipt?.discordUserId ?? tx?.discordUserId ?? undefined,
        inGameAccountId:
          order?.inGameAccountId ??
          receipt?.inGameAccountId ??
          tx?.inGameAccountId ??
          tx?.playerIdentifier ??
          "—",
        paymentMethodLabel:
          receipt?.paymentMethodLabel ??
          (tx ? formatPaymentMethodLabel(tx.paymentMethod) : "Paystack Checkout"),
        deliveryDeadline:
          order?.deliveryDeadline ??
          receipt?.deliveryDeadline ??
          toIsoStringMaybe(tx?.deliveryDeadline),
        deliveredAt:
          order?.deliveredAt ?? receipt?.deliveredAt ?? toIsoStringMaybe(tx?.deliveredAt),
        deliveryEvidence: order?.deliveryEvidence ?? receipt?.deliveryEvidence,
        createdAt: String(order?.createdAt ?? tx?.createdAt ?? receipt?.issuedAt ?? ""),
        verifiedAt: order?.verifiedAt ?? receipt?.verifiedAt ?? toIsoStringMaybe(tx?.verifiedAt),
        receipt,
      });
    }

    return merged.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [historyQuery.data, freeCityPlayerId]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "active_delivery") {
        if (
          row.deliveryStatus !== "Awaiting Delivery" &&
          row.deliveryStatus !== "Processing" &&
          row.deliveryStatus !== "Payment Successful" &&
          row.deliveryStatus !== "Awaiting Payment"
        ) {
          return false;
        }
      } else if (filter === "delivered") {
        if (row.deliveryStatus !== "Delivered") return false;
      } else if (filter === "issues") {
        if (row.deliveryStatus !== "Failed" && row.deliveryStatus !== "Refunded") return false;
      }

      if (!q) return true;
      return (
        row.reference.toLowerCase().includes(q) ||
        row.orderId.toLowerCase().includes(q) ||
        row.itemName.toLowerCase().includes(q) ||
        row.inGameAccountId.toLowerCase().includes(q) ||
        (row.freeCityPlayerId?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [rows, filter, search]);

  const counts = useMemo(() => {
    return {
      total: rows.length,
      verified: rows.filter((r) => r.paymentStatus === "successful").length,
      awaiting: rows.filter(
        (r) =>
          r.deliveryStatus === "Awaiting Delivery" ||
          r.deliveryStatus === "Processing" ||
          r.deliveryStatus === "Payment Successful",
      ).length,
      delivered: rows.filter((r) => r.deliveryStatus === "Delivered").length,
    };
  }, [rows]);

  async function handleCopyPlayerId() {
    if (!freeCityPlayerId) return;
    try {
      await navigator.clipboard.writeText(freeCityPlayerId);
      setCopiedPlayerId(true);
      toast.success(
        isPermanentPlayerId
          ? "Permanent Free City Player ID copied."
          : "Provisional Free City Payment UID copied.",
      );
      setTimeout(() => setCopiedPlayerId(false), 2000);
    } catch {
      toast.error("Could not copy Player ID.");
    }
  }

  async function handleVerify(reference: string) {
    setVerifyingRef(reference);
    try {
      const res = await verifyTopUpPayment(user, reference);
      await queryClient.invalidateQueries({ queryKey: ["member-orders-and-receipts", user.uid] });
      await queryClient.invalidateQueries({ queryKey: ["payment-transactions", user.uid] });
      if (res.transaction.status === "successful") {
        toast.success(`Verified ${reference}. Official receipt generated and queued for delivery.`);
      } else if (res.transaction.status === "failed") {
        toast.error(`Paystack reported ${reference} as failed.`);
      } else {
        toast.info(`${reference} is still pending Paystack settlement.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not verify payment status.");
    } finally {
      setVerifyingRef(null);
    }
  }

  async function handleDownloadPdf(reference: string) {
    setDownloadingRef(reference);
    try {
      await downloadReceiptPdfClient(user, reference);
      toast.success(`Downloaded PDF receipt for ${reference}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not download PDF receipt.");
    } finally {
      setDownloadingRef(null);
    }
  }

  function handleOpenReceipt(row: MergedHistoryRow) {
    setSelectedReceiptRef(row.reference);
    setSelectedReceiptObj(row.receipt ?? null);
    setReceiptOpen(true);
  }

  return (
    <section className="space-y-8 pb-12">
      {/* Page Header */}
      <div className="animate-fade-up glass-obsidian rounded-3xl border border-white/12 p-6 md:p-8">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.35em] text-amber-300">
              Verified Top-Up Ledger
            </p>
            <h1 className="hero-title mt-2 font-display text-3xl font-black uppercase leading-[0.95] md:text-5xl">
              Purchase History &amp; Receipts
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Every purchase is bound to your permanent Free City Player ID and tracked through our
              24-hour fulfillment queue. {DELIVERY_SLA_NOTICE}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Button asChild variant="neon" size="default" className="min-h-[42px]">
              <Link to="/dashboard/top-up">
                <Coins className="h-4 w-4" /> Buy FC Top-Up
              </Link>
            </Button>
            <Button asChild variant="glass" size="default" className="min-h-[42px]">
              <Link to="/dashboard/vip">
                <Crown className="h-4 w-4" /> VIP Titans
              </Link>
            </Button>
            {isAdmin && (
              <Button asChild variant="gold" size="default" className="min-h-[42px]">
                <Link to="/dashboard/admin-orders">
                  <ClipboardList className="h-4 w-4" /> Admin Orders Queue
                </Link>
              </Button>
            )}
          </div>
        </div>

        {/* Permanent Identity & SLA Bar */}
        <dl className="mt-6 grid gap-3 border-t border-glass-border pt-6 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-gold/35 bg-gold/5 p-4">
            <dt className="flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.18em] text-gold">
              <span>{isPermanentPlayerId ? "Permanent Player ID" : "Provisional Payment UID"}</span>
              {freeCityPlayerId && (
                <button
                  type="button"
                  onClick={() => void handleCopyPlayerId()}
                  className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold hover:underline"
                >
                  {copiedPlayerId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedPlayerId ? "Copied" : "Copy"}
                </button>
              )}
            </dt>
            <dd className="mt-1.5 font-mono text-sm font-bold text-foreground">
              {freeCityPlayerId ?? "Pending"}
            </dd>
          </div>

          <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Total Orders
            </dt>
            <dd className="mt-1.5 font-display text-2xl font-black text-foreground tabular-nums">
              {counts.total}
            </dd>
          </div>

          <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">
              Awaiting Fulfillment
            </dt>
            <dd className="mt-1.5 font-display text-2xl font-black text-amber-300 tabular-nums">
              {counts.awaiting}
            </dd>
          </div>

          <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-300">
              Delivered In-Game
            </dt>
            <dd className="mt-1.5 font-display text-2xl font-black text-emerald-300 tabular-nums">
              {counts.delivered}
            </dd>
          </div>
        </dl>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="animate-fade-up glass rounded-3xl border border-glass-border p-6 md:p-8">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-glass-border bg-background/60 p-1.5">
            {(
              [
                { id: "all", label: `All (${rows.length})` },
                { id: "active_delivery", label: "Active & Pending" },
                { id: "delivered", label: "Delivered" },
                { id: "issues", label: "Failed / Refunded" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  "min-h-[38px] cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em] whitespace-nowrap transition-colors",
                  filter === tab.id
                    ? "bg-neon/25 text-foreground shadow-neon"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search FC-TXN ref, item, ID…"
                className="h-10 rounded-xl border-glass-border bg-background/80 pl-9 text-sm"
              />
            </div>
            <Button
              type="button"
              variant="glass"
              size="default"
              className="min-h-[40px] shrink-0"
              onClick={() =>
                void queryClient.invalidateQueries({
                  queryKey: ["member-orders-and-receipts", user.uid],
                })
              }
            >
              <RefreshCw className={cn("h-4 w-4", historyQuery.isFetching && "animate-spin")} />
              Refresh
            </Button>
          </div>
        </div>

        {historyQuery.isPending && rows.length === 0 ? (
          <div className="mt-6 space-y-3">
            <div className="h-24 animate-pulse rounded-2xl border border-glass-border" />
            <div className="h-24 animate-pulse rounded-2xl border border-glass-border" />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-glass-border bg-white/[0.02] p-8 text-center">
            <ReceiptText className="mx-auto h-10 w-10 text-muted-foreground/60" />
            <p className="mt-3 text-base font-semibold text-foreground">
              {rows.length === 0 ? "No top-up purchases recorded yet" : "No matching orders found"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {rows.length === 0
                ? "Select an FC Coin bundle or VIP Titans package to receive your sequential FC-TXN receipt."
                : "Try clearing your search query or switching status filters."}
            </p>
            {rows.length === 0 && (
              <Button asChild variant="neon" size="lg" className="mt-5">
                <Link to="/dashboard/top-up">Browse FC Packages</Link>
              </Button>
            )}
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {filteredRows.map((row) => {
              const overdue = isOrderOverdue(
                { deliveryDeadline: row.deliveryDeadline, deliveryStatus: row.deliveryStatus },
                nowMs,
              );
              const countdown = formatDeliveryCountdown(
                row.deliveryDeadline,
                row.deliveryStatus,
                nowMs,
              );

              return (
                <article
                  key={row.reference}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-glass-border bg-white/[0.02] p-4 sm:p-5 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
                        {row.itemName}
                      </span>
                      <span className="font-mono text-xs font-semibold text-electric">
                        {row.reference}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">{row.orderId}</span>
                    </div>

                    <p className="text-xs text-muted-foreground">
                      Player ID:{" "}
                      <strong className="font-mono text-foreground">
                        {row.freeCityPlayerId ?? freeCityPlayerId ?? "Pending"}
                      </strong>{" "}
                      · In-Game ID:{" "}
                      <strong className="font-mono text-foreground">{row.inGameAccountId}</strong> ·{" "}
                      {row.paymentMethodLabel} · {formatFirestoreDate(row.createdAt)}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                      <span className={cn("font-bold", deliveryTone(row.deliveryStatus, overdue))}>
                        Delivery: {row.deliveryStatus}
                      </span>
                      <span className="text-muted-foreground">·</span>
                      <span
                        className={overdue ? "font-semibold text-destructive" : "text-zinc-300"}
                      >
                        {countdown}
                      </span>
                      {row.deliveredAt && (
                        <>
                          <span className="text-muted-foreground">·</span>
                          <span className="text-emerald-300">
                            Completed {formatFirestoreDate(row.deliveredAt)}
                          </span>
                        </>
                      )}
                    </div>

                    {row.receipt &&
                      (() => {
                        const badges = formatReceiptChannelBadge(
                          row.receipt.emailStatus,
                          row.receipt.discordDmStatus,
                        );
                        return (
                          <p className="text-[11px] text-muted-foreground">
                            Email Receipt: {badges.email} · Discord DM: {badges.dm}
                          </p>
                        );
                      })()}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 lg:justify-end">
                    <div className="text-left lg:text-right">
                      <p className="font-display text-xl font-black text-amber-300 tabular-nums">
                        {formatPriceMinor(row.amountMinor, row.currency)}
                      </p>
                      <p
                        className={cn(
                          "flex items-center gap-1 text-xs font-bold lg:justify-end",
                          row.paymentStatus === "successful"
                            ? "text-electric"
                            : row.paymentStatus === "refunded"
                              ? "text-amber-300"
                              : row.paymentStatus === "failed"
                                ? "text-destructive"
                                : "text-amber-300",
                        )}
                      >
                        {row.paymentStatus === "successful" && (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {(row.paymentStatus === "failed" || row.paymentStatus === "refunded") && (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {row.paymentStatus === "pending" && <Clock className="h-3.5 w-3.5" />}
                        {row.paymentStatus.toUpperCase()}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {row.paymentStatus === "pending" && (
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          className="min-h-[40px]"
                          disabled={verifyingRef === row.reference}
                          onClick={() => void handleVerify(row.reference)}
                        >
                          <RefreshCw
                            className={cn(
                              "h-3.5 w-3.5",
                              verifyingRef === row.reference && "animate-spin",
                            )}
                          />
                          {verifyingRef === row.reference ? "Verifying…" : "Verify"}
                        </Button>
                      )}

                      {(row.paymentStatus === "successful" || row.paymentStatus === "refunded") && (
                        <>
                          <Button
                            type="button"
                            variant="glass"
                            size="sm"
                            className="min-h-[40px]"
                            onClick={() => handleOpenReceipt(row)}
                          >
                            <FileText className="h-3.5 w-3.5" />
                            View Receipt
                          </Button>
                          <Button
                            type="button"
                            variant="neon"
                            size="sm"
                            className="min-h-[40px]"
                            disabled={downloadingRef === row.reference}
                            onClick={() => void handleDownloadPdf(row.reference)}
                          >
                            <Download className="h-3.5 w-3.5" />
                            {downloadingRef === row.reference ? "PDF…" : "PDF"}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <div className="mt-6 flex items-center gap-2 border-t border-glass-border pt-4 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4 shrink-0 text-electric" />
          <span>
            Orders remain in &ldquo;Awaiting Delivery&rdquo; or &ldquo;Processing&rdquo; until
            verified Free City staff confirm in-game fulfillment.
          </span>
        </div>
      </div>

      <ReceiptViewerModal
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        user={user}
        reference={selectedReceiptRef}
        initialReceipt={selectedReceiptObj}
      />
    </section>
  );
}
