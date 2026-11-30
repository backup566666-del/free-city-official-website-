// Official Free City VIP Titans catalog, tier hierarchy, and deterministic
// subscription/expiry/upgrade state evaluation.
// Strictly preserves the authoritative 4 VIP tiers and exact benefits/prices.

import type { DiscordConnectionDoc } from "./firebase";
import { formatPriceMinor, type PricedTopUpPackage, type SupportedCurrency } from "./payments";

export type VipTitanTierId = "vip_bronze" | "vip_silver" | "vip_gold" | "vip_private_jet";

export type VipTierTheme = "bronze" | "silver" | "gold" | "purple";

export type VipTitanDefinition = {
  id: VipTitanTierId;
  name: string;
  shortName: string;
  rank: number;
  theme: VipTierTheme;
  billingInterval: "month";
  benefits: readonly string[];
  pricesMinor: Record<SupportedCurrency, number>;
};

export type PricedVipTitanPackage = PricedTopUpPackage & {
  id: VipTitanTierId;
  shortName: string;
  rank: number;
  theme: VipTierTheme;
  billingInterval: "month";
  benefits: readonly string[];
  packageType: "vip_subscription";
};

// Authoritative Free City VIP Titans packages, benefits, and Naira monthly prices (kobo).
export const VIP_TITAN_PACKAGES: readonly VipTitanDefinition[] = [
  {
    id: "vip_bronze",
    name: "BRONZE VIP",
    shortName: "Bronze",
    rank: 1,
    theme: "bronze",
    billingInterval: "month",
    benefits: ["10M Game Cash", "1 Eco House", "1 Car"],
    pricesMinor: {
      NGN: 500_000, // ₦5,000/month
      GHS: 5_000,
      KES: 50_000,
      ZAR: 7_500,
      USD: 500,
    },
  },
  {
    id: "vip_silver",
    name: "SILVER VIP",
    shortName: "Silver",
    rank: 2,
    theme: "silver",
    billingInterval: "month",
    benefits: ["20M Game Cash", "1 Luxury House", "1 Ship"],
    pricesMinor: {
      NGN: 1_000_000, // ₦10,000/month
      GHS: 10_000,
      KES: 100_000,
      ZAR: 14_500,
      USD: 999,
    },
  },
  {
    id: "vip_gold",
    name: "GOLD VIP",
    shortName: "Gold",
    rank: 3,
    theme: "gold",
    billingInterval: "month",
    benefits: ["50M Game Cash", "1 Mansion", "2 Ships", "1 Chopper", "1 Business"],
    pricesMinor: {
      NGN: 3_000_000, // ₦30,000/month
      GHS: 30_000,
      KES: 300_000,
      ZAR: 42_900,
      USD: 2_999,
    },
  },
  {
    id: "vip_private_jet",
    name: "PRIVATE JET VIP",
    shortName: "Private Jet",
    rank: 4,
    theme: "purple",
    billingInterval: "month",
    benefits: ["1 Private Jet"],
    pricesMinor: {
      NGN: 5_000_000, // ₦50,000/month
      GHS: 50_000,
      KES: 500_000,
      ZAR: 69_900,
      USD: 4_999,
    },
  },
];

export type VipSubscriptionDoc = {
  userId: string;
  discordUserId?: string;
  playerIdentifier?: string;
  tierId: VipTitanTierId;
  tierName: string;
  tierRank: number;
  amountMinor: number;
  currency: SupportedCurrency;
  status: "active" | "expired";
  inGameDeliveryStatus: "awaiting_game_ledger" | "delivered" | "not_applicable";
  startsAt: string;
  expiresAt: string;
  lastTransactionReference: string;
  previousTierId?: VipTitanTierId;
  updatedAt: string;
};

export function isVipTitanTierId(id: string): id is VipTitanTierId {
  return (
    id === "vip_bronze" || id === "vip_silver" || id === "vip_gold" || id === "vip_private_jet"
  );
}

export function getVipPackagesForCurrency(currency: SupportedCurrency): PricedVipTitanPackage[] {
  return VIP_TITAN_PACKAGES.map((tier) => {
    const amountMinor = tier.pricesMinor[currency];
    return {
      id: tier.id,
      name: tier.name,
      shortName: tier.shortName,
      rank: tier.rank,
      theme: tier.theme,
      billingInterval: tier.billingInterval,
      benefits: tier.benefits,
      fcAmount: 0,
      bonusFc: 0,
      summary: `${tier.benefits.join(" · ")}`,
      currency,
      amountMinor,
      formattedPrice: formatPriceMinor(amountMinor, currency),
      packageType: "vip_subscription",
    };
  });
}

