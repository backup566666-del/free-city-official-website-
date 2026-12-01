// Server-only Paystack + Google Pay payment initiation, transaction verification,
// HMAC-SHA512 webhook verification, Admin configuration store, and Firestore/server ledger.
// Never import this file from client components.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  getMemberDiscordConnectionSummary,
  getMemberPermanentPlayerIdentity,
} from "./discord.server";
import type { DiscordConnectionDoc } from "./firebase";
import * as firebaseAdmin from "./firebase-admin.server";
import {
  firestoreGetDoc,
  firestoreGetDocWithUserToken,
  firestoreQueryByField,
  firestoreQueryByFieldWithUserToken,
  firestoreSetDoc,
  isFirestoreAdminConfigured,
} from "./firebase-admin.server";
import {
  ALL_ACTIVE_PAYMENT_METHOD_IDS,
  buildPaystackCallbackUrls,
  findPackageById,
  formatPaymentMethodLabel,
  formatPriceMinor,
  getPackagesForCurrency,
  isActivePaymentMethod,
  normalizeCurrency,
  paystackChannelsForMethod,
  SUPPORTED_CURRENCIES,
  validatePlayerIdentifier,
  type ActivePaymentMethodId,
  type PaymentCatalogType,
  type PaymentTransactionSummary,
  type PaystackCallbackUrls,
  type PublicPaymentConfig,
  type SupportedCurrency,
} from "./payments";
import {
  resolveStoredEmailCredentials,
  sendOrderDeliveredDiscordDm,
  sendPaymentReceiptDiscordDm,
  sendReceiptEmail,
} from "./receipts.server";
import {
  DELIVERY_SLA_NOTICE,
  formatProvisionalPlayerId,
  formatSequentialTxnRef,
  isOrderOverdue,
  isValidFreeCityPlayerId,
  resolvePaymentPlayerId,
  TWENTY_FOUR_HOURS_MS,
  type DeliveryOrderRecord,
  type OrderDeliveryStatus,
  type PaymentReceiptRecord,
  type PlayerIdentityRecord,
  type TopUpAuditAction,
  type TopUpAuditLogRecord,
} from "./topup-system";
import {
  findVipTierById,
  getTierActionForMember,
  getVipPackagesForCurrency,
  isVipTitanTierId,
  resolveMemberVipState,
  type PricedVipTitanPackage,
  type ResolvedMemberVipState,
  type VipSubscriptionDoc,
} from "./vip";

const PAYSTACK_API_BASE = "https://api.paystack.co";
const REFERENCE_REGEX = /^[a-zA-Z0-9_-]{6,100}$/;
const VIP_CYCLE_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

const PAYMENT_CONFIG_COLLECTION = "paymentConfig";
const PAYMENT_SETTINGS_DOC_ID = "settings";
const PAYMENT_SECRETS_COLLECTION = "paymentSecrets";
const PAYMENT_CREDENTIALS_DOC_ID = "credentials";

// Runtime server-memory fallback for preview/Starter-Tier environments without FIREBASE_SERVICE_ACCOUNT_JSON.
let runtimeSettingsOverride: StoredPaystackSettings | null = null;
let runtimeSecretsOverride: StoredPaystackSecrets = {};
const runtimeTransactions = new Map<string, PaymentTransactionSummary>();
const runtimeVipSubscriptions = new Map<string, VipSubscriptionDoc>();
const runtimeWebhookEvents = new Map<string, Record<string, unknown>>();
const runtimePaymentReceipts = new Map<string, PaymentReceiptRecord>();
const runtimeDeliveryOrders = new Map<string, DeliveryOrderRecord>();
const runtimeAuditLogs = new Map<string, TopUpAuditLogRecord>();
const pendingVerificationLocks = new Map<string, Promise<VerifyTopUpResult>>();
let runtimeTxnSeqCounter = 0;

export function resetPaystackRuntimeMemoryForTests(): void {
  runtimeSettingsOverride = null;
  runtimeSecretsOverride = {};
  runtimeTransactions.clear();
  runtimeVipSubscriptions.clear();
  runtimeWebhookEvents.clear();
  runtimePaymentReceipts.clear();
  runtimeDeliveryOrders.clear();
  runtimeAuditLogs.clear();
  pendingVerificationLocks.clear();
  runtimeTxnSeqCounter = 0;
}

type StoredPaystackSettings = {
  currency?: SupportedCurrency;
  enabledMethods?: ActivePaymentMethodId[];
  callbackUrlOverride?: string | null;
  updatedAt?: string;
  updatedBy?: string;
};

type StoredPaystackSecrets = {
  secretKey?: string;
  publicKey?: string;
  paystackMerchantId?: string;
  googlePayMerchantId?: string;
  googlePayEnvironment?: "TEST" | "PRODUCTION";
  updatedAt?: string;
};

export type PaystackServerConfig = {
  secretKey: string;
  publicKey: string;
  paystackMerchantId: string;
  googlePayMerchantId: string;
  googlePayEnvironment: "TEST" | "PRODUCTION";
  currency: SupportedCurrency;
  enabledMethods: ActivePaymentMethodId[];
  callbackUrlOverride: string | null;
  gameDeliveryUrl: string;
  configured: boolean;
  isTestMode: boolean;
  keyFormatWarning: string | null;
  secretKeySource: "admin_store" | "env" | "none";
  publicKeySource: "admin_store" | "env" | "none";
  currencySource: "admin_store" | "env" | "default";
};

function computeKeyFormatWarning(secretKey: string, publicKey: string): string | null {
  if (secretKey && secretKey.startsWith("pk_")) {
    return "PAYSTACK_SECRET_KEY starts with pk_ (a Public Key). Replace it with your sk_test_... or sk_live_... Secret Key.";
  }
  if (publicKey && publicKey.startsWith("sk_")) {
    return "PAYSTACK_PUBLIC_KEY starts with sk_ (a Secret Key). Replace it with your pk_test_... or pk_live_... Public Key.";
  }
  if (
    secretKey &&
    publicKey &&
    ((secretKey.startsWith("sk_test_") && publicKey.startsWith("pk_live_")) ||
      (secretKey.startsWith("sk_live_") && publicKey.startsWith("pk_test_")))
  ) {
    return "Your Paystack Secret Key and Public Key mix Test and Live modes. Ensure both keys use the same mode.";
  }
  return null;
}

function normalizeEnabledMethods(raw: unknown): ActivePaymentMethodId[] {
  if (!Array.isArray(raw)) return [...ALL_ACTIVE_PAYMENT_METHOD_IDS];
  const filtered = raw.filter(
    (item): item is ActivePaymentMethodId =>
      typeof item === "string" && isActivePaymentMethod(item),
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : [...ALL_ACTIVE_PAYMENT_METHOD_IDS];
}

export function normalizeSafeCallbackUrl(rawUrl?: string | null): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isLocal =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLocal) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function firstNonEmptyEnv(keys: readonly string[]): string {
  for (const key of keys) {
    const val = process.env[key]?.trim();
    if (val) return val;
  }
  return "";
}

export function paystackEnv(): PaystackServerConfig {
  const secretKey = firstNonEmptyEnv([
    "PAYSTACK_SECRET_KEY",
    "PAYSTACK_LIVE_SECRET_KEY",
    "PAYSTACK_TEST_SECRET_KEY",
    "PAYSTACK_SECRET",
  ]);
  const publicKey = firstNonEmptyEnv([
    "PAYSTACK_PUBLIC_KEY",
    "VITE_PAYSTACK_PUBLIC_KEY",
    "PAYSTACK_LIVE_PUBLIC_KEY",
    "PAYSTACK_TEST_PUBLIC_KEY",
  ]);
  const paystackMerchantId = process.env["PAYSTACK_MERCHANT_ID"]?.trim() ?? "";
  const googlePayMerchantId = process.env["GOOGLE_PAY_MERCHANT_ID"]?.trim() ?? "";
  const rawGpayEnv = process.env["GOOGLE_PAY_ENVIRONMENT"]?.trim().toUpperCase() ?? "TEST";
  const isTestMode = !secretKey || secretKey.startsWith("sk_test_");
  const googlePayEnvironment: "TEST" | "PRODUCTION" =
    rawGpayEnv === "PRODUCTION" && !isTestMode ? "PRODUCTION" : "TEST";
  const rawCurrency = process.env["PAYSTACK_CURRENCY"]?.trim();
  const currency = normalizeCurrency(rawCurrency);
  const callbackUrlOverride = normalizeSafeCallbackUrl(process.env["PAYSTACK_CALLBACK_URL"]);
  const gameDeliveryUrl = process.env["FREE_CITY_GAME_DELIVERY_URL"]?.trim() ?? "";

  return {
    secretKey,
    publicKey,
    paystackMerchantId,
    googlePayMerchantId,
    googlePayEnvironment,
    currency,
    enabledMethods: [...ALL_ACTIVE_PAYMENT_METHOD_IDS],
    callbackUrlOverride,
    gameDeliveryUrl,
    configured: Boolean(secretKey) && !secretKey.startsWith("pk_"),
    isTestMode,
    keyFormatWarning: computeKeyFormatWarning(secretKey, publicKey),
    secretKeySource: secretKey ? "env" : "none",
    publicKeySource: publicKey ? "env" : "none",
    currencySource: rawCurrency ? "env" : "default",
  };
}

async function resolveEffectivePaystackConfig(): Promise<{
  env: PaystackServerConfig;
  adminConfigured: boolean;
  persistenceMode: "firestore" | "runtime_memory";
  updatedAt: string | null;
  updatedBy: string | null;
}> {
  const base = paystackEnv();
  const adminConfigured = await isFirestoreAdminConfigured();

  let storedSettings: StoredPaystackSettings | null = runtimeSettingsOverride;
  let storedSecrets: StoredPaystackSecrets | null = runtimeSecretsOverride;
  let persistenceMode: "firestore" | "runtime_memory" = "runtime_memory";

  if (adminConfigured) {
    try {
      const [dbSettings, dbSecrets] = await Promise.all([
        firestoreGetDoc<StoredPaystackSettings>(PAYMENT_CONFIG_COLLECTION, PAYMENT_SETTINGS_DOC_ID),
        firestoreGetDoc<StoredPaystackSecrets>(
          PAYMENT_SECRETS_COLLECTION,
          PAYMENT_CREDENTIALS_DOC_ID,
        ),
      ]);
      storedSettings = dbSettings;
      storedSecrets = dbSecrets;
      persistenceMode = "firestore";
    } catch (err) {
      console.error("Failed reading Firestore Paystack config, using env/runtime defaults:", err);
    }
  }

  const storeSecretKey = storedSecrets?.secretKey?.trim() ?? "";
  const storePublicKey = storedSecrets?.publicKey?.trim() ?? "";
  const secretKey = storeSecretKey || base.secretKey;
  const publicKey = storePublicKey || base.publicKey;
  const paystackMerchantId = storedSecrets?.paystackMerchantId?.trim() || base.paystackMerchantId;
  const googlePayMerchantId =
    storedSecrets?.googlePayMerchantId?.trim() || base.googlePayMerchantId;
  const isTestMode = !secretKey || secretKey.startsWith("sk_test_");
  const desiredGpayEnv = storedSecrets?.googlePayEnvironment ?? base.googlePayEnvironment;
  const googlePayEnvironment: "TEST" | "PRODUCTION" =
    desiredGpayEnv === "PRODUCTION" && !isTestMode ? "PRODUCTION" : "TEST";

  const hasStoreCurrency =
    typeof storedSettings?.currency === "string" && storedSettings.currency.trim().length > 0;
  const currency = hasStoreCurrency ? normalizeCurrency(storedSettings?.currency) : base.currency;

  const enabledMethods = storedSettings?.enabledMethods
    ? normalizeEnabledMethods(storedSettings.enabledMethods)
    : base.enabledMethods;

  const callbackUrlOverride =
    storedSettings && "callbackUrlOverride" in storedSettings
      ? normalizeSafeCallbackUrl(storedSettings.callbackUrlOverride)
      : base.callbackUrlOverride;

  return {
    env: {
      secretKey,
      publicKey,
      paystackMerchantId,
      googlePayMerchantId,
      googlePayEnvironment,
      currency,
      enabledMethods,
      callbackUrlOverride,
      gameDeliveryUrl: base.gameDeliveryUrl,
      configured: Boolean(secretKey) && !secretKey.startsWith("pk_"),
      isTestMode,
      keyFormatWarning: computeKeyFormatWarning(secretKey, publicKey),
      secretKeySource: storeSecretKey ? "admin_store" : base.secretKey ? "env" : "none",
      publicKeySource: storePublicKey ? "admin_store" : base.publicKey ? "env" : "none",
      currencySource: hasStoreCurrency ? "admin_store" : base.currencySource,
    },
    adminConfigured,
    persistenceMode,
    updatedAt: storedSettings?.updatedAt ?? storedSecrets?.updatedAt ?? null,
    updatedBy: storedSettings?.updatedBy ?? null,
  };
}

