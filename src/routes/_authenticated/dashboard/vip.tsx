import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Crown,
  Plane,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import vipBronzeEmblem from "@/assets/images/vip_bronze_emblem_1794924809258.jpg";
import vipGoldEmblem from "@/assets/images/vip_gold_emblem_1794924810342.jpg";
import vipJetEmblem from "@/assets/images/vip_jet_emblem_1794924810849.jpg";
import vipSilverEmblem from "@/assets/images/vip_silver_emblem_1794924809482.jpg";
import vipTitansBanner from "@/assets/images/vip_titans_banner_1794924808889.jpg";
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
  type PaymentTransactionSummary,
  type PricedTopUpPackage,
} from "@/lib/payments";
import {
  checkGooglePayEligibility,
  fetchMemberTransactionsFromApi,
  fetchMemberVipStatus,
  fetchPaymentConfig,
  verifyTopUpPayment,
  type GooglePayEligibility,
} from "@/lib/payments-client";
import {
  formatDeliveryCountdown,
  resolvePaymentPlayerId,
  toIsoStringMaybe,
} from "@/lib/topup-system";
import { cn } from "@/lib/utils";
import {
  getTierActionForMember,
  getVipPackagesForCurrency,
  isVipTitanTierId,
  resolveMemberVipState,
  type PricedVipTitanPackage,
  type VipTierTheme,
} from "@/lib/vip";

