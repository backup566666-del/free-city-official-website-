import type { User } from "firebase/auth";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Crown,
  ExternalLink,
  FileText,
  Globe2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import fcCoinArtwork from "@/assets/images/freecity_gold_black_coin_1794923702387.jpg";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ALL_ACTIVE_PAYMENT_METHOD_IDS,
  formatPriceMinor,
  validatePlayerIdentifier,
  type ActivePaymentMethodId,
  type PaymentTransactionSummary,
  type PricedTopUpPackage,
  type PublicPaymentConfig,
} from "@/lib/payments";
import {
  downloadReceiptPdfClient,
  initiateTopUpPayment,
  isSafePaystackHostedUrl,
  launchPaystackHostedCheckout,
  verifyTopUpPayment,
  type GooglePayEligibility,
} from "@/lib/payments-client";
import { DELIVERY_SLA_NOTICE, resolvePaymentPlayerId } from "@/lib/topup-system";
import { cn } from "@/lib/utils";

type TopUpCheckoutModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: User;
  selectedPackage: PricedTopUpPackage | null;
  config: PublicPaymentConfig | null;
  googlePayEligibility: GooglePayEligibility;
  initialTransaction?: PaymentTransactionSummary | null;
  linkedDiscordUserId?: string | null;
  freeCityPlayerId?: string | null;
  defaultPlayerIdentifier?: string;
  onTransactionUpdated: (tx: PaymentTransactionSummary) => void;
  onOpenReceipt?: (reference: string) => void;
};

function statusLabel(status: PaymentTransactionSummary["status"] | null): {
  label: "Pending" | "Successful" | "Failed" | "Refunded";
  tone: string;
} {
  if (status === "successful") {
    return { label: "Successful", tone: "text-electric" };
  }
  if (status === "refunded") {
    return { label: "Refunded", tone: "text-amber-300" };
  }
  if (status === "failed") {
    return { label: "Failed", tone: "text-destructive" };
  }
  return { label: "Pending", tone: "text-amber-300" };
}

function deliveryStatusText(
  status: PaymentTransactionSummary["deliveryStatus"] | null,
  isVipSubscription: boolean,
  orderDeliveryStatus?: PaymentTransactionSummary["orderDeliveryStatus"],
): string {
  if (orderDeliveryStatus === "Delivered" || status === "delivered") {
    return "Delivered to Free City character";
  }
  if (orderDeliveryStatus === "Processing") {
    return `Processing in-game fulfillment · ${DELIVERY_SLA_NOTICE}`;
  }
  if (orderDeliveryStatus === "Refunded") {
    return "Order refunded";
  }
  if (orderDeliveryStatus === "Failed") {
    return "Order marked failed / cancelled";
  }
  switch (status) {
    case "awaiting_game_ledger":
      return isVipSubscription
        ? `Payment verified — VIP membership recorded; awaiting manual/staff in-game fulfillment (${DELIVERY_SLA_NOTICE})`
        : `Payment verified — queued for manual/staff in-game delivery (${DELIVERY_SLA_NOTICE})`;
    case "not_applicable":
      return "Not credited";
    default:
      return "Awaiting payment confirmation";
  }
}

function getSelectedMethodGuide(
  method: ActivePaymentMethodId,
  formattedAmount: string,
  currency: string,
  googlePayReason: string,
): {
  title: string;
  buttonLabel: string;
  summary: string;
  accountNote: string;
  channelsList: string[];
} {
  const isNgn = currency === "NGN";
  switch (method) {
    case "paystack_ussd_mobile":
      return {
        title: isNgn ? "Bank Transfer & USSD (Paystack)" : "Bank Transfer, USSD & Mobile Money",
        buttonLabel: `Pay ${formattedAmount} via Transfer / USSD`,
        summary: isNgn
          ? `You are about to pay ${formattedAmount} (${currency}) via Bank Transfer or USSD on Paystack Hosted Checkout (Card & Bank also available).`
          : `You are about to pay ${formattedAmount} (${currency}) via Bank Transfer, USSD, or Mobile Money on Paystack.`,
        accountNote: `Your one-time Bank Account Number and Bank Name for this ${formattedAmount} transfer are generated securely on Paystack Hosted Checkout — transfer the exact ${formattedAmount} amount shown before the timer expires.`,
        channelsList: isNgn
          ? ["Bank Transfer", "USSD", "Card", "Bank"]
          : ["Bank Transfer", "USSD", "Mobile Money"],
      };
    case "paystack_all":
      return {
        title: isNgn ? "All Nigerian Paystack Channels" : "All Paystack Channels · Auto-Detect",
        buttonLabel: `Pay ${formattedAmount} (All Paystack Channels)`,
        summary: isNgn
          ? `Pay ${formattedAmount} (${currency}) with every supported Nigerian Paystack Hosted Checkout option: Card, Bank Transfer, Bank Account, and USSD.`
          : `You are about to pay ${formattedAmount} (${currency}) using any payment channel enabled on Paystack.`,
        accountNote: `Choose Card on Paystack Hosted Checkout to enter card details, or choose Bank Transfer / USSD to view your temporary ${formattedAmount} Paystack bank account number.`,
        channelsList: isNgn
          ? ["Card", "Bank Transfer", "Bank", "USSD"]
          : ["Card", "Bank Transfer", "Bank", "USSD"],
      };
    case "paystack_google_pay":
      return {
        title: "Google Pay via Paystack",
        buttonLabel: `Pay ${formattedAmount} with Google Pay`,
        summary: `You are about to pay ${formattedAmount} (${currency}) through Paystack with Google Pay and Card channels enabled.`,
        accountNote: googlePayReason,
        channelsList: ["Google Pay", "Card"],
      };
    default:
      return {
        title: "Card & Bank (Paystack)",
        buttonLabel: `Pay ${formattedAmount} · Card & Bank`,
        summary: isNgn
          ? `You are about to pay ${formattedAmount} (${currency}) securely on Paystack Hosted Checkout with Card, Bank Transfer, Bank, and USSD enabled.`
          : `You are about to pay ${formattedAmount} (${currency}) securely through Paystack Hosted Checkout.`,
        accountNote: `Enter your Visa, Mastercard, or Verve card details on Paystack Hosted Checkout—or switch tabs to Bank Transfer or USSD for a one-time account number for ${formattedAmount}.`,
        channelsList: isNgn
          ? ["Card", "Bank Transfer", "Bank", "USSD"]
          : ["Card", "Bank", "Bank Transfer"],
      };
  }
}

