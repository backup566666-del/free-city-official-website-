// Shared payment domain types, authoritative 8-tier Free City RP FC catalog,
// and official Google Pay Web API v2.0 + Paystack tokenization builders.

export type SupportedCurrency = "NGN" | "GHS" | "KES" | "ZAR" | "USD";

export type ActivePaymentMethodId =
  "paystack_card_bank" | "paystack_all" | "paystack_ussd_mobile" | "paystack_google_pay";
export type PaymentMethodId = ActivePaymentMethodId | "paypal" | "payoneer";

export const ALL_ACTIVE_PAYMENT_METHOD_IDS: readonly ActivePaymentMethodId[] = [
  "paystack_card_bank",
  "paystack_all",
  "paystack_ussd_mobile",
  "paystack_google_pay",
] as const;

export const PAYSTACK_PORTAL_ORIGINS = [
  {
    label: "AI Studio Development",
    origin: "https://ais-dev-4nqumel755jjoniruts6mk-711374135423.europe-west2.run.app",
  },
  {
    label: "AI Studio Shared Preview",
    origin: "https://ais-pre-4nqumel755jjoniruts6mk-711374135423.europe-west2.run.app",
  },
  {
    label: "Firebase Hosting",
    origin: "https://gen-lang-client-0996936501.web.app",
  },
] as const;

export const PAYSTACK_CALLBACK_PATH = "/api/payments/callback";
export const PAYSTACK_TOPUP_CALLBACK_PATH = "/dashboard/top-up";
export const PAYSTACK_VIP_CALLBACK_PATH = "/dashboard/vip";
export const PAYSTACK_WEBHOOK_PATH = "/api/payments/webhook/paystack";

export type PaystackCallbackUrls = {
  unifiedCallbackUrl: string;
  topUpCallbackUrl: string;
  vipCallbackUrl: string;
  webhookUrl: string;
  customCallbackUrl: string | null;
};

export function buildPaystackCallbackUrls(
  origin?: string | null,
  customCallbackUrl?: string | null,
): PaystackCallbackUrls {
  const base =
    origin?.trim().replace(/\/+$/, "") ||
    "https://ais-dev-4nqumel755jjoniruts6mk-711374135423.europe-west2.run.app";
  return {
    unifiedCallbackUrl: `${base}${PAYSTACK_CALLBACK_PATH}`,
    topUpCallbackUrl: `${base}${PAYSTACK_TOPUP_CALLBACK_PATH}`,
    vipCallbackUrl: `${base}${PAYSTACK_VIP_CALLBACK_PATH}`,
    webhookUrl: `${base}${PAYSTACK_WEBHOOK_PATH}`,
    customCallbackUrl: customCallbackUrl?.trim() || null,
  };
}

import type { OrderDeliveryStatus } from "./topup-system";

export type PaymentStatus = "pending" | "successful" | "failed" | "refunded";
export type DeliveryStatus =
  "pending_verification" | "awaiting_game_ledger" | "delivered" | "not_applicable";

export type TopUpPackageDefinition = {
  id: string;
  name: string;
  fcAmount: number;
  bonusFc: number;
  badge?: string;
  summary: string;
  pricesMinor: Record<SupportedCurrency, number>;
};

export type PaymentCatalogType = "fc_topup" | "vip_subscription";

export type PricedTopUpPackage = {
  id: string;
  name: string;
  fcAmount: number;
  bonusFc: number;
  badge?: string;
  summary: string;
  currency: SupportedCurrency;
  amountMinor: number;
  formattedPrice: string;
  packageType?: PaymentCatalogType;
  billingInterval?: "month";
  benefits?: readonly string[];
};

