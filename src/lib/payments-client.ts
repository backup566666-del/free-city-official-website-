import type { User } from "firebase/auth";
import {
  buildPaystackGooglePayRequest,
  type ActivePaymentMethodId,
  type PaymentTransactionSummary,
  type PaystackCallbackUrls,
  type PublicPaymentConfig,
  type SupportedCurrency,
} from "./payments";
import type {
  DeliveryOrderRecord,
  OrderDeliveryStatus,
  PaymentReceiptRecord,
  TopUpAuditLogRecord,
} from "./topup-system";
import type { PricedVipTitanPackage, ResolvedMemberVipState, VipSubscriptionDoc } from "./vip";

const GOOGLE_PAY_SCRIPT_SRC = "https://pay.google.com/gp/p/js/pay.js";

type GooglePayApiGlobal = {
  payments: {
    api: {
      PaymentsClient: new (options: { environment: "TEST" | "PRODUCTION" }) => {
        isReadyToPay: (request: unknown) => Promise<{ result: boolean }>;
      };
    };
  };
};

declare global {
  interface Window {
    google?: GooglePayApiGlobal;
  }
}

async function authedJsonRequest<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
  const idToken = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${idToken}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, { ...init, headers });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!res.ok) {
    const errMsg =
      typeof data["error"] === "string"
        ? data["error"]
        : typeof data["message"] === "string"
          ? data["message"]
          : `Request failed (${res.status}).`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function fetchPaymentConfig(user: User): Promise<PublicPaymentConfig> {
  return authedJsonRequest<PublicPaymentConfig>(user, "/api/payments/config", { method: "GET" });
}

export type VipStatusClientResponse = {
  ok: true;
  firestoreAdminConfigured: boolean;
  currency: SupportedCurrency;
  vipPackages: PricedVipTitanPackage[];
  subscription: VipSubscriptionDoc | null;
  resolvedState: ResolvedMemberVipState | null;
};

export async function fetchMemberVipStatus(user: User): Promise<VipStatusClientResponse> {
  return authedJsonRequest<VipStatusClientResponse>(user, "/api/payments/vip-status", {
    method: "GET",
  });
}

export async function fetchMemberTransactionsFromApi(
  user: User,
): Promise<PaymentTransactionSummary[]> {
  const res = await authedJsonRequest<{ ok: true; transactions: PaymentTransactionSummary[] }>(
    user,
    "/api/payments/transactions",
    { method: "GET" },
  );
  return Array.isArray(res.transactions) ? res.transactions : [];
}

export type InitiatePaymentResponse = {
  ok: true;
  reference: string;
  accessCode: string;
  authorizationUrl: string;
  callbackUrl: string | null;
  publicKey: string | null;
  isTestMode: boolean;
  transaction: PaymentTransactionSummary;
};

export async function initiateTopUpPayment(
  user: User,
  input: {
    packageId: string;
    playerIdentifier: string;
    paymentMethod: ActivePaymentMethodId;
  },
): Promise<InitiatePaymentResponse> {
  return authedJsonRequest<InitiatePaymentResponse>(user, "/api/payments/initiate", {
    method: "POST",
    body: JSON.stringify({
      packageId: input.packageId,
      playerIdentifier: input.playerIdentifier,
      paymentMethod: input.paymentMethod,
      origin: window.location.origin,
    }),
  });
}

export type VerifyPaymentResponse = {
  ok: true;
  idempotent: boolean;
  transaction: PaymentTransactionSummary;
  receipt?: PaymentReceiptRecord;
  order?: DeliveryOrderRecord;
};

export async function verifyTopUpPayment(
  user: User,
  reference: string,
): Promise<VerifyPaymentResponse> {
  return authedJsonRequest<VerifyPaymentResponse>(user, "/api/payments/verify", {
    method: "POST",
    body: JSON.stringify({ reference }),
  });
}

export async function fetchMemberOrdersAndReceipts(user: User): Promise<{
  orders: DeliveryOrderRecord[];
  receipts: PaymentReceiptRecord[];
}> {
  const res = await authedJsonRequest<{
    ok: true;
    orders: DeliveryOrderRecord[];
    receipts: PaymentReceiptRecord[];
  }>(user, "/api/payments/orders", { method: "GET" });
  return {
    orders: Array.isArray(res.orders) ? res.orders : [],
    receipts: Array.isArray(res.receipts) ? res.receipts : [],
  };
}

export async function fetchReceiptByReference(
  user: User,
  reference: string,
  pathPrefix = "/api/payments/receipts",
): Promise<PaymentReceiptRecord> {
  const res = await authedJsonRequest<{ ok: true; receipt: PaymentReceiptRecord }>(
    user,
    `${pathPrefix}/${encodeURIComponent(reference)}`,
    { method: "GET" },
  );
  return res.receipt;
}

export async function downloadReceiptPdfClient(
  user: User,
  reference: string,
  pathPrefix = "/api/payments/receipts",
): Promise<void> {
  const idToken = await user.getIdToken();
  const res = await fetch(`${pathPrefix}/${encodeURIComponent(reference)}/pdf`, {
    method: "GET",
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Could not download PDF receipt (${res.status}).`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = `FreeCity-Receipt-${reference.replace(/[^a-zA-Z0-9_-]/g, "")}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export type AdminOrdersResponse = {
  ok: true;
  orders: DeliveryOrderRecord[];
  receiptsByRef: Record<string, PaymentReceiptRecord>;
  stats: {
    total: number;
    awaitingDelivery: number;
    processing: number;
    delivered: number;
    overdue: number;
  };
};

export async function fetchAdminDeliveryOrdersClient(
  user: User,
  filters?: { search?: string; status?: string; overdueOnly?: boolean },
): Promise<AdminOrdersResponse> {
  const qs = new URLSearchParams();
  if (filters?.search) qs.set("search", filters.search);
  if (filters?.status) qs.set("status", filters.status);
  if (filters?.overdueOnly) qs.set("overdueOnly", "1");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return authedJsonRequest<AdminOrdersResponse>(user, `/api/payments/admin/orders${suffix}`, {
    method: "GET",
  });
}

export async function assignAdminOrderClient(
  user: User,
  orderId: string,
): Promise<DeliveryOrderRecord> {
  const res = await authedJsonRequest<{ ok: true; order: DeliveryOrderRecord }>(
    user,
    `/api/payments/admin/orders/${encodeURIComponent(orderId)}/assign`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return res.order;
}

export async function updateAdminOrderStatusClient(
  user: User,
  orderId: string,
  payload: {
    deliveryStatus: OrderDeliveryStatus;
    deliveryEvidence?: string;
    adminNotes?: string;
    reason?: string;
  },
): Promise<{
  order: DeliveryOrderRecord;
  receipt?: PaymentReceiptRecord;
  deliveryDmStatus?: string;
}> {
  return authedJsonRequest<{
    ok: true;
    order: DeliveryOrderRecord;
    receipt?: PaymentReceiptRecord;
    deliveryDmStatus?: string;
  }>(user, `/api/payments/admin/orders/${encodeURIComponent(orderId)}/status`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function resendOrderReceiptClient(
  user: User,
  orderId: string,
  channel: "email" | "discord_dm" | "both",
): Promise<PaymentReceiptRecord> {
  const res = await authedJsonRequest<{ ok: true; receipt: PaymentReceiptRecord }>(
    user,
    `/api/payments/admin/orders/${encodeURIComponent(orderId)}/resend-receipt`,
    { method: "POST", body: JSON.stringify({ channel }) },
  );
  return res.receipt;
}

export async function fetchAdminTopUpAuditLogsClient(
  user: User,
  limit = 60,
): Promise<TopUpAuditLogRecord[]> {
  const res = await authedJsonRequest<{ ok: true; logs: TopUpAuditLogRecord[] }>(
    user,
    `/api/payments/admin/audit-logs?limit=${limit}`,
    { method: "GET" },
  );
  return Array.isArray(res.logs) ? res.logs : [];
}

export type AdminPaystackSettingsClientView = {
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

export async function fetchAdminPaystackSettings(
  user: User,
  settingsUrl = "/api/payments/admin/settings",
): Promise<AdminPaystackSettingsClientView> {
  return authedJsonRequest<AdminPaystackSettingsClientView>(user, settingsUrl, {
    method: "GET",
  });
}

export type UpdateAdminPaystackSettingsPayload = {
  currency?: SupportedCurrency;
  enabledMethods?: ActivePaymentMethodId[];
  callbackUrlOverride?: string | null;
  secretKey?: string;
  clearStoredSecretKey?: boolean;
  publicKey?: string;
  clearStoredPublicKey?: boolean;
  paystackMerchantId?: string;
  googlePayMerchantId?: string;
  googlePayEnvironment?: "TEST" | "PRODUCTION";
};

export async function updateAdminPaystackSettingsClient(
  user: User,
  payload: UpdateAdminPaystackSettingsPayload,
  settingsUrl = "/api/payments/admin/settings",
): Promise<AdminPaystackSettingsClientView> {
  return authedJsonRequest<AdminPaystackSettingsClientView>(user, settingsUrl, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type AdminPaystackTestResponse = {
  ok: boolean;
  status: number;
  message: string;
  isTestMode: boolean;
  currency: SupportedCurrency;
};

export async function testAdminPaystackConnectionClient(
  user: User,
  testUrl = "/api/payments/admin/test",
): Promise<AdminPaystackTestResponse> {
  const idToken = await user.getIdToken();
  const res = await fetch(testUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminPaystackTestResponse> & {
    error?: string;
  };
  return {
    ok: Boolean(data.ok),
    status: data.status ?? res.status,
    message: data.message || data.error || `Paystack connection check returned HTTP ${res.status}.`,
    isTestMode: Boolean(data.isTestMode ?? true),
    currency: data.currency ?? "NGN",
  };
}

export function isSafePaystackHostedUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname !== "checkout.paystack.com" && !parsed.hostname.endsWith(".paystack.com")) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

const scriptLoadCache = new Map<string, Promise<void>>();

function loadExternalScript(src: string): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Browser runtime required."));
  }
  const existing = scriptLoadCache.get(src);
  if (existing) return existing;

  const promise = new Promise<void>((resolve, reject) => {
    const alreadyPresent = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (alreadyPresent) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoadCache.delete(src);
      reject(new Error(`Could not load script ${src}.`));
    };
    document.head.appendChild(script);
  });

  scriptLoadCache.set(src, promise);
  return promise;
}

export type GooglePayEligibility = {
  status: "ready" | "unavailable" | "awaiting_merchant_config" | "error";
  eligible: boolean;
  reason: string;
};

export async function checkGooglePayEligibility(params: {
  gatewayMerchantId: string | null;
  googleMerchantId: string | null;
  environment: "TEST" | "PRODUCTION";
  currency: SupportedCurrency;
}): Promise<GooglePayEligibility> {
  if (!params.gatewayMerchantId) {
    return {
      status: "awaiting_merchant_config",
      eligible: false,
      reason: "Awaiting Paystack Merchant ID and Paystack Dashboard Google Pay channel activation.",
    };
  }

  try {
    await loadExternalScript(GOOGLE_PAY_SCRIPT_SRC);
    const PaymentsClient = window.google?.payments?.api?.PaymentsClient;
    if (!PaymentsClient) {
      return {
        status: "error",
        eligible: false,
        reason: "Google Pay Web SDK loaded without PaymentsClient.",
      };
    }

    const client = new PaymentsClient({ environment: params.environment });
    const { isReadyToPayRequest } = buildPaystackGooglePayRequest({
      gatewayMerchantId: params.gatewayMerchantId,
      ...(params.googleMerchantId ? { googleMerchantId: params.googleMerchantId } : {}),
      currency: params.currency,
      amountMinor: 100,
    });

    const response = await client.isReadyToPay(isReadyToPayRequest);
    if (response?.result) {
      return {
        status: "ready",
        eligible: true,
        reason: "This browser and device can pay with Google Pay inside Paystack Checkout.",
      };
    }
    return {
      status: "unavailable",
      eligible: false,
      reason: "Google Pay is not available on this browser/device or has no active supported card.",
    };
  } catch (err) {
    return {
      status: "error",
      eligible: false,
      reason:
        err instanceof Error ? err.message : "Could not check Google Pay availability right now.",
    };
  }
}

export async function launchPaystackHostedCheckout(params: {
  accessCode?: string;
  authorizationUrl: string;
  popupWindow?: Window | null;
  onSuccess?: (reference?: string) => void;
  onCancel?: () => void;
  onError: (message: string) => void;
  onFallbackUrlAvailable?: (safeUrl: string) => void;
  onBeforeNavigate?: () => void;
}): Promise<{ navigated: boolean; hostedUrl: string | null }> {
  const safeHostedUrl = isSafePaystackHostedUrl(params.authorizationUrl);
  if (!safeHostedUrl) {
    if (params.popupWindow && !params.popupWindow.closed) {
      try {
        params.popupWindow.close();
      } catch {
        // Ignore cross-origin window close errors
      }
    }
    params.onError("Paystack did not return a valid Hosted Checkout URL.");
    return { navigated: false, hostedUrl: null };
  }

  params.onFallbackUrlAvailable?.(safeHostedUrl);

  const inIframe = typeof window !== "undefined" && window.self !== window.top;
  if (!inIframe && typeof window !== "undefined") {
    // Clear any open modal focus-trap / pointer-events lock before top-level redirect to Paystack Hosted Checkout.
    params.onBeforeNavigate?.();
    window.location.assign(safeHostedUrl);
    return { navigated: true, hostedUrl: safeHostedUrl };
  }

  if (params.popupWindow && !params.popupWindow.closed) {
    try {
      params.popupWindow.location.href = safeHostedUrl;
      params.popupWindow.focus();
      return { navigated: true, hostedUrl: safeHostedUrl };
    } catch {
      // Fallback to rendered Hosted Checkout button inside the dialog
    }
  }

  return { navigated: false, hostedUrl: safeHostedUrl };
}

export const launchPaystackInlineCheckout = launchPaystackHostedCheckout;
