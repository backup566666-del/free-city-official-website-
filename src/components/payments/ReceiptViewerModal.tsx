import type { User } from "firebase/auth";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  Mail,
  MessageSquare,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatFirestoreDate } from "@/lib/firebase";
import { downloadReceiptPdfClient, fetchReceiptByReference } from "@/lib/payments-client";
import {
  DELIVERY_SLA_NOTICE,
  formatDeliveryCountdown,
  resolvePaymentPlayerId,
  type DiscordDmDeliveryStatus,
  type EmailDeliveryStatus,
  type OrderDeliveryStatus,
  type PaymentReceiptRecord,
} from "@/lib/topup-system";
import { cn } from "@/lib/utils";

type ReceiptViewerModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: User;
  reference: string | null;
  initialReceipt?: PaymentReceiptRecord | null;
  receiptPathPrefix?: string;
};

function deliveryStatusTone(status: OrderDeliveryStatus): string {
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

function emailDeliveryLabel(status: EmailDeliveryStatus): { label: string; tone: string } {
  switch (status) {
    case "sent":
      return { label: "Sent to Member Email", tone: "text-emerald-300" };
    case "failed":
      return { label: "Email Delivery Failed", tone: "text-destructive" };
    case "pending_config":
      return { label: "Email Delivery Queued", tone: "text-amber-300" };
    default:
      return { label: "Queued", tone: "text-muted-foreground" };
  }
}

function dmDeliveryLabel(status: DiscordDmDeliveryStatus): { label: string; tone: string } {
  switch (status) {
    case "sent":
      return { label: "Sent via Free City Bot DM", tone: "text-emerald-300" };
    case "dm_disabled":
      return { label: "Discord DMs Disabled by User", tone: "text-amber-300" };
    case "not_linked":
      return { label: "Discord Not Linked", tone: "text-muted-foreground" };
    case "not_configured":
      return { label: "Discord DM Unavailable", tone: "text-amber-300" };
    case "failed":
      return { label: "Discord DM Failed", tone: "text-destructive" };
    default:
      return { label: "Queued", tone: "text-muted-foreground" };
  }
}

export function ReceiptViewerModal({
  open,
  onOpenChange,
  user,
  reference,
  initialReceipt = null,
  receiptPathPrefix = "/api/payments/receipts",
}: ReceiptViewerModalProps) {
  const [receipt, setReceipt] = useState<PaymentReceiptRecord | null>(initialReceipt);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [open]);

  useEffect(() => {
    setReceipt(initialReceipt);
  }, [initialReceipt, reference]);

  useEffect(() => {
    if (!open || !reference) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchReceiptByReference(user, reference, receiptPathPrefix)
      .then((fresh) => {
        if (!cancelled) {
          setReceipt(fresh);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load official receipt.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, receiptPathPrefix, reference, user]);

  async function handleRefresh() {
    if (!reference) return;
    setLoading(true);
    setError(null);
    try {
      const fresh = await fetchReceiptByReference(user, reference, receiptPathPrefix);
      setReceipt(fresh);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not refresh receipt.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDownloadPdf() {
    const targetRef = receipt?.paymentReference ?? reference;
    if (!targetRef) return;
    setDownloadingPdf(true);
    try {
      await downloadReceiptPdfClient(user, targetRef, receiptPathPrefix);
      toast.success(`Downloaded PDF receipt for ${targetRef}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not download PDF receipt.");
    } finally {
      setDownloadingPdf(false);
    }
  }

  const emailMeta = receipt ? emailDeliveryLabel(receipt.emailStatus) : null;
  const dmMeta = receipt ? dmDeliveryLabel(receipt.discordDmStatus) : null;
  const countdownText = receipt
    ? formatDeliveryCountdown(receipt.deliveryDeadline, receipt.deliveryStatus, nowMs)
    : "";
  const resolvedReceiptPlayer = receipt
    ? resolvePaymentPlayerId({
        freeCityPlayerId: receipt.freeCityPlayerId,
        discordUserId: receipt.discordUserId,
        userId: receipt.userId,
      })
    : { id: null, isPermanent: false };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass z-[60] max-h-[92vh] max-w-2xl overflow-y-auto border-glass-border bg-background/95 p-5 text-foreground sm:rounded-3xl sm:p-7">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pr-6">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
                <ReceiptText className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.28em] text-amber-300">
                  Official Payment Receipt
                </p>
                <DialogTitle className="mt-0.5 font-display text-2xl font-black uppercase tracking-wide text-foreground">
                  {receipt?.paymentReference ?? reference ?? "Free City Receipt"}
                </DialogTitle>
              </div>
            </div>
          </div>
          <DialogDescription className="pt-1 text-sm text-muted-foreground">
            Official Free City purchase record with permanent Free City Player Identity and 24-hour
            fulfillment tracking.
          </DialogDescription>
        </DialogHeader>

        {loading && !receipt ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-electric" />
            Loading official receipt…
          </div>
        ) : error && !receipt ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">{error}</p>
              <p className="mt-1 text-xs text-zinc-300">
                Official receipts are generated automatically as soon as Paystack confirms payment.
              </p>
            </div>
          </div>
        ) : receipt ? (
          <div className="space-y-5">
            {/* Highlighted Total & Status Strip */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/10 via-black/45 to-neon/10 p-5 sm:flex-row sm:items-center">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">
                  Amount Paid
                </p>
                <p className="mt-1 font-display text-3xl font-black text-amber-300 tabular-nums">
                  {receipt.formattedAmount}{" "}
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    ({receipt.currency})
                  </span>
                </p>
                <p className="mt-1 text-xs text-zinc-200">{receipt.itemPurchased}</p>
              </div>

              <div className="space-y-1 sm:text-right">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Payment &amp; Delivery
                </p>
                <p className="flex items-center gap-1.5 text-sm font-extrabold text-electric sm:justify-end">
                  {receipt.paymentStatus === "SUCCESSFUL" && <CheckCircle2 className="h-4 w-4" />}
                  {receipt.paymentStatus === "FAILED" || receipt.paymentStatus === "REFUNDED" ? (
                    <XCircle className="h-4 w-4 text-destructive" />
                  ) : null}
                  {receipt.paymentStatus}
                </p>
                <p className={cn("text-xs font-bold", deliveryStatusTone(receipt.deliveryStatus))}>
                  {receipt.deliveryStatus} · {countdownText}
                </p>
              </div>
            </div>

            {/* Identity & Transaction Details Grid */}
            <dl className="grid gap-3 rounded-2xl border border-glass-border bg-white/[0.02] p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Receipt ID
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-foreground">
                  {receipt.receiptId}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Order ID
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-foreground">
                  {receipt.orderId}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  {resolvedReceiptPlayer.isPermanent
                    ? "Permanent Free City Player ID"
                    : "Provisional Payment UID"}
                </dt>
                <dd className="mt-1 font-mono text-sm font-bold text-electric">
                  {resolvedReceiptPlayer.id ?? "Pending"}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  In-Game Account ID
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-foreground">
                  {receipt.inGameAccountId}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Discord Identity
                </dt>
                <dd className="mt-1 font-mono text-xs text-foreground">
                  {receipt.discordUserId
                    ? `${receipt.discordUsername ? `@${receipt.discordUsername} · ` : ""}${receipt.discordUserId}`
                    : "Not linked"}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Member Email
                </dt>
                <dd className="mt-1 truncate text-xs font-semibold text-foreground">
                  {receipt.memberEmail}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Payment Method
                </dt>
                <dd className="mt-1 text-xs font-semibold text-foreground">
                  {receipt.paymentMethodLabel}
                  {receipt.providerChannel ? ` (${receipt.providerChannel})` : ""}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Issued / Verified Timestamp
                </dt>
                <dd className="mt-1 text-xs text-foreground tabular-nums">
                  {formatFirestoreDate(receipt.verifiedAt ?? receipt.issuedAt)}
                </dd>
              </div>
            </dl>

            {/* 24-Hour Fulfillment SLA & Evidence */}
            <div className="rounded-2xl border border-glass-border bg-white/[0.02] p-4 text-xs">
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <div className="space-y-1">
                  <p className="font-bold uppercase tracking-[0.14em] text-foreground">
                    Fulfillment SLA Notice
                  </p>
                  <p className="leading-relaxed text-zinc-300">
                    {receipt.deliveryNotice || DELIVERY_SLA_NOTICE}
                  </p>
                  {receipt.deliveryDeadline && receipt.deliveryStatus !== "Delivered" && (
                    <p className="font-mono text-[11px] text-amber-300 tabular-nums">
                      24-Hour Deadline: {formatFirestoreDate(receipt.deliveryDeadline)} (
                      {countdownText})
                    </p>
                  )}
                  {receipt.deliveredAt && (
                    <p className="font-semibold text-emerald-300 tabular-nums">
                      Delivered on {formatFirestoreDate(receipt.deliveredAt)}
                      {receipt.deliveryEvidence ? ` · Evidence: ${receipt.deliveryEvidence}` : ""}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* 3-Channel Receipt Dispatch Telemetry */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                Receipt Delivery Channels
              </p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-glass-border bg-white/[0.02] p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <FileText className="h-3.5 w-3.5 text-electric" /> Web &amp; PDF
                  </div>
                  <p className="mt-1 font-semibold text-emerald-300">Ready for Download</p>
                </div>

                <div className="rounded-xl border border-glass-border bg-white/[0.02] p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Mail className="h-3.5 w-3.5 text-amber-300" /> Email Receipt
                  </div>
                  <p className={cn("mt-1 font-semibold", emailMeta?.tone)}>{emailMeta?.label}</p>
                </div>

                <div className="rounded-xl border border-glass-border bg-white/[0.02] p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <MessageSquare className="h-3.5 w-3.5 text-electric" /> Discord DM
                  </div>
                  <p className={cn("mt-1 font-semibold", dmMeta?.tone)}>{dmMeta?.label}</p>
                  {receipt.discordDmStatus === "dm_disabled" && (
                    <p className="mt-0.5 text-[11px] text-amber-200/90">
                      Enable &ldquo;Allow direct messages from server members&rdquo; to receive bot
                      DMs.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Footer Controls */}
            <div className="flex flex-col-reverse gap-2.5 border-t border-glass-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-electric" />
                <span>Official Free City Receipt</span>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <Button
                  type="button"
                  variant="glass"
                  size="default"
                  className="min-h-[42px]"
                  disabled={loading}
                  onClick={() => void handleRefresh()}
                >
                  <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
                  Refresh
                </Button>
                <Button
                  type="button"
                  variant="neon"
                  size="default"
                  className="min-h-[42px]"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadPdf()}
                >
                  {downloadingPdf ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {downloadingPdf ? "Generating PDF…" : "Download PDF Receipt"}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