// Official authoritative Free City RP packages & exact Naira prices (stored in kobo minor units).
export const TOP_UP_PACKAGES: readonly TopUpPackageDefinition[] = [
  {
    id: "fc_2000",
    name: "2,000 FC Pack",
    fcAmount: 2_000,
    bonusFc: 0,
    summary: "Starter Free City RP cash bundle for vehicles, licenses, and everyday essentials.",
    pricesMinor: {
      NGN: 100_000, // ₦1,000
      GHS: 1_000,
      KES: 10_000,
      ZAR: 1_500,
      USD: 100,
    },
  },
  {
    id: "fc_5000",
    name: "5,000 FC Pack",
    fcAmount: 5_000,
    bonusFc: 0,
    summary: "Compact city top-up for weapon permits, tuning upgrades, and apartment rent.",
    pricesMinor: {
      NGN: 200_000, // ₦2,000
      GHS: 2_000,
      KES: 20_000,
      ZAR: 2_900,
      USD: 199,
    },
  },
  {
    id: "fc_10000",
    name: "10,000 FC Pack",
    fcAmount: 10_000,
    bonusFc: 0,
    summary: "Balanced citizen stack tailored for garages, custom paints, and crew supplies.",
    pricesMinor: {
      NGN: 350_000, // ₦3,500
      GHS: 3_500,
      KES: 35_000,
      ZAR: 4_900,
      USD: 349,
    },
  },
  {
    id: "fc_20000",
    name: "20,000 FC Pack",
    fcAmount: 20_000,
    bonusFc: 0,
    badge: "Popular",
    summary: "Most chosen Free City bundle for high-performance rides and business deposits.",
    pricesMinor: {
      NGN: 600_000, // ₦6,000
      GHS: 6_000,
      KES: 60_000,
      ZAR: 8_500,
      USD: 599,
    },
  },
  {
    id: "fc_50000",
    name: "50,000 FC Pack",
    fcAmount: 50_000,
    bonusFc: 0,
    summary: "Mid-tier vault allocation built for crew headquarters and import vehicles.",
    pricesMinor: {
      NGN: 1_200_000, // ₦12,000
      GHS: 12_000,
      KES: 120_000,
      ZAR: 16_900,
      USD: 1_199,
    },
  },
  {
    id: "fc_100000",
    name: "100,000 FC Pack",
    fcAmount: 100_000,
    bonusFc: 0,
    summary: "Heavyweight syndicate reserve for luxury properties and fleet expansions.",
    pricesMinor: {
      NGN: 2_000_000, // ₦20,000
      GHS: 20_000,
      KES: 200_000,
      ZAR: 27_900,
      USD: 1_999,
    },
  },
  {
    id: "fc_250000",
    name: "250,000 FC Pack",
    fcAmount: 250_000,
    bonusFc: 0,
    summary: "Executive Free City RP vault chest for established factions and enterprises.",
    pricesMinor: {
      NGN: 4_000_000, // ₦40,000
      GHS: 40_000,
      KES: 400_000,
      ZAR: 54_900,
      USD: 3_999,
    },
  },
  {
    id: "fc_500000",
    name: "500,000 FC Pack",
    fcAmount: 500_000,
    bonusFc: 0,
    badge: "Best Value",
    summary: "Maximum authorized Free City RP chest offering the lowest rate per FC coin.",
    pricesMinor: {
      NGN: 7_000_000, // ₦70,000
      GHS: 70_000,
      KES: 700_000,
      ZAR: 95_900,
      USD: 6_999,
    },
  },
];

const CURRENCY_COUNTRY_MAP: Record<SupportedCurrency, string> = {
  NGN: "NG",
  GHS: "GH",
  KES: "KE",
  ZAR: "ZA",
  USD: "US",
};

const CURRENCY_LOCALE_MAP: Record<SupportedCurrency, string> = {
  NGN: "en-NG",
  GHS: "en-GH",
  KES: "en-KE",
  ZAR: "en-ZA",
  USD: "en-US",
};

const CURRENCY_SYMBOL_MAP: Record<SupportedCurrency, string> = {
  NGN: "₦",
  GHS: "GH₵",
  KES: "KSh",
  ZAR: "R",
  USD: "$",
};

export const SUPPORTED_CURRENCIES: readonly SupportedCurrency[] = [
  "NGN",
  "GHS",
  "KES",
  "ZAR",
  "USD",
] as const;

export function normalizeCurrency(raw?: string | null): SupportedCurrency {
  const cleaned = (raw ?? "").trim().toUpperCase();
  if (cleaned === "GHS" || cleaned === "CEDI" || cleaned === "CEDIS" || cleaned === "GH₵") {
    return "GHS";
  }
  if (cleaned === "KES" || cleaned === "KSH" || cleaned === "SHILLING") {
    return "KES";
  }
  if (cleaned === "ZAR" || cleaned === "RAND") {
    return "ZAR";
  }
  if (cleaned === "USD" || cleaned === "US$" || cleaned === "$" || cleaned === "DOLLAR") {
    return "USD";
  }
  return "NGN";
}

