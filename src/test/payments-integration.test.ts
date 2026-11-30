import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildPaystackGooglePayRequest,
  findPackageById,
  formatPriceMinor,
  getPackagesForCurrency,
  normalizeCurrency,
  paystackChannelsForMethod,
  validatePlayerIdentifier,
} from "@/lib/payments";

// In-memory Firestore store for testing server payment ledger & webhook deduplication
const memoryCollections = new Map<string, Map<string, Record<string, unknown>>>();

function getCol(name: string): Map<string, Record<string, unknown>> {
  let col = memoryCollections.get(name);
  if (!col) {
    col = new Map();
    memoryCollections.set(name, col);
  }
  return col;
}

const verifyFirebaseIdTokenMock = vi.fn();
const isFirestoreAdminConfiguredMock = vi.fn().mockResolvedValue(true);
const isServerAuthorizedAdminMock = vi.fn().mockResolvedValue(false);

vi.mock("@/lib/firebase-admin.server", () => ({
  verifyFirebaseIdToken: verifyFirebaseIdTokenMock,
  isFirestoreAdminConfigured: isFirestoreAdminConfiguredMock,
  isServerAuthorizedAdmin: isServerAuthorizedAdminMock,
  firestoreGetDoc: vi.fn(async (collection: string, docId: string) => {
    const val = getCol(collection).get(docId);
    return val ? structuredClone(val) : null;
  }),
  firestoreSetDoc: vi.fn(
    async (collection: string, docId: string, data: Record<string, unknown>) => {
      getCol(collection).set(docId, structuredClone(data));
    },
  ),
  firestoreQueryByField: vi.fn(
    async (collection: string, fieldPath: string, value: string | boolean) => {
      const results: Array<Record<string, unknown> & { id: string }> = [];
      for (const [id, doc] of getCol(collection).entries()) {
        if (doc[fieldPath] === value) {
          results.push({ id, ...structuredClone(doc) });
        }
      }
      return results;
    },
  ),
  firestoreGetDocWithUserToken: vi.fn().mockResolvedValue(null),
  firestoreQueryByFieldWithUserToken: vi.fn().mockResolvedValue([]),
}));

const {
  getPublicPaymentConfig,
  initiatePaystackTopUp,
  processPaystackWebhook,
  resetPaystackRuntimeMemoryForTests,
  verifyPaystackTransaction,
  verifyPaystackWebhookSignature,
} = await import("@/lib/paystack.server");
const { handlePaymentsApiRequest } = await import("@/lib/payments-api.server");