function maskSecret(secret: string): string | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return "••••";
  return `${trimmed.slice(0, 7)}••••${trimmed.slice(-4)}`;
}

export async function getPublicPaymentConfig(origin?: string | null): Promise<PublicPaymentConfig> {
  const { env, adminConfigured } = await resolveEffectivePaystackConfig();
  const safeOrigin = normalizeSafeOrigin(origin);
  const googlePayReadyForIntegration = Boolean(env.paystackMerchantId);
  const publicEnabledMethods = env.enabledMethods.filter(
    (method) => method !== "paystack_google_pay" || googlePayReadyForIntegration,
  );
  return {
    provider: "paystack",
    providerConfigured: env.configured,
    publicKeyConfigured: Boolean(env.publicKey) && !env.publicKey.startsWith("sk_"),
    publicKey: env.publicKey && !env.publicKey.startsWith("sk_") ? env.publicKey : null,
    keyFormatWarning: env.keyFormatWarning,
    isTestMode: env.isTestMode,
    currency: env.currency,
    enabledMethods:
      publicEnabledMethods.length > 0
        ? publicEnabledMethods
        : ["paystack_card_bank", "paystack_all", "paystack_ussd_mobile"],
    callbackUrls: buildPaystackCallbackUrls(safeOrigin, env.callbackUrlOverride),
    packages: getPackagesForCurrency(env.currency),
    googlePay: {
      environment: env.googlePayEnvironment,
      gatewayMerchantIdConfigured: Boolean(env.paystackMerchantId),
      gatewayMerchantId: env.paystackMerchantId || null,
      merchantIdConfigured: Boolean(env.googlePayMerchantId),
      merchantId: env.googlePayMerchantId || null,
    },
    firestoreAdminConfigured: adminConfigured,
    gameDeliveryConfigured: Boolean(env.gameDeliveryUrl),
    futureMethods: [
      { id: "paypal", name: "PayPal", status: "planned" },
      { id: "payoneer", name: "Payoneer", status: "planned" },
    ],
  };
}

export type AdminPaystackSettingsView = {
  currency: SupportedCurrency;
  currencySource: "admin_store" | "env" | "default";
  enabledMethods: ActivePaymentMethodId[];
  callbackUrlOverride: string | null;
  callbackUrls: PaystackCallbackUrls;
  secretKeyConfigured: boolean;
  secretKeyMasked: string | null;
  secretKeySource: "admin_store" | "env" | "none";
  publicKeyConfigured: boolean;
  publicKey: string | null;
  publicKeySource: "admin_store" | "env" | "none";
  paystackMerchantId: string | null;
  googlePayMerchantId: string | null;
  googlePayEnvironment: "TEST" | "PRODUCTION";
  isTestMode: boolean;
  keyFormatWarning: string | null;
  firestoreAdminConfigured: boolean;
  persistenceMode: "firestore" | "runtime_memory";
  updatedAt: string | null;
  updatedBy: string | null;
};

export async function getAdminPaystackSettings(
  origin?: string | null,
): Promise<AdminPaystackSettingsView> {
  const { env, adminConfigured, persistenceMode, updatedAt, updatedBy } =
    await resolveEffectivePaystackConfig();
  const safeOrigin = normalizeSafeOrigin(origin);
  return {
    currency: env.currency,
    currencySource: env.currencySource,
    enabledMethods: env.enabledMethods,
    callbackUrlOverride: env.callbackUrlOverride,
    callbackUrls: buildPaystackCallbackUrls(safeOrigin, env.callbackUrlOverride),
    secretKeyConfigured: env.configured,
    secretKeyMasked: maskSecret(env.secretKey),
    secretKeySource: env.secretKeySource,
    publicKeyConfigured: Boolean(env.publicKey) && !env.publicKey.startsWith("sk_"),
    publicKey: env.publicKey || null,
    publicKeySource: env.publicKeySource,
    paystackMerchantId: env.paystackMerchantId || null,
    googlePayMerchantId: env.googlePayMerchantId || null,
    googlePayEnvironment: env.googlePayEnvironment,
    isTestMode: env.isTestMode,
    keyFormatWarning: env.keyFormatWarning,
    firestoreAdminConfigured: adminConfigured,
    persistenceMode,
    updatedAt,
    updatedBy,
  };
}

export type UpdateAdminPaystackInput = {
  currency?: string;
  enabledMethods?: string[];
  callbackUrlOverride?: string | null;
  secretKey?: string;
  clearStoredSecretKey?: boolean;
  publicKey?: string;
  clearStoredPublicKey?: boolean;
  paystackMerchantId?: string;
  googlePayMerchantId?: string;
  googlePayEnvironment?: string;
};

export async function updateAdminPaystackSettings(
  input: UpdateAdminPaystackInput,
  adminUid: string,
  origin?: string | null,
): Promise<
  { ok: true; settings: AdminPaystackSettingsView } | { ok: false; status: number; message: string }
> {
  const { env, adminConfigured } = await resolveEffectivePaystackConfig();
  const nowIso = new Date().toISOString();

  let nextCurrency: SupportedCurrency = env.currency;
  if (typeof input.currency === "string" && input.currency.trim()) {
    const normalized = normalizeCurrency(input.currency);
    if (!SUPPORTED_CURRENCIES.includes(normalized)) {
      return { ok: false, status: 400, message: "Unsupported Paystack currency." };
    }
    nextCurrency = normalized;
  }

  let nextMethods = env.enabledMethods;
  if (Array.isArray(input.enabledMethods)) {
    const valid = input.enabledMethods.filter((m): m is ActivePaymentMethodId =>
      isActivePaymentMethod(m),
    );
    if (valid.length === 0) {
      return {
        ok: false,
        status: 400,
        message: "Enable at least one active Paystack payment method.",
      };
    }
    nextMethods = Array.from(new Set(valid));
  }

  let nextCallbackUrl = env.callbackUrlOverride;
  if ("callbackUrlOverride" in input) {
    const rawCb = input.callbackUrlOverride?.trim() ?? "";
    if (!rawCb) {
      nextCallbackUrl = null;
    } else {
      const safeCb = normalizeSafeCallbackUrl(rawCb);
      if (!safeCb) {
        return {
          ok: false,
          status: 400,
          message:
            "Callback URL must be a valid https:// URL (or http://localhost for local testing).",
        };
      }
      nextCallbackUrl = safeCb;
    }
  }

  if (typeof input.secretKey === "string" && input.secretKey.trim()) {
    const sk = input.secretKey.trim();
    if (sk.startsWith("pk_")) {
      return {
        ok: false,
        status: 400,
        message:
          "That looks like a Public Key (pk_...). Paste your Secret Key (sk_test_... or sk_live_...) into Secret Key.",
      };
    }
    if (!sk.startsWith("sk_")) {
      return {
        ok: false,
        status: 400,
        message: "Paystack Secret Key must start with sk_test_ or sk_live_.",
      };
    }
  }

  if (typeof input.publicKey === "string" && input.publicKey.trim()) {
    const pk = input.publicKey.trim();
    if (pk.startsWith("sk_")) {
      return {
        ok: false,
        status: 400,
        message:
          "That looks like a Secret Key (sk_...). Paste your Public Key (pk_test_... or pk_live_...) into Public Key.",
      };
    }
    if (!pk.startsWith("pk_")) {
      return {
        ok: false,
        status: 400,
        message: "Paystack Public Key must start with pk_test_ or pk_live_.",
      };
    }
  }

  const nextSettings: StoredPaystackSettings = {
    currency: nextCurrency,
    enabledMethods: nextMethods,
    callbackUrlOverride: nextCallbackUrl,
    updatedAt: nowIso,
    updatedBy: adminUid,
  };

  let currentSecrets: StoredPaystackSecrets = runtimeSecretsOverride;
  if (adminConfigured) {
    try {
      currentSecrets =
        (await firestoreGetDoc<StoredPaystackSecrets>(
          PAYMENT_SECRETS_COLLECTION,
          PAYMENT_CREDENTIALS_DOC_ID,
        )) ?? {};
    } catch {
      currentSecrets = {};
    }
  }

  const nextSecrets: StoredPaystackSecrets = {
    ...currentSecrets,
    updatedAt: nowIso,
  };

  if (input.clearStoredSecretKey) {
    delete nextSecrets.secretKey;
  } else if (typeof input.secretKey === "string" && input.secretKey.trim()) {
    nextSecrets.secretKey = input.secretKey.trim();
  }

  if (input.clearStoredPublicKey) {
    delete nextSecrets.publicKey;
  } else if (typeof input.publicKey === "string" && input.publicKey.trim()) {
    nextSecrets.publicKey = input.publicKey.trim();
  }

  if (typeof input.paystackMerchantId === "string") {
    const val = input.paystackMerchantId.trim();
    if (val) nextSecrets.paystackMerchantId = val;
    else delete nextSecrets.paystackMerchantId;
  }

  if (typeof input.googlePayMerchantId === "string") {
    const val = input.googlePayMerchantId.trim();
    if (val) nextSecrets.googlePayMerchantId = val;
    else delete nextSecrets.googlePayMerchantId;
  }

  if (typeof input.googlePayEnvironment === "string") {
    nextSecrets.googlePayEnvironment =
      input.googlePayEnvironment.trim().toUpperCase() === "PRODUCTION" ? "PRODUCTION" : "TEST";
  }

  if (adminConfigured) {
    await Promise.all([
      firestoreSetDoc(PAYMENT_CONFIG_COLLECTION, PAYMENT_SETTINGS_DOC_ID, nextSettings),
      firestoreSetDoc(PAYMENT_SECRETS_COLLECTION, PAYMENT_CREDENTIALS_DOC_ID, nextSecrets),
    ]);
  } else {
    runtimeSettingsOverride = nextSettings;
    runtimeSecretsOverride = nextSecrets;
  }

  const settings = await getAdminPaystackSettings(origin);
  return { ok: true, settings };
}