export const Route = createFileRoute("/_authenticated/dashboard/vip")({
  head: () => ({
    meta: [
      { title: "Free City VIP Titans — Member Dashboard — Free City Organization" },
      {
        name: "description",
        content:
          "Official Free City VIP Titans monthly memberships: Bronze VIP, Silver VIP, Gold VIP, and Private Jet VIP with server-verified Paystack checkout.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: VipTitansPage,
});

const TIER_ARTWORK: Record<VipTierTheme, string> = {
  bronze: vipBronzeEmblem,
  silver: vipSilverEmblem,
  gold: vipGoldEmblem,
  purple: vipJetEmblem,
};

const TIER_STYLES: Record<
  VipTierTheme,
  {
    card: string;
    activeCard: string;
    emblemFrame: string;
    kicker: string;
    price: string;
    check: string;
    button: string;
  }
> = {
  bronze: {
    card: "border-amber-700/55 bg-gradient-to-br from-[#2a170c]/85 via-background/90 to-[#140d0a]/95 hover:border-amber-500/80",
    activeCard:
      "border-amber-500 bg-gradient-to-br from-[#341c0d]/95 via-background/95 to-[#180e08]/95 shadow-[0_0_32px_-8px_rgba(217,119,6,0.5)]",
    emblemFrame: "border-amber-600/60 bg-[#1a0f08]",
    kicker: "text-amber-400",
    price: "text-amber-300",
    check: "text-amber-400",
    button:
      "border border-amber-500/60 bg-gradient-to-r from-amber-700 via-amber-600 to-amber-500 text-zinc-950 hover:from-amber-600 hover:to-amber-400",
  },
  silver: {
    card: "border-slate-400/45 bg-gradient-to-br from-slate-800/45 via-background/90 to-slate-950/95 hover:border-slate-200/75",
    activeCard:
      "border-slate-200 bg-gradient-to-br from-slate-700/55 via-background/95 to-slate-950/95 shadow-[0_0_32px_-8px_rgba(203,213,225,0.45)]",
    emblemFrame: "border-slate-300/50 bg-slate-950",
    kicker: "text-slate-200",
    price: "text-slate-100",
    check: "text-slate-200",
    button:
      "border border-slate-300/65 bg-gradient-to-r from-slate-300 via-slate-100 to-slate-300 text-slate-950 hover:from-white hover:to-slate-200",
  },
  gold: {
    card: "border-yellow-500/55 bg-gradient-to-br from-[#2d2107]/80 via-background/90 to-[#140f05]/95 hover:border-yellow-300/85",
    activeCard:
      "border-yellow-400 bg-gradient-to-br from-[#3a2a08]/90 via-background/95 to-[#181204]/95 shadow-[0_0_36px_-8px_rgba(250,204,21,0.5)]",
    emblemFrame: "border-yellow-400/65 bg-[#1a1304]",
    kicker: "text-yellow-300",
    price: "text-yellow-300",
    check: "text-yellow-300",
    button:
      "border border-yellow-300/70 bg-gradient-to-r from-yellow-500 via-amber-400 to-yellow-300 text-zinc-950 hover:from-yellow-400 hover:to-yellow-200",
  },
  purple: {
    card: "border-purple-400/60 bg-gradient-to-br from-[#23103b]/85 via-background/90 to-[#120822]/95 hover:border-purple-300/90",
    activeCard:
      "border-purple-400 bg-gradient-to-br from-[#2f1552]/95 via-background/95 to-[#140928]/95 shadow-[0_0_40px_-8px_rgba(168,85,247,0.6)]",
    emblemFrame: "border-purple-400/65 bg-[#140826]",
    kicker: "text-purple-300",
    price: "text-purple-200",
    check: "text-purple-300",
    button:
      "border border-purple-300/60 bg-gradient-to-r from-purple-600 via-fuchsia-500 to-amber-400 text-white hover:from-purple-500 hover:to-amber-300",
  },
};

function txStatusMeta(status: PaymentTransactionDoc["status"]): {
  label: "Pending" | "Successful" | "Failed" | "Refunded";
  tone: string;
} {
  if (status === "successful") return { label: "Successful", tone: "text-electric" };
  if (status === "refunded") return { label: "Refunded", tone: "text-amber-300" };
  if (status === "failed") return { label: "Failed", tone: "text-destructive" };
  return { label: "Pending", tone: "text-amber-300" };
}

function VipTitansPage() {
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [failedEmblems, setFailedEmblems] = useState<Record<string, boolean>>({});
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

  const vipStatusQuery = useQuery({
    queryKey: ["vip-status", user.uid],
    enabled: isVerified,
    queryFn: () => fetchMemberVipStatus(user),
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
  const currency = vipStatusQuery.data?.currency ?? paymentConfig?.currency ?? "NGN";

  const vipPackages = useMemo<PricedVipTitanPackage[]>(
    () => vipStatusQuery.data?.vipPackages ?? getVipPackagesForCurrency(currency),
    [vipStatusQuery.data?.vipPackages, currency],
  );

  const connection = connectionQuery.data ?? null;
  const resolvedPlayer = resolvePaymentPlayerId({
    freeCityPlayerId:
      playerIdentityQuery.data?.freeCityPlayerId ?? connection?.freeCityPlayerId ?? null,
    discordUserId: connection?.discordUserId,
    userId: user.uid,
  });
  const freeCityPlayerId = resolvedPlayer.id;
  const serverSubscription = vipStatusQuery.data?.subscription ?? null;

  // Deterministic VIP state resolved strictly from verified Paystack subscription & Discord Bot data
  const memberVipState = useMemo(
    () =>
      resolveMemberVipState({
        vipSubscription: serverSubscription,
        discordConnection: connection,
      }),
    [serverSubscription, connection],
  );

  // Official Google Pay Web API v2.0 availability check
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

  // Verify Paystack callback (?reference=... or ?trxref=...) server-side before updating membership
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
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["payment-transactions", user.uid] }),
          queryClient.invalidateQueries({ queryKey: ["vip-status", user.uid] }),
        ]);
        if (res.transaction.status === "successful") {
          toast.success(
            `Payment ${res.transaction.reference} verified via Paystack. VIP status updated.`,
          );
        } else if (res.transaction.status === "failed") {
          toast.error(`Payment ${res.transaction.reference} failed or was cancelled.`);
        } else {
          toast.info(`Payment ${res.transaction.reference} is still pending Paystack settlement.`);
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Could not verify returned Paystack reference.",
        );
      } finally {
        const cleanUrl = `${window.location.pathname}${window.location.hash}`;
        window.history.replaceState({}, "", cleanUrl);
      }
    })();
  }, [queryClient, user]);

  async function handleSync() {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setSyncing(true);
    try {
      const result = await syncDiscordConnection(currentUser);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["discord-connection", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["player-identity", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["vip-status", user.uid] }),
      ]);
      if (result.botSyncStatus === "synced") {
        toast.success("VIP subscription and Discord account status refreshed.");
      } else {
        toast.info("Discord and VIP status refreshed.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sync status right now.");
    } finally {
      setSyncing(false);
    }
  }

  function handleSelectVipPackage(pkg: PricedVipTitanPackage) {
    setSelectedPackage(pkg);
    setInspectingTx(null);
    setModalOpen(true);
  }

  function handleInspectTransaction(tx: PaymentTransactionDoc | PaymentTransactionSummary) {
    const matched = vipPackages.find((item) => item.id === tx.packageId);
    const fallbackPkg: PricedTopUpPackage = matched ?? {
      id: tx.packageId,
      name: tx.packageName,
      fcAmount: tx.fcAmount,
      bonusFc: 0,
      summary: "Free City VIP Titans monthly membership transaction.",
      currency: tx.currency,
      amountMinor: tx.amountMinor,
      formattedPrice: formatPriceMinor(tx.amountMinor, tx.currency),
      packageType: "vip_subscription",
      billingInterval: "month",
    };
    const deliveryDeadlineIso = toIsoStringMaybe(tx.deliveryDeadline);
    setSelectedPackage(fallbackPkg);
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
      catalogType: tx.catalogType ?? "vip_subscription",
      ...(tx.vipAction ? { vipAction: tx.vipAction } : {}),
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
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ["payment-transactions", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["vip-status", user.uid] }),
    ]);
  }

  async function handleVerifyRow(reference: string) {
    setVerifyingRef(reference);
    try {
      const res = await verifyTopUpPayment(user, reference);
      handleTransactionUpdated(res.transaction);
      if (res.transaction.status === "successful") {
        toast.success(`Paystack verified ${reference}.`);
      } else if (res.transaction.status === "failed") {
        toast.error(`Paystack reported ${reference} as failed.`);
      } else {
        toast.info(`${reference} is still pending Paystack settlement.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not verify transaction.");
    } finally {
      setVerifyingRef(null);
    }
  }

  const vipTransactions = useMemo(() => {
    const byRef = new Map<string, PaymentTransactionDoc | PaymentTransactionSummary>();
    for (const item of transactionsQuery.data ?? []) {
      if (item.catalogType === "vip_subscription" || isVipTitanTierId(item.packageId)) {
        byRef.set(item.reference, item);
      }
    }
    for (const [ref, opt] of Object.entries(optimisticTxs)) {
      if (opt.catalogType === "vip_subscription" || isVipTitanTierId(opt.packageId)) {
        byRef.set(ref, opt);
      }
    }
    return Array.from(byRef.values());
  }, [transactionsQuery.data, optimisticTxs]);

  const currentTierPackage = memberVipState.currentTier
    ? (vipPackages.find((item) => item.id === memberVipState.currentTier?.id) ?? null)
    : null;

  const isLoadingMembership = isVerified && connectionQuery.isPending && vipStatusQuery.isPending;

  function scrollToPackages() {
    document.getElementById("vip-titans-packages")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <section className="space-y-8 pb-12">
      {/* 1. Free City VIP Titans Cinematic Banner & Active/Expired Membership Bar */}
      <div className="animate-fade-up glass relative overflow-hidden rounded-3xl border border-purple-500/40 shadow-[0_0_50px_-15px_rgba(168,85,247,0.4)]">
        <div className="relative min-h-[340px] w-full sm:min-h-[380px] lg:min-h-[410px]">
          {!bannerFailed ? (
            <img
              src={vipTitansBanner}
              alt="Free City VIP Titans twilight coastal skyline with private jet, penthouse helipad, and yacht in purple and gold lighting"
              referrerPolicy="no-referrer"
              onError={() => setBannerFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_75%_30%,_rgba(250,204,21,0.22),_rgba(147,51,234,0.38)_48%,_rgba(10,6,18,0.98)_82%)]">
              <Crown className="h-24 w-24 text-amber-300/35" />
            </div>
          )}

          {/* Measured scrim keeping left typography at >4.5:1 contrast while letting twilight city art shine */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/75 to-black/35 lg:bg-gradient-to-r lg:from-background/95 lg:via-background/80 lg:to-black/20"
          />

          <div className="relative z-10 flex h-full min-h-[340px] flex-col justify-between p-6 sm:min-h-[380px] sm:p-8 lg:min-h-[410px] lg:max-w-2xl lg:p-10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.38em] text-amber-300">
                Free City VIP Titans
              </p>
              <h1 className="hero-title mt-3 text-balance font-display text-4xl font-black uppercase leading-[0.94] text-foreground sm:text-5xl lg:text-6xl">
                VIP Titans Membership
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-zinc-200 sm:text-base">
                Monthly Free City VIP Titans packages priced in Nigerian Naira. Subscriptions
                activate automatically after checkout.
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
                <Crown className="h-4 w-4" />
                View Titans Packages
                <ArrowDown className="h-4 w-4" />
              </Button>
              {connection ? (
                <Button
                  type="button"
                  variant="glass"
                  size="xl"
                  className="min-h-[44px] w-full whitespace-nowrap sm:w-auto"
                  onClick={() => void handleSync()}
                  disabled={syncing}
                >
                  <RefreshCw className={syncing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                  {syncing ? "Refreshing…" : "Refresh Sync Status"}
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

        {/* Verified Subscription Status Strip (Active / Expired / Standard Member) */}
        <div className="border-t border-glass-border bg-background/90 p-5 sm:p-6 md:p-7">
          {isLoadingMembership ? (
            <p className="text-sm text-muted-foreground">
              Checking your verified VIP Titans subscription status…
            </p>
          ) : memberVipState.status === "active" ? (
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-2 rounded-lg border border-amber-400/70 bg-amber-500/15 px-3 py-1.5 text-xs font-black uppercase tracking-[0.2em] text-amber-200">
                    <ShieldCheck className="h-4 w-4 text-amber-300" />
                    ACTIVE VIP
                  </span>
                  <span className="text-xs font-semibold text-muted-foreground">
                    {memberVipState.source === "paystack_verified"
                      ? "Active Subscription"
                      : "Synced Member Perks"}
                  </span>
                </div>

                <div>
                  <h2 className="font-display text-2xl font-black uppercase tracking-wide text-foreground sm:text-3xl">
                    {memberVipState.displayTierName}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                    {memberVipState.expiresAt
                      ? `Expires ${formatFirestoreDate(memberVipState.expiresAt)}${
                          memberVipState.daysRemaining !== null
                            ? ` · ${memberVipState.daysRemaining} day(s) remaining`
                            : ""
                        }`
                      : "Active verified membership"}
                    {memberVipState.playerIdentifier
                      ? ` · Player: ${memberVipState.playerIdentifier}`
                      : ""}
                  </p>
                </div>

                {memberVipState.currentTier && (
                  <p className="text-xs font-medium text-zinc-200">
                    <span className="font-bold uppercase tracking-[0.14em] text-amber-300">
                      Current Benefits:{" "}
                    </span>
                    {memberVipState.currentTier.benefits.join(" · ")}
                  </p>
                )}

                {memberVipState.inGameDeliveryStatus === "awaiting_game_ledger" && (
                  <p className="text-xs text-muted-foreground">
                    Your VIP membership is active; in-game perks are queued for delivery within 24
                    hours.
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
                {currentTierPackage && (
                  <Button
                    type="button"
                    variant="neon"
                    size="lg"
                    className="min-h-[44px] whitespace-nowrap"
                    onClick={() => handleSelectVipPackage(currentTierPackage)}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Renew {currentTierPackage.name}
                  </Button>
                )}
              </div>
            </div>
          ) : memberVipState.status === "expired" ? (
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-2 rounded-lg border border-destructive/70 bg-destructive/15 px-3 py-1.5 text-xs font-black uppercase tracking-[0.2em] text-red-200">
                    <AlertTriangle className="h-4 w-4 text-destructive" />
                    MEMBERSHIP EXPIRED
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Previous Plan: {memberVipState.displayTierName}
                  </span>
                </div>

                <h2 className="font-display text-2xl font-black uppercase tracking-wide text-foreground">
                  {memberVipState.displayTierName} · Renewal Required
                </h2>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {memberVipState.expiresAt
                    ? `Expired on ${formatFirestoreDate(memberVipState.expiresAt)}. `
                    : "Your previous VIP Titans cycle has ended. "}
                  Expired memberships are never treated as active until a renewal payment is
                  verified.
                </p>
                {memberVipState.currentTier && (
                  <p className="text-xs text-zinc-300">
                    <span className="font-bold uppercase tracking-[0.14em] text-amber-300">
                      Previous Tier Assets:{" "}
                    </span>
                    {memberVipState.currentTier.benefits.join(" · ")}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
                {currentTierPackage ? (
                  <Button
                    type="button"
                    variant="neon"
                    size="lg"
                    className="min-h-[44px] whitespace-nowrap"
                    onClick={() => handleSelectVipPackage(currentTierPackage)}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Renew {currentTierPackage.name}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="neon"
                    size="lg"
                    className="min-h-[44px] whitespace-nowrap"
                    onClick={scrollToPackages}
                  >
                    Select Renewal Tier
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  VIP Status
                </dt>
                <dd className="mt-1 text-sm font-semibold text-foreground">
                  No Active VIP Subscription
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Member Account
                </dt>
                <dd className="mt-1 truncate text-sm font-semibold text-foreground">
                  {user.email ?? "Signed in"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Discord Identity
                </dt>
                <dd className="mt-1 truncate text-sm font-semibold text-foreground tabular-nums">
                  {connection ? `@${connection.username}` : "Not connected (optional)"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Billing Cycle
                </dt>
                <dd className="mt-1 text-sm font-semibold text-electric">Monthly</dd>
              </div>
            </dl>
          )}
        </div>
      </div>

      {/* 2. Four Large VIP Titans Package Cards */}
      <div id="vip-titans-packages" className="animate-fade-up space-y-5 scroll-mt-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.35em] text-amber-300">
              Official VIP Titans Tiers
            </p>
            <h2 className="mt-1.5 font-display text-3xl font-black uppercase tracking-wide text-foreground sm:text-4xl">
              Choose Your VIP Titans Package
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
              All four monthly plans include official Free City Titans allocations priced in{" "}
              {currency === "NGN" ? "Nigerian Naira (NGN)" : currency}.
            </p>
          </div>
          <p className="text-xs font-semibold text-muted-foreground tabular-nums">
            4 Official Tiers · Monthly Billing
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {vipPackages.map((pkg) => {
            const themeStyle = TIER_STYLES[pkg.theme];
            const emblemSrc = TIER_ARTWORK[pkg.theme];
            const emblemBroken = Boolean(failedEmblems[pkg.id]);
            const action = getTierActionForMember(pkg, memberVipState);

            return (
              <article
                key={pkg.id}
                className={cn(
                  "group relative flex flex-col justify-between rounded-3xl border p-6 transition-all duration-200 hover:-translate-y-0.5 sm:p-7",
                  action.isCurrentPackage ? themeStyle.activeCard : themeStyle.card,
                )}
              >
                <div>
                  {/* Card Top: Emblem Artwork + Tier Title + Monthly Price */}
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-4">
                      <div
                        className={cn(
                          "h-20 w-20 shrink-0 overflow-hidden rounded-2xl border shadow-lg",
                          themeStyle.emblemFrame,
                        )}
                      >
                        {!emblemBroken ? (
                          <img
                            src={emblemSrc}
                            alt={`${pkg.name} crest medallion`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedEmblems((prev) => ({ ...prev, [pkg.id]: true }))
                            }
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-amber-300">
                            {pkg.theme === "purple" ? (
                              <Plane className="h-9 w-9" />
                            ) : (
                              <Crown className="h-9 w-9" />
                            )}
                          </div>
                        )}
                      </div>

                      <div>
                        <p
                          className={cn(
                            "text-xs font-bold uppercase tracking-[0.22em]",
                            themeStyle.kicker,
                          )}
                        >
                          {action.isCurrentPackage
                            ? "Active VIP · Current Plan"
                            : action.isPreviousExpiredPackage
                              ? "Expired · Previous Plan"
                              : `Tier 0${pkg.rank} · Titans`}
                        </p>
                        <h3 className="mt-1 font-display text-3xl font-black uppercase tracking-wide text-foreground">
                          {pkg.name}
                        </h3>
                      </div>
                    </div>

                    <div className="sm:text-right">
                      <p
                        className={cn(
                          "font-display text-3xl font-black leading-none tabular-nums sm:text-4xl",
                          themeStyle.price,
                        )}
                      >
                        {pkg.formattedPrice}
                      </p>
                      <p className="mt-1 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                        per month
                      </p>
                    </div>
                  </div>

                  {/* Authoritative Package Benefits List */}
                  <div className="mt-6 border-t border-white/10 pt-5">
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground">
                      Included Monthly Benefits
                    </p>
                    <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
                      {pkg.benefits.map((benefit) => (
                        <li
                          key={benefit}
                          className="flex items-center gap-2.5 text-sm font-semibold text-foreground"
                        >
                          <CheckCircle2 className={cn("h-4 w-4 shrink-0", themeStyle.check)} />
                          <span>{benefit}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Tier Action Area */}
                <div className="mt-6 border-t border-white/10 pt-5">
                  {action.isCurrentPackage && memberVipState.expiresAt && (
                    <p className="mb-3 text-xs text-zinc-200 tabular-nums">
                      Current cycle expires{" "}
                      <strong className="text-foreground">
                        {formatFirestoreDate(memberVipState.expiresAt)}
                      </strong>
                      . Renewing adds 30 days to your active expiry.
                    </p>
                  )}

                  {!action.canPurchase ? (
                    <Button
                      type="button"
                      variant="glass"
                      size="lg"
                      disabled
                      className="min-h-[46px] w-full cursor-not-allowed opacity-65"
                    >
                      {action.buttonLabel}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="lg"
                      onClick={() => handleSelectVipPackage(pkg)}
                      className={cn(
                        "min-h-[46px] w-full cursor-pointer text-sm font-black uppercase tracking-[0.16em] transition-all",
                        themeStyle.button,
                      )}
                    >
                      {action.kind === "renew" ? (
                        <RefreshCw className="h-4 w-4" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" />
                      )}
                      {action.buttonLabel}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* 3. VIP Benefits Matrix & Delivery Transparency Section */}
      <div className="animate-fade-up glass rounded-3xl border border-glass-border p-6 md:p-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.35em] text-electric">
              Tier Breakdown
            </p>
            <h2 className="mt-1.5 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground sm:text-3xl">
              VIP Titans Benefits Overview
            </h2>
          </div>
          <p className="text-xs text-muted-foreground">
            Exact official tier allocations &amp; monthly Naira rates
          </p>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-glass-border text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                <th className="py-3 pr-4">Package</th>
                <th className="px-4 py-3">Monthly Price</th>
                <th className="px-4 py-3">Game Cash</th>
                <th className="px-4 py-3">Property &amp; Business</th>
                <th className="py-3 pl-4">Vehicles &amp; Fleet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-glass-border">
              <tr className="hover:bg-white/[0.02]">
                <td className="py-3.5 pr-4 font-display text-lg font-black uppercase text-amber-400">
                  Bronze VIP
                </td>
                <td className="px-4 py-3.5 font-semibold text-foreground tabular-nums">
                  {vipPackages.find((p) => p.id === "vip_bronze")?.formattedPrice ?? "₦5,000"}/month
                </td>
                <td className="px-4 py-3.5 text-foreground tabular-nums">10M Game Cash</td>
                <td className="px-4 py-3.5 text-muted-foreground">1 Eco House</td>
                <td className="py-3.5 pl-4 text-muted-foreground">1 Car</td>
              </tr>
              <tr className="hover:bg-white/[0.02]">
                <td className="py-3.5 pr-4 font-display text-lg font-black uppercase text-slate-200">
                  Silver VIP
                </td>
                <td className="px-4 py-3.5 font-semibold text-foreground tabular-nums">
                  {vipPackages.find((p) => p.id === "vip_silver")?.formattedPrice ?? "₦10,000"}
                  /month
                </td>
                <td className="px-4 py-3.5 text-foreground tabular-nums">20M Game Cash</td>
                <td className="px-4 py-3.5 text-muted-foreground">1 Luxury House</td>
                <td className="py-3.5 pl-4 text-muted-foreground">1 Ship</td>
              </tr>
              <tr className="hover:bg-white/[0.02]">
                <td className="py-3.5 pr-4 font-display text-lg font-black uppercase text-yellow-300">
                  Gold VIP
                </td>
                <td className="px-4 py-3.5 font-semibold text-foreground tabular-nums">
                  {vipPackages.find((p) => p.id === "vip_gold")?.formattedPrice ?? "₦30,000"}/month
                </td>
                <td className="px-4 py-3.5 text-foreground tabular-nums">50M Game Cash</td>
                <td className="px-4 py-3.5 text-muted-foreground">1 Mansion, 1 Business</td>
                <td className="py-3.5 pl-4 text-muted-foreground">2 Ships, 1 Chopper</td>
              </tr>
              <tr className="hover:bg-white/[0.02]">
                <td className="py-3.5 pr-4 font-display text-lg font-black uppercase text-purple-300">
                  Private Jet VIP
                </td>
                <td className="px-4 py-3.5 font-semibold text-foreground tabular-nums">
                  {vipPackages.find((p) => p.id === "vip_private_jet")?.formattedPrice ?? "₦50,000"}
                  /month
                </td>
                <td className="px-4 py-3.5 text-muted-foreground">—</td>
                <td className="px-4 py-3.5 text-muted-foreground">—</td>
                <td className="py-3.5 pl-4 font-semibold text-foreground">1 Private Jet</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Verified Activation & In-Game Delivery Disclosure */}
        <div className="mt-6 grid gap-4 border-t border-glass-border pt-6 md:grid-cols-3">
          <div className="rounded-2xl border border-glass-border p-4">
            <h3 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
              <ShieldCheck className="h-4 w-4 text-electric" />
              Protected Billing
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Payments run via secure checkout (Card, Bank Transfer, and Google Pay when eligible)
              and activate your VIP status automatically after payment confirmation.
            </p>
          </div>
          <div className="rounded-2xl border border-glass-border p-4">
            <h3 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
              <Crown className="h-4 w-4 text-amber-300" />
              Automatic Expiry &amp; Upgrades
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Active members see their current plan, expiry date, and higher-tier upgrades. Expired
              subscriptions automatically switch to renewal status and are never shown as active.
            </p>
          </div>
          <div className="rounded-2xl border border-glass-border p-4">
            <h3 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
              <Sparkles className="h-4 w-4 text-purple-300" />
              24-Hour In-Game Delivery
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              In-game VIP assets are fulfilled within 24 hours by our delivery team. Verified
              payment receipts remain saved in your register.
            </p>
          </div>
        </div>
      </div>

      {/* 4. VIP Payment Register & Discord Sync Section */}
      <div className="animate-fade-up glass rounded-3xl border border-glass-border p-6 md:p-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2.5 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground">
              <ReceiptText className="h-6 w-6 text-amber-300" /> VIP Subscription Payment Register
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Your VIP Titans checkout references, status, and renewal records.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button asChild variant="glass" size="default" className="min-h-[42px]">
              <Link to="/dashboard/transactions">All Receipts &amp; Orders</Link>
            </Button>
            {isAdmin && (
              <Button asChild variant="gold" size="default" className="min-h-[42px]">
                <Link to="/dashboard/admin-orders">Admin Delivery Queue</Link>
              </Button>
            )}
            <Button
              type="button"
              variant="glass"
              size="default"
              className="min-h-[42px]"
              onClick={() =>
                void Promise.all([
                  queryClient.invalidateQueries({ queryKey: ["payment-transactions", user.uid] }),
                  queryClient.invalidateQueries({ queryKey: ["vip-status", user.uid] }),
                ])
              }
            >
              <RefreshCw className="h-4 w-4" /> Refresh Register
            </Button>
            <DiscordButton className="min-h-[42px]">Join Free City Discord</DiscordButton>
          </div>
        </div>

        {isVerified && transactionsQuery.isPending && vipTransactions.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">Loading your VIP payment register…</p>
        ) : vipTransactions.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-glass-border bg-white/[0.02] p-6 text-sm text-muted-foreground">
            No VIP Titans payments recorded yet. Select a package above to initiate a verified
            Paystack checkout reference.
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {vipTransactions.map((tx) => {
              const st = txStatusMeta(tx.status);
              return (
                <div
                  key={tx.reference}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-glass-border bg-white/[0.02] p-4 md:flex-row md:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-display text-lg font-bold uppercase tracking-wide text-foreground">
                        {tx.packageName}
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
                      {tx.vipAction ? ` · Action: ${tx.vipAction}` : ""} ·{" "}
                      {formatPaymentMethodLabel(tx.paymentMethod)} ·{" "}
                      {formatFirestoreDate(tx.createdAt)}
                    </p>
                    {tx.orderDeliveryStatus && (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Delivery: {tx.orderDeliveryStatus} ·{" "}
                        {formatDeliveryCountdown(
                          toIsoStringMaybe(tx.deliveryDeadline),
                          tx.orderDeliveryStatus,
                          nowMs,
                        )}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 md:justify-end">
                    <div className="text-left md:text-right">
                      <p className="font-display text-lg font-extrabold text-amber-300 tabular-nums">
                        {formatPriceMinor(tx.amountMinor, tx.currency)}/mo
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

      {/* Shared Paystack + Google Pay Checkout Register Modal */}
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
          memberVipState.playerIdentifier ||
          connection?.globalName ||
          connection?.username ||
          freeCityPlayerId ||
          ""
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