export function findVipTierById(
  tierId: string,
  currency: SupportedCurrency = "NGN",
): PricedVipTitanPackage | null {
  return getVipPackagesForCurrency(currency).find((item) => item.id === tierId) ?? null;
}

export function matchVipTierFromName(rawTierName?: string | null): VipTitanDefinition | null {
  const normalized = (rawTierName ?? "").trim().toLowerCase();
  if (!normalized) return null;
  if (
    normalized.includes("private jet") ||
    normalized === "vip_private_jet" ||
    normalized.includes("jet vip")
  ) {
    return VIP_TITAN_PACKAGES[3]!;
  }
  if (normalized === "vip_gold" || normalized.includes("gold vip") || normalized === "gold") {
    return VIP_TITAN_PACKAGES[2]!;
  }
  if (normalized === "vip_silver" || normalized.includes("silver vip") || normalized === "silver") {
    return VIP_TITAN_PACKAGES[1]!;
  }
  if (normalized === "vip_bronze" || normalized.includes("bronze vip") || normalized === "bronze") {
    return VIP_TITAN_PACKAGES[0]!;
  }
  return null;
}

export type ResolvedVipStatusKind = "none" | "active" | "expired";
export type VipRecordSource = "paystack_verified" | "discord_bot" | "none";

export type ResolvedMemberVipState = {
  status: ResolvedVipStatusKind;
  source: VipRecordSource;
  currentTier: VipTitanDefinition | null;
  displayTierName: string | null;
  expiresAt: string | null;
  startsAt: string | null;
  daysRemaining: number | null;
  inGameDeliveryStatus: VipSubscriptionDoc["inGameDeliveryStatus"] | null;
  lastTransactionReference: string | null;
  playerIdentifier: string | null;
};

