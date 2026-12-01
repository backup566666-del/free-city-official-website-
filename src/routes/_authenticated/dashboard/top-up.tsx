import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDown,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Crown,
  Gamepad2,
  LifeBuoy,
  Lock,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Wallet,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import fcCoinArtwork from "@/assets/images/freecity_gold_black_coin_1794923702387.jpg";
import topupHeroBanner from "@/assets/images/freecity_topup_hero_banner_1794923702142.jpg";
import { TopUpCheckoutModal } from "@/components/payments/TopUpCheckoutModal";
import { ReceiptViewerModal } from "@/components/payments/ReceiptViewerModal";
import { DiscordButton } from "@/components/site/DiscordButton";
import { Button } from "@/components/ui/button";
import { fetchDiscordConnectionFromApi, syncDiscordConnection } from "@/lib/discord-client";
import {
  auth,
  fetchDiscordConnection,
  fetchMemberPaymentTransactions,
  fetchMemberPlayerIdentity,
  formatFirestoreDate,
  isAdminUser,
  type PaymentTransactionDoc,
} from "@/lib/firebase";
import {
  formatPaymentMethodLabel,
  formatPriceMinor,
  getPackagesForCurrency,
  type PaymentTransactionSummary,
  type PricedTopUpPackage,
} from "@/lib/payments";
import {
  checkGooglePayEligibility,
  fetchMemberTransactionsFromApi,
  fetchPaymentConfig,
  verifyTopUpPayment,
  type GooglePayEligibility,
} from "@/lib/payments-client";
import {
  DELIVERY_SLA_NOTICE,
  formatDeliveryCountdown,
  resolvePaymentPlayerId,
  toIsoStringMaybe,
  type OrderDeliveryStatus,
} from "@/lib/topup-system";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/top-up")({
  head: () => ({
    meta: [
      { title: "Free City RP In-Game Top-Up — Member Dashboard — Free City Organization" },
      {
        name: "description",
        content:
          "Official Free City RP In-Game FC Top-Up bundles in Naira, powered by server-verified Paystack Checkout with Google Pay support.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: GameTopUpPage,
});

type InfoTab = "security" | "readiness" | "support";

function transactionStatusDisplay(status: PaymentTransactionDoc["status"]): {
  label: "Pending" | "Successful" | "Failed" | "Refunded";
  tone: string;
} {
  if (status === "successful") return { label: "Successful", tone: "text-electric" };
  if (status === "refunded") return { label: "Refunded", tone: "text-amber-300" };
  if (status === "failed") return { label: "Failed", tone: "text-destructive" };
  return { label: "Pending", tone: "text-amber-300" };
}

function deliveryBadgeText(
  deliveryStatus: PaymentTransactionDoc["deliveryStatus"],
  orderDeliveryStatus?: OrderDeliveryStatus,
  deliveryDeadline?: string,
  nowMs = Date.now(),
): string {
  if (orderDeliveryStatus === "Delivered" || deliveryStatus === "delivered") {
    return "Delivered in-game";
  }
  if (orderDeliveryStatus === "Processing") {
    return `Processing · ${formatDeliveryCountdown(deliveryDeadline, "Processing", nowMs)}`;
  }
  if (orderDeliveryStatus === "Awaiting Delivery" || deliveryStatus === "awaiting_game_ledger") {
    return `Awaiting Delivery · ${formatDeliveryCountdown(deliveryDeadline, "Awaiting Delivery", nowMs)}`;
  }
  if (orderDeliveryStatus === "Refunded") {
    return "Refunded";
  }
  if (orderDeliveryStatus === "Failed" || deliveryStatus === "not_applicable") {
    return "Not credited";
  }
  return "Pending payment verification";
}

function GameTopUpPage() {
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<InfoTab>("security");
  const [syncing, setSyncing] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [coinArtFailed, setCoinArtFailed] = useState(false);

  // Payment selection sheet / register state
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<PricedTopUpPackage | null>(null);
  const [inspectingTx, setInspectingTx] = useState<PaymentTransactionSummary | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptRef, setReceiptRef] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [optimisticTxs, setOptimisticTxs] = useState<Record<string, PaymentTransactionSummary>>({});
  const handledCallbackRef = useRef<string | null>(null);

  const [googlePayEligibility, setGooglePayEligibility] = useState<GooglePayEligibility>({
    status: "awaiting_merchant_config",
    eligible: false,
    reason: "Checking Paystack Google Pay configuration…",
  });

  const isVerified = user.emailVerified === true;
  const isAdmin = isAdminUser(user);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const connectionQuery = useQuery({
    queryKey: ["discord-connection", user.uid],
    enabled: isVerified,
    queryFn: async () => {
      const dbConn = await fetchDiscordConnection(user.uid).catch(() => null);
      if (dbConn?.discordUserId) return dbConn;
      const apiRes = await fetchDiscordConnectionFromApi(user);
      return apiRes?.connection ?? dbConn;
    },
  });

  const playerIdentityQuery = useQuery({
    queryKey: ["player-identity", user.uid],
    enabled: isVerified,
    queryFn: async () => {
      const dbIdentity = await fetchMemberPlayerIdentity(user.uid).catch(() => null);
      if (dbIdentity?.freeCityPlayerId) return dbIdentity;
      const apiRes = await fetchDiscordConnectionFromApi(user);
      return apiRes?.identity ?? dbIdentity;
    },
  });

  const paymentConfigQuery = useQuery({
    queryKey: ["payments-config", user.uid],
    enabled: isVerified,
    queryFn: () => fetchPaymentConfig(user),
  });

  const transactionsQuery = useQuery({
    queryKey: ["payment-transactions", user.uid],
    enabled: isVerified,
    queryFn: async () => {
      const [firestoreItems, serverItems] = await Promise.all([
        fetchMemberPaymentTransactions(user.uid).catch(() => []),
        fetchMemberTransactionsFromApi(user).catch(() => []),
      ]);
      const byRef = new Map<string, PaymentTransactionDoc | PaymentTransactionSummary>();
      for (const item of firestoreItems) byRef.set(item.reference, item);
      for (const item of serverItems) byRef.set(item.reference, item);
      return Array.from(byRef.values()).sort(
        (a, b) => Date.parse(String(b.createdAt)) - Date.parse(String(a.createdAt)),
      );
    },
  });

  const paymentConfig = paymentConfigQuery.data ?? null;
  const currency = paymentConfig?.currency ?? "NGN";
  const packages = useMemo(
    () => paymentConfig?.packages ?? getPackagesForCurrency(currency),
    [paymentConfig?.packages, currency],
  );

  // Official Google Pay Web API v2.0 isReadyToPay() availability check
  useEffect(() => {
    if (!paymentConfig) return;
    let cancelled = false;
    void checkGooglePayEligibility({
      gatewayMerchantId: paymentConfig.googlePay.gatewayMerchantId,
      googleMerchantId: paymentConfig.googlePay.merchantId,
      environment: paymentConfig.googlePay.environment,
      currency: paymentConfig.currency,
    }).then((result) => {
      if (!cancelled) {
        setGooglePayEligibility(result);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [paymentConfig]);

  // Verify returned Paystack Checkout callback query (?reference=... or ?trxref=...) server-side
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const returnedRef = (params.get("reference") || params.get("trxref") || "").trim();
    if (!returnedRef || handledCallbackRef.current === returnedRef) return;
    handledCallbackRef.current = returnedRef;

    void (async () => {
      try {
        const res = await verifyTopUpPayment(user, returnedRef);
        setOptimisticTxs((prev) => ({
          ...prev,
          [res.transaction.reference]: res.transaction,
        }));
        await queryClient.invalidateQueries({ queryKey: ["payment-transactions", user.uid] });
        if (res.transaction.status === "successful") {
          toast.success(
            `Payment ${res.transaction.reference} confirmed. Your FC pack is queued for in-game delivery.`,
          );
        } else if (res.transaction.status === "failed") {
          toast.error(`Payment ${res.transaction.reference} failed or was cancelled.`);
        } else {
          toast.info(`Payment ${res.transaction.reference} is still pending confirmation.`);
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Could not verify returned payment reference.",
        );
      } finally {
        const cleanUrl = `${window.location.pathname}${window.location.hash}`;
        window.history.replaceState({}, "", cleanUrl);
      }
    })();
  }, [queryClient, user]);

  async function handleRefreshStatus() {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setSyncing(true);
    try {
      const result = await syncDiscordConnection(currentUser);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["discord-connection", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["player-identity", user.uid] }),
      ]);
      if (result.botSyncStatus === "synced") {
        toast.success("Account and Free City supporter status refreshed.");
      } else {
        toast.info("Discord status refreshed.");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not refresh account status right now.",
      );
    } finally {
      setSyncing(false);
    }
  }

  function handleOpenBuyNow(pkg: PricedTopUpPackage) {
    setSelectedPackage(pkg);
    setInspectingTx(null);
    setModalOpen(true);
  }

  function handleInspectTransaction(tx: PaymentTransactionDoc | PaymentTransactionSummary) {
    const matchedPkg: PricedTopUpPackage = packages.find((item) => item.id === tx.packageId) ?? {
      id: tx.packageId,
      name: tx.packageName,
      fcAmount: tx.fcAmount,
      bonusFc: 0,
      summary: "Recorded Free City RP top-up transaction.",
      currency: tx.currency,
      amountMinor: tx.amountMinor,
      formattedPrice: formatPriceMinor(tx.amountMinor, tx.currency),
    };
    const deliveryDeadlineIso = toIsoStringMaybe(tx.deliveryDeadline);
    setSelectedPackage(matchedPkg);
    setInspectingTx({
      reference: tx.reference,
      userId: tx.userId,
      ...(tx.discordUserId ? { discordUserId: tx.discordUserId } : {}),
      ...(tx.freeCityPlayerId ? { freeCityPlayerId: tx.freeCityPlayerId } : {}),
      ...(tx.inGameAccountId ? { inGameAccountId: tx.inGameAccountId } : {}),
      ...(tx.orderId ? { orderId: tx.orderId } : {}),
      ...(tx.receiptId ? { receiptId: tx.receiptId } : {}),
      ...(tx.orderDeliveryStatus ? { orderDeliveryStatus: tx.orderDeliveryStatus } : {}),
      ...(deliveryDeadlineIso ? { deliveryDeadline: deliveryDeadlineIso } : {}),
      email: tx.email,
      packageId: tx.packageId,
      packageName: tx.packageName,
      fcAmount: tx.fcAmount,
      amountMinor: tx.amountMinor,
      currency: tx.currency,
      playerIdentifier: tx.playerIdentifier,
      paymentMethod: tx.paymentMethod,
      provider: tx.provider,
      ...(tx.providerChannel ? { providerChannel: tx.providerChannel } : {}),
      status: tx.status,
      deliveryStatus: tx.deliveryStatus,
      createdAt: String(tx.createdAt),
      updatedAt: String(tx.updatedAt),
      ...(tx.verifiedAt ? { verifiedAt: String(tx.verifiedAt) } : {}),
    });
    setModalOpen(true);
  }

  function handleOpenReceipt(reference: string) {
    setReceiptRef(reference);
    setReceiptOpen(true);
  }

  function handleTransactionUpdated(tx: PaymentTransactionSummary) {
    setOptimisticTxs((prev) => ({ ...prev, [tx.reference]: tx }));
    void queryClient.invalidateQueries({ queryKey: ["payment-transactions", user.uid] });
  }

  async function handleVerifyRow(reference: string) {
    setVerifyingRef(reference);
    try {
      const res = await verifyTopUpPayment(user, reference);
      handleTransactionUpdated(res.transaction);
      if (res.transaction.status === "successful") {
        toast.success(`Paystack confirmed ${reference}.`);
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

  function scrollToPackages() {
    document.getElementById("fc-packages")?.scrollIntoView({ behavior: "smooth" });
  }

  const connection = connectionQuery.data ?? null;
  const resolvedPlayer = resolvePaymentPlayerId({
    freeCityPlayerId:
      playerIdentityQuery.data?.freeCityPlayerId ?? connection?.freeCityPlayerId ?? null,
    discordUserId: connection?.discordUserId,
    userId: user.uid,
  });
  const freeCityPlayerId = resolvedPlayer.id;
  const isPermanentPlayerId = resolvedPlayer.isPermanent;
  const isDiscordLinked = Boolean(connection);
  const isGuildMember = connection?.guildStatus === "member";

  const transactions = useMemo(() => {
    const byRef = new Map<string, PaymentTransactionDoc | PaymentTransactionSummary>();
    for (const item of transactionsQuery.data ?? []) {
      byRef.set(item.reference, item);
    }
    for (const [ref, opt] of Object.entries(optimisticTxs)) {
      byRef.set(ref, opt);
    }
    return Array.from(byRef.values());
  }, [transactionsQuery.data, optimisticTxs]);

  const premiumLabel = !connection
    ? "Discord not connected"
    : typeof connection.premiumActive === "boolean"
      ? connection.premiumActive
        ? connection.premiumTier
          ? `Active · ${connection.premiumTier}`
          : "Active"
        : "Standard"
      : connection.vipStatus || "Standard";

  return (
    <section className="space-y-8 pb-12">
      {/* 1. Large Free City RP In-Game Top-Up Banner */}
      <div className="animate-fade-up glass relative overflow-hidden rounded-3xl border border-glass-border">
        <div className="relative min-h-[340px] w-full sm:min-h-[380px] lg:min-h-[410px]">
          {!bannerFailed ? (
            <img
              src={topupHeroBanner}
              alt="Free City RP gold and black coins stacked inside an obsidian and violet-lit vault"
              referrerPolicy="no-referrer"
              onError={() => setBannerFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_70%_35%,_rgba(245,158,11,0.22),_rgba(124,58,237,0.32)_45%,_rgba(10,6,18,0.98)_80%)]">
              <Coins className="h-24 w-24 text-amber-300/40" />
            </div>
          )}

          {/* Measured contrast scrim preserving gold coin details on the right while keeping text crisp */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/75 to-black/35 lg:bg-gradient-to-r lg:from-background/95 lg:via-background/80 lg:to-black/25"
          />

          <div className="relative z-10 flex h-full min-h-[340px] flex-col justify-between p-6 sm:min-h-[380px] sm:p-8 lg:min-h-[410px] lg:max-w-2xl lg:p-10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.38em] text-amber-300">
                Official Free City RP Vault
              </p>
              <h1 className="hero-title mt-3 text-balance font-display text-3xl font-black uppercase leading-[0.95] text-foreground sm:text-5xl">
                Free City RP In-Game Top-Up
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-zinc-200 sm:text-base">
                Purchase official Free City Cash (FC) bundles priced in Nigerian Naira. Checkout
                supports Nigerian cards, bank transfer, USSD, and Google Pay where available.
              </p>
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Button
                type="button"
                variant="neon"
                size="xl"
                className="min-h-[44px] w-full whitespace-nowrap sm:w-auto"
                onClick={scrollToPackages}
              >
                <Coins className="h-4 w-4" />
                Browse 8 FC Packages
                <ArrowDown className="h-4 w-4" />
              </Button>
              {isDiscordLinked ? (
                <Button
                  type="button"
                  variant="glass"
                  size="xl"
                  className="min-h-[44px] w-full whitespace-nowrap sm:w-auto"
                  onClick={handleRefreshStatus}
                  disabled={syncing}
                >
                  <RefreshCw className={syncing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                  {syncing ? "Syncing…" : `Synced · @${connection?.username}`}
                </Button>
              ) : (
                <Button
                  asChild
                  variant="glass"
                  size="xl"
                  className="min-h-[44px] w-full whitespace-nowrap sm:w-auto"
                >
                  <Link to="/dashboard">Link Discord Account</Link>
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Account & Gateway Telemetry Strip */}
        <dl className="grid grid-cols-1 divide-y divide-glass-border border-t border-glass-border bg-background/85 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-5">
          <div className="p-4 sm:px-6">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-gold">
              {isPermanentPlayerId ? "Free City Player ID" : "Provisional Payment UID"}
            </dt>
            <dd className="mt-1 truncate font-mono text-sm font-bold text-foreground tabular-nums">
              {freeCityPlayerId ?? "Pending"}
            </dd>
          </div>
          <div className="p-4 sm:px-6">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Member Account
            </dt>
            <dd className="mt-1 truncate text-sm font-semibold text-foreground">
              {user.email ?? "Signed in"}
            </dd>
          </div>
          <div className="p-4 sm:px-6">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Discord Link
            </dt>
            <dd className="mt-1 truncate text-sm font-semibold text-foreground tabular-nums">
              {isVerified && connectionQuery.isPending
                ? "Checking…"
                : connection
                  ? `@${connection.username} · ${connection.discordUserId}`
                  : "Not linked (optional)"}
            </dd>
          </div>
          <div className="p-4 sm:px-6">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              VIP Status
            </dt>
            <dd className="mt-1 truncate text-sm font-semibold text-foreground">
              {isVerified && connectionQuery.isPending ? "Checking…" : premiumLabel}
            </dd>
          </div>
          <div className="p-4 sm:px-6">
            <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Delivery Guarantee
            </dt>
            <dd className="mt-1 text-sm font-semibold text-electric">Within 24 Hours</dd>
          </div>
        </dl>
      </div>

      {/* 2. All Eight Official FC Packages */}
      <div id="fc-packages" className="animate-fade-up space-y-5 scroll-mt-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.35em] text-amber-300">
              Official FC Bundles
            </p>
            <h2 className="mt-1.5 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground sm:text-3xl">
              Select Your Free City Cash Pack
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
              All bundles are priced in{" "}
              <strong className="text-foreground">
                {currency === "NGN" ? "Nigerian Naira (NGN)" : currency}
              </strong>
              . Tap <strong className="text-foreground">BUY NOW</strong> to pay via Card, Bank
              Transfer, Bank, or USSD through protected checkout.
            </p>
          </div>
          <p className="text-xs font-semibold text-muted-foreground tabular-nums">
            {packages.length} Official Packages · 24h Delivery
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {packages.map((pkg) => {
            const isHighlighted = pkg.id === "fc_20000" || pkg.id === "fc_500000";
            return (
              <article
                key={pkg.id}
                className={cn(
                  "glass group flex flex-col justify-between rounded-3xl border p-5 transition-transform duration-200 hover:-translate-y-0.5",
                  isHighlighted
                    ? "border-amber-400/50 bg-gradient-to-b from-amber-500/[0.06] via-background/70 to-neon/[0.06] hover:border-amber-300/80"
                    : "border-glass-border bg-white/[0.02] hover:border-electric/60",
                )}
              >
                <div>
                  {/* Top coin artwork + clean unboxed tier metadata */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-amber-400/40 bg-black/80 shadow-md">
                      {!coinArtFailed ? (
                        <img
                          src={fcCoinArtwork}
                          alt={`${pkg.fcAmount.toLocaleString()} Free City RP gold and black coin`}
                          referrerPolicy="no-referrer"
                          onError={() => setCoinArtFailed(true)}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-amber-500/25 to-black text-amber-300">
                          <Coins className="h-8 w-8" />
                        </div>
                      )}
                    </div>

                    <div className="text-right">
                      {pkg.badge ? (
                        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">
                          {pkg.badge}
                        </p>
                      ) : (
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                          Free City RP
                        </p>
                      )}
                      <p className="mt-1 font-display text-2xl font-black tracking-tight text-foreground tabular-nums">
                        {pkg.fcAmount.toLocaleString()} <span className="text-amber-300">FC</span>
                      </p>
                    </div>
                  </div>

                  <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                    {pkg.summary}
                  </p>
                </div>

                <div className="mt-5 border-t border-glass-border pt-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      Price
                    </span>
                    <span className="font-display text-2xl font-black text-amber-300 tabular-nums">
                      {pkg.formattedPrice}
                    </span>
                  </div>

                  <Button
                    type="button"
                    variant="neon"
                    size="lg"
                    className="mt-4 min-h-[44px] w-full text-sm font-black tracking-[0.16em]"
                    onClick={() => handleOpenBuyNow(pkg)}
                  >
                    BUY NOW
                  </Button>
                </div>
              </article>
            );
          })}
        </div>

        {/* Supported Nigerian Paystack Hosted Checkout Channels Strip */}
        <div className="glass grid gap-4 rounded-3xl border border-glass-border p-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-start gap-3">
            <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-electric" />
            <div>
              <p className="text-sm font-semibold text-foreground">Debit &amp; Credit Cards</p>
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">
                Visa, Mastercard, and Verve processed securely via Paystack Hosted Checkout.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <p className="text-sm font-semibold text-foreground">Bank Transfer</p>
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">
                One-time Paystack transfer account number generated per order with automatic
                confirmation.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-electric" />
            <div>
              <p className="text-sm font-semibold text-foreground">Pay with Bank</p>
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">
                Direct Nigerian bank account payment with automatic payment confirmation.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <p className="text-sm font-semibold text-foreground">USSD Payment</p>
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">
                Instant USSD bank shortcode checkout on Android and mobile browsers.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Member Payment Register */}
      <div className="animate-fade-up glass rounded-3xl border border-glass-border p-6 md:p-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2.5 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground">
              <ReceiptText className="h-6 w-6 text-electric" /> Member Payment Register
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Records your permanent Free City Player ID, sequential transaction reference, Naira
              amount, official receipt, and 24-hour delivery status. {DELIVERY_SLA_NOTICE}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="glass" size="default" className="min-h-[42px] shrink-0">
              <Link to="/dashboard/transactions">Full History &amp; Receipts</Link>
            </Button>
            {isAdmin && (
              <Button asChild variant="gold" size="default" className="min-h-[42px] shrink-0">
                <Link to="/dashboard/admin-orders">Admin Delivery Queue</Link>
              </Button>
            )}
            <Button
              type="button"
              variant="glass"
              size="default"
              className="min-h-[42px] shrink-0"
              onClick={() =>
                void queryClient.invalidateQueries({ queryKey: ["payment-transactions", user.uid] })
              }
            >
              <RefreshCw className="h-4 w-4" /> Refresh Register
            </Button>
          </div>
        </div>

        {isVerified && transactionsQuery.isPending && transactions.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">Loading your payment register…</p>
        ) : transactions.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-glass-border bg-white/[0.02] p-6 text-sm text-muted-foreground">
            No transactions recorded yet. Select any FC pack above and tap{" "}
            <strong className="text-foreground">BUY NOW</strong> to receive an official payment
            reference and receipt.
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {transactions.map((tx) => {
              const st = transactionStatusDisplay(tx.status);
              return (
                <div
                  key={tx.reference}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-glass-border bg-white/[0.02] p-4 md:flex-row md:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-display text-lg font-bold uppercase tracking-wide text-foreground tabular-nums">
                        {tx.fcAmount.toLocaleString()} FC
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {tx.reference}
                      </span>
                      {(tx.freeCityPlayerId || freeCityPlayerId) && (
                        <span className="font-mono text-xs font-semibold text-electric">
                          {tx.freeCityPlayerId ?? freeCityPlayerId}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      In-Game ID:{" "}
                      <strong className="text-foreground">
                        {tx.inGameAccountId ?? tx.playerIdentifier}
                      </strong>
                      {tx.discordUserId ? ` · Discord ID ${tx.discordUserId}` : ""} ·{" "}
                      {formatPaymentMethodLabel(tx.paymentMethod)} ·{" "}
                      {formatFirestoreDate(tx.createdAt)}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Delivery:{" "}
                      {deliveryBadgeText(
                        tx.deliveryStatus,
                        tx.orderDeliveryStatus,
                        toIsoStringMaybe(tx.deliveryDeadline),
                        nowMs,
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 md:justify-end">
                    <div className="text-left md:text-right">
                      <p className="font-display text-lg font-extrabold text-amber-300 tabular-nums">
                        {formatPriceMinor(tx.amountMinor, tx.currency)}
                      </p>
                      <p className={cn("flex items-center gap-1 text-xs font-bold", st.tone)}>
                        {tx.status === "successful" && <CheckCircle2 className="h-3.5 w-3.5" />}
                        {(tx.status === "failed" || tx.status === "refunded") && (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {tx.status === "pending" && <Clock className="h-3.5 w-3.5" />}
                        {st.label}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {(tx.status === "successful" || tx.status === "refunded") && (
                        <Button
                          type="button"
                          variant="neon"
                          size="sm"
                          className="min-h-[40px]"
                          onClick={() => handleOpenReceipt(tx.reference)}
                        >
                          Receipt / PDF
                        </Button>
                      )}
                      {tx.status === "pending" && (
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          className="min-h-[40px]"
                          disabled={verifyingRef === tx.reference}
                          onClick={() => void handleVerifyRow(tx.reference)}
                        >
                          <RefreshCw
                            className={
                              verifyingRef === tx.reference
                                ? "h-3.5 w-3.5 animate-spin"
                                : "h-3.5 w-3.5"
                            }
                          />
                          {verifyingRef === tx.reference ? "Verifying…" : "Verify"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => handleInspectTransaction(tx)}
                      >
                        Details
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Payment Security & Support Information Section */}
      <div className="animate-fade-up glass rounded-3xl border border-glass-border p-6 md:p-8">
        <div
          role="tablist"
          aria-label="Payment security and support information"
          className="inline-flex w-full flex-wrap gap-1.5 rounded-2xl border border-glass-border bg-background/50 p-1.5 sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "security"}
            onClick={() => setActiveTab("security")}
            className={cn(
              "min-h-[44px] flex-1 cursor-pointer rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] whitespace-nowrap transition-colors sm:flex-none",
              activeTab === "security"
                ? "bg-neon/25 text-foreground shadow-neon"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Payment Security
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "readiness"}
            onClick={() => setActiveTab("readiness")}
            className={cn(
              "min-h-[44px] flex-1 cursor-pointer rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] whitespace-nowrap transition-colors sm:flex-none",
              activeTab === "readiness"
                ? "bg-neon/25 text-foreground shadow-neon"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Account Readiness
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "support"}
            onClick={() => setActiveTab("support")}
            className={cn(
              "min-h-[44px] flex-1 cursor-pointer rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] whitespace-nowrap transition-colors sm:flex-none",
              activeTab === "support"
                ? "bg-neon/25 text-foreground shadow-neon"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Support &amp; Delivery
          </button>
        </div>

        {activeTab === "security" && (
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-glass-border p-5">
              <div className="flex items-center gap-2 text-electric">
                <Lock className="h-5 w-5 shrink-0" />
                <h3 className="font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
                  Protected Checkout &amp; Pricing
                </h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                All FC package prices are fixed in Naira and protected throughout checkout. Official
                totals cannot be altered during payment.
              </p>
            </div>
            <div className="rounded-2xl border border-glass-border p-5">
              <div className="flex items-center gap-2 text-electric">
                <ShieldCheck className="h-5 w-5 shrink-0" />
                <h3 className="font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
                  Automatic Payment Verification
                </h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Every transaction is confirmed directly with the payment provider before your order
                is marked paid and an official receipt is issued.
              </p>
            </div>
            <div className="rounded-2xl border border-glass-border p-5">
              <div className="flex items-center gap-2 text-amber-300">
                <Coins className="h-5 w-5 shrink-0" />
                <h3 className="font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
                  Guaranteed In-Game Fulfillment
                </h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Confirmed purchases are queued immediately with your permanent Free City Player ID
                and fulfilled in-game within 24 hours.
              </p>
            </div>
          </div>
        )}

        {activeTab === "readiness" && (
          <div className="mt-6 space-y-3">
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-glass-border p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-electric" />
                <div>
                  <p className="font-semibold text-foreground">Account Security</p>
                  <p className="text-xs text-muted-foreground">
                    Signed in as {user.email ?? "verified member"}
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold uppercase tracking-[0.16em] text-electric">
                Ready
              </span>
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-glass-border p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                {paymentConfig?.providerConfigured ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-electric" />
                ) : (
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                )}
                <div>
                  <p className="font-semibold text-foreground">Store Checkout</p>
                  <p className="text-xs text-muted-foreground">
                    {paymentConfig?.providerConfigured
                      ? `Active · Ready for ${paymentConfig.currency} Card, Bank Transfer & USSD checkout`
                      : "Checkout is temporarily unavailable. Please check back shortly."}
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  "text-xs font-bold uppercase tracking-[0.16em]",
                  paymentConfig?.providerConfigured ? "text-electric" : "text-muted-foreground",
                )}
              >
                {paymentConfig?.providerConfigured ? "Active" : "Unavailable"}
              </span>
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-glass-border p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                {isDiscordLinked ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-electric" />
                ) : (
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                )}
                <div>
                  <p className="font-semibold text-foreground">Discord Identity Linking</p>
                  <p className="text-xs text-muted-foreground">
                    {connection
                      ? `Linked @${connection.username} (ID ${connection.discordUserId})${isGuildMember ? " · Guild Verified" : ""}`
                      : "Recommended so your Discord ID is automatically attached to payment receipts."}
                  </p>
                </div>
              </div>
              {isDiscordLinked ? (
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-electric">
                  Linked
                </span>
              ) : (
                <Link
                  to="/dashboard"
                  className="text-xs font-bold uppercase tracking-[0.16em] text-electric underline-offset-4 hover:underline"
                >
                  Connect Discord
                </Link>
              )}
            </div>
          </div>
        )}

        {activeTab === "support" && (
          <div className="mt-6 flex flex-col justify-between gap-6 rounded-2xl border border-glass-border p-5 md:flex-row md:items-center">
            <div className="max-w-2xl space-y-2">
              <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                Need Top-Up Verification or Receipt Assistance?
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Share your transaction reference (for example{" "}
                <code className="text-foreground">FC_...</code>) in an official Free City Discord
                support ticket. Staff will never ask for your card PIN or Google password, and
                payments are only processed through official website checkout.
              </p>
            </div>
            <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
              <DiscordButton className="min-h-[44px] whitespace-nowrap">
                Join Official Discord
              </DiscordButton>
              <Button asChild variant="glass" size="lg" className="min-h-[44px] whitespace-nowrap">
                <Link to="/dashboard/support">Open Support Guide</Link>
              </Button>
            </div>
          </div>
        )}

        {/* Quick Related Member Routes */}
        <div className="mt-8 grid gap-3 border-t border-glass-border pt-6 sm:grid-cols-3">
          <Link
            to="/dashboard/vip"
            className="flex min-h-[60px] items-center gap-3 rounded-2xl border border-glass-border p-4 transition-colors hover:border-neon/60 hover:bg-white/5"
          >
            <Crown className="h-5 w-5 shrink-0 text-electric" />
            <div>
              <p className="font-semibold text-foreground">VIP Membership</p>
              <p className="text-xs text-muted-foreground">Check synced Premium &amp; AI tier</p>
            </div>
          </Link>
          <Link
            to="/dashboard/game"
            className="flex min-h-[60px] items-center gap-3 rounded-2xl border border-glass-border p-4 transition-colors hover:border-neon/60 hover:bg-white/5"
          >
            <Gamepad2 className="h-5 w-5 shrink-0 text-electric" />
            <div>
              <p className="font-semibold text-foreground">Game Installation</p>
              <p className="text-xs text-muted-foreground">Launch &amp; setup guidance</p>
            </div>
          </Link>
          <Link
            to="/dashboard/support"
            className="flex min-h-[60px] items-center gap-3 rounded-2xl border border-glass-border p-4 transition-colors hover:border-neon/60 hover:bg-white/5"
          >
            <LifeBuoy className="h-5 w-5 shrink-0 text-electric" />
            <div>
              <p className="font-semibold text-foreground">Support</p>
              <p className="text-xs text-muted-foreground">Ask staff in official Discord</p>
            </div>
          </Link>
        </div>
      </div>

      {/* Checkout / Payment Selection Sheet */}
      <TopUpCheckoutModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        user={user}
        selectedPackage={selectedPackage}
        config={paymentConfig}
        googlePayEligibility={googlePayEligibility}
        initialTransaction={inspectingTx}
        linkedDiscordUserId={connection?.discordUserId ?? null}
        freeCityPlayerId={freeCityPlayerId}
        defaultPlayerIdentifier={
          connection?.globalName || connection?.username || freeCityPlayerId || ""
        }
        onTransactionUpdated={handleTransactionUpdated}
        onOpenReceipt={handleOpenReceipt}
      />

      <ReceiptViewerModal
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        user={user}
        reference={receiptRef}
      />
    </section>
  );
}