describe("Paystack + Google Pay Free City RP Top-Up integration", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    memoryCollections.clear();
    resetPaystackRuntimeMemoryForTests();
    isFirestoreAdminConfiguredMock.mockResolvedValue(true);
    isServerAuthorizedAdminMock.mockResolvedValue(false);
    verifyFirebaseIdTokenMock.mockReset();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("exposes all 8 official Free City RP packages with exact Naira prices and kobo amounts", () => {
    const packages = getPackagesForCurrency("NGN");
    expect(packages).toHaveLength(8);
    expect(
      packages.map((p) => ({
        id: p.id,
        fc: p.fcAmount,
        kobo: p.amountMinor,
        label: p.formattedPrice,
      })),
    ).toEqual([
      { id: "fc_2000", fc: 2000, kobo: 100_000, label: "₦1,000" },
      { id: "fc_5000", fc: 5000, kobo: 200_000, label: "₦2,000" },
      { id: "fc_10000", fc: 10000, kobo: 350_000, label: "₦3,500" },
      { id: "fc_20000", fc: 20000, kobo: 600_000, label: "₦6,000" },
      { id: "fc_50000", fc: 50000, kobo: 1_200_000, label: "₦12,000" },
      { id: "fc_100000", fc: 100000, kobo: 2_000_000, label: "₦20,000" },
      { id: "fc_250000", fc: 250000, kobo: 4_000_000, label: "₦40,000" },
      { id: "fc_500000", fc: 500000, kobo: 7_000_000, label: "₦70,000" },
    ]);
    expect(formatPriceMinor(100_000, "NGN")).toBe("₦1,000");
    expect(formatPriceMinor(7_000_000, "NGN")).toBe("₦70,000");
  });

  it("builds official Google Pay Web API v2.0 PaymentDataRequest with Paystack gateway tokenization", () => {
    const { isReadyToPayRequest, paymentDataRequest } = buildPaystackGooglePayRequest({
      gatewayMerchantId: "paystack_merchant_123",
      googleMerchantId: "BCR2DN_TEST_ID",
      currency: "NGN",
      amountMinor: 600_000,
    });

    expect(isReadyToPayRequest.apiVersion).toBe(2);
    expect(isReadyToPayRequest.apiVersionMinor).toBe(0);
    expect(isReadyToPayRequest.allowedPaymentMethods[0]).toEqual({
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
          gatewayMerchantId: "paystack_merchant_123",
        },
      },
    });

    expect(paymentDataRequest.merchantInfo).toEqual({
      merchantName: "Free City Organization",
      merchantId: "BCR2DN_TEST_ID",
    });
    expect(paymentDataRequest.transactionInfo).toEqual({
      totalPriceStatus: "FINAL",
      totalPrice: "6000.00",
      currencyCode: "NGN",
      countryCode: "NG",
    });
  });

  it("maps Paystack channels properly and validates package & player ID inputs", () => {
    expect(paystackChannelsForMethod("paystack_google_pay")).toEqual(["card", "google_pay"]);
    expect(paystackChannelsForMethod("paystack_card_bank")).toEqual([
      "card",
      "bank_transfer",
      "bank",
      "ussd",
    ]);

    expect(validatePlayerIdentifier("A")).toBeNull();
    expect(validatePlayerIdentifier("<script>")).toBeNull();
    expect(validatePlayerIdentifier("  Marcus_Vance #42  ")).toBe("Marcus_Vance #42");

    const pkg = findPackageById("fc_20000", "NGN");
    expect(pkg?.fcAmount).toBe(20_000);
    expect(pkg?.amountMinor).toBe(600_000);
  });

  it("never exposes PAYSTACK_SECRET_KEY in public payment config", async () => {
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_super_secret_do_not_leak";
    process.env["PAYSTACK_PUBLIC_KEY"] = "pk_test_public_key";
    process.env["PAYSTACK_MERCHANT_ID"] = "merchant_001";
    process.env["PAYSTACK_CURRENCY"] = "NGN";

    const config = await getPublicPaymentConfig();
    expect(JSON.stringify(config)).not.toContain("sk_test_super_secret_do_not_leak");
    expect(config.providerConfigured).toBe(true);
    expect(config.publicKey).toBe("pk_test_public_key");
    expect(config.isTestMode).toBe(true);
    expect(config.gameDeliveryConfigured).toBe(false);
    expect(config.futureMethods.map((m) => m.id)).toEqual(["paypal", "payoneer"]);
    expect(config.packages).toHaveLength(8);
  });

  it("rejects inactive payment methods (PayPal/Payoneer) and missing server keys cleanly", async () => {
    delete process.env["PAYSTACK_SECRET_KEY"];
    const missingKey = await initiatePaystackTopUp({
      user: { uid: "uid_1", email: "citizen@gmail.com" },
      packageId: "fc_2000",
      playerIdentifier: "Marcus_Vance",
      paymentMethod: "paystack_google_pay",
    });
    expect(missingKey).toMatchObject({ ok: false, status: 503 });

    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_123";
    const inactiveMethod = await initiatePaystackTopUp({
      user: { uid: "uid_1", email: "citizen@gmail.com" },
      packageId: "fc_2000",
      playerIdentifier: "Marcus_Vance",
      paymentMethod: "paypal",
    });
    expect(inactiveMethod).toMatchObject({ ok: false, status: 400 });
  });

  it("initiates Paystack checkout, records linked Discord ID, and verifies server-side without premature crediting", async () => {
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_secret_abc";
    process.env["PAYSTACK_PUBLIC_KEY"] = "pk_test_public_abc";
    process.env["PAYSTACK_CURRENCY"] = "NGN";

    // Member has a linked Discord connection stored server-side
    getCol("discordConnections").set("uid_member_1", {
      userId: "uid_member_1",
      discordUserId: "998877665544332211",
      username: "marcus_rp",
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          message: "Authorization URL created",
          data: {
            authorization_url: "https://checkout.paystack.com/acc_test_123",
            access_code: "acc_test_123",
            reference: "ignored_if_matched",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const initiated = await initiatePaystackTopUp({
      user: { uid: "uid_member_1", email: "player@gmail.com" },
      packageId: "fc_20000",
      playerIdentifier: "Vance_09",
      paymentMethod: "paystack_google_pay",
      origin: "https://freecity.example.com",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(initiated.ok).toBe(true);
    if (!initiated.ok) throw new Error("Expected initiation to succeed");

    expect(initiated.accessCode).toBe("acc_test_123");
    expect(initiated.transaction.status).toBe("pending");
    expect(initiated.transaction.deliveryStatus).toBe("pending_verification");
    expect(initiated.transaction.email).toBe("player@gmail.com");
    expect(initiated.transaction.discordUserId).toBe("998877665544332211");

    // Verify exact kobo amount & Google Pay channel sent to Paystack
    const initCall = fetchMock.mock.calls[0];
    expect(initCall?.[0]).toBe("https://api.paystack.co/transaction/initialize");
    const sentBody = JSON.parse(String((initCall?.[1] as RequestInit).body)) as {
      amount?: string;
      currency?: string;
      channels?: string[];
      reference?: string;
      metadata?: Record<string, unknown>;
    };
    expect(sentBody.amount).toBe("600000");
    expect(sentBody.currency).toBe("NGN");
    expect(sentBody.channels).toEqual(["card", "google_pay"]);
    expect(sentBody.reference).toBe(initiated.reference);
    expect(sentBody.metadata?.["discordUserId"]).toBe("998877665544332211");

    // Reject verification from another Firebase user
    const forbidden = await verifyPaystackTransaction({
      reference: initiated.reference,
      expectedUserId: "uid_other_user",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(forbidden).toMatchObject({ ok: false, status: 403 });

    // Server-side Paystack verify response (successful + matching amount/currency)
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          message: "Verification successful",
          data: {
            id: 987654,
            status: "success",
            reference: initiated.reference,
            amount: 600_000,
            currency: "NGN",
            channel: "apple_or_google_pay",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const verified = await verifyPaystackTransaction({
      reference: initiated.reference,
      expectedUserId: "uid_member_1",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) throw new Error("Expected verify to succeed");
    expect(verified.idempotent).toBe(false);
    expect(verified.transaction.status).toBe("successful");
    expect(verified.transaction.deliveryStatus).toBe("awaiting_game_ledger");

    // Subsequent verify calls return idempotently without re-querying Paystack
    const repeat = await verifyPaystackTransaction({
      reference: initiated.reference,
      expectedUserId: "uid_member_1",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(repeat).toMatchObject({ ok: true, idempotent: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects Paystack verification if verified amount mismatches initiated FC package", async () => {
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_secret_abc";
    process.env["PAYSTACK_CURRENCY"] = "NGN";

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            authorization_url: "https://checkout.paystack.com/acc_1",
            access_code: "acc_1",
            reference: "ref",
          },
        }),
        { status: 200 },
      ),
    );

    const initiated = await initiatePaystackTopUp({
      user: { uid: "uid_1", email: "member@gmail.com" },
      packageId: "fc_500000",
      playerIdentifier: "MogulPlayer",
      paymentMethod: "paystack_card_bank",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    if (!initiated.ok) throw new Error("Expected init ok");

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            status: "success",
            reference: initiated.reference,
            amount: 100, // tampered underpayment!
            currency: "NGN",
            channel: "card",
          },
        }),
        { status: 200 },
      ),
    );

    const mismatch = await verifyPaystackTransaction({
      reference: initiated.reference,
      expectedUserId: "uid_1",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(mismatch).toMatchObject({ ok: false, status: 409 });

    const stored = getCol("paymentTransactions").get(initiated.reference);
    expect(stored?.["status"]).toBe("failed");
    expect(stored?.["deliveryStatus"]).toBe("not_applicable");
  });

  it("validates HMAC-SHA512 webhook signatures over raw bytes and prevents duplicate processing", async () => {
    const secret = "sk_test_webhook_secret_key";
    process.env["PAYSTACK_SECRET_KEY"] = secret;
    process.env["PAYSTACK_CURRENCY"] = "NGN";

    const ref = "FC_1794000000_ab12cd";
    getCol("paymentTransactions").set(ref, {
      reference: ref,
      userId: "uid_1",
      email: "member@gmail.com",
      packageId: "fc_2000",
      packageName: "2,000 FC Pack",
      fcAmount: 2000,
      amountMinor: 100_000,
      currency: "NGN",
      playerIdentifier: "PlayerOne",
      paymentMethod: "paystack_google_pay",
      provider: "paystack",
      status: "pending",
      deliveryStatus: "pending_verification",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const rawPayload = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        data: {
          id: 555001,
          reference: ref,
          amount: 100_000,
          currency: "NGN",
          channel: "google_pay",
        },
      }),
      "utf8",
    );

    const validSignature = createHmac("sha512", secret).update(rawPayload).digest("hex");
    expect(verifyPaystackWebhookSignature(rawPayload, validSignature, secret)).toBe(true);
    expect(verifyPaystackWebhookSignature(rawPayload, "0".repeat(128), secret)).toBe(false);

    const badRes = await processPaystackWebhook({
      rawBody: rawPayload,
      signatureHeader: "bad-signature",
    });
    expect(badRes).toMatchObject({ ok: false, status: 401 });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            id: 555001,
            status: "success",
            reference: ref,
            amount: 100_000,
            currency: "NGN",
            channel: "google_pay",
          },
        }),
        { status: 200 },
      ),
    );

    const first = await processPaystackWebhook({
      rawBody: rawPayload,
      signatureHeader: validSignature,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(first).toEqual({
      ok: true,
      status: 200,
      deduplicated: false,
      event: "charge.success",
      reference: ref,
    });
    expect(getCol("paymentTransactions").get(ref)?.["status"]).toBe("successful");
    expect(getCol("paymentTransactions").get(ref)?.["deliveryStatus"]).toBe("awaiting_game_ledger");

    const second = await processPaystackWebhook({
      rawBody: rawPayload,
      signatureHeader: validSignature,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(second).toEqual({
      ok: true,
      status: 200,
      deduplicated: true,
      event: "charge.success",
      reference: ref,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("requires verified Firebase auth on /api/payments/config and rejects unsigned webhooks", async () => {
    verifyFirebaseIdTokenMock.mockResolvedValue(null);
    const unauthConfig = await handlePaymentsApiRequest(
      new Request("https://freecity.example.com/api/payments/config"),
    );
    expect(unauthConfig?.status).toBe(401);

    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_http_check";
    const unsignedWebhook = await handlePaymentsApiRequest(
      new Request("https://freecity.example.com/api/payments/webhook/paystack", {
        method: "POST",
        headers: { "content-type": "application/json", "x-paystack-signature": "invalid" },
        body: JSON.stringify({ event: "charge.success", data: { reference: "FC_123456_abc" } }),
      }),
    );
    expect(unsignedWebhook?.status).toBe(401);
  });

  it("normalizes currencies & aliases, supports paystack_all/ussd_mobile, and warns on swapped pk_/sk_ keys", async () => {
    expect(normalizeCurrency("usd")).toBe("USD");
    expect(normalizeCurrency("Dollar")).toBe("USD");
    expect(normalizeCurrency("ghs")).toBe("GHS");
    expect(normalizeCurrency("Cedi")).toBe("GHS");
    expect(normalizeCurrency("Ksh")).toBe("KES");
    expect(normalizeCurrency("Rand")).toBe("ZAR");
    expect(normalizeCurrency("Naira")).toBe("NGN");

    expect(paystackChannelsForMethod("paystack_all", "NGN")).toEqual([
      "card",
      "bank_transfer",
      "bank",
      "ussd",
    ]);
    expect(paystackChannelsForMethod("paystack_ussd_mobile", "NGN")).toEqual([
      "bank_transfer",
      "ussd",
      "card",
      "bank",
    ]);
    expect(paystackChannelsForMethod("paystack_ussd_mobile", "USD")).toEqual(["card"]);
    expect(paystackChannelsForMethod("paystack_card_bank", "GHS")).toEqual([
      "card",
      "bank_transfer",
      "mobile_money",
    ]);

    process.env["PAYSTACK_SECRET_KEY"] = "pk_test_accidentally_swapped";
    process.env["PAYSTACK_PUBLIC_KEY"] = "sk_test_accidentally_swapped";
    delete process.env["PAYSTACK_MERCHANT_ID"];
    const badCfg = await getPublicPaymentConfig("https://freecity.example.com");
    expect(badCfg.providerConfigured).toBe(false);
    expect(badCfg.keyFormatWarning).toContain("starts with pk_");
    expect(badCfg.enabledMethods).toEqual([
      "paystack_card_bank",
      "paystack_all",
      "paystack_ussd_mobile",
    ]);
    expect(badCfg.callbackUrls.unifiedCallbackUrl).toBe(
      "https://freecity.example.com/api/payments/callback",
    );
  });

  it("initiates and verifies transactions in runtime-memory mode even when FIREBASE_SERVICE_ACCOUNT_JSON is absent, and auto-retries channel rejections", async () => {
    isFirestoreAdminConfiguredMock.mockResolvedValue(false);
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_starter_tier_key";
    process.env["PAYSTACK_CURRENCY"] = "USD";

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: false,
            message: "Invalid channel google_pay requested for merchant",
          }),
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            data: {
              authorization_url: "https://checkout.paystack.com/retry_acc_1",
              access_code: "retry_acc_1",
              reference: "ignored",
            },
          }),
          { status: 200 },
        ),
      );

    const initiated = await initiatePaystackTopUp({
      user: { uid: "uid_starter_1", email: "starter@gmail.com" },
      packageId: "fc_2000",
      playerIdentifier: "StarterPlayer",
      paymentMethod: "paystack_google_pay",
      origin: "https://freecity.example.com",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(initiated.ok).toBe(true);
    if (!initiated.ok) throw new Error("Expected starter-tier fallback init to succeed");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(initiated.callbackUrl).toBe("https://freecity.example.com/api/payments/callback");
    expect(initiated.transaction.currency).toBe("USD");
    expect(initiated.transaction.amountMinor).toBe(100);

    // Second retry omitted restricted channels
    const retryBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body)) as {
      channels?: string[];
    };
    expect(retryBody.channels).toBeUndefined();

    // Verify succeeds via runtime-memory record when Firestore Admin is disabled
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            status: "success",
            reference: initiated.reference,
            amount: 100,
            currency: "USD",
            channel: "card",
          },
        }),
        { status: 200 },
      ),
    );

    const verified = await verifyPaystackTransaction({
      reference: initiated.reference,
      expectedUserId: "uid_starter_1",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) throw new Error("Expected starter-tier verify ok");
    expect(verified.transaction.status).toBe("successful");

    // Verify /api/payments/transactions returns member transactions from runtime memory
    verifyFirebaseIdTokenMock.mockResolvedValueOnce({
      uid: "uid_starter_1",
      email: "starter@gmail.com",
      emailVerified: true,
    });
    const txRes = await handlePaymentsApiRequest(
      new Request("https://freecity.example.com/api/payments/transactions", {
        method: "GET",
        headers: { Authorization: "Bearer member-token" },
      }),
    );
    expect(txRes?.status).toBe(200);
    const txPayload = (await txRes?.json()) as { transactions: Array<{ reference: string }> };
    expect(txPayload.transactions.map((t) => t.reference)).toContain(initiated.reference);
  });

  it("routes GET /api/payments/callback to /dashboard/vip or /dashboard/top-up based on transaction catalog", async () => {
    getCol("paymentTransactions").set("FC_VIP_CB_1", {
      reference: "FC_VIP_CB_1",
      userId: "uid_1",
      email: "vip@gmail.com",
      packageId: "vip_gold",
      packageName: "GOLD VIP",
      catalogType: "vip_subscription",
      fcAmount: 0,
      amountMinor: 3_000_000,
      currency: "NGN",
      playerIdentifier: "VipTitan",
      paymentMethod: "paystack_all",
      provider: "paystack",
      status: "pending",
      deliveryStatus: "pending_verification",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const vipCallbackRes = await handlePaymentsApiRequest(
      new Request(
        "https://freecity.example.com/api/payments/callback?trxref=FC_VIP_CB_1&reference=FC_VIP_CB_1",
      ),
    );
    expect(vipCallbackRes?.status).toBe(302);
    expect(vipCallbackRes?.headers.get("location")).toBe("/dashboard/vip?reference=FC_VIP_CB_1");

    const topUpCallbackRes = await handlePaymentsApiRequest(
      new Request("https://freecity.example.com/api/payments/callback?reference=FC_TOPUP_CB_9"),
    );
    expect(topUpCallbackRes?.status).toBe(302);
    expect(topUpCallbackRes?.headers.get("location")).toBe(
      "/dashboard/top-up?reference=FC_TOPUP_CB_9",
    );
  });

  it("enforces admin RBAC and secret masking on /api/payments/admin/settings", async () => {
    verifyFirebaseIdTokenMock.mockResolvedValue({
      uid: "regular_uid",
      email: "citizen@gmail.com",
      emailVerified: true,
    });
    isServerAuthorizedAdminMock.mockResolvedValue(false);

    const forbiddenRes = await handlePaymentsApiRequest(
      new Request("https://freecity.example.com/api/payments/admin/settings", {
        method: "GET",
        headers: { Authorization: "Bearer citizen-token" },
      }),
    );
    expect(forbiddenRes?.status).toBe(403);

    verifyFirebaseIdTokenMock.mockResolvedValue({
      uid: "dmwcA0f3bcZ7IAGIYgc9rpKmWi72",
      email: "michalmark496@gmail.com",
      emailVerified: true,
    });
    isServerAuthorizedAdminMock.mockResolvedValue(true);

    // Reject swapped pk_ in secretKey
    const badKeyPost = await handlePaymentsApiRequest(
      new Request("https://freecity.example.com/api/payments/admin/settings", {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ secretKey: "pk_test_wrong_field" }),
      }),
    );
    expect(badKeyPost?.status).toBe(400);

    // Valid update saves currency, keys (masked on response), and custom callback URL
    const saveRes = await handlePaymentsApiRequest(
      new Request("https://freecity.example.com/api/payments/admin/settings", {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currency: "GHS",
          enabledMethods: ["paystack_all", "paystack_ussd_mobile"],
          secretKey: "sk_test_very_secret_ghs_1234",
          publicKey: "pk_test_public_ghs_5678",
        }),
      }),
    );
    expect(saveRes?.status).toBe(200);
    const savedText = await saveRes?.text();
    expect(savedText).not.toContain("sk_test_very_secret_ghs_1234");
    const savedJson = JSON.parse(savedText || "{}") as {
      currency: string;
      enabledMethods: string[];
      secretKeyConfigured: boolean;
      publicKey: string;
    };
    expect(savedJson.currency).toBe("GHS");
    expect(savedJson.enabledMethods).toEqual(["paystack_all", "paystack_ussd_mobile"]);
    expect(savedJson.secretKeyConfigured).toBe(true);
    expect(savedJson.publicKey).toBe("pk_test_public_ghs_5678");
  });

  it("sends official NGN payment channels (card, bank_transfer, bank, ussd) on backend transaction initialization for every Nigerian method", async () => {
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_ngn_channels";
    process.env["PAYSTACK_PUBLIC_KEY"] = "pk_test_ngn_channels";
    process.env["PAYSTACK_CURRENCY"] = "NGN";

    const sentChannelsByMethod: Record<string, string[] | undefined> = {};

    for (const method of ["paystack_card_bank", "paystack_all", "paystack_ussd_mobile"] as const) {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            data: {
              authorization_url: `https://checkout.paystack.com/${method}_acc`,
              access_code: `${method}_acc`,
              reference: "ignored",
            },
          }),
          { status: 200 },
        ),
      );

      const res = await initiatePaystackTopUp({
        user: { uid: "uid_ngn_test", email: "citizen@gmail.com" },
        packageId: "fc_2000",
        playerIdentifier: "Lagos_Citizen",
        paymentMethod: method,
        origin: "https://freecity.example.com",
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      expect(res.ok).toBe(true);
      const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as {
        channels?: string[];
      };
      sentChannelsByMethod[method] = body.channels;
    }

    expect(sentChannelsByMethod["paystack_card_bank"]).toEqual([
      "card",
      "bank_transfer",
      "bank",
      "ussd",
    ]);
    expect(sentChannelsByMethod["paystack_all"]).toEqual(["card", "bank_transfer", "bank", "ussd"]);
    expect(sentChannelsByMethod["paystack_ussd_mobile"]).toEqual([
      "bank_transfer",
      "ussd",
      "card",
      "bank",
    ]);
  });
});