export async function testAdminPaystackConnection(fetchImpl: typeof fetch = fetch): Promise<{
  ok: boolean;
  status: number;
  message: string;
  isTestMode: boolean;
  currency: SupportedCurrency;
}> {
  const { env } = await resolveEffectivePaystackConfig();
  if (!env.secretKey) {
    return {
      ok: false,
      status: 400,
      message:
        "Paystack Secret Key is not set yet. Add PAYSTACK_SECRET_KEY in Secrets or save it below.",
      isTestMode: env.isTestMode,
      currency: env.currency,
    };
  }
  if (env.secretKey.startsWith("pk_")) {
    return {
      ok: false,
      status: 400,
      message: env.keyFormatWarning || "Secret Key starts with pk_ instead of sk_.",
      isTestMode: env.isTestMode,
      currency: env.currency,
    };
  }

  try {
    const res = await fetchImpl(`${PAYSTACK_API_BASE}/balance`, {
      method: "GET",
      headers: { Authorization: `Bearer ${env.secretKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: Array<{ currency?: string; balance?: number }>;
    };

    if (!res.ok || !body.status) {
      return {
        ok: false,
        status: res.status === 401 ? 401 : 502,
        message: body.message || `Paystack rejected credentials (HTTP ${res.status}).`,
        isTestMode: env.isTestMode,
        currency: env.currency,
      };
    }

    const currencies = Array.isArray(body.data)
      ? body.data
          .map((item) => item.currency)
          .filter((c): c is string => typeof c === "string" && Boolean(c))
      : [];
    const balanceHint =
      currencies.length > 0 ? ` Account balance currencies: ${currencies.join(", ")}.` : "";
    const mismatchHint =
      currencies.length > 0 && !currencies.includes(env.currency)
        ? ` Warning: selected currency ${env.currency} is not in [${currencies.join(", ")}].`
        : "";

    return {
      ok: true,
      status: 200,
      message: `Connected to Paystack (${env.isTestMode ? "Test Mode" : "Live Mode"}).${balanceHint}${mismatchHint}`,
      isTestMode: env.isTestMode,
      currency: env.currency,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      message:
        err instanceof Error
          ? `Could not reach Paystack API: ${err.message}`
          : "Could not reach Paystack API right now.",
      isTestMode: env.isTestMode,
      currency: env.currency,
    };
  }
}

export function generateTransactionReference(): string {
  while (true) {
    runtimeTxnSeqCounter += 1;
    const candidate = formatSequentialTxnRef(runtimeTxnSeqCounter);
    if (!runtimeTransactions.has(candidate)) {
      return candidate;
    }
  }
}

function getOptionalFirebaseAdminFn<T>(
  name: "firestoreIncrementCounter" | "firestoreListDocs",
): T | null {
  try {
    const candidate = (firebaseAdmin as Record<string, unknown>)[name];
    return typeof candidate === "function" ? (candidate as T) : null;
  } catch {
    return null;
  }
}

async function generateSequentialTransactionReference(adminConfigured: boolean): Promise<string> {
  const incrementCounter = adminConfigured
    ? getOptionalFirebaseAdminFn<(counterId: string) => Promise<number>>(
        "firestoreIncrementCounter",
      )
    : null;
  if (adminConfigured && incrementCounter) {
    try {
      for (let i = 0; i < 4; i += 1) {
        const seq = await incrementCounter("paystack_txn_seq");
        const candidate = formatSequentialTxnRef(seq);
        const existing = await firestoreGetDoc("paymentTransactions", candidate).catch(() => null);
        if (!existing && !runtimeTransactions.has(candidate)) {
          runtimeTxnSeqCounter = Math.max(runtimeTxnSeqCounter, seq);
          return candidate;
        }
      }
    } catch (err) {
      console.warn("Firestore sequential counter unavailable, using server counter:", err);
    }
  }
  return generateTransactionReference();
}

export function normalizeSafeOrigin(rawOrigin?: string | null): string | null {
  if (!rawOrigin) return null;
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function verifyPaystackWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | null,
  secretKey: string,
): boolean {
  if (!secretKey || !signatureHeader) return false;
  const providedHex = signatureHeader.trim().toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(providedHex)) return false;

  const expectedHex = createHmac("sha512", secretKey).update(rawBody).digest("hex").toLowerCase();
  if (expectedHex.length !== providedHex.length) return false;

  return timingSafeEqual(Buffer.from(expectedHex, "utf8"), Buffer.from(providedHex, "utf8"));
}

async function readTransactionDoc(
  reference: string,
  adminReady: boolean,
  userIdToken?: string | null,
): Promise<PaymentTransactionSummary | null> {
  if (adminReady) {
    return firestoreGetDoc<PaymentTransactionSummary>("paymentTransactions", reference);
  }
  const mem = runtimeTransactions.get(reference);
  if (mem) return structuredClone(mem);
  if (userIdToken && typeof firestoreGetDocWithUserToken === "function") {
    return firestoreGetDocWithUserToken<PaymentTransactionSummary>(
      "paymentTransactions",
      reference,
      userIdToken,
    ).catch(() => null);
  }
  return null;
}

async function writeTransactionDoc(
  reference: string,
  data: PaymentTransactionSummary,
  adminReady: boolean,
): Promise<void> {
  runtimeTransactions.set(reference, structuredClone(data));
  if (adminReady) {
    await firestoreSetDoc("paymentTransactions", reference, data);
  }
}

async function readVipSubscriptionDoc(
  userId: string,
  adminReady: boolean,
  userIdToken?: string | null,
): Promise<VipSubscriptionDoc | null> {
  if (adminReady) {
    return firestoreGetDoc<VipSubscriptionDoc>("vipSubscriptions", userId);
  }
  const mem = runtimeVipSubscriptions.get(userId);
  if (mem) return structuredClone(mem);
  if (userIdToken && typeof firestoreGetDocWithUserToken === "function") {
    return firestoreGetDocWithUserToken<VipSubscriptionDoc>(
      "vipSubscriptions",
      userId,
      userIdToken,
    ).catch(() => null);
  }
  return null;
}

async function writeVipSubscriptionDoc(
  userId: string,
  data: VipSubscriptionDoc,
  adminReady: boolean,
): Promise<void> {
  runtimeVipSubscriptions.set(userId, structuredClone(data));
  if (adminReady) {
    await firestoreSetDoc("vipSubscriptions", userId, data);
  }
}

async function readDiscordConnectionDoc(
  userId: string,
  adminReady: boolean,
  userIdToken?: string | null,
): Promise<DiscordConnectionDoc | null> {
  if (adminReady) {
    const dbRow = await firestoreGetDoc<DiscordConnectionDoc>("discordConnections", userId).catch(
      () => null,
    );
    if (dbRow?.discordUserId) return dbRow;
  }
  const serverConn = await getMemberDiscordConnectionSummary(userId, userIdToken).catch(() => null);
  if (serverConn?.discordUserId) {
    return serverConn as unknown as DiscordConnectionDoc;
  }
  if (userIdToken && typeof firestoreGetDocWithUserToken === "function") {
    return firestoreGetDocWithUserToken<DiscordConnectionDoc>(
      "discordConnections",
      userId,
      userIdToken,
    ).catch(() => null);
  }
  return null;
}

async function readPlayerIdentityDoc(
  userId: string,
  adminReady: boolean,
  userIdToken?: string | null,
): Promise<PlayerIdentityRecord | null> {
  if (adminReady) {
    const dbRow = await firestoreGetDoc<PlayerIdentityRecord>("playerIdentities", userId).catch(
      () => null,
    );
    if (dbRow?.freeCityPlayerId) return dbRow;
  }
  const serverIdentity = await getMemberPermanentPlayerIdentity(userId, userIdToken).catch(
    () => null,
  );
  if (serverIdentity?.freeCityPlayerId) {
    return serverIdentity;
  }
  if (userIdToken && typeof firestoreGetDocWithUserToken === "function") {
    return firestoreGetDocWithUserToken<PlayerIdentityRecord>(
      "playerIdentities",
      userId,
      userIdToken,
    ).catch(() => null);
  }
  return null;
}

async function readReceiptDoc(
  paymentReference: string,
  adminReady: boolean,
  userIdToken?: string | null,
): Promise<PaymentReceiptRecord | null> {
  if (adminReady) {
    const dbRow = await firestoreGetDoc<PaymentReceiptRecord>(
      "paymentReceipts",
      paymentReference,
    ).catch(() => null);
    if (dbRow) return dbRow;
  }
  const mem = runtimePaymentReceipts.get(paymentReference);
  if (mem) return structuredClone(mem);
  if (userIdToken && typeof firestoreGetDocWithUserToken === "function") {
    return firestoreGetDocWithUserToken<PaymentReceiptRecord>(
      "paymentReceipts",
      paymentReference,
      userIdToken,
    ).catch(() => null);
  }
  return null;
}

async function writeReceiptDoc(
  paymentReference: string,
  data: PaymentReceiptRecord,
  adminReady: boolean,
): Promise<void> {
  runtimePaymentReceipts.set(paymentReference, structuredClone(data));
  if (adminReady) {
    await firestoreSetDoc("paymentReceipts", paymentReference, data);
  }
}

async function readDeliveryOrderDoc(
  orderId: string,
  adminReady: boolean,
  userIdToken?: string | null,
): Promise<DeliveryOrderRecord | null> {
  if (adminReady) {
    const dbRow = await firestoreGetDoc<DeliveryOrderRecord>("deliveryOrders", orderId).catch(
      () => null,
    );
    if (dbRow) return dbRow;
  }
  const mem = runtimeDeliveryOrders.get(orderId);
  if (mem) return structuredClone(mem);
  if (userIdToken && typeof firestoreGetDocWithUserToken === "function") {
    return firestoreGetDocWithUserToken<DeliveryOrderRecord>(
      "deliveryOrders",
      orderId,
      userIdToken,
    ).catch(() => null);
  }
  return null;
}

async function writeDeliveryOrderDoc(
  orderId: string,
  data: DeliveryOrderRecord,
  adminReady: boolean,
): Promise<void> {
  runtimeDeliveryOrders.set(orderId, structuredClone(data));
  if (adminReady) {
    await firestoreSetDoc("deliveryOrders", orderId, data);
  }
}

async function appendTopUpAuditLog(
  params: {
    action: TopUpAuditAction;
    actorUid: string;
    actorEmail: string;
    actorRole: "system" | "member" | "admin";
    paymentReference: string;
    orderId?: string | undefined;
    freeCityPlayerId?: string | undefined;
    discordUserId?: string | undefined;
    summary: string;
    details?: string | undefined;
  },
  adminReady: boolean,
): Promise<TopUpAuditLogRecord> {
  const performedAt = new Date().toISOString();
  const suffix = createHash("sha256")
    .update(`${params.action}:${params.paymentReference}:${performedAt}:${runtimeAuditLogs.size}`)
    .digest("hex")
    .slice(0, 10);
  const logId = `audit_${Date.now()}_${suffix}`;
  const entry: TopUpAuditLogRecord = {
    logId,
    action: params.action,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    paymentReference: params.paymentReference,
    ...(params.orderId ? { orderId: params.orderId } : {}),
    ...(params.freeCityPlayerId ? { freeCityPlayerId: params.freeCityPlayerId } : {}),
    ...(params.discordUserId ? { discordUserId: params.discordUserId } : {}),
    summary: params.summary,
    ...(params.details ? { details: params.details } : {}),
    performedAt,
  };
  runtimeAuditLogs.set(logId, structuredClone(entry));
  if (adminReady) {
    await firestoreSetDoc("topUpAuditLogs", logId, entry).catch((err) => {
      console.error("Failed writing topUpAuditLogs:", err);
    });
  }
  return entry;
}

export async function listMemberPaymentTransactionsServer(
  userId: string,
  userIdToken?: string | null,
): Promise<PaymentTransactionSummary[]> {
  const adminReady = await isFirestoreAdminConfigured();
  let dbItems: PaymentTransactionSummary[] = [];

  if (adminReady && typeof firestoreQueryByField === "function") {
    dbItems = await firestoreQueryByField<PaymentTransactionSummary>(
      "paymentTransactions",
      "userId",
      userId,
      40,
    ).catch(() => []);
  } else if (userIdToken && typeof firestoreQueryByFieldWithUserToken === "function") {
    dbItems = await firestoreQueryByFieldWithUserToken<PaymentTransactionSummary>(
      "paymentTransactions",
      "userId",
      userId,
      userIdToken,
      40,
    ).catch(() => []);
  }

  const byRef = new Map<string, PaymentTransactionSummary>();
  for (const item of dbItems) {
    if (item.reference) byRef.set(item.reference, item);
  }
  for (const [ref, mem] of runtimeTransactions.entries()) {
    if (mem.userId === userId) {
      byRef.set(ref, structuredClone(mem));
    }
  }

  return Array.from(byRef.values()).sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}

type PaystackInitApiResponse = {
  status?: boolean;
  message?: string;
  data?: {
    authorization_url?: string;
    access_code?: string;
    reference?: string;
  };
};

type PaystackVerifyApiResponse = {
  status?: boolean;
  message?: string;
  data?: {
    id?: number | string;
    status?: string;
    reference?: string;
    amount?: number;
    currency?: string;
    channel?: string;
    paid_at?: string;
    customer?: {
      email?: string;
    };
    metadata?: Record<string, unknown>;
  };
};

export type InitiateTopUpResult =
  | {
      ok: true;
      reference: string;
      accessCode: string;
      authorizationUrl: string;
      callbackUrl: string | null;
      publicKey: string | null;
      isTestMode: boolean;
      transaction: PaymentTransactionSummary;
    }
  | {
      ok: false;
      status: number;
      message: string;
    };

export async function initiatePaystackTopUp(params: {
  user: { uid: string; email: string };
  packageId: string;
  playerIdentifier: string;
  paymentMethod: string;
  origin?: string | null;
  userIdToken?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<InitiateTopUpResult> {
  const { env, adminConfigured } = await resolveEffectivePaystackConfig();
  if (!env.secretKey) {
    return {
      ok: false,
      status: 503,
      message: "Store checkout is temporarily unavailable. Please try again shortly.",
    };
  }

  if (env.secretKey.startsWith("pk_")) {
    return {
      ok: false,
      status: 400,
      message: "Store checkout is temporarily unavailable. Please try again shortly.",
    };
  }

  if (
    !isActivePaymentMethod(params.paymentMethod) ||
    !env.enabledMethods.includes(params.paymentMethod)
  ) {
    return {
      ok: false,
      status: 400,
      message:
        "Selected payment method is not currently active. Choose an enabled Paystack payment method.",
    };
  }

  const trimmedPlayerInput = (params.playerIdentifier ?? "").trim();
  const cleanPlayerId = trimmedPlayerInput
    ? validatePlayerIdentifier(trimmedPlayerInput)
    : formatProvisionalPlayerId(params.user.uid);
  if (!cleanPlayerId) {
    return {
      ok: false,
      status: 400,
      message: "Enter a valid Free City Player ID or in-game username (2–64 characters).",
    };
  }

  const fcPkg = findPackageById(params.packageId, env.currency);
  const vipPkg = fcPkg ? null : findVipTierById(params.packageId, env.currency);
  const pkg = fcPkg ?? vipPkg;
  if (!pkg) {
    return {
      ok: false,
      status: 400,
      message: "Selected Free City package was not found.",
    };
  }

  const catalogType: PaymentCatalogType = vipPkg ? "vip_subscription" : "fc_topup";

  const [linkedDiscord, playerIdentity, existingVipSub] = await Promise.all([
    readDiscordConnectionDoc(params.user.uid, adminConfigured, params.userIdToken),
    readPlayerIdentityDoc(params.user.uid, adminConfigured, params.userIdToken),
    vipPkg
      ? readVipSubscriptionDoc(params.user.uid, adminConfigured, params.userIdToken)
      : Promise.resolve(null),
  ]);

  let vipAction: "subscribe" | "renew" | "upgrade" | undefined;
  if (vipPkg) {
    const memberState = resolveMemberVipState({
      vipSubscription: existingVipSub,
      discordConnection: linkedDiscord,
    });
    const tierAction = getTierActionForMember(vipPkg, memberState);
    if (!tierAction.canPurchase) {
      return {
        ok: false,
        status: 400,
        message:
          "You already hold a higher active VIP Titans tier. You can renew your current tier or upgrade to a higher tier.",
      };
    }
    vipAction =
      tierAction.kind === "renew" || tierAction.kind === "upgrade" ? tierAction.kind : "subscribe";
  }

  const rawDiscordUserId =
    playerIdentity?.discordUserId?.trim() || linkedDiscord?.discordUserId?.trim() || "";
  const discordUserId = rawDiscordUserId ? rawDiscordUserId.slice(0, 64) : undefined;
  const resolvedPlayerIdentity = resolvePaymentPlayerId({
    freeCityPlayerId:
      playerIdentity?.freeCityPlayerId?.trim() || linkedDiscord?.freeCityPlayerId?.trim(),
    discordUserId,
    userId: params.user.uid,
  });
  const freeCityPlayerId = resolvedPlayerIdentity.id ?? undefined;
  const discordUsername =
    linkedDiscord?.username?.trim() || playerIdentity?.discordUsername?.trim() || undefined;

  const reference = await generateSequentialTransactionReference(adminConfigured);
  const orderId = `ORD-${reference}`;
  const receiptId = `RCP-${reference}`;
  const safeOrigin = normalizeSafeOrigin(params.origin);
  const callbackUrl =
    env.callbackUrlOverride ?? (safeOrigin ? `${safeOrigin}/api/payments/callback` : undefined);
  const method: ActivePaymentMethodId = params.paymentMethod;
  const channels = paystackChannelsForMethod(method, pkg.currency);
  const fetchFn = params.fetchImpl ?? fetch;

  const buildPayload = (includeChannels: boolean) => ({
    email: params.user.email,
    amount: String(pkg.amountMinor),
    currency: pkg.currency,
    reference,
    ...(includeChannels && channels && channels.length > 0 ? { channels } : {}),
    ...(callbackUrl ? { callback_url: callbackUrl } : {}),
    metadata: {
      userId: params.user.uid,
      email: params.user.email,
      ...(discordUserId ? { discordUserId } : {}),
      ...(freeCityPlayerId ? { freeCityPlayerId } : {}),
      orderId,
      catalogType,
      ...(vipAction ? { vipAction } : {}),
      packageId: pkg.id,
      packageName: pkg.name,
      fcAmount: pkg.fcAmount,
      playerIdentifier: cleanPlayerId,
      inGameAccountId: cleanPlayerId,
      paymentMethod: method,
      ...(callbackUrl ? { cancel_action: callbackUrl } : {}),
    },
  });

  const postInitialize = async (includeChannels: boolean) => {
    const res = await fetchFn(`${PAYSTACK_API_BASE}/transaction/initialize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildPayload(includeChannels)),
      signal: AbortSignal.timeout(12_000),
    });
    let parsed: PaystackInitApiResponse = {};
    try {
      parsed = (await res.json()) as PaystackInitApiResponse;
    } catch {
      parsed = {};
    }
    return { res, body: parsed };
  };

  let initAttempt: { res: Response; body: PaystackInitApiResponse };
  try {
    initAttempt = await postInitialize(Boolean(channels && channels.length > 0));
    // Auto-fallback: if merchant's Paystack dashboard does not enable one of the requested channels,
    // retry without restricting channels so Paystack renders all active channels for this currency.
    if (
      !initAttempt.res.ok &&
      initAttempt.res.status >= 400 &&
      initAttempt.res.status < 500 &&
      channels &&
      channels.length > 0 &&
      /channel/i.test(initAttempt.body.message ?? "")
    ) {
      initAttempt = await postInitialize(false);
    }
  } catch (err) {
    console.error("Paystack initialize network error:", err);
    return {
      ok: false,
      status: 502,
      message: "Could not reach Paystack payment initiation API right now.",
    };
  }

  const { res: paystackRes, body } = initAttempt;

  if (!paystackRes.ok || !body.status || !body.data?.access_code || !body.data?.authorization_url) {
    const rawMsg =
      body.message || `Payment provider could not start checkout (${paystackRes.status}).`;
    const isCurrencyRejection = /currency/i.test(rawMsg);
    const friendlyMsg = isCurrencyRejection
      ? `The ${pkg.currency} currency option is temporarily unavailable for checkout. Please contact Free City support.`
      : rawMsg;
    return {
      ok: false,
      status: paystackRes.status >= 400 && paystackRes.status < 500 ? 400 : 502,
      message: friendlyMsg,
    };
  }

  const nowIso = new Date().toISOString();
  const txRecord: PaymentTransactionSummary = {
    reference,
    userId: params.user.uid,
    ...(discordUserId ? { discordUserId } : {}),
    ...(freeCityPlayerId ? { freeCityPlayerId } : {}),
    inGameAccountId: cleanPlayerId,
    orderId,
    receiptId,
    email: params.user.email,
    packageId: pkg.id,
    packageName: pkg.name,
    ...(vipPkg ? { catalogType: "vip_subscription" as const } : {}),
    ...(vipAction ? { vipAction } : {}),
    fcAmount: pkg.fcAmount,
    amountMinor: pkg.amountMinor,
    currency: pkg.currency,
    playerIdentifier: cleanPlayerId,
    paymentMethod: method,
    provider: "paystack",
    status: "pending",
    deliveryStatus: "pending_verification",
    orderDeliveryStatus: "Awaiting Payment",
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const initialOrder: DeliveryOrderRecord = {
    orderId,
    paymentReference: reference,
    receiptId,
    userId: params.user.uid,
    memberEmail: params.user.email,
    ...(discordUserId ? { discordUserId } : {}),
    ...(discordUsername ? { discordUsername } : {}),
    ...(freeCityPlayerId ? { freeCityPlayerId } : {}),
    inGameAccountId: cleanPlayerId,
    packageId: pkg.id,
    purchasedItems: pkg.name,
    catalogType,
    fcAmount: pkg.fcAmount,
    amountMinor: pkg.amountMinor,
    currency: pkg.currency,
    paymentStatus: "pending",
    deliveryStatus: "Awaiting Payment",
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await Promise.all([
    writeTransactionDoc(reference, txRecord, adminConfigured),
    writeDeliveryOrderDoc(orderId, initialOrder, adminConfigured),
    appendTopUpAuditLog(
      {
        action: "payment_initiated",
        actorUid: params.user.uid,
        actorEmail: params.user.email,
        actorRole: "member",
        paymentReference: reference,
        orderId,
        freeCityPlayerId,
        discordUserId,
        summary: `Initiated ${pkg.name} (${formatPriceMinor(pkg.amountMinor, pkg.currency)}) for in-game ID "${cleanPlayerId}".`,
      },
      adminConfigured,
    ),
  ]);

  return {
    ok: true,
    reference,
    accessCode: body.data.access_code,
    authorizationUrl: body.data.authorization_url,
    callbackUrl: callbackUrl ?? null,
    publicKey: env.publicKey && !env.publicKey.startsWith("sk_") ? env.publicKey : null,
    isTestMode: env.isTestMode,
    transaction: txRecord,
  };
}

export type VerifyTopUpResult =
  | {
      ok: true;
      idempotent: boolean;
      transaction: PaymentTransactionSummary;
      receipt?: PaymentReceiptRecord;
      order?: DeliveryOrderRecord;
    }
  | {
      ok: false;
      status: number;
      message: string;
    };

export async function verifyPaystackTransaction(params: {
  reference: string;
  expectedUserId?: string;
  expectedUserEmail?: string;
  userIdToken?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<VerifyTopUpResult> {
  const reference = params.reference.trim();
  if (!REFERENCE_REGEX.test(reference)) {
    return { ok: false, status: 400, message: "Malformed payment transaction reference." };
  }

  const inflight = pendingVerificationLocks.get(reference);
  if (inflight) {
    const result = await inflight;
    if (result.ok && params.expectedUserId && result.transaction.userId !== params.expectedUserId) {
      return {
        ok: false,
        status: 403,
        message: "You do not have permission to verify this transaction.",
      };
    }
    return result.ok ? { ...result, idempotent: true } : result;
  }

  const work = verifyPaystackTransactionInternal(params, reference);
  pendingVerificationLocks.set(reference, work);
  try {
    return await work;
  } finally {
    pendingVerificationLocks.delete(reference);
  }
}

async function verifyPaystackTransactionInternal(
  params: {
    reference: string;
    expectedUserId?: string;
    expectedUserEmail?: string;
    userIdToken?: string | null;
    fetchImpl?: typeof fetch;
  },
  reference: string,
): Promise<VerifyTopUpResult> {
  const { env, adminConfigured } = await resolveEffectivePaystackConfig();
  if (!env.configured) {
    return {
      ok: false,
      status: 503,
      message: "Paystack server credentials are not configured.",
    };
  }

  let existing = await readTransactionDoc(reference, adminConfigured, params.userIdToken);
  if (existing && params.expectedUserId && existing.userId !== params.expectedUserId) {
    return {
      ok: false,
      status: 403,
      message: "You do not have permission to verify this transaction.",
    };
  }

  if (existing?.status === "successful") {
    const orderId = existing.orderId || `ORD-${reference}`;
    const [existingReceipt, existingOrder] = await Promise.all([
      readReceiptDoc(reference, adminConfigured, params.userIdToken),
      readDeliveryOrderDoc(orderId, adminConfigured, params.userIdToken),
    ]);
    return {
      ok: true,
      idempotent: true,
      transaction: existing,
      ...(existingReceipt ? { receipt: existingReceipt } : {}),
      ...(existingOrder ? { order: existingOrder } : {}),
    };
  }

  const fetchFn = params.fetchImpl ?? fetch;
  let verifyRes: Response;
  try {
    verifyRes = await fetchFn(
      `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${env.secretKey}`,
        },
        signal: AbortSignal.timeout(12_000),
      },
    );
  } catch (err) {
    console.error("Paystack verify network error:", err);
    return {
      ok: false,
      status: 502,
      message: "Could not reach Paystack verification API right now.",
    };
  }

  let body: PaystackVerifyApiResponse = {};
  try {
    body = (await verifyRes.json()) as PaystackVerifyApiResponse;
  } catch {
    body = {};
  }

  if (!verifyRes.ok || !body.status || !body.data) {
    return {
      ok: false,
      status: verifyRes.status >= 400 && verifyRes.status < 500 ? 400 : 502,
      message: body.message || `Paystack verification returned HTTP ${verifyRes.status}.`,
    };
  }

  // Reconstruct authoritative record from server catalog + verified metadata if runtime memory was recycled
  if (!existing) {
    const meta = body.data.metadata ?? {};
    const metaUserId = typeof meta["userId"] === "string" ? meta["userId"].trim() : "";
    const metaPackageId = typeof meta["packageId"] === "string" ? meta["packageId"].trim() : "";
    const metaPlayerId =
      typeof meta["inGameAccountId"] === "string" && meta["inGameAccountId"].trim()
        ? meta["inGameAccountId"].trim()
        : typeof meta["playerIdentifier"] === "string" && meta["playerIdentifier"].trim()
          ? meta["playerIdentifier"].trim()
          : "Member";
    const metaMethod =
      typeof meta["paymentMethod"] === "string" && isActivePaymentMethod(meta["paymentMethod"])
        ? meta["paymentMethod"]
        : "paystack_card_bank";
    const verifiedCurrency = normalizeCurrency(body.data.currency || env.currency);
    const catalogPkg =
      findPackageById(metaPackageId, verifiedCurrency) ??
      findVipTierById(metaPackageId, verifiedCurrency);

    if (!metaUserId || !catalogPkg) {
      return {
        ok: false,
        status: 404,
        message: "Transaction reference was not found in the register.",
      };
    }

    if (params.expectedUserId && metaUserId !== params.expectedUserId) {
      return {
        ok: false,
        status: 403,
        message: "You do not have permission to verify this transaction.",
      };
    }

    const metaDiscordUserId =
      typeof meta["discordUserId"] === "string" && meta["discordUserId"].trim()
        ? meta["discordUserId"].trim()
        : undefined;
    const metaFreeCityPlayerId =
      resolvePaymentPlayerId({
        freeCityPlayerId:
          typeof meta["freeCityPlayerId"] === "string" ? meta["freeCityPlayerId"].trim() : null,
        discordUserId: metaDiscordUserId,
        userId: metaUserId,
      }).id ?? undefined;

    const reconstructedEmail =
      params.expectedUserEmail ||
      (typeof body.data.customer?.email === "string" ? body.data.customer.email.trim() : "") ||
      (typeof meta["email"] === "string" ? meta["email"].trim() : "");

    const nowIso = new Date().toISOString();
    existing = {
      reference,
      userId: metaUserId,
      ...(metaDiscordUserId ? { discordUserId: metaDiscordUserId } : {}),
      ...(metaFreeCityPlayerId ? { freeCityPlayerId: metaFreeCityPlayerId } : {}),
      inGameAccountId: metaPlayerId,
      orderId: typeof meta["orderId"] === "string" ? meta["orderId"] : `ORD-${reference}`,
      receiptId: `RCP-${reference}`,
      email: reconstructedEmail,
      packageId: catalogPkg.id,
      packageName: catalogPkg.name,
      ...(isVipTitanTierId(catalogPkg.id) ? { catalogType: "vip_subscription" as const } : {}),
      fcAmount: catalogPkg.fcAmount,
      amountMinor: catalogPkg.amountMinor,
      currency: catalogPkg.currency,
      playerIdentifier: metaPlayerId,
      paymentMethod: metaMethod,
      provider: "paystack",
      status: "pending",
      deliveryStatus: "pending_verification",
      orderDeliveryStatus: "Awaiting Payment",
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const providerStatus = String(body.data.status ?? "")
    .trim()
    .toLowerCase();
  const providerChannel =
    typeof body.data.channel === "string" ? body.data.channel.trim().slice(0, 40) : undefined;
  const nowIso = new Date().toISOString();
  const orderId = existing.orderId || `ORD-${reference}`;
  const receiptId = existing.receiptId || `RCP-${reference}`;

  if (providerStatus === "success") {
    const verifiedAmount = Number(body.data.amount);
    const verifiedCurrency = String(body.data.currency ?? "")
      .trim()
      .toUpperCase();
    const verifiedRef = String(body.data.reference ?? "").trim();

    if (
      verifiedRef !== reference ||
      !Number.isFinite(verifiedAmount) ||
      verifiedAmount !== existing.amountMinor ||
      verifiedCurrency !== existing.currency
    ) {
      const mismatched: PaymentTransactionSummary = {
        ...existing,
        ...(providerChannel ? { providerChannel } : {}),
        status: "failed",
        deliveryStatus: "not_applicable",
        orderDeliveryStatus: "Failed",
        updatedAt: nowIso,
      };
      await writeTransactionDoc(reference, mismatched, adminConfigured);
      const existingOrder = await readDeliveryOrderDoc(
        orderId,
        adminConfigured,
        params.userIdToken,
      );
      if (existingOrder) {
        await writeDeliveryOrderDoc(
          orderId,
          {
            ...existingOrder,
            paymentStatus: "failed",
            deliveryStatus: "Failed",
            failureReason: "Verified Paystack amount or currency did not match package price.",
            updatedAt: nowIso,
          },
          adminConfigured,
        );
      }
      await appendTopUpAuditLog(
        {
          action: "payment_failed",
          actorUid: existing.userId,
          actorEmail: existing.email,
          actorRole: "system",
          paymentReference: reference,
          orderId,
          freeCityPlayerId: existing.freeCityPlayerId,
          discordUserId: existing.discordUserId,
          summary: `Verification mismatch on ${reference} (amount/currency did not match).`,
        },
        adminConfigured,
      );
      return {
        ok: false,
        status: 409,
        message:
          "Payment verification failed: verified Paystack amount or currency did not match this FC package.",
      };
    }

    const identity =
      !isValidFreeCityPlayerId(existing.freeCityPlayerId) || !existing.discordUserId
        ? await readPlayerIdentityDoc(existing.userId, adminConfigured, params.userIdToken)
        : null;
    const discordUserId = existing.discordUserId || identity?.discordUserId;
    const freeCityPlayerId =
      resolvePaymentPlayerId({
        freeCityPlayerId: identity?.freeCityPlayerId || existing.freeCityPlayerId,
        discordUserId,
        userId: existing.userId,
      }).id ?? undefined;
    const inGameAccountId = existing.inGameAccountId || existing.playerIdentifier;
    const deliveryDeadline =
      existing.deliveryDeadline ||
      new Date(Date.parse(nowIso) + TWENTY_FOUR_HOURS_MS).toISOString();

    const verifiedTx: PaymentTransactionSummary = {
      ...existing,
      ...(discordUserId ? { discordUserId } : {}),
      ...(freeCityPlayerId ? { freeCityPlayerId } : {}),
      inGameAccountId,
      orderId,
      receiptId,
      ...(providerChannel ? { providerChannel } : {}),
      status: "successful",
      // Do NOT mark as delivered automatically; remains awaiting admin/game ledger within 24h SLA.
      deliveryStatus: "awaiting_game_ledger",
      orderDeliveryStatus: "Awaiting Delivery",
      deliveryDeadline,
      verifiedAt: nowIso,
      updatedAt: nowIso,
    };
    await writeTransactionDoc(reference, verifiedTx, adminConfigured);

    if (verifiedTx.catalogType === "vip_subscription" || isVipTitanTierId(verifiedTx.packageId)) {
      await activateVerifiedVipSubscription(
        verifiedTx,
        nowIso,
        adminConfigured,
        params.userIdToken,
      );
    }

    const existingOrder = await readDeliveryOrderDoc(orderId, adminConfigured, params.userIdToken);
    const catalogType: PaymentCatalogType =
      verifiedTx.catalogType === "vip_subscription" || isVipTitanTierId(verifiedTx.packageId)
        ? "vip_subscription"
        : "fc_topup";
    const nextOrderDeliveryStatus: OrderDeliveryStatus =
      existingOrder &&
      (existingOrder.deliveryStatus === "Delivered" ||
        existingOrder.deliveryStatus === "Processing")
        ? existingOrder.deliveryStatus
        : "Awaiting Delivery";

    const nextOrder: DeliveryOrderRecord = {
      ...(existingOrder ?? {
        orderId,
        paymentReference: reference,
        userId: verifiedTx.userId,
        memberEmail: verifiedTx.email,
        inGameAccountId,
        packageId: verifiedTx.packageId,
        purchasedItems: verifiedTx.packageName,
        catalogType,
        fcAmount: verifiedTx.fcAmount,
        amountMinor: verifiedTx.amountMinor,
        currency: verifiedTx.currency,
        createdAt: verifiedTx.createdAt || nowIso,
      }),
      receiptId,
      ...(discordUserId ? { discordUserId } : {}),
      ...(freeCityPlayerId ? { freeCityPlayerId } : {}),
      paymentStatus: "successful",
      deliveryStatus: nextOrderDeliveryStatus,
      verifiedAt: nowIso,
      deliveryDeadline,
      updatedAt: nowIso,
    };
    await writeDeliveryOrderDoc(orderId, nextOrder, adminConfigured);

    // Trigger 3-Channel Receipt (Web/PDF record + Email + Discord DM) once per verified payment
    let finalReceipt = await readReceiptDoc(reference, adminConfigured, params.userIdToken);
    if (!finalReceipt) {
      const baseMethodLabel = formatPaymentMethodLabel(verifiedTx.paymentMethod);
      const paymentMethodLabel = providerChannel
        ? `${baseMethodLabel} • ${providerChannel.replace(/_/g, " ").toUpperCase()}`
        : baseMethodLabel;

      const draftReceipt: PaymentReceiptRecord = {
        receiptId,
        paymentReference: reference,
        orderId,
        userId: verifiedTx.userId,
        memberEmail: verifiedTx.email,
        ...(discordUserId ? { discordUserId } : {}),
        ...(existingOrder?.discordUsername
          ? { discordUsername: existingOrder.discordUsername }
          : {}),
        ...(freeCityPlayerId ? { freeCityPlayerId } : {}),
        inGameAccountId,
        itemPurchased: verifiedTx.packageName,
        packageId: verifiedTx.packageId,
        catalogType,
        fcAmount: verifiedTx.fcAmount,
        amountMinor: verifiedTx.amountMinor,
        currency: verifiedTx.currency,
        formattedAmount: formatPriceMinor(verifiedTx.amountMinor, verifiedTx.currency),
        paymentMethod: verifiedTx.paymentMethod,
        paymentMethodLabel,
        ...(providerChannel ? { providerChannel } : {}),
        paymentStatus: "SUCCESSFUL",
        deliveryStatus: nextOrderDeliveryStatus,
        deliveryNotice: DELIVERY_SLA_NOTICE,
        issuedAt: nowIso,
        verifiedAt: nowIso,
        deliveryDeadline,
        emailStatus: "pending",
        discordDmStatus: "pending",
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const emailCredentials = await resolveStoredEmailCredentials().catch(() => undefined);
      const [emailRes, dmRes] = await Promise.all([
        sendReceiptEmail(draftReceipt, fetchFn, emailCredentials),
        sendPaymentReceiptDiscordDm(draftReceipt, fetchFn),
      ]);

      finalReceipt = {
        ...draftReceipt,
        emailStatus: emailRes.status,
        ...(emailRes.ok ? { emailSentAt: nowIso } : {}),
        ...(emailRes.error ? { emailError: emailRes.error } : {}),
        discordDmStatus: dmRes.status,
        ...(dmRes.ok ? { discordDmSentAt: nowIso } : {}),
        ...(dmRes.error ? { discordDmError: dmRes.error } : {}),
        updatedAt: nowIso,
      };
      await writeReceiptDoc(reference, finalReceipt, adminConfigured);

      await Promise.all([
        appendTopUpAuditLog(
          {
            action: "payment_verified",
            actorUid: verifiedTx.userId,
            actorEmail: verifiedTx.email || "system",
            actorRole: "system",
            paymentReference: reference,
            orderId,
            freeCityPlayerId,
            discordUserId,
            summary: `Paystack verified ${reference} (${finalReceipt.formattedAmount}) — queued for 24h delivery.`,
          },
          adminConfigured,
        ),
        appendTopUpAuditLog(
          {
            action: emailRes.ok ? "receipt_email_sent" : "receipt_email_failed",
            actorUid: "system",
            actorEmail: verifiedTx.email || "system",
            actorRole: "system",
            paymentReference: reference,
            orderId,
            freeCityPlayerId,
            discordUserId,
            summary: emailRes.ok
              ? `Email receipt sent to ${verifiedTx.email}.`
              : `Email receipt status: ${emailRes.status} (${emailRes.error || "unavailable"}).`,
          },
          adminConfigured,
        ),
        appendTopUpAuditLog(
          {
            action: dmRes.ok ? "receipt_dm_sent" : "receipt_dm_failed",
            actorUid: "system",
            actorEmail: verifiedTx.email || "system",
            actorRole: "system",
            paymentReference: reference,
            orderId,
            freeCityPlayerId,
            discordUserId,
            summary: dmRes.ok
              ? `Discord DM receipt delivered to ${discordUserId}.`
              : `Discord DM receipt status: ${dmRes.status} (${dmRes.error || "unavailable"}).`,
          },
          adminConfigured,
        ),
      ]);
    }

    return {
      ok: true,
      idempotent: false,
      transaction: verifiedTx,
      receipt: finalReceipt,
      order: nextOrder,
    };
  }

  if (
    providerStatus === "failed" ||
    providerStatus === "abandoned" ||
    providerStatus === "reversed"
  ) {
    const failedTx: PaymentTransactionSummary = {
      ...existing,
      ...(providerChannel ? { providerChannel } : {}),
      status: "failed",
      deliveryStatus: "not_applicable",
      orderDeliveryStatus: "Failed",
      updatedAt: nowIso,
    };
    await writeTransactionDoc(reference, failedTx, adminConfigured);

    const existingOrder = await readDeliveryOrderDoc(orderId, adminConfigured, params.userIdToken);
    if (existingOrder) {
      await writeDeliveryOrderDoc(
        orderId,
        {
          ...existingOrder,
          paymentStatus: "failed",
          deliveryStatus: "Failed",
          failureReason: `Paystack returned status "${providerStatus}".`,
          updatedAt: nowIso,
        },
        adminConfigured,
      );
    }
    await appendTopUpAuditLog(
      {
        action: "payment_failed",
        actorUid: existing.userId,
        actorEmail: existing.email || "system",
        actorRole: "system",
        paymentReference: reference,
        orderId,
        freeCityPlayerId: existing.freeCityPlayerId,
        discordUserId: existing.discordUserId,
        summary: `Payment ${reference} failed with Paystack status "${providerStatus}".`,
      },
      adminConfigured,
    );
    return { ok: true, idempotent: false, transaction: failedTx };
  }

  const pendingTx: PaymentTransactionSummary = {
    ...existing,
    ...(providerChannel ? { providerChannel } : {}),
    status: "pending",
    deliveryStatus: "pending_verification",
    orderDeliveryStatus: "Awaiting Payment",
    updatedAt: nowIso,
  };
  await writeTransactionDoc(reference, pendingTx, adminConfigured);
  return { ok: true, idempotent: false, transaction: pendingTx };
}

export async function resolvePaystackCallbackTarget(
  reference: string,
  fetchImpl: typeof fetch = fetch,
): Promise<"/dashboard/vip" | "/dashboard/top-up"> {
  const cleanRef = reference.trim();
  if (!REFERENCE_REGEX.test(cleanRef)) {
    return "/dashboard/top-up";
  }

  const { env, adminConfigured } = await resolveEffectivePaystackConfig();
  const existing = await readTransactionDoc(cleanRef, adminConfigured).catch(() => null);
  if (existing) {
    if (existing.catalogType === "vip_subscription" || isVipTitanTierId(existing.packageId)) {
      return "/dashboard/vip";
    }
    return "/dashboard/top-up";
  }

  if (env.configured) {
    try {
      const res = await fetchImpl(
        `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(cleanRef)}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${env.secretKey}` },
          signal: AbortSignal.timeout(5_000),
        },
      );
      const body = (await res.json().catch(() => ({}))) as PaystackVerifyApiResponse;
      const meta = body.data?.metadata ?? {};
      if (
        meta["catalogType"] === "vip_subscription" ||
        (typeof meta["packageId"] === "string" && isVipTitanTierId(meta["packageId"]))
      ) {
        return "/dashboard/vip";
      }
    } catch {
      // Fall back cleanly to top-up route if Paystack lookup times out
    }
  }

  return "/dashboard/top-up";
}

export type WebhookProcessResult =
  | {
      ok: true;
      status: 200;
      deduplicated: boolean;
      event: string;
      reference?: string;
    }
  | {
      ok: false;
      status: number;
      message: string;
    };

export async function processPaystackWebhook(params: {
  rawBody: Buffer;
  signatureHeader: string | null;
  fetchImpl?: typeof fetch;
}): Promise<WebhookProcessResult> {
  const { env, adminConfigured } = await resolveEffectivePaystackConfig();
  if (!env.configured) {
    return { ok: false, status: 503, message: "Paystack webhook secret is not configured." };
  }

  if (!verifyPaystackWebhookSignature(params.rawBody, params.signatureHeader, env.secretKey)) {
    return { ok: false, status: 401, message: "Invalid Paystack webhook signature." };
  }

  let payload: { event?: unknown; data?: Record<string, unknown> } = {};
  try {
    payload = JSON.parse(params.rawBody.toString("utf8")) as {
      event?: unknown;
      data?: Record<string, unknown>;
    };
  } catch {
    return { ok: false, status: 400, message: "Invalid JSON webhook payload." };
  }

  const event = typeof payload.event === "string" ? payload.event.trim().slice(0, 64) : "";
  const data = payload.data ?? {};
  const reference =
    typeof data["reference"] === "string" && data["reference"].trim()
      ? data["reference"].trim()
      : typeof data["transaction_reference"] === "string"
        ? data["transaction_reference"].trim()
        : "";

  if (!event || !reference || !REFERENCE_REGEX.test(reference)) {
    return { ok: true, status: 200, deduplicated: false, event: event || "ignored" };
  }

  const providerEventId =
    typeof data["id"] === "string" || typeof data["id"] === "number"
      ? String(data["id"])
      : reference;
  const dedupeId = `wh_${createHash("sha256")
    .update(`${event}:${providerEventId}:${reference}`)
    .digest("hex")
    .slice(0, 48)}`;

  const alreadyProcessed = adminConfigured
    ? await firestoreGetDoc("paymentWebhookEvents", dedupeId)
    : (runtimeWebhookEvents.get(dedupeId) ?? null);
  if (alreadyProcessed) {
    return { ok: true, status: 200, deduplicated: true, event, reference };
  }

  if (event === "charge.success") {
    const result = await verifyPaystackTransaction({
      reference,
      ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
    });
    if (!result.ok && result.status >= 500) {
      return { ok: false, status: result.status, message: result.message };
    }
  } else if (event === "charge.failed") {
    const existing = await readTransactionDoc(reference, adminConfigured);
    if (existing && existing.status !== "successful" && existing.status !== "refunded") {
      const nowIso = new Date().toISOString();
      const channel =
        typeof data["channel"] === "string"
          ? data["channel"].trim().slice(0, 40)
          : existing.providerChannel;
      await writeTransactionDoc(
        reference,
        {
          ...existing,
          ...(channel ? { providerChannel: channel } : {}),
          status: "failed",
          deliveryStatus: "not_applicable",
          orderDeliveryStatus: "Failed",
          updatedAt: nowIso,
        },
        adminConfigured,
      );
      const orderId = existing.orderId || `ORD-${reference}`;
      const existingOrder = await readDeliveryOrderDoc(orderId, adminConfigured);
      if (existingOrder) {
        await writeDeliveryOrderDoc(
          orderId,
          {
            ...existingOrder,
            paymentStatus: "failed",
            deliveryStatus: "Failed",
            failureReason: "Paystack charge.failed webhook received.",
            updatedAt: nowIso,
          },
          adminConfigured,
        );
      }
      await appendTopUpAuditLog(
        {
          action: "payment_failed",
          actorUid: existing.userId,
          actorEmail: existing.email || "paystack-webhook",
          actorRole: "system",
          paymentReference: reference,
          orderId,
          freeCityPlayerId: existing.freeCityPlayerId,
          discordUserId: existing.discordUserId,
          summary: `Paystack webhook charge.failed marked ${reference} as Failed.`,
        },
        adminConfigured,
      );
    }
  } else if (event === "refund.processed") {
    const existing = await readTransactionDoc(reference, adminConfigured);
    if (existing) {
      const nowIso = new Date().toISOString();
      await writeTransactionDoc(
        reference,
        {
          ...existing,
          status: "refunded",
          deliveryStatus: "not_applicable",
          orderDeliveryStatus: "Refunded",
          refundedAt: nowIso,
          updatedAt: nowIso,
        },
        adminConfigured,
      );
      const orderId = existing.orderId || `ORD-${reference}`;
      const [existingOrder, existingReceipt] = await Promise.all([
        readDeliveryOrderDoc(orderId, adminConfigured),
        readReceiptDoc(reference, adminConfigured),
      ]);
      if (existingOrder) {
        await writeDeliveryOrderDoc(
          orderId,
          {
            ...existingOrder,
            paymentStatus: "refunded",
            deliveryStatus: "Refunded",
            refundedAt: nowIso,
            refundReason: "Paystack refund.processed webhook",
            updatedAt: nowIso,
          },
          adminConfigured,
        );
      }
      if (existingReceipt) {
        await writeReceiptDoc(
          reference,
          {
            ...existingReceipt,
            paymentStatus: "REFUNDED",
            deliveryStatus: "Refunded",
            updatedAt: nowIso,
          },
          adminConfigured,
        );
      }
      await appendTopUpAuditLog(
        {
          action: "order_refunded",
          actorUid: "paystack-webhook",
          actorEmail: existing.email || "paystack-webhook",
          actorRole: "system",
          paymentReference: reference,
          orderId,
          freeCityPlayerId: existing.freeCityPlayerId,
          discordUserId: existing.discordUserId,
          summary: `Paystack refund.processed marked ${reference} as Refunded.`,
        },
        adminConfigured,
      );
    }
  }

  const webhookRecord = {
    eventId: dedupeId,
    eventType: event,
    reference,
    processedAt: new Date().toISOString(),
  };
  if (adminConfigured) {
    await firestoreSetDoc("paymentWebhookEvents", dedupeId, webhookRecord);
  } else {
    runtimeWebhookEvents.set(dedupeId, webhookRecord);
  }

  return { ok: true, status: 200, deduplicated: false, event, reference };
}

async function activateVerifiedVipSubscription(
  tx: PaymentTransactionSummary,
  nowIso: string,
  adminConfigured: boolean,
  userIdToken?: string | null,
): Promise<void> {
  if (!isVipTitanTierId(tx.packageId)) return;
  const tier = findVipTierById(tx.packageId, tx.currency);
  if (!tier) return;

  const existingSub = await readVipSubscriptionDoc(tx.userId, adminConfigured, userIdToken);
  if (existingSub && existingSub.lastTransactionReference === tx.reference) {
    return;
  }

  const nowMs = Date.parse(nowIso);
  const existingExpiresMs = existingSub ? Date.parse(existingSub.expiresAt) : NaN;
  const hasActiveWindow =
    existingSub?.status === "active" &&
    !Number.isNaN(existingExpiresMs) &&
    existingExpiresMs > nowMs;

  let startsAt = nowIso;
  let expiresAt = new Date(nowMs + VIP_CYCLE_DURATION_MS).toISOString();

  if (hasActiveWindow && existingSub) {
    if (existingSub.tierId === tier.id) {
      // Same-tier renewal extends from the current active expiry timestamp
      startsAt = existingSub.startsAt;
      expiresAt = new Date(existingExpiresMs + VIP_CYCLE_DURATION_MS).toISOString();
    } else if (tier.rank > existingSub.tierRank) {
      // Upgrade to higher tier: keep at least 30 days from upgrade or remaining window if longer
      const upgradeEndMs = Math.max(nowMs + VIP_CYCLE_DURATION_MS, existingExpiresMs);
      expiresAt = new Date(upgradeEndMs).toISOString();
    }
  }

  const subscriptionDoc: VipSubscriptionDoc = {
    userId: tx.userId,
    ...(tx.discordUserId ? { discordUserId: tx.discordUserId } : {}),
    playerIdentifier: tx.playerIdentifier,
    tierId: tier.id,
    tierName: tier.name,
    tierRank: tier.rank,
    amountMinor: tx.amountMinor,
    currency: tx.currency,
    status: "active",
    // Do NOT mark in-game perks delivered automatically until a verified game delivery API exists
    inGameDeliveryStatus: "awaiting_game_ledger",
    startsAt,
    expiresAt,
    lastTransactionReference: tx.reference,
    ...(existingSub && existingSub.tierId !== tier.id
      ? { previousTierId: existingSub.tierId }
      : {}),
    updatedAt: nowIso,
  };

  await writeVipSubscriptionDoc(tx.userId, subscriptionDoc, adminConfigured);
}

export type MemberVipStatusResponse = {
  ok: true;
  firestoreAdminConfigured: boolean;
  currency: SupportedCurrency;
  vipPackages: PricedVipTitanPackage[];
  subscription: VipSubscriptionDoc | null;
  resolvedState: ResolvedMemberVipState | null;
};

export async function getMemberVipStatus(
  userId: string,
  userIdToken?: string | null,
): Promise<MemberVipStatusResponse> {
  const { env, adminConfigured } = await resolveEffectivePaystackConfig();
  const vipPackages = getVipPackagesForCurrency(env.currency);

  const [subscription, discordConnection] = await Promise.all([
    readVipSubscriptionDoc(userId, adminConfigured, userIdToken),
    readDiscordConnectionDoc(userId, adminConfigured, userIdToken),
  ]);

  const resolvedState = resolveMemberVipState({
    vipSubscription: subscription,
    discordConnection,
  });

  return {
    ok: true,
    firestoreAdminConfigured: adminConfigured,
    currency: env.currency,
    vipPackages,
    subscription,
    resolvedState,
  };
}

export async function listMemberDeliveryOrdersAndReceipts(
  userId: string,
  userIdToken?: string | null,
): Promise<{
  orders: DeliveryOrderRecord[];
  receipts: PaymentReceiptRecord[];
}> {
  const adminReady = await isFirestoreAdminConfigured();
  let dbOrders: DeliveryOrderRecord[] = [];
  let dbReceipts: PaymentReceiptRecord[] = [];

  if (adminReady && typeof firestoreQueryByField === "function") {
    [dbOrders, dbReceipts] = await Promise.all([
      firestoreQueryByField<DeliveryOrderRecord>("deliveryOrders", "userId", userId, 50).catch(
        () => [],
      ),
      firestoreQueryByField<PaymentReceiptRecord>("paymentReceipts", "userId", userId, 50).catch(
        () => [],
      ),
    ]);
  } else if (userIdToken && typeof firestoreQueryByFieldWithUserToken === "function") {
    [dbOrders, dbReceipts] = await Promise.all([
      firestoreQueryByFieldWithUserToken<DeliveryOrderRecord>(
        "deliveryOrders",
        "userId",
        userId,
        userIdToken,
        50,
      ).catch(() => []),
      firestoreQueryByFieldWithUserToken<PaymentReceiptRecord>(
        "paymentReceipts",
        "userId",
        userId,
        userIdToken,
        50,
      ).catch(() => []),
    ]);
  }

  const ordersMap = new Map<string, DeliveryOrderRecord>();
  for (const item of dbOrders) {
    if (item.orderId) ordersMap.set(item.orderId, item);
  }
  for (const [id, mem] of runtimeDeliveryOrders.entries()) {
    if (mem.userId === userId) ordersMap.set(id, structuredClone(mem));
  }

  const receiptsMap = new Map<string, PaymentReceiptRecord>();
  for (const item of dbReceipts) {
    if (item.paymentReference) receiptsMap.set(item.paymentReference, item);
  }
  for (const [ref, mem] of runtimePaymentReceipts.entries()) {
    if (mem.userId === userId) receiptsMap.set(ref, structuredClone(mem));
  }

  return {
    orders: Array.from(ordersMap.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    ),
    receipts: Array.from(receiptsMap.values()).sort(
      (a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt),
    ),
  };
}

export async function getReceiptForMemberOrAdmin(params: {
  reference: string;
  userId: string;
  isAdmin: boolean;
  userIdToken?: string | null;
}): Promise<
  { ok: true; receipt: PaymentReceiptRecord } | { ok: false; status: number; message: string }
> {
  const reference = params.reference.trim();
  if (!REFERENCE_REGEX.test(reference)) {
    return { ok: false, status: 400, message: "Malformed payment reference." };
  }
  const adminReady = await isFirestoreAdminConfigured();
  const receipt = await readReceiptDoc(reference, adminReady, params.userIdToken);
  if (!receipt) {
    return { ok: false, status: 404, message: "Receipt not found for this payment reference." };
  }
  if (!params.isAdmin && receipt.userId !== params.userId) {
    return { ok: false, status: 403, message: "You do not have access to this receipt." };
  }
  return { ok: true, receipt };
}

export async function listAdminDeliveryOrders(filters?: {
  search?: string;
  status?: string;
  overdueOnly?: boolean;
}): Promise<{
  orders: DeliveryOrderRecord[];
  receiptsByRef: Record<string, PaymentReceiptRecord>;
  stats: {
    total: number;
    awaitingDelivery: number;
    processing: number;
    delivered: number;
    overdue: number;
  };
}> {
  const adminReady = await isFirestoreAdminConfigured();
  let dbOrders: DeliveryOrderRecord[] = [];
  let dbReceipts: PaymentReceiptRecord[] = [];

  const listDocsFn = adminReady
    ? getOptionalFirebaseAdminFn<
        <T extends Record<string, unknown>>(collection: string, maxResults?: number) => Promise<T[]>
      >("firestoreListDocs")
    : null;
  if (adminReady && listDocsFn) {
    [dbOrders, dbReceipts] = await Promise.all([
      listDocsFn<DeliveryOrderRecord>("deliveryOrders", 150).catch(() => []),
      listDocsFn<PaymentReceiptRecord>("paymentReceipts", 150).catch(() => []),
    ]);
  }

  const ordersMap = new Map<string, DeliveryOrderRecord>();
  for (const row of dbOrders) {
    const orderId = row.orderId || (row as DeliveryOrderRecord & { id?: string }).id || "";
    if (orderId) ordersMap.set(orderId, { ...row, orderId });
  }
  for (const [id, mem] of runtimeDeliveryOrders.entries()) {
    ordersMap.set(id, structuredClone(mem));
  }

  const receiptsByRef: Record<string, PaymentReceiptRecord> = {};
  for (const r of dbReceipts) {
    if (r.paymentReference) receiptsByRef[r.paymentReference] = r;
  }
  for (const [ref, mem] of runtimePaymentReceipts.entries()) {
    receiptsByRef[ref] = structuredClone(mem);
  }

  const allOrders = Array.from(ordersMap.values()).sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const nowMs = Date.now();
  const stats = {
    total: allOrders.length,
    awaitingDelivery: allOrders.filter((o) => o.deliveryStatus === "Awaiting Delivery").length,
    processing: allOrders.filter((o) => o.deliveryStatus === "Processing").length,
    delivered: allOrders.filter((o) => o.deliveryStatus === "Delivered").length,
    overdue: allOrders.filter((o) => isOrderOverdue(o, nowMs)).length,
  };

  const q = (filters?.search ?? "").trim().toLowerCase();
  const statusFilter = (filters?.status ?? "").trim();
  const overdueOnly = filters?.overdueOnly === true;

  const filtered = allOrders.filter((order) => {
    if (statusFilter && statusFilter !== "ALL" && order.deliveryStatus !== statusFilter) {
      return false;
    }
    if (overdueOnly && !isOrderOverdue(order, nowMs)) {
      return false;
    }
    if (q) {
      const haystack = [
        order.orderId,
        order.paymentReference,
        order.freeCityPlayerId ?? "",
        order.discordUserId ?? "",
        order.discordUsername ?? "",
        order.inGameAccountId,
        order.memberEmail,
        order.purchasedItems,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  return { orders: filtered, receiptsByRef, stats };
}

export async function assignAdminDeliveryOrder(params: {
  orderId: string;
  adminUid: string;
  adminEmail: string;
  assigneeUid?: string;
  assigneeEmail?: string;
}): Promise<
  { ok: true; order: DeliveryOrderRecord } | { ok: false; status: number; message: string }
> {
  const adminReady = await isFirestoreAdminConfigured();
  const existing = await readDeliveryOrderDoc(params.orderId.trim(), adminReady);
  if (!existing) {
    return { ok: false, status: 404, message: "Delivery order not found." };
  }

  const nowIso = new Date().toISOString();
  const assignedAdminUid = (params.assigneeUid ?? params.adminUid).trim();
  const assignedAdminEmail = (params.assigneeEmail ?? params.adminEmail).trim();

  const updated: DeliveryOrderRecord = {
    ...existing,
    assignedAdminUid,
    assignedAdminEmail,
    assignedAt: nowIso,
    updatedAt: nowIso,
  };
  await writeDeliveryOrderDoc(updated.orderId, updated, adminReady);
  await appendTopUpAuditLog(
    {
      action: "order_assigned",
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      actorRole: "admin",
      paymentReference: updated.paymentReference,
      orderId: updated.orderId,
      freeCityPlayerId: updated.freeCityPlayerId,
      discordUserId: updated.discordUserId,
      summary: `Assigned ${updated.orderId} to ${assignedAdminEmail}.`,
    },
    adminReady,
  );
  return { ok: true, order: updated };
}

export async function updateAdminOrderStatus(params: {
  orderId: string;
  nextStatus: OrderDeliveryStatus;
  adminUid: string;
  adminEmail: string;
  deliveryEvidence?: string;
  adminNotes?: string;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | {
      ok: true;
      order: DeliveryOrderRecord;
      receipt?: PaymentReceiptRecord | null;
      deliveryDmStatus?: string;
    }
  | { ok: false; status: number; message: string }
> {
  const adminReady = await isFirestoreAdminConfigured();
  const existing = await readDeliveryOrderDoc(params.orderId.trim(), adminReady);
  if (!existing) {
    return { ok: false, status: 404, message: "Delivery order not found." };
  }

  if (existing.deliveryStatus === "Delivered" && params.nextStatus === "Delivered") {
    return {
      ok: false,
      status: 409,
      message: "Double-delivery protection: this order has already been marked Delivered.",
    };
  }

  if (
    (params.nextStatus === "Processing" || params.nextStatus === "Delivered") &&
    existing.paymentStatus !== "successful"
  ) {
    return {
      ok: false,
      status: 400,
      message: "Cannot fulfill an order whose Paystack payment has not been verified.",
    };
  }

  const nowIso = new Date().toISOString();
  const evidence = params.deliveryEvidence?.trim().slice(0, 500);
  const notes = params.adminNotes?.trim().slice(0, 500);
  const reason = params.reason?.trim().slice(0, 300);

  const updatedOrder: DeliveryOrderRecord = {
    ...existing,
    deliveryStatus: params.nextStatus,
    ...(params.nextStatus === "Delivered"
      ? {
          deliveredAt: nowIso,
          deliveredByUid: params.adminUid,
          deliveredByEmail: params.adminEmail,
        }
      : {}),
    ...(params.nextStatus === "Refunded"
      ? {
          paymentStatus: "refunded" as const,
          refundedAt: nowIso,
          ...(reason ? { refundReason: reason } : {}),
        }
      : {}),
    ...(params.nextStatus === "Failed" && reason ? { failureReason: reason } : {}),
    ...(evidence ? { deliveryEvidence: evidence } : {}),
    ...(notes ? { adminNotes: notes } : {}),
    ...(!existing.assignedAdminUid
      ? {
          assignedAdminUid: params.adminUid,
          assignedAdminEmail: params.adminEmail,
          assignedAt: nowIso,
        }
      : {}),
    updatedAt: nowIso,
  };
  await writeDeliveryOrderDoc(updatedOrder.orderId, updatedOrder, adminReady);

  const existingTx = await readTransactionDoc(updatedOrder.paymentReference, adminReady);
  if (existingTx) {
    await writeTransactionDoc(
      updatedOrder.paymentReference,
      {
        ...existingTx,
        orderDeliveryStatus: params.nextStatus,
        ...(params.nextStatus === "Delivered"
          ? { deliveryStatus: "delivered" as const, deliveredAt: nowIso }
          : params.nextStatus === "Refunded"
            ? {
                status: "refunded" as const,
                deliveryStatus: "not_applicable" as const,
                refundedAt: nowIso,
              }
            : params.nextStatus === "Failed"
              ? { deliveryStatus: "not_applicable" as const }
              : {}),
        updatedAt: nowIso,
      },
      adminReady,
    );
  }

  let receipt = await readReceiptDoc(updatedOrder.paymentReference, adminReady);
  let deliveryDmStatus: string | undefined;

  if (params.nextStatus === "Delivered") {
    const dmRes = await sendOrderDeliveredDiscordDm(updatedOrder, params.fetchImpl ?? fetch);
    deliveryDmStatus = dmRes.status;
    if (receipt) {
      receipt = {
        ...receipt,
        deliveryStatus: "Delivered",
        deliveredAt: nowIso,
        ...(evidence ? { deliveryEvidence: evidence } : {}),
        deliveryConfirmationDmStatus: dmRes.status,
        ...(dmRes.ok ? { deliveryConfirmationDmSentAt: nowIso } : {}),
        updatedAt: nowIso,
      };
      await writeReceiptDoc(updatedOrder.paymentReference, receipt, adminReady);
    }
    await Promise.all([
      appendTopUpAuditLog(
        {
          action: "order_delivered",
          actorUid: params.adminUid,
          actorEmail: params.adminEmail,
          actorRole: "admin",
          paymentReference: updatedOrder.paymentReference,
          orderId: updatedOrder.orderId,
          freeCityPlayerId: updatedOrder.freeCityPlayerId,
          discordUserId: updatedOrder.discordUserId,
          summary: `Confirmed in-game delivery for ${updatedOrder.orderId} (${updatedOrder.purchasedItems}).`,
          ...(evidence ? { details: evidence } : {}),
        },
        adminReady,
      ),
      appendTopUpAuditLog(
        {
          action: dmRes.ok ? "delivery_dm_sent" : "delivery_dm_failed",
          actorUid: "system",
          actorEmail: params.adminEmail,
          actorRole: "system",
          paymentReference: updatedOrder.paymentReference,
          orderId: updatedOrder.orderId,
          freeCityPlayerId: updatedOrder.freeCityPlayerId,
          discordUserId: updatedOrder.discordUserId,
          summary: dmRes.ok
            ? `Delivery confirmation Discord DM sent for ${updatedOrder.orderId}.`
            : `Delivery confirmation DM status: ${dmRes.status} (${dmRes.error || "unavailable"}).`,
        },
        adminReady,
      ),
    ]);
  } else {
    if (receipt) {
      receipt = {
        ...receipt,
        deliveryStatus: params.nextStatus,
        ...(params.nextStatus === "Refunded" ? { paymentStatus: "REFUNDED" as const } : {}),
        updatedAt: nowIso,
      };
      await writeReceiptDoc(updatedOrder.paymentReference, receipt, adminReady);
    }
    const action: TopUpAuditAction =
      params.nextStatus === "Processing"
        ? "order_processing"
        : params.nextStatus === "Refunded"
          ? "order_refunded"
          : params.nextStatus === "Failed"
            ? "order_failed"
            : "order_processing";
    await appendTopUpAuditLog(
      {
        action,
        actorUid: params.adminUid,
        actorEmail: params.adminEmail,
        actorRole: "admin",
        paymentReference: updatedOrder.paymentReference,
        orderId: updatedOrder.orderId,
        freeCityPlayerId: updatedOrder.freeCityPlayerId,
        discordUserId: updatedOrder.discordUserId,
        summary: `Updated ${updatedOrder.orderId} delivery status to ${params.nextStatus}.`,
        ...(reason || notes ? { details: reason || notes } : {}),
      },
      adminReady,
    );
  }

  return {
    ok: true,
    order: updatedOrder,
    receipt,
    ...(deliveryDmStatus ? { deliveryDmStatus } : {}),
  };
}

export async function resendReceiptForOrder(params: {
  orderId: string;
  channel: "email" | "discord_dm" | "both";
  adminUid: string;
  adminEmail: string;
  fetchImpl?: typeof fetch;
}): Promise<
  { ok: true; receipt: PaymentReceiptRecord } | { ok: false; status: number; message: string }
> {
  const adminReady = await isFirestoreAdminConfigured();
  const order = await readDeliveryOrderDoc(params.orderId.trim(), adminReady);
  if (!order) {
    return { ok: false, status: 404, message: "Delivery order not found." };
  }
  const existingReceipt = await readReceiptDoc(order.paymentReference, adminReady);
  if (!existingReceipt) {
    return {
      ok: false,
      status: 404,
      message: "Receipt has not been generated yet (payment must be verified first).",
    };
  }

  const nowIso = new Date().toISOString();
  const fetchFn = params.fetchImpl ?? fetch;
  let nextReceipt = { ...existingReceipt };

  if (params.channel === "email" || params.channel === "both") {
    const emailCredentials = await resolveStoredEmailCredentials().catch(() => undefined);
    const emailRes = await sendReceiptEmail(nextReceipt, fetchFn, emailCredentials);
    nextReceipt = {
      ...nextReceipt,
      emailStatus: emailRes.status,
      ...(emailRes.ok ? { emailSentAt: nowIso } : {}),
      ...(emailRes.error ? { emailError: emailRes.error } : {}),
      updatedAt: nowIso,
    };
    if (emailRes.ok) {
      delete nextReceipt.emailError;
    }
  }

  if (params.channel === "discord_dm" || params.channel === "both") {
    const dmRes =
      order.deliveryStatus === "Delivered"
        ? await sendOrderDeliveredDiscordDm(order, fetchFn)
        : await sendPaymentReceiptDiscordDm(nextReceipt, fetchFn);
    if (order.deliveryStatus === "Delivered") {
      nextReceipt = {
        ...nextReceipt,
        deliveryConfirmationDmStatus: dmRes.status,
        ...(dmRes.ok ? { deliveryConfirmationDmSentAt: nowIso } : {}),
        updatedAt: nowIso,
      };
    } else {
      nextReceipt = {
        ...nextReceipt,
        discordDmStatus: dmRes.status,
        ...(dmRes.ok ? { discordDmSentAt: nowIso } : {}),
        ...(dmRes.error ? { discordDmError: dmRes.error } : {}),
        updatedAt: nowIso,
      };
      if (dmRes.ok) {
        delete nextReceipt.discordDmError;
      }
    }
  }

  await writeReceiptDoc(order.paymentReference, nextReceipt, adminReady);
  await appendTopUpAuditLog(
    {
      action: "receipt_resent",
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      actorRole: "admin",
      paymentReference: order.paymentReference,
      orderId: order.orderId,
      freeCityPlayerId: order.freeCityPlayerId,
      discordUserId: order.discordUserId,
      summary: `Admin resent receipt via "${params.channel}" for ${order.paymentReference}.`,
    },
    adminReady,
  );

  return { ok: true, receipt: nextReceipt };
}

export async function listAdminTopUpAuditLogs(limit = 60): Promise<TopUpAuditLogRecord[]> {
  const adminReady = await isFirestoreAdminConfigured();
  let dbLogs: TopUpAuditLogRecord[] = [];
  const listDocsFn = adminReady
    ? getOptionalFirebaseAdminFn<
        <T extends Record<string, unknown>>(collection: string, maxResults?: number) => Promise<T[]>
      >("firestoreListDocs")
    : null;
  if (adminReady && listDocsFn) {
    dbLogs = await listDocsFn<TopUpAuditLogRecord>("topUpAuditLogs", Math.min(200, limit)).catch(
      () => [],
    );
  }
  const byId = new Map<string, TopUpAuditLogRecord>();
  for (const row of dbLogs) {
    if (row.logId) byId.set(row.logId, row);
  }
  for (const [id, mem] of runtimeAuditLogs.entries()) {
    byId.set(id, structuredClone(mem));
  }
  return Array.from(byId.values())
    .sort((a, b) => Date.parse(b.performedAt) - Date.parse(a.performedAt))
    .slice(0, limit);
}

export async function listAllAdminPaymentTransactions(limit = 150): Promise<{
  transactions: PaymentTransactionSummary[];
  receiptsByRef: Record<string, PaymentReceiptRecord>;
}> {
  const adminReady = await isFirestoreAdminConfigured();
  let dbTxs: PaymentTransactionSummary[] = [];
  let dbReceipts: PaymentReceiptRecord[] = [];
  const listDocsFn = adminReady
    ? getOptionalFirebaseAdminFn<
        <T extends Record<string, unknown>>(collection: string, maxResults?: number) => Promise<T[]>
      >("firestoreListDocs")
    : null;
  if (adminReady && listDocsFn) {
    [dbTxs, dbReceipts] = await Promise.all([
      listDocsFn<PaymentTransactionSummary>("paymentTransactions", limit).catch(() => []),
      listDocsFn<PaymentReceiptRecord>("paymentReceipts", limit).catch(() => []),
    ]);
  }
  const txMap = new Map<string, PaymentTransactionSummary>();
  for (const row of dbTxs) {
    if (row.reference) txMap.set(row.reference, row);
  }
  for (const [ref, mem] of runtimeTransactions.entries()) {
    txMap.set(ref, structuredClone(mem));
  }
  const receiptsByRef: Record<string, PaymentReceiptRecord> = {};
  for (const r of dbReceipts) {
    if (r.paymentReference) receiptsByRef[r.paymentReference] = r;
  }
  for (const [ref, mem] of runtimePaymentReceipts.entries()) {
    receiptsByRef[ref] = structuredClone(mem);
  }

  return {
    transactions: Array.from(txMap.values())
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit),
    receiptsByRef,
  };
}

export async function initiatePaystackRefund(params: {
  paymentReference: string;
  amountMinor?: number;
  reason: string;
  adminUid: string;
  adminEmail: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; transaction: PaymentTransactionSummary; providerMessage: string }
  | { ok: false; status: number; message: string }
> {
  const reference = params.paymentReference.trim();
  if (!REFERENCE_REGEX.test(reference)) {
    return { ok: false, status: 400, message: "Invalid payment reference format." };
  }
  const cleanReason = params.reason.trim().slice(0, 300);
  if (cleanReason.length < 4) {
    return { ok: false, status: 400, message: "Provide a clear reason for issuing a refund." };
  }

  const { env, adminConfigured } = await resolveEffectivePaystackConfig();
  const tx = await readTransactionDoc(reference, adminConfigured);
  if (!tx) {
    return { ok: false, status: 404, message: "Verified payment transaction was not found." };
  }
  if (tx.status === "refunded") {
    return { ok: false, status: 409, message: "This transaction has already been refunded." };
  }
  if (tx.status !== "successful") {
    return {
      ok: false,
      status: 400,
      message: `Cannot refund transaction with status "${tx.status}". Only successful Paystack payments can be refunded.`,
    };
  }
  if (
    typeof params.amountMinor === "number" &&
    (!Number.isFinite(params.amountMinor) ||
      params.amountMinor <= 0 ||
      params.amountMinor > tx.amountMinor)
  ) {
    return {
      ok: false,
      status: 400,
      message: "Refund amount must be greater than zero and cannot exceed the paid amount.",
    };
  }
  if (!env.configured) {
    return {
      ok: false,
      status: 503,
      message:
        "Paystack Secret Key is not configured on the server; real refunds require a verified Paystack API connection.",
    };
  }

  const fetchFn = params.fetchImpl ?? fetch;
  let providerMessage = "Paystack refund initiated.";
  try {
    const res = await fetchFn(`${PAYSTACK_API_BASE}/refund`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transaction: reference,
        ...(typeof params.amountMinor === "number" ? { amount: params.amountMinor } : {}),
        merchant_note: `${cleanReason} (Issued by ${params.adminEmail})`,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
    };
    if (!res.ok || !body.status) {
      return {
        ok: false,
        status: res.status >= 400 && res.status < 500 ? 400 : 502,
        message: body.message || `Paystack rejected refund request (HTTP ${res.status}).`,
      };
    }
    if (body.message) providerMessage = body.message;
  } catch (err) {
    return {
      ok: false,
      status: 502,
      message:
        err instanceof Error
          ? `Paystack refund API unreachable: ${err.message}`
          : "Paystack refund request failed.",
    };
  }

  const nowIso = new Date().toISOString();
  const updatedTx: PaymentTransactionSummary = {
    ...tx,
    status: "refunded",
    deliveryStatus: "not_applicable",
    orderDeliveryStatus: "Refunded",
    refundedAt: nowIso,
    updatedAt: nowIso,
  };
  await writeTransactionDoc(reference, updatedTx, adminConfigured);

  const orderId = tx.orderId || `ORD-${reference}`;
  const [existingOrder, existingReceipt] = await Promise.all([
    readDeliveryOrderDoc(orderId, adminConfigured),
    readReceiptDoc(reference, adminConfigured),
  ]);
  if (existingOrder) {
    await writeDeliveryOrderDoc(
      orderId,
      {
        ...existingOrder,
        paymentStatus: "refunded",
        deliveryStatus: "Refunded",
        refundedAt: nowIso,
        refundReason: cleanReason,
        updatedAt: nowIso,
      },
      adminConfigured,
    );
  }
  if (existingReceipt) {
    await writeReceiptDoc(
      reference,
      {
        ...existingReceipt,
        paymentStatus: "REFUNDED",
        deliveryStatus: "Refunded",
        updatedAt: nowIso,
      },
      adminConfigured,
    );
  }
  await appendTopUpAuditLog(
    {
      action: "order_refunded",
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      actorRole: "admin",
      paymentReference: reference,
      orderId,
      freeCityPlayerId: tx.freeCityPlayerId,
      discordUserId: tx.discordUserId,
      summary: `Admin ${params.adminEmail} initiated Paystack refund for ${reference}: ${cleanReason}`,
    },
    adminConfigured,
  );

  return { ok: true, transaction: updatedTx, providerMessage };
}