export function TopUpCheckoutModal({
  open,
  onOpenChange,
  user,
  selectedPackage,
  config,
  googlePayEligibility,
  initialTransaction = null,
  linkedDiscordUserId = null,
  freeCityPlayerId = null,
  defaultPlayerIdentifier = "",
  onTransactionUpdated,
  onOpenReceipt,
}: TopUpCheckoutModalProps) {
  const enabledMethods = useMemo<ActivePaymentMethodId[]>(() => {
    const raw = config?.enabledMethods;
    const base = raw && raw.length > 0 ? raw : [...ALL_ACTIVE_PAYMENT_METHOD_IDS];
    const googlePayReady =
      Boolean(config?.googlePay?.gatewayMerchantIdConfigured) && googlePayEligibility.eligible;
    const filtered = base.filter((method) => method !== "paystack_google_pay" || googlePayReady);
    return filtered.length > 0
      ? filtered
      : ["paystack_card_bank", "paystack_all", "paystack_ussd_mobile"];
  }, [
    config?.enabledMethods,
    config?.googlePay?.gatewayMerchantIdConfigured,
    googlePayEligibility.eligible,
  ]);

  const [playerIdentifier, setPlayerIdentifier] = useState(defaultPlayerIdentifier);
  const [paymentMethod, setPaymentMethod] = useState<ActivePaymentMethodId>("paystack_card_bank");
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [coinImgFailed, setCoinImgFailed] = useState(false);
  const [checkoutStepError, setCheckoutStepError] = useState<string | null>(null);
  const [hostedCheckoutUrl, setHostedCheckoutUrl] = useState<string | null>(null);
  const [activeTransaction, setActiveTransaction] = useState<PaymentTransactionSummary | null>(
    initialTransaction,
  );

  const recordedDiscordId =
    activeTransaction?.discordUserId ?? initialTransaction?.discordUserId ?? linkedDiscordUserId;
  const resolvedIdentity = resolvePaymentPlayerId({
    freeCityPlayerId: activeTransaction?.freeCityPlayerId ?? freeCityPlayerId,
    discordUserId: activeTransaction?.discordUserId ?? recordedDiscordId,
    userId: user.uid,
  });
  const resolvedFreeCityPlayerId = resolvedIdentity.id;
  const isPermanentFreeCityId = resolvedIdentity.isPermanent;

  useEffect(() => {
    if (!open) {
      setConfirmOpen(false);
      return;
    }
    setConfirmOpen(false);
    setCheckoutStepError(null);
    setHostedCheckoutUrl(null);
    setActiveTransaction(initialTransaction);
    if (initialTransaction?.playerIdentifier) {
      setPlayerIdentifier(initialTransaction.playerIdentifier);
      setPaymentMethod(initialTransaction.paymentMethod);
    } else {
      const preferredIdentifier = defaultPlayerIdentifier || resolvedFreeCityPlayerId || "";
      if (preferredIdentifier) {
        setPlayerIdentifier((curr) => {
          if (!curr) return preferredIdentifier;
          if (isPermanentFreeCityId && /^FC-UID-/i.test(curr) && preferredIdentifier !== curr) {
            return preferredIdentifier;
          }
          return curr;
        });
      }
    }
  }, [
    open,
    initialTransaction,
    defaultPlayerIdentifier,
    resolvedFreeCityPlayerId,
    isPermanentFreeCityId,
  ]);

  useEffect(() => {
    if (
      !activeTransaction &&
      enabledMethods.length > 0 &&
      !enabledMethods.includes(paymentMethod)
    ) {
      setPaymentMethod(enabledMethods[0]!);
    }
  }, [activeTransaction, enabledMethods, paymentMethod]);

  const activePkg = selectedPackage;
  if (!activePkg) return null;

  const isVipPackage =
    activePkg.packageType === "vip_subscription" ||
    activeTransaction?.catalogType === "vip_subscription" ||
    activePkg.id.startsWith("vip_");

  const canInitiateOnServer = Boolean(config?.providerConfigured);
  const cleanPlayerId = validatePlayerIdentifier(playerIdentifier);
  const currentStatus = activeTransaction ? statusLabel(activeTransaction.status) : null;
  const activeCurrency = activeTransaction?.currency ?? config?.currency ?? activePkg.currency;
  const formattedPaymentAmount = activeTransaction
    ? formatPriceMinor(activeTransaction.amountMinor, activeTransaction.currency)
    : activePkg.formattedPrice;
  const methodGuide = getSelectedMethodGuide(
    paymentMethod,
    formattedPaymentAmount,
    activeCurrency,
    googlePayEligibility.reason,
  );

  async function runServerVerification(reference: string) {
    setVerifying(true);
    setCheckoutStepError(null);
    try {
      const verified = await verifyTopUpPayment(user, reference);
      setActiveTransaction(verified.transaction);
      onTransactionUpdated(verified.transaction);

      if (verified.transaction.status === "successful") {
        setHostedCheckoutUrl(null);
        toast.success(
          `Paystack verified ${verified.transaction.reference}. Recorded in register awaiting game delivery.`,
        );
      } else if (verified.transaction.status === "failed") {
        toast.error("Paystack reported this transaction as failed or cancelled.");
      } else {
        toast.info("Transaction is still pending confirmation from Paystack.");
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not verify Paystack transaction status.";
      setCheckoutStepError(message);
      toast.error(message);
    } finally {
      setVerifying(false);
    }
  }

  function handleRequestConfirmation(e: React.FormEvent) {
    e.preventDefault();
    if (!activePkg) return;
    setCheckoutStepError(null);

    if (!cleanPlayerId) {
      setCheckoutStepError("Enter your Free City Player ID or in-game username (2–64 characters).");
      return;
    }

    if (!canInitiateOnServer) {
      setCheckoutStepError("Store checkout is temporarily unavailable. Please try again shortly.");
      return;
    }

    setConfirmOpen(true);
  }

  async function executePaystackInitialization() {
    if (!activePkg || !cleanPlayerId || !canInitiateOnServer || submitting) return;
    setCheckoutStepError(null);
    setConfirmOpen(false);
    setSubmitting(true);

    // When embedded inside an iframe (such as AI Studio preview or mobile in-app webviews),
    // open a blank tab synchronously on click so Android Chrome / iOS / desktop browsers allow
    // navigating to Paystack Hosted Checkout once initialization finishes.
    const inIframe = typeof window !== "undefined" && window.self !== window.top;
    const preOpenedPopup =
      inIframe && typeof window !== "undefined"
        ? window.open("about:blank", "paystack_checkout")
        : null;

    try {
      const initiated = await initiateTopUpPayment(user, {
        packageId: activePkg.id,
        playerIdentifier: cleanPlayerId,
        paymentMethod,
      });

      setActiveTransaction(initiated.transaction);
      const safeHosted = isSafePaystackHostedUrl(initiated.authorizationUrl);
      if (safeHosted) {
        setHostedCheckoutUrl(safeHosted);
      }
      onTransactionUpdated(initiated.transaction);

      const launchRes = await launchPaystackHostedCheckout({
        accessCode: initiated.accessCode,
        authorizationUrl: initiated.authorizationUrl,
        popupWindow: preOpenedPopup,
        onSuccess: (returnedRef) => {
          void runServerVerification(returnedRef || initiated.reference);
        },
        onCancel: () => {
          toast.info(
            `Checkout closed for ${initiated.reference}. Complete payment via hosted checkout or verify status anytime.`,
          );
        },
        onError: (msg) => {
          setCheckoutStepError(msg);
          toast.error(msg);
        },
        onFallbackUrlAvailable: (safeUrl) => {
          setHostedCheckoutUrl(safeUrl);
        },
        onBeforeNavigate: () => {
          onOpenChange(false);
        },
      });
      if (!launchRes.navigated && launchRes.hostedUrl) {
        toast.success(
          `Paystack Hosted Checkout ready for ${initiated.reference}. Tap "Open Paystack Checkout" below to complete payment.`,
        );
      }
    } catch (err) {
      if (preOpenedPopup && !preOpenedPopup.closed) {
        try {
          preOpenedPopup.close();
        } catch {
          // Ignore cross-origin close errors
        }
      }
      const msg = err instanceof Error ? err.message : "Could not initiate Paystack payment.";
      setCheckoutStepError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  const isDisabledMethodSelect = Boolean(activeTransaction) || submitting;

  return (
    <>
      <Dialog
        open={open && !confirmOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !confirmOpen) {
            onOpenChange(false);
          }
        }}
      >
        <DialogContent className="glass z-[55] max-h-[92vh] max-w-2xl overflow-y-auto border-glass-border bg-background/95 p-5 text-foreground sm:rounded-3xl sm:p-7">
          <DialogHeader>
            <div className="flex items-center gap-3.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl border border-amber-400/35 bg-black/70">
                {isVipPackage ? (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-purple-600/30 via-amber-500/20 to-black text-amber-300">
                    <Crown className="h-7 w-7" />
                  </div>
                ) : !coinImgFailed ? (
                  <img
                    src={fcCoinArtwork}
                    alt="Free City RP gold and black coin"
                    referrerPolicy="no-referrer"
                    onError={() => setCoinImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-amber-500/20 to-black text-amber-300">
                    <Coins className="h-7 w-7" />
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.28em] text-amber-300">
                  {isVipPackage
                    ? "Free City VIP Titans Register"
                    : "Free City RP Payment Selection"}
                </p>
                <DialogTitle className="mt-0.5 font-display text-2xl font-black uppercase tracking-wide text-foreground tabular-nums">
                  {isVipPackage ? activePkg.name : `${activePkg.fcAmount.toLocaleString()} FC`} ·{" "}
                  <span className="text-amber-300">
                    {activeTransaction
                      ? formatPriceMinor(activeTransaction.amountMinor, activeTransaction.currency)
                      : activePkg.formattedPrice}
                    {isVipPackage ? "/month" : ""}
                  </span>
                </DialogTitle>
              </div>
            </div>
            <DialogDescription className="pt-1 text-sm text-muted-foreground">
              {isVipPackage
                ? "Official Free City checkout. Your VIP Titans membership activates automatically once payment is confirmed, with in-game perks delivered within 24 hours."
                : "Official Free City checkout. Confirmed purchases are automatically queued for in-game delivery within 24 hours."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRequestConfirmation} className="mt-2 space-y-5">
            {/* Member Identity + Exact Package & Payment Amount Summary */}
            <dl className="grid gap-3 rounded-2xl border border-glass-border bg-white/[0.02] p-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Amount to Pay
                </dt>
                <dd className="mt-1 text-base font-black text-amber-300 tabular-nums">
                  {formattedPaymentAmount}
                  {isVipPackage ? "/month" : ""}{" "}
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    ({activeCurrency})
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Item Selected
                </dt>
                <dd className="mt-1 truncate text-sm font-semibold text-foreground">
                  {isVipPackage ? activePkg.name : `${activePkg.fcAmount.toLocaleString()} FC Pack`}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Member Account (Gmail)
                </dt>
                <dd className="mt-1 truncate text-sm font-semibold text-foreground">
                  {user.email ?? "Verified member"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  {isPermanentFreeCityId
                    ? "Permanent Free City Player ID"
                    : "Provisional Payment UID (Until Discord Links)"}
                </dt>
                <dd className="mt-1 truncate font-mono text-xs font-bold text-electric tabular-nums">
                  {resolvedFreeCityPlayerId ?? "Pending"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Discord ID (Linked)
                </dt>
                <dd className="mt-1 truncate font-mono text-xs text-foreground tabular-nums">
                  {recordedDiscordId ?? "Not linked (provisional UID active)"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Transaction Reference
                </dt>
                <dd className="mt-1 break-all font-mono text-xs text-foreground">
                  {activeTransaction ? activeTransaction.reference : "Generated when you continue"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Payment Status &amp; Currency
                </dt>
                <dd className="mt-1 flex items-center gap-1.5 text-sm font-bold">
                  {activeTransaction ? (
                    <>
                      {activeTransaction.status === "successful" && (
                        <CheckCircle2 className="h-4 w-4 text-electric" />
                      )}
                      {(activeTransaction.status === "failed" ||
                        activeTransaction.status === "refunded") && (
                        <XCircle className="h-4 w-4 text-destructive" />
                      )}
                      {activeTransaction.status === "pending" && (
                        <Clock className="h-4 w-4 text-amber-300" />
                      )}
                      <span className={currentStatus?.tone}>{currentStatus?.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        ({activeTransaction.currency})
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">Ready ({activeCurrency})</span>
                  )}
                </dd>
              </div>
            </dl>

            {/* Delivery Status Disclosure */}
            {activeTransaction && (
              <div className="rounded-2xl border border-glass-border bg-white/[0.02] px-4 py-3 text-xs text-muted-foreground">
                <span className="font-bold uppercase tracking-[0.14em] text-foreground">
                  Delivery Register:{" "}
                </span>
                {deliveryStatusText(
                  activeTransaction.deliveryStatus,
                  isVipPackage,
                  activeTransaction.orderDeliveryStatus,
                )}
              </div>
            )}

            {isVipPackage && activePkg.benefits && activePkg.benefits.length > 0 && (
              <div className="rounded-2xl border border-glass-border bg-white/[0.02] px-4 py-3 text-xs text-muted-foreground">
                <span className="font-bold uppercase tracking-[0.14em] text-foreground">
                  Included Tier Assets:{" "}
                </span>
                {activePkg.benefits.join(" · ")}
              </div>
            )}

            {/* Free City In-Game Account ID Input (distinct from permanent FC-{DISCORD_USER_ID}) */}
            <div className="space-y-2">
              <Label
                htmlFor="fc-player-id"
                className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground"
              >
                Free City Player ID or Character Name *
              </Label>
              <Input
                id="fc-player-id"
                type="text"
                required
                maxLength={64}
                disabled={Boolean(activeTransaction) || submitting}
                value={playerIdentifier}
                onChange={(e) => setPlayerIdentifier(e.target.value)}
                placeholder="e.g. Marcus_Vance or in-game account ID"
                className="h-11 rounded-xl border-glass-border bg-background/80 text-foreground placeholder:text-muted-foreground/60"
              />
              <p className="text-xs text-muted-foreground">
                Your in-game character/account identifier. Stored separately alongside your
                permanent{" "}
                <span className="font-mono text-foreground">
                  {resolvedFreeCityPlayerId ?? "Free City Player ID"}
                </span>{" "}
                identity and Discord ID.
              </p>
            </div>

            {/* Payment Method Selection + Side-by-Side Payment Breakdown */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-200">
                  Select Paystack Payment Method ({activeCurrency})
                </p>
                {activeTransaction && (
                  <span className="text-[11px] font-medium text-amber-300">
                    Locked for reference {activeTransaction.reference}
                  </span>
                )}
              </div>
              <div className="grid gap-3 md:grid-cols-[1.2fr_0.95fr] md:items-start">
                <div
                  role="radiogroup"
                  aria-label="Select Paystack payment method"
                  className="grid gap-2.5"
                >
                  {enabledMethods.includes("paystack_card_bank") && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={paymentMethod === "paystack_card_bank"}
                      aria-labelledby="method-title-paystack_card_bank"
                      aria-describedby="method-desc-paystack_card_bank"
                      data-method-id="paystack_card_bank"
                      disabled={isDisabledMethodSelect}
                      onClick={() => setPaymentMethod("paystack_card_bank")}
                      className={cn(
                        "relative z-10 flex min-h-[56px] w-full cursor-pointer touch-manipulation select-none items-start justify-between gap-3 rounded-2xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric disabled:cursor-not-allowed disabled:opacity-70",
                        paymentMethod === "paystack_card_bank"
                          ? "border-electric bg-electric/15 ring-2 ring-electric/40 shadow-[0_0_24px_rgba(56,189,248,0.2)]"
                          : "border-white/20 bg-white/[0.05] hover:border-electric/70 hover:bg-white/[0.08]",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                            paymentMethod === "paystack_card_bank"
                              ? "border-electric bg-electric"
                              : "border-zinc-400 bg-transparent",
                          )}
                        >
                          {paymentMethod === "paystack_card_bank" && (
                            <span className="h-1.5 w-1.5 rounded-full bg-background" />
                          )}
                        </span>
                        <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-electric" />
                        <div>
                          <p
                            id="method-title-paystack_card_bank"
                            className="font-semibold text-white"
                          >
                            Pay with Card &amp; Bank (Paystack)
                          </p>
                          <p
                            id="method-desc-paystack_card_bank"
                            className="mt-1 text-xs leading-relaxed text-zinc-200"
                          >
                            Visa, Mastercard, Verve, Bank Account, Bank Transfer &amp; USSD for{" "}
                            <span className="font-semibold text-amber-300">
                              {formattedPaymentAmount}
                            </span>
                            .
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.12em]",
                          paymentMethod === "paystack_card_bank"
                            ? "bg-electric/25 text-electric"
                            : "bg-white/10 text-zinc-200",
                        )}
                      >
                        {paymentMethod === "paystack_card_bank" ? "Selected" : "Primary"}
                      </span>
                    </button>
                  )}

                  {enabledMethods.includes("paystack_all") && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={paymentMethod === "paystack_all"}
                      aria-labelledby="method-title-paystack_all"
                      aria-describedby="method-desc-paystack_all"
                      data-method-id="paystack_all"
                      disabled={isDisabledMethodSelect}
                      onClick={() => setPaymentMethod("paystack_all")}
                      className={cn(
                        "relative z-10 flex min-h-[56px] w-full cursor-pointer touch-manipulation select-none items-start justify-between gap-3 rounded-2xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric disabled:cursor-not-allowed disabled:opacity-70",
                        paymentMethod === "paystack_all"
                          ? "border-electric bg-electric/15 ring-2 ring-electric/40 shadow-[0_0_24px_rgba(56,189,248,0.2)]"
                          : "border-white/20 bg-white/[0.05] hover:border-electric/70 hover:bg-white/[0.08]",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                            paymentMethod === "paystack_all"
                              ? "border-electric bg-electric"
                              : "border-zinc-400 bg-transparent",
                          )}
                        >
                          {paymentMethod === "paystack_all" && (
                            <span className="h-1.5 w-1.5 rounded-full bg-background" />
                          )}
                        </span>
                        <Globe2 className="mt-0.5 h-5 w-5 shrink-0 text-electric" />
                        <div>
                          <p id="method-title-paystack_all" className="font-semibold text-white">
                            All Paystack Channels · Auto-Detect
                          </p>
                          <p
                            id="method-desc-paystack_all"
                            className="mt-1 text-xs leading-relaxed text-zinc-200"
                          >
                            Card, Bank Transfer, Bank Account &amp; USSD on Paystack Hosted Checkout
                            for{" "}
                            <span className="font-semibold text-amber-300">
                              {formattedPaymentAmount}
                            </span>
                            .
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.12em]",
                          paymentMethod === "paystack_all"
                            ? "bg-electric/25 text-electric"
                            : "bg-white/10 text-zinc-200",
                        )}
                      >
                        {paymentMethod === "paystack_all" ? "Selected" : "All 4"}
                      </span>
                    </button>
                  )}

                  {enabledMethods.includes("paystack_ussd_mobile") && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={paymentMethod === "paystack_ussd_mobile"}
                      aria-labelledby="method-title-paystack_ussd_mobile"
                      aria-describedby="method-desc-paystack_ussd_mobile"
                      data-method-id="paystack_ussd_mobile"
                      disabled={isDisabledMethodSelect}
                      onClick={() => setPaymentMethod("paystack_ussd_mobile")}
                      className={cn(
                        "relative z-10 flex min-h-[56px] w-full cursor-pointer touch-manipulation select-none items-start justify-between gap-3 rounded-2xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric disabled:cursor-not-allowed disabled:opacity-70",
                        paymentMethod === "paystack_ussd_mobile"
                          ? "border-electric bg-electric/15 ring-2 ring-electric/40 shadow-[0_0_24px_rgba(56,189,248,0.2)]"
                          : "border-white/20 bg-white/[0.05] hover:border-electric/70 hover:bg-white/[0.08]",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                            paymentMethod === "paystack_ussd_mobile"
                              ? "border-electric bg-electric"
                              : "border-zinc-400 bg-transparent",
                          )}
                        >
                          {paymentMethod === "paystack_ussd_mobile" && (
                            <span className="h-1.5 w-1.5 rounded-full bg-background" />
                          )}
                        </span>
                        <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                        <div>
                          <p
                            id="method-title-paystack_ussd_mobile"
                            className="font-semibold text-white"
                          >
                            {activeCurrency === "NGN"
                              ? "Bank Transfer & USSD (Paystack)"
                              : "Bank Transfer, USSD & Mobile Money"}
                          </p>
                          <p
                            id="method-desc-paystack_ussd_mobile"
                            className="mt-1 text-xs leading-relaxed text-zinc-200"
                          >
                            Pay{" "}
                            <span className="font-semibold text-amber-300">
                              {formattedPaymentAmount}
                            </span>{" "}
                            via a one-time Paystack transfer bank account number or USSD shortcode.
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.12em]",
                          paymentMethod === "paystack_ussd_mobile"
                            ? "bg-electric/25 text-electric"
                            : "bg-white/10 text-zinc-200",
                        )}
                      >
                        {paymentMethod === "paystack_ussd_mobile" ? "Selected" : "Instant"}
                      </span>
                    </button>
                  )}

                  {enabledMethods.includes("paystack_google_pay") && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={paymentMethod === "paystack_google_pay"}
                      aria-labelledby="method-title-paystack_google_pay"
                      aria-describedby="method-desc-paystack_google_pay"
                      data-method-id="paystack_google_pay"
                      disabled={isDisabledMethodSelect}
                      onClick={() => setPaymentMethod("paystack_google_pay")}
                      className={cn(
                        "relative z-10 flex min-h-[56px] w-full cursor-pointer touch-manipulation select-none items-start justify-between gap-3 rounded-2xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric disabled:cursor-not-allowed disabled:opacity-70",
                        paymentMethod === "paystack_google_pay"
                          ? "border-electric bg-electric/15 ring-2 ring-electric/40 shadow-[0_0_24px_rgba(56,189,248,0.2)]"
                          : "border-white/20 bg-white/[0.05] hover:border-electric/70 hover:bg-white/[0.08]",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                            paymentMethod === "paystack_google_pay"
                              ? "border-electric bg-electric"
                              : "border-zinc-400 bg-transparent",
                          )}
                        >
                          {paymentMethod === "paystack_google_pay" && (
                            <span className="h-1.5 w-1.5 rounded-full bg-background" />
                          )}
                        </span>
                        <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                        <div>
                          <p
                            id="method-title-paystack_google_pay"
                            className="font-semibold text-white"
                          >
                            Google Pay{" "}
                            <span className="text-xs text-amber-300">(via Paystack)</span>
                          </p>
                          <p
                            id="method-desc-paystack_google_pay"
                            className="mt-1 text-xs leading-relaxed text-zinc-200"
                          >
                            Pay{" "}
                            <span className="font-semibold text-amber-300">
                              {formattedPaymentAmount}
                            </span>{" "}
                            with Google Pay &amp; eligible cards.
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.12em]",
                          paymentMethod === "paystack_google_pay"
                            ? "bg-electric/25 text-electric"
                            : "bg-white/10 text-zinc-200",
                        )}
                      >
                        {paymentMethod === "paystack_google_pay" ? "Selected" : "Eligible"}
                      </span>
                    </button>
                  )}
                </div>

                {/* Right-Side Live Payment Amount & Selected Channel Write-Up */}
                <aside
                  aria-label="Selected payment details"
                  className="space-y-3 rounded-2xl border border-electric/35 bg-gradient-to-b from-neon/10 via-white/[0.03] to-transparent p-4"
                >
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-electric">
                      Payment Summary
                    </p>
                    <p className="mt-1 text-sm font-bold text-foreground">{methodGuide.title}</p>
                  </div>

                  <div className="rounded-xl border border-glass-border bg-black/35 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      Payment Amount
                    </p>
                    <p className="mt-1 font-display text-3xl font-black text-amber-300 tabular-nums">
                      {formattedPaymentAmount}
                      {isVipPackage && (
                        <span className="ml-1 text-sm font-semibold text-muted-foreground">
                          /mo
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-300">
                      {isVipPackage
                        ? `${activePkg.name} · ${activeCurrency}`
                        : `${activePkg.fcAmount.toLocaleString()} FC · ${activeCurrency}`}
                    </p>
                  </div>

                  <div className="space-y-2 text-xs leading-relaxed text-zinc-200">
                    <p>{methodGuide.summary}</p>
                    <div className="rounded-xl border border-glass-border/70 bg-white/[0.03] p-3">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-300">
                        Accepted Payment Methods
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-electric">
                        {methodGuide.channelsList.join(" · ")}
                      </p>
                      <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                        {methodGuide.accountNote}
                      </p>
                    </div>
                  </div>
                </aside>
              </div>
            </div>

            {/* Hosted Checkout Direct Link (works seamlessly inside preview iframes too) */}
            {hostedCheckoutUrl && activeTransaction?.status !== "successful" && (
              <div className="flex flex-col justify-between gap-3 rounded-2xl border border-electric/50 bg-electric/10 p-4 text-xs sm:flex-row sm:items-center">
                <div className="text-zinc-200">
                  <p className="font-bold uppercase tracking-[0.14em] text-electric">
                    Paystack Checkout Session Ready · {formattedPaymentAmount} ({activeCurrency})
                  </p>
                  <p className="mt-1">
                    Paystack&apos;s page shows your card form or generates your temporary Bank
                    Transfer account number for{" "}
                    <strong className="text-amber-300">{formattedPaymentAmount}</strong>. If the
                    inline popup didn&apos;t display clearly, open Hosted Checkout below, then click
                    Verify Payment Status.
                  </p>
                </div>
                <Button asChild variant="neon" size="sm" className="min-h-[40px] shrink-0">
                  <a href={hostedCheckoutUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4" />
                    Open Paystack Checkout ({formattedPaymentAmount})
                  </a>
                </Button>
              </div>
            )}

            {config && !config.providerConfigured && !activeTransaction && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-400/50 bg-amber-500/10 p-3.5 text-xs text-amber-100">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  Paystack live/test server credentials (
                  <code className="font-mono">PAYSTACK_SECRET_KEY</code>) are not configured yet.
                  Add your Paystack secret key in Admin Paystack Settings or server Secrets to
                  initialize live checkouts.
                </span>
              </div>
            )}

            {checkoutStepError && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-destructive/50 bg-destructive/10 p-3.5 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{checkoutStepError}</span>
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-col-reverse gap-3 border-t border-glass-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Lock className="h-3.5 w-3.5 text-electric" />
                <span>Protected Free City Checkout ({activeCurrency})</span>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                {activeTransaction &&
                  (activeTransaction.status === "successful" ||
                    activeTransaction.status === "refunded") && (
                    <Button
                      type="button"
                      variant="neon"
                      size="lg"
                      className="min-h-[44px]"
                      onClick={() => {
                        if (onOpenReceipt) {
                          onOpenChange(false);
                          onOpenReceipt(activeTransaction.reference);
                        } else {
                          void downloadReceiptPdfClient(user, activeTransaction.reference).catch(
                            (err) => {
                              toast.error(
                                err instanceof Error
                                  ? err.message
                                  : "Could not download PDF receipt.",
                              );
                            },
                          );
                        }
                      }}
                    >
                      <FileText className="h-4 w-4" />
                      {onOpenReceipt ? "View Official Receipt" : "Download PDF Receipt"}
                    </Button>
                  )}

                {activeTransaction && activeTransaction.status === "pending" && (
                  <Button
                    type="button"
                    variant="glass"
                    size="lg"
                    className="min-h-[44px]"
                    disabled={verifying}
                    onClick={() => void runServerVerification(activeTransaction.reference)}
                  >
                    <RefreshCw className={verifying ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                    {verifying ? "Verifying…" : "Verify Payment Status"}
                  </Button>
                )}

                {!activeTransaction ? (
                  <Button
                    type="submit"
                    variant="neon"
                    size="lg"
                    className="min-h-[44px]"
                    disabled={submitting || !canInitiateOnServer}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Initiating {formattedPaymentAmount}…
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-4 w-4" />
                        {methodGuide.buttonLabel}
                      </>
                    )}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="glass"
                    size="lg"
                    className="min-h-[44px]"
                    onClick={() => onOpenChange(false)}
                  >
                    Done
                  </Button>
                )}
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={open && confirmOpen}
        onOpenChange={(nextConfirmOpen) => {
          if (!nextConfirmOpen && !submitting) {
            setConfirmOpen(false);
          }
        }}
      >
        <AlertDialogContent className="glass z-[60] max-h-[92vh] max-w-lg overflow-y-auto border-glass-border bg-background/95 p-5 text-foreground sm:rounded-3xl sm:p-7">
          <AlertDialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-electric/40 bg-neon/10 text-electric">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="text-left">
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-electric">
                  Verify Transaction Before Payment
                </p>
                <AlertDialogTitle className="mt-0.5 font-display text-xl font-black uppercase tracking-wide text-foreground">
                  Confirm Payment Details
                </AlertDialogTitle>
              </div>
            </div>
            <AlertDialogDescription className="pt-1 text-left text-sm text-muted-foreground">
              Review the final amount and player details below before Paystack Checkout opens.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/10 via-black/40 to-transparent p-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">
                Final Amount to Pay
              </p>
              <p className="mt-1 font-display text-3xl font-black text-amber-300 tabular-nums">
                {formattedPaymentAmount}
                {isVipPackage && (
                  <span className="ml-1 text-sm font-semibold text-muted-foreground">/month</span>
                )}{" "}
                <span className="font-mono text-xs font-semibold text-muted-foreground">
                  ({activeCurrency})
                </span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {isVipPackage
                  ? `${activePkg.name} · 30-Day VIP Subscription`
                  : `${activePkg.fcAmount.toLocaleString()} FC Coin Pack`}
              </p>
            </div>

            <dl className="grid gap-3 rounded-2xl border border-glass-border bg-white/[0.02] p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  In-Game Account / Character
                </dt>
                <dd className="mt-1 break-all font-mono text-sm font-bold text-foreground">
                  {cleanPlayerId}
                </dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {isPermanentFreeCityId ? "Permanent Free City ID" : "Provisional Payment UID"}
                </dt>
                <dd className="mt-1 break-all font-mono text-sm font-bold text-electric">
                  {resolvedFreeCityPlayerId ?? "Pending"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Member Account
                </dt>
                <dd className="mt-1 truncate text-sm font-semibold text-foreground">
                  {user.email ?? "Verified member"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Payment Method
                </dt>
                <dd className="mt-1 text-sm font-semibold text-foreground">{methodGuide.title}</dd>
                <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {methodGuide.accountNote}
                </dd>
              </div>
            </dl>
          </div>

          <AlertDialogFooter className="mt-2 gap-2.5 sm:justify-between">
            <Button
              type="button"
              variant="glass"
              size="lg"
              className="min-h-[44px]"
              disabled={submitting}
              onClick={() => setConfirmOpen(false)}
            >
              Review / Edit
            </Button>
            <Button
              type="button"
              variant="neon"
              size="lg"
              className="min-h-[44px]"
              disabled={submitting}
              onClick={() => void executePaystackInitialization()}
            >
              <ShieldCheck className="h-4 w-4" />
              Confirm to Pay
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