function parseValidTimestampMs(value?: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function computeDaysRemaining(expiresMs: number, nowMs: number): number {
  const diff = expiresMs - nowMs;
  if (diff <= 0) return 0;
  return Math.max(1, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}

/**
 * Resolves a member's verified VIP membership strictly from backend-verified records:
 * 1. `vipSubscriptions/{userId}` (written exclusively server-side after Paystack verification)
 * 2. `discordConnections/{userId}` (synced from Free City Bot API)
 * Never treats an expired timestamp (`expiresAt <= nowMs`) as active.
 */
export function resolveMemberVipState(params: {
  vipSubscription: VipSubscriptionDoc | null;
  discordConnection: DiscordConnectionDoc | null;
  nowMs?: number;
}): ResolvedMemberVipState {
  const nowMs = params.nowMs ?? Date.now();
  const sub = params.vipSubscription;
  const conn = params.discordConnection;

  if (sub) {
    const matchedTier = findVipTierDefinition(sub.tierId) ?? matchVipTierFromName(sub.tierName);
    const expiresMs = parseValidTimestampMs(sub.expiresAt);
    const isExpired = sub.status === "expired" || (expiresMs !== null && expiresMs <= nowMs);

    if (!isExpired && sub.status === "active") {
      return {
        status: "active",
        source: "paystack_verified",
        currentTier: matchedTier,
        displayTierName: matchedTier?.name ?? sub.tierName,
        expiresAt: sub.expiresAt,
        startsAt: sub.startsAt,
        daysRemaining: expiresMs !== null ? computeDaysRemaining(expiresMs, nowMs) : null,
        inGameDeliveryStatus: sub.inGameDeliveryStatus,
        lastTransactionReference: sub.lastTransactionReference,
        playerIdentifier: sub.playerIdentifier ?? null,
      };
    }

    // Check whether Discord bot holds a newer non-expired record
    const botFallback = resolveFromDiscordConnection(conn, nowMs);
    if (botFallback.status === "active") {
      return botFallback;
    }

    return {
      status: "expired",
      source: "paystack_verified",
      currentTier: matchedTier,
      displayTierName: matchedTier?.name ?? sub.tierName,
      expiresAt: sub.expiresAt,
      startsAt: sub.startsAt,
      daysRemaining: 0,
      inGameDeliveryStatus: sub.inGameDeliveryStatus,
      lastTransactionReference: sub.lastTransactionReference,
      playerIdentifier: sub.playerIdentifier ?? null,
    };
  }

  return resolveFromDiscordConnection(conn, nowMs);
}

function findVipTierDefinition(id?: string | null): VipTitanDefinition | null {
  if (!id) return null;
  return VIP_TITAN_PACKAGES.find((tier) => tier.id === id) ?? null;
}

function resolveFromDiscordConnection(
  conn: DiscordConnectionDoc | null,
  nowMs: number,
): ResolvedMemberVipState {
  if (!conn) {
    return {
      status: "none",
      source: "none",
      currentTier: null,
      displayTierName: null,
      expiresAt: null,
      startsAt: null,
      daysRemaining: null,
      inGameDeliveryStatus: null,
      lastTransactionReference: null,
      playerIdentifier: null,
    };
  }

  const rawTierName = (conn.premiumTier || conn.vipStatus || "").trim();
  const matchedTier = matchVipTierFromName(rawTierName);
  const expiresMs = parseValidTimestampMs(conn.premiumExpiresAt);
  const hasTimestampExpired = expiresMs !== null && expiresMs <= nowMs;

  if (conn.premiumActive === true && !hasTimestampExpired) {
    return {
      status: "active",
      source: "discord_bot",
      currentTier: matchedTier,
      displayTierName: matchedTier?.name ?? (rawTierName || "VIP Membership"),
      expiresAt: conn.premiumExpiresAt ?? null,
      startsAt: null,
      daysRemaining: expiresMs !== null ? computeDaysRemaining(expiresMs, nowMs) : null,
      inGameDeliveryStatus: null,
      lastTransactionReference: null,
      playerIdentifier: null,
    };
  }

  if (
    hasTimestampExpired ||
    (conn.premiumActive === false && Boolean(rawTierName || conn.premiumExpiresAt))
  ) {
    return {
      status: "expired",
      source: "discord_bot",
      currentTier: matchedTier,
      displayTierName: matchedTier?.name ?? (rawTierName || "Previous VIP Tier"),
      expiresAt: conn.premiumExpiresAt ?? null,
      startsAt: null,
      daysRemaining: 0,
      inGameDeliveryStatus: null,
      lastTransactionReference: null,
      playerIdentifier: null,
    };
  }

  return {
    status: "none",
    source: "none",
    currentTier: null,
    displayTierName: null,
    expiresAt: null,
    startsAt: null,
    daysRemaining: null,
    inGameDeliveryStatus: null,
    lastTransactionReference: null,
    playerIdentifier: null,
  };
}

export type VipTierActionKind = "subscribe" | "renew" | "upgrade" | "included_in_higher_tier";

export type VipTierAction = {
  kind: VipTierActionKind;
  canPurchase: boolean;
  isCurrentPackage: boolean;
  isPreviousExpiredPackage: boolean;
  buttonLabel: string;
};

export function getTierActionForMember(
  tier: VipTitanDefinition | PricedVipTitanPackage,
  memberState: ResolvedMemberVipState,
): VipTierAction {
  if (memberState.status === "active") {
    const current = memberState.currentTier;
    if (current && current.id === tier.id) {
      return {
        kind: "renew",
        canPurchase: true,
        isCurrentPackage: true,
        isPreviousExpiredPackage: false,
        buttonLabel: "Renew Membership",
      };
    }

    if (current && tier.rank < current.rank) {
      return {
        kind: "included_in_higher_tier",
        canPurchase: false,
        isCurrentPackage: false,
        isPreviousExpiredPackage: false,
        buttonLabel: "Included in Current Tier",
      };
    }

    return {
      kind: "upgrade",
      canPurchase: true,
      isCurrentPackage: false,
      isPreviousExpiredPackage: false,
      buttonLabel: `Upgrade to ${tier.name}`,
    };
  }

  if (memberState.status === "expired") {
    const prev = memberState.currentTier;
    if (prev && prev.id === tier.id) {
      return {
        kind: "renew",
        canPurchase: true,
        isCurrentPackage: false,
        isPreviousExpiredPackage: true,
        buttonLabel: "Renew Membership",
      };
    }

    return {
      kind: "subscribe",
      canPurchase: true,
      isCurrentPackage: false,
      isPreviousExpiredPackage: false,
      buttonLabel: "Upgrade",
    };
  }

  return {
    kind: "subscribe",
    canPurchase: true,
    isCurrentPackage: false,
    isPreviousExpiredPackage: false,
    buttonLabel: "Upgrade",
  };
}