export function formatPriceMinor(amountMinor: number, currency: SupportedCurrency): string {
  const major = amountMinor / 100;
  const hasCents = amountMinor % 100 !== 0;
  if (currency === "NGN") {
    return `₦${major.toLocaleString("en-US", {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: 2,
    })}`;
  }
  try {
    return new Intl.NumberFormat(CURRENCY_LOCALE_MAP[currency], {
      style: "currency",
      currency,
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${CURRENCY_SYMBOL_MAP[currency]}${major.toFixed(hasCents ? 2 : 0)}`;
  }
}

export function getPackagesForCurrency(currency: SupportedCurrency): PricedTopUpPackage[] {
  return TOP_UP_PACKAGES.map((pkg) => {
    const amountMinor = pkg.pricesMinor[currency];
    return {
      id: pkg.id,
      name: pkg.name,
      fcAmount: pkg.fcAmount,
      bonusFc: pkg.bonusFc,
      ...(pkg.badge ? { badge: pkg.badge } : {}),
      summary: pkg.summary,
      currency,
      amountMinor,
      formattedPrice: formatPriceMinor(amountMinor, currency),
    };
  });
}

export function findPackageById(
  packageId: string,
  currency: SupportedCurrency,
): PricedTopUpPackage | null {
  const found = getPackagesForCurrency(currency).find((item) => item.id === packageId);
  return found ?? null;
}

export const NIGERIA_PAYSTACK_CHANNELS = ["card", "bank_transfer", "bank", "ussd"] as const;

export function isActivePaymentMethod(method: string): method is ActivePaymentMethodId {
  return (
    method === "paystack_google_pay" ||
    method === "paystack_card_bank" ||
    method === "paystack_all" ||
    method === "paystack_ussd_mobile"
  );
}

export function formatPaymentMethodLabel(method: ActivePaymentMethodId | string): string {
  switch (method) {
    case "paystack_google_pay":
      return "Google Pay (Paystack)";
    case "paystack_all":
      return "All Nigerian Paystack Channels";
    case "paystack_ussd_mobile":
      return "Bank Transfer & USSD (Paystack)";
    default:
      return "Card & Bank (Paystack)";
  }
}

export function paystackChannelsForMethod(
  method: ActivePaymentMethodId,
  currency: SupportedCurrency = "NGN",
): string[] | undefined {
  // Official Paystack docs require passing "card" alongside "google_pay"
  if (method === "paystack_google_pay") {
    return ["card", "google_pay"];
  }
  if (method === "paystack_all") {
    if (currency === "NGN") {
      return ["card", "bank_transfer", "bank", "ussd"];
    }
    return undefined;
  }
  if (method === "paystack_ussd_mobile") {
    switch (currency) {
      case "GHS":
        return ["mobile_money", "bank_transfer"];
      case "KES":
        return ["mobile_money"];
      case "ZAR":
        return ["eft", "card"];
      case "USD":
        return ["card"];
      default:
        // Never restrict away card or bank on Nigerian Paystack Hosted Checkout; prioritize transfer & ussd.
        return ["bank_transfer", "ussd", "card", "bank"];
    }
  }
  switch (currency) {
    case "GHS":
      return ["card", "bank_transfer", "mobile_money"];
    case "KES":
      return ["card", "mobile_money"];
    case "ZAR":
      return ["card", "eft"];
    case "USD":
      return ["card"];
    default:
      return ["card", "bank_transfer", "bank", "ussd"];
  }
}

export function validatePlayerIdentifier(raw: string): string | null {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (trimmed.length < 2 || trimmed.length > 64) return null;
  if (!/^[a-zA-Z0-9_.\-#@: ]+$/.test(trimmed)) return null;
  return trimmed;
}

export type GooglePayBaseCardMethod = {
  type: "CARD";
  parameters: {
    allowedAuthMethods: ["CRYPTOGRAM_3DS", "PAN_ONLY"];
    allowedCardNetworks: ["VISA", "MASTERCARD"];
    billingAddressRequired: true;
    billingAddressParameters: {
      format: "FULL";
      phoneNumberRequired: false;
    };
    assuranceDetailsRequired: true;
  };
  tokenizationSpecification: {
    type: "PAYMENT_GATEWAY";
    parameters: {
      gateway: "paystack";
      gatewayMerchantId: string;
    };
  };
};

export type PaystackGooglePayIsReadyToPayRequest = {
  apiVersion: 2;
  apiVersionMinor: 0;
  allowedPaymentMethods: [GooglePayBaseCardMethod];
};

export type PaystackGooglePayPaymentDataRequest = PaystackGooglePayIsReadyToPayRequest & {
  merchantInfo: {
    merchantName: string;
    merchantId?: string;
  };
  transactionInfo: {
    totalPriceStatus: "FINAL";
    totalPrice: string;
    currencyCode: SupportedCurrency;
    countryCode: string;
  };
};

export function buildPaystackGooglePayRequest(params: {
  gatewayMerchantId: string;
  googleMerchantId?: string;
  merchantName?: string;
  currency: SupportedCurrency;
  amountMinor: number;
}): {
  isReadyToPayRequest: PaystackGooglePayIsReadyToPayRequest;
  paymentDataRequest: PaystackGooglePayPaymentDataRequest;
} {
  const baseCardPaymentMethod: GooglePayBaseCardMethod = {
    type: "CARD",
    parameters: {
      allowedAuthMethods: ["CRYPTOGRAM_3DS", "PAN_ONLY"],
      allowedCardNetworks: ["VISA", "MASTERCARD"],
      billingAddressRequired: true,
      billingAddressParameters: {
        format: "FULL",
        phoneNumberRequired: false,
      },
      assuranceDetailsRequired: true,
    },
    tokenizationSpecification: {
      type: "PAYMENT_GATEWAY",
      parameters: {
        gateway: "paystack",
        gatewayMerchantId: params.gatewayMerchantId,
      },
    },
  };

  const isReadyToPayRequest: PaystackGooglePayIsReadyToPayRequest = {
    apiVersion: 2,
    apiVersionMinor: 0,
    allowedPaymentMethods: [baseCardPaymentMethod],
  };

  const googleMerchantId = params.googleMerchantId?.trim();
  const paymentDataRequest: PaystackGooglePayPaymentDataRequest = {
    ...isReadyToPayRequest,
    merchantInfo: {
      merchantName: params.merchantName?.trim() || "Free City Organization",
      ...(googleMerchantId ? { merchantId: googleMerchantId } : {}),
    },
    transactionInfo: {
      totalPriceStatus: "FINAL",
      totalPrice: (params.amountMinor / 100).toFixed(2),
      currencyCode: params.currency,
      countryCode: CURRENCY_COUNTRY_MAP[params.currency],
    },
  };

  return { isReadyToPayRequest, paymentDataRequest };
}

export type PublicPaymentConfig = {
  provider: "paystack";
  providerConfigured: boolean;
  publicKeyConfigured: boolean;
  publicKey: string | null;
  keyFormatWarning?: string | null;
  isTestMode: boolean;
  currency: SupportedCurrency;
  enabledMethods: ActivePaymentMethodId[];
  callbackUrls: PaystackCallbackUrls;
  packages: PricedTopUpPackage[];
  googlePay: {
    environment: "TEST" | "PRODUCTION";
    gatewayMerchantIdConfigured: boolean;
    gatewayMerchantId: string | null;
    merchantIdConfigured: boolean;
    merchantId: string | null;
  };
  firestoreAdminConfigured: boolean;
  gameDeliveryConfigured: boolean;
  futureMethods: Array<{ id: "paypal" | "payoneer"; name: string; status: "planned" }>;
};

export type PaymentTransactionSummary = {
  reference: string;
  userId: string;
  discordUserId?: string;
  freeCityPlayerId?: string;
  inGameAccountId?: string;
  orderId?: string;
  receiptId?: string;
  email: string;
  packageId: string;
  packageName: string;
  catalogType?: PaymentCatalogType;
  vipAction?: "subscribe" | "renew" | "upgrade";
  fcAmount: number;
  amountMinor: number;
  currency: SupportedCurrency;
  playerIdentifier: string;
  paymentMethod: ActivePaymentMethodId;
  provider: "paystack";
  providerChannel?: string;
  status: PaymentStatus;
  deliveryStatus: DeliveryStatus;
  orderDeliveryStatus?: OrderDeliveryStatus;
  deliveryDeadline?: string;
  deliveredAt?: string;
  refundedAt?: string;
  createdAt: string;
  updatedAt: string;
  verifiedAt?: string;
};
