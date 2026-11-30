import { createHmac } from "node:crypto";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptViewerModal } from "@/components/payments/ReceiptViewerModal";
import {
  formatDeliveryCountdown,
  formatFreeCityPlayerId,
  formatProvisionalPlayerId,
  formatSequentialTxnRef,
  isOrderOverdue,
  isValidFreeCityPlayerId,
  isValidProvisionalPlayerId,
  resolvePaymentPlayerId,
  type PaymentReceiptRecord,
} from "@/lib/topup-system";

// Shared in-memory Firestore store for testing permanent identities, counters, receipts, orders, & audit logs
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
  firestoreDeleteDoc: vi.fn(async (collection: string, docId: string) => {
    getCol(collection).delete(docId);
  }),
  firestoreQueryByField: vi.fn(
    async (collection: string, fieldPath: string, value: string | boolean, maxResults = 50) => {
      const results: Array<Record<string, unknown> & { id: string }> = [];
      for (const [id, doc] of getCol(collection).entries()) {
        if (doc[fieldPath] === value) {
          results.push({ id, ...structuredClone(doc) });
          if (results.length >= maxResults) break;
        }
      }
      return results;
    },
  ),
  firestoreFindConnectionByDiscordUserId: vi.fn(async (discordUserId: string) => {
    for (const [id, doc] of getCol("discordConnections").entries()) {
      if (doc["discordUserId"] === discordUserId) {
        return { userId: String(doc["userId"] ?? id), ...structuredClone(doc) };
      }
    }
    return null;
  }),
  firestoreListDocs: vi.fn(async (collection: string, maxResults = 100) => {
    const results: Array<Record<string, unknown> & { id: string }> = [];
    for (const [id, doc] of getCol(collection).entries()) {
      results.push({ id, ...structuredClone(doc) });
      if (results.length >= maxResults) break;
    }
    return results;
  }),
  firestoreIncrementCounter: vi.fn(async (counterId: string) => {
    const col = getCol("counters");
    const existing = col.get(counterId);
    const next = (typeof existing?.["value"] === "number" ? existing["value"] : 0) + 1;
    col.set(counterId, { value: next, updatedAt: new Date().toISOString() });
    return next;
  }),
  firestoreGetDocWithUserToken: vi.fn().mockResolvedValue(null),
  firestoreQueryByFieldWithUserToken: vi.fn().mockResolvedValue([]),
}));

const { completeMemberDiscordLink, issueOAuthState, syncMemberDiscordAndBot } =
  await import("@/lib/discord.server");
const {
  initiatePaystackTopUp,
  processPaystackWebhook,
  resetPaystackRuntimeMemoryForTests,
  verifyPaystackTransaction,
} = await import("@/lib/paystack.server");
const { handlePaymentsApiRequest } = await import("@/lib/payments-api.server");
const { generateReceiptPdfBuffer } = await import("@/lib/receipts.server");

describe("Free City Discord-linked Player ID, Top-Up Receipts, 24h Delivery Queue & Admin Ops", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      DISCORD_CLIENT_ID: "discord_client_1",
      DISCORD_CLIENT_SECRET: "discord_secret_1",
      DISCORD_GUILD_ID: "guild_freecity",
      PAYSTACK_SECRET_KEY: "sk_test_mock_secret",
      PAYSTACK_PUBLIC_KEY: "pk_test_mock_public",
      PAYSTACK_CURRENCY: "NGN",
      FREE_CITY_BOT_API_URL: "https://bot.freecity.internal",
      FREE_CITY_BOT_API_KEY: "bot_secret_key",
      RESEND_API_KEY: "re_test_mock_key",
      EMAIL_FROM: "Free City Receipts <receipts@freecity.gg>",
    };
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

  it("generates a permanent immutable FC-{DISCORD_USER_ID}, keeps it across username changes, and blocks duplicate Discord binds", async () => {
    expect(formatFreeCityPlayerId("123456789012345678")).toBe("FC-123456789012345678");
    expect(formatFreeCityPlayerId("not-digits")).toBeNull();

    const state1 = await issueOAuthState(
      "uid_alpha",
      "https://portal.freecity.gg/api/discord/callback",
    );

    let currentDiscordUsername = "NightHawk_RP";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/oauth2/token/revoke")) {
        return new Response("", { status: 200 });
      }
      if (url.includes("/oauth2/token")) {
        return new Response(
          JSON.stringify({
            access_token: "discord_access_1",
            refresh_token: "discord_refresh_1",
            expires_in: 3600,
            token_type: "Bearer",
          }),
          { status: 200 },
        );
      }
      if (url.includes("/users/@me/guilds/")) {
        return new Response(
          JSON.stringify({ roles: ["role_citizen"], joined_at: "2026-01-01T00:00:00Z" }),
          {
            status: 200,
          },
        );
      }
      if (url.includes("/users/@me")) {
        return new Response(
          JSON.stringify({
            id: "123456789012345678",
            username: currentDiscordUsername,
            global_name: "NightHawk",
            avatar: null,
          }),
          { status: 200 },
        );
      }
      if (url.includes("bot.freecity.internal/api/members/")) {
        return new Response(JSON.stringify({ xp: 1200, level: 7, messageCount: 95 }), {
          status: 200,
        });
      }
      return new Response("{}", { status: 404 });
    });

    const linkResult = await completeMemberDiscordLink({
      userId: "uid_alpha",
      code: "oauth_code_1",
      state: state1,
    });
    expect(linkResult.ok).toBe(true);
    if (linkResult.ok) {
      expect(linkResult.freeCityPlayerId).toBe("FC-123456789012345678");
    }

    const storedIdentity = getCol("playerIdentities").get("uid_alpha");
    expect(storedIdentity?.["freeCityPlayerId"]).toBe("FC-123456789012345678");
    expect(storedIdentity?.["locked"]).toBe(true);

    // Change Discord username and sync again -> FC Player ID must remain identical forever
    currentDiscordUsername = "NightHawk_Renamed99";
    const syncRes = await syncMemberDiscordAndBot("uid_alpha");
    expect(syncRes.ok).toBe(true);
    if (syncRes.ok) {
      expect(syncRes.freeCityPlayerId).toBe("FC-123456789012345678");
    }
    const updatedConnection = getCol("discordConnections").get("uid_alpha");
    expect(updatedConnection?.["username"]).toBe("NightHawk_Renamed99");
    expect(updatedConnection?.["freeCityPlayerId"]).toBe("FC-123456789012345678");

    // Another website user trying to link the same Discord user must be rejected with 409
    const state2 = await issueOAuthState(
      "uid_beta",
      "https://portal.freecity.gg/api/discord/callback",
    );
    const dupRes = await completeMemberDiscordLink({
      userId: "uid_beta",
      code: "oauth_code_2",
      state: state2,
    });
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) {
      expect(dupRes.status).toBe(409);
    }
  });

  it("generates sequential FC-TXN references, separates Free City ID vs In-Game Account ID, dispatches 3-channel receipts idempotently, and queues 24h manual delivery", async () => {
    expect(formatSequentialTxnRef(1)).toBe("FC-TXN-000001");
    expect(formatSequentialTxnRef(42)).toBe("FC-TXN-000042");

    // Pre-bind permanent player identity & Discord connection for uid_buyer
    getCol("playerIdentities").set("uid_buyer", {
      userId: "uid_buyer",
      discordUserId: "888777666555444333",
      freeCityPlayerId: "FC-888777666555444333",
      discordUsername: "VanceRP",
      locked: true,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });
    getCol("discordConnections").set("uid_buyer", {
      userId: "uid_buyer",
      discordUserId: "888777666555444333",
      freeCityPlayerId: "FC-888777666555444333",
      username: "VanceRP",
      guildStatus: "member",
      guildPending: false,
      connectedAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });

    const emailCalls: string[] = [];
    const dmCalls: Array<{ url: string; body: Record<string, unknown> }> = [];

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/transaction/initialize")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { reference?: string };
        return new Response(
          JSON.stringify({
            status: true,
            data: {
              access_code: `ac_${body.reference}`,
              authorization_url: `https://checkout.paystack.com/${body.reference}`,
              reference: body.reference,
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/transaction/verify/FC-TXN-000001")) {
        return new Response(
          JSON.stringify({
            status: true,
            data: {
              status: "success",
              reference: "FC-TXN-000001",
              amount: 600_000,
              currency: "NGN",
              channel: "bank_transfer",
            },
          }),
          { status: 200 },
        );
      }
      if (url === "https://api.resend.com/emails") {
        emailCalls.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ id: "email_msg_1" }), { status: 200 });
      }
      if (url.includes("bot.freecity.internal/api/dm/send")) {
        dmCalls.push({
          url,
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(JSON.stringify({ ok: true, status: "sent", messageId: "dm_1" }), {
          status: 200,
        });
      }
      return new Response("{}", { status: 404 });
    });

    const init1 = await initiatePaystackTopUp({
      user: { uid: "uid_buyer", email: "vance@freecity.gg" },
      packageId: "fc_20000",
      playerIdentifier: "Char_9042",
      paymentMethod: "paystack_all",
      origin: "https://freecity.gg",
      fetchImpl: mockFetch,
    });
    expect(init1.ok).toBe(true);
    if (!init1.ok) return;
    expect(init1.reference).toBe("FC-TXN-000001");
    expect(init1.transaction.freeCityPlayerId).toBe("FC-888777666555444333");
    expect(init1.transaction.discordUserId).toBe("888777666555444333");
    expect(init1.transaction.inGameAccountId).toBe("Char_9042");
    expect(init1.transaction.userId).toBe("uid_buyer");
    expect(init1.transaction.orderDeliveryStatus).toBe("Awaiting Payment");

    // Second sequential purchase gets FC-TXN-000002
    const init2 = await initiatePaystackTopUp({
      user: { uid: "uid_buyer", email: "vance@freecity.gg" },
      packageId: "fc_2000",
      playerIdentifier: "Char_9042",
      paymentMethod: "paystack_card_bank",
      origin: "https://freecity.gg",
      fetchImpl: mockFetch,
    });
    expect(init2.ok).toBe(true);
    if (init2.ok) {
      expect(init2.reference).toBe("FC-TXN-000002");
    }

    // Verify first payment via server Paystack Verify API
    const verified = await verifyPaystackTransaction({
      reference: "FC-TXN-000001",
      expectedUserId: "uid_buyer",
      fetchImpl: mockFetch,
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.idempotent).toBe(false);
    expect(verified.transaction.status).toBe("successful");
    expect(verified.transaction.deliveryStatus).toBe("awaiting_game_ledger");
    expect(verified.order?.deliveryStatus).toBe("Awaiting Delivery");
    expect(verified.order?.deliveryDeadline).toBeTruthy();
    expect(verified.receipt?.freeCityPlayerId).toBe("FC-888777666555444333");
    expect(verified.receipt?.emailStatus).toBe("sent");
    expect(verified.receipt?.discordDmStatus).toBe("sent");
    expect(emailCalls).toHaveLength(1);
    expect(dmCalls).toHaveLength(1);
    expect(JSON.stringify(dmCalls[0]?.body)).toContain("PAYMENT SUCCESSFUL!");

    // Re-verifying OR receiving charge.success webhook must be strictly idempotent (zero duplicate emails/DMs)
    const repeatVerify = await verifyPaystackTransaction({
      reference: "FC-TXN-000001",
      expectedUserId: "uid_buyer",
      fetchImpl: mockFetch,
    });
    expect(repeatVerify.ok).toBe(true);
    if (repeatVerify.ok) {
      expect(repeatVerify.idempotent).toBe(true);
    }

    const webhookPayload = JSON.stringify({
      event: "charge.success",
      data: {
        id: 990011,
        reference: "FC-TXN-000001",
        amount: 600_000,
        currency: "NGN",
        channel: "bank_transfer",
      },
    });
    const sig = createHmac("sha512", "sk_test_mock_secret").update(webhookPayload).digest("hex");
    const webhookRes = await processPaystackWebhook({
      rawBody: Buffer.from(webhookPayload, "utf8"),
      signatureHeader: sig,
      fetchImpl: mockFetch,
    });
    expect(webhookRes.ok).toBe(true);
    expect(emailCalls).toHaveLength(1);
    expect(dmCalls).toHaveLength(1);

    // Valid %PDF-1.4 binary receipt + HTTP PDF RBAC check
    const receipt = verified.receipt!;
    const pdf = generateReceiptPdfBuffer(receipt);
    expect(pdf.subarray(0, 8).toString("utf8")).toContain("%PDF-1.4");
    expect(pdf.toString("latin1")).toContain("FC-TXN-000001");
    expect(pdf.toString("latin1")).toContain("FC-888777666555444333");
    expect(pdf.toString("latin1")).toContain("NGN 6,000.00");

    // Non-owner member cannot download someone else's receipt PDF
    verifyFirebaseIdTokenMock.mockResolvedValueOnce({
      uid: "uid_intruder",
      email: "intruder@gmail.com",
      emailVerified: true,
    });
    const forbiddenPdf = await handlePaymentsApiRequest(
      new Request("https://freecity.gg/api/payments/receipts/FC-TXN-000001/pdf", {
        method: "GET",
        headers: { Authorization: "Bearer intruder-token" },
      }),
    );
    expect(forbiddenPdf?.status).toBe(403);

    // Owner member CAN download PDF receipt
    verifyFirebaseIdTokenMock.mockResolvedValueOnce({
      uid: "uid_buyer",
      email: "vance@freecity.gg",
      emailVerified: true,
    });
    const ownerPdf = await handlePaymentsApiRequest(
      new Request("https://freecity.gg/api/payments/receipts/FC-TXN-000001/pdf", {
        method: "GET",
        headers: { Authorization: "Bearer buyer-token" },
      }),
    );
    expect(ownerPdf?.status).toBe(200);
    expect(ownerPdf?.headers.get("content-type")).toBe("application/pdf");
  });

  it("handles charge.failed and refund.processed webhooks properly", async () => {
    const mockFetch: typeof fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: true,
            data: {
              access_code: "ac_1",
              authorization_url: "https://checkout.paystack.com/1",
              reference: "FC-TXN-000001",
            },
          }),
          { status: 200 },
        ),
    );

    const initRes = await initiatePaystackTopUp({
      user: { uid: "uid_member", email: "m@freecity.gg" },
      packageId: "fc_2000",
      playerIdentifier: "Player_44",
      paymentMethod: "paystack_card_bank",
      origin: "https://freecity.gg",
      fetchImpl: mockFetch,
    });
    expect(initRes.ok).toBe(true);
    if (!initRes.ok) return;

    const failBody = JSON.stringify({
      event: "charge.failed",
      data: { id: 551, reference: initRes.reference, channel: "card" },
    });
    const failSig = createHmac("sha512", "sk_test_mock_secret").update(failBody).digest("hex");
    await processPaystackWebhook({
      rawBody: Buffer.from(failBody, "utf8"),
      signatureHeader: failSig,
    });
    expect(getCol("paymentTransactions").get(initRes.reference)?.["status"]).toBe("failed");
    expect(getCol("deliveryOrders").get(`ORD-${initRes.reference}`)?.["deliveryStatus"]).toBe(
      "Failed",
    );

    const refundBody = JSON.stringify({
      event: "refund.processed",
      data: { id: 552, transaction_reference: initRes.reference },
    });
    const refundSig = createHmac("sha512", "sk_test_mock_secret").update(refundBody).digest("hex");
    await processPaystackWebhook({
      rawBody: Buffer.from(refundBody, "utf8"),
      signatureHeader: refundSig,
    });
    expect(getCol("paymentTransactions").get(initRes.reference)?.["status"]).toBe("refunded");
    expect(getCol("deliveryOrders").get(`ORD-${initRes.reference}`)?.["deliveryStatus"]).toBe(
      "Refunded",
    );
  });

  it("enforces admin RBAC on delivery orders, supports 24h countdown, prevents double-delivery, dispatches delivery DM, and logs audit history", async () => {
    const baseMs = Date.parse("2026-11-29T00:00:00Z");
    const deadlineIso = new Date(baseMs + 24 * 60 * 60 * 1000).toISOString();
    expect(
      formatDeliveryCountdown(deadlineIso, "Awaiting Delivery", baseMs + 2 * 60 * 60 * 1000),
    ).toBe("22h 0m remaining");
    expect(
      isOrderOverdue(
        { deliveryDeadline: deadlineIso, deliveryStatus: "Awaiting Delivery" },
        baseMs + 25 * 60 * 60 * 1000,
      ),
    ).toBe(true);
    expect(
      isOrderOverdue(
        { deliveryDeadline: deadlineIso, deliveryStatus: "Delivered" },
        baseMs + 25 * 60 * 60 * 1000,
      ),
    ).toBe(false);

    // Seed an Awaiting Delivery order & verified receipt
    getCol("deliveryOrders").set("ORD-FC-TXN-000009", {
      orderId: "ORD-FC-TXN-000009",
      paymentReference: "FC-TXN-000009",
      receiptId: "RCP-FC-TXN-000009",
      userId: "uid_buyer",
      memberEmail: "vance@freecity.gg",
      discordUserId: "888777666555444333",
      freeCityPlayerId: "FC-888777666555444333",
      inGameAccountId: "Char_9042",
      packageId: "fc_20000",
      purchasedItems: "20,000 FC Pack",
      catalogType: "fc_topup",
      fcAmount: 20_000,
      amountMinor: 600_000,
      currency: "NGN",
      paymentStatus: "successful",
      deliveryStatus: "Awaiting Delivery",
      verifiedAt: "2026-11-29T00:00:00Z",
      deliveryDeadline: deadlineIso,
      createdAt: "2026-11-29T00:00:00Z",
      updatedAt: "2026-11-29T00:00:00Z",
    });
    getCol("paymentReceipts").set("FC-TXN-000009", {
      receiptId: "RCP-FC-TXN-000009",
      paymentReference: "FC-TXN-000009",
      orderId: "ORD-FC-TXN-000009",
      userId: "uid_buyer",
      memberEmail: "vance@freecity.gg",
      discordUserId: "888777666555444333",
      freeCityPlayerId: "FC-888777666555444333",
      inGameAccountId: "Char_9042",
      itemPurchased: "20,000 FC Pack",
      packageId: "fc_20000",
      catalogType: "fc_topup",
      fcAmount: 20_000,
      amountMinor: 600_000,
      currency: "NGN",
      formattedAmount: "₦6,000",
      paymentMethod: "paystack_card_bank",
      paymentMethodLabel: "Card & Bank (Paystack)",
      paymentStatus: "SUCCESSFUL",
      deliveryStatus: "Awaiting Delivery",
      deliveryNotice: "Your purchase will be delivered in-game within 24 hours.",
      issuedAt: "2026-11-29T00:00:00Z",
      emailStatus: "sent",
      discordDmStatus: "sent",
      createdAt: "2026-11-29T00:00:00Z",
      updatedAt: "2026-11-29T00:00:00Z",
    });

    // Non-admin member gets 403 on admin queue endpoints
    verifyFirebaseIdTokenMock.mockResolvedValueOnce({
      uid: "uid_buyer",
      email: "vance@freecity.gg",
      emailVerified: true,
    });
    isServerAuthorizedAdminMock.mockResolvedValueOnce(false);
    const nonAdminRes = await handlePaymentsApiRequest(
      new Request("https://freecity.gg/api/payments/admin/orders", {
        method: "GET",
        headers: { Authorization: "Bearer member-token" },
      }),
    );
    expect(nonAdminRes?.status).toBe(403);

    // Admin claims order, moves to Processing, then marks Delivered
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true, status: "sent" }), { status: 200 }),
      );
    const adminUser = {
      uid: "dmwcA0f3bcZ7IAGIYgc9rpKmWi72",
      email: "michalmark496@gmail.com",
      emailVerified: true,
    };

    verifyFirebaseIdTokenMock.mockResolvedValue(adminUser);
    isServerAuthorizedAdminMock.mockResolvedValue(true);

    const assignRes = await handlePaymentsApiRequest(
      new Request("https://freecity.gg/api/payments/admin/orders/ORD-FC-TXN-000009/assign", {
        method: "POST",
        headers: { Authorization: "Bearer admin-token" },
      }),
    );
    expect(assignRes?.status).toBe(200);

    const processRes = await handlePaymentsApiRequest(
      new Request("https://freecity.gg/api/payments/admin/orders/ORD-FC-TXN-000009/status", {
        method: "POST",
        headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryStatus: "Processing" }),
      }),
    );
    expect(processRes?.status).toBe(200);

    const deliverRes = await handlePaymentsApiRequest(
      new Request("https://freecity.gg/api/payments/admin/orders/ORD-FC-TXN-000009/status", {
        method: "POST",
        headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
        body: JSON.stringify({
          deliveryStatus: "Delivered",
          deliveryEvidence: "Credited in-game ledger #991",
        }),
      }),
    );
    expect(deliverRes?.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://bot.freecity.internal/api/dm/send",
      expect.objectContaining({
        body: expect.stringContaining("YOUR IN-GAME ORDER HAS BEEN DELIVERED!"),
      }),
    );

    // Double-delivery attempt returns 409 conflict
    const doubleDeliverRes = await handlePaymentsApiRequest(
      new Request("https://freecity.gg/api/payments/admin/orders/ORD-FC-TXN-000009/status", {
        method: "POST",
        headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryStatus: "Delivered" }),
      }),
    );
    expect(doubleDeliverRes?.status).toBe(409);

    // Resend email receipt & check audit logs
    const resendRes = await handlePaymentsApiRequest(
      new Request(
        "https://freecity.gg/api/payments/admin/orders/ORD-FC-TXN-000009/resend-receipt",
        {
          method: "POST",
          headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
          body: JSON.stringify({ channel: "email" }),
        },
      ),
    );
    expect(resendRes?.status).toBe(200);

    const logsRes = await handlePaymentsApiRequest(
      new Request("https://freecity.gg/api/payments/admin/audit-logs", {
        method: "GET",
        headers: { Authorization: "Bearer admin-token" },
      }),
    );
    expect(logsRes?.status).toBe(200);
    const logsJson = (await logsRes?.json()) as { logs: Array<{ action: string }> };
    const actions = logsJson.logs.map((l) => l.action);
    expect(actions).toContain("order_assigned");
    expect(actions).toContain("order_delivered");
    expect(actions).toContain("delivery_dm_sent");
    expect(actions).toContain("receipt_resent");
  });

  it("renders ReceiptViewerModal with Permanent Player ID, SLA notice, 3-channel status, and PDF download trigger", async () => {
    const sampleReceipt: PaymentReceiptRecord = {
      receiptId: "RCP-FC-TXN-000077",
      paymentReference: "FC-TXN-000077",
      orderId: "ORD-FC-TXN-000077",
      userId: "uid_ui_1",
      memberEmail: "player@freecity.gg",
      discordUserId: "555444333222111000",
      discordUsername: "SkyPilot",
      freeCityPlayerId: "FC-555444333222111000",
      inGameAccountId: "Pilot_77",
      itemPurchased: "20,000 FC Pack",
      packageId: "fc_20000",
      catalogType: "fc_topup",
      fcAmount: 20_000,
      amountMinor: 600_000,
      currency: "NGN",
      formattedAmount: "₦6,000",
      paymentMethod: "paystack_card_bank",
      paymentMethodLabel: "Card & Bank (Paystack)",
      paymentStatus: "SUCCESSFUL",
      deliveryStatus: "Awaiting Delivery",
      deliveryNotice: "Your purchase will be delivered in-game within 24 hours.",
      issuedAt: "2026-11-29T01:00:00Z",
      verifiedAt: "2026-11-29T01:00:00Z",
      deliveryDeadline: "2026-11-30T01:00:00Z",
      emailStatus: "sent",
      discordDmStatus: "sent",
      createdAt: "2026-11-29T01:00:00Z",
      updatedAt: "2026-11-29T01:00:00Z",
    };

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/pdf")) {
        return new Response(new Blob(["%PDF-1.4\n"], { type: "application/pdf" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, receipt: sampleReceipt }), { status: 200 });
    });

    const createObjectUrlSpy = vi.fn(() => "blob:mock-pdf-url");
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectUrlSpy,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectUrlSpy,
      configurable: true,
    });

    const mockUser = {
      uid: "uid_ui_1",
      email: "player@freecity.gg",
      emailVerified: true,
      getIdToken: vi.fn().mockResolvedValue("mock-token"),
    } as unknown as User;

    render(
      <ReceiptViewerModal
        open={true}
        onOpenChange={vi.fn()}
        user={mockUser}
        reference="FC-TXN-000077"
        initialReceipt={sampleReceipt}
      />,
    );

    expect(screen.getByText("FC-TXN-000077")).toBeInTheDocument();
    expect(screen.getByText("FC-555444333222111000")).toBeInTheDocument();
    expect(screen.getByText("Pilot_77")).toBeInTheDocument();
    expect(screen.getByText("Sent to Member Email")).toBeInTheDocument();
    expect(screen.getByText("Sent via Free City Bot DM")).toBeInTheDocument();
    expect(
      screen.getByText("Your purchase will be delivered in-game within 24 hours."),
    ).toBeInTheDocument();

    const downloadBtn = screen.getByRole("button", { name: /Download PDF Receipt/i });
    fireEvent.click(downloadBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/payments/receipts/FC-TXN-000077/pdf",
        expect.objectContaining({
          headers: { Authorization: "Bearer mock-token" },
        }),
      );
    });
    expect(createObjectUrlSpy).toHaveBeenCalled();
  });

  it("generates a deterministic unique provisional Payment UID until Discord connects, attaches it to payments/receipts, and upgrades cleanly to FC-{DISCORD_USER_ID}", async () => {
    const uidA = formatProvisionalPlayerId("firebase_uid_alpha");
    const uidA2 = formatProvisionalPlayerId("firebase_uid_alpha");
    const uidB = formatProvisionalPlayerId("firebase_uid_beta");

    expect(uidA).toBeTruthy();
    expect(uidA).toBe(uidA2);
    expect(uidA).not.toBe(uidB);
    expect(isValidProvisionalPlayerId(uidA)).toBe(true);
    expect(isValidFreeCityPlayerId(uidA)).toBe(false);

    expect(
      resolvePaymentPlayerId({
        freeCityPlayerId: null,
        discordUserId: null,
        userId: "firebase_uid_alpha",
      }),
    ).toEqual({ id: uidA, isPermanent: false });

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/transaction/initialize")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { reference?: string };
        return new Response(
          JSON.stringify({
            status: true,
            data: {
              access_code: `ac_${body.reference}`,
              authorization_url: `https://checkout.paystack.com/${body.reference}`,
              reference: body.reference,
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/transaction/verify/FC-TXN-000001")) {
        return new Response(
          JSON.stringify({
            status: true,
            data: {
              status: "success",
              reference: "FC-TXN-000001",
              amount: 100_000,
              currency: "NGN",
              channel: "card",
            },
          }),
          { status: 200 },
        );
      }
      if (url === "https://api.resend.com/emails") {
        return new Response(JSON.stringify({ id: "email_prov_1" }), { status: 200 });
      }
      if (url.includes("/oauth2/token")) {
        return new Response(
          JSON.stringify({
            access_token: "discord_access_up",
            refresh_token: "discord_refresh_up",
            expires_in: 3600,
            token_type: "Bearer",
          }),
          { status: 200 },
        );
      }
      if (url.includes("/users/@me/guilds/")) {
        return new Response(JSON.stringify({ roles: ["citizen"] }), { status: 200 });
      }
      if (url.includes("/users/@me")) {
        return new Response(
          JSON.stringify({ id: "777666555444333222", username: "AlphaUpgraded" }),
          { status: 200 },
        );
      }
      if (url.includes("bot.freecity.internal/api/members/")) {
        return new Response(JSON.stringify({ xp: 10, level: 1, messageCount: 2 }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    // Initiate & verify payment BEFORE Discord is connected
    const initRes = await initiatePaystackTopUp({
      user: { uid: "firebase_uid_alpha", email: "alpha@freecity.gg" },
      packageId: "fc_2000",
      playerIdentifier: "",
      paymentMethod: "paystack_card_bank",
      origin: "https://freecity.gg",
      fetchImpl: mockFetch,
    });
    expect(initRes.ok).toBe(true);
    if (!initRes.ok) return;
    expect(initRes.transaction.freeCityPlayerId).toBe(uidA);
    expect(initRes.transaction.inGameAccountId).toBe(uidA);

    const verifyRes = await verifyPaystackTransaction({
      reference: initRes.reference,
      expectedUserId: "firebase_uid_alpha",
      fetchImpl: mockFetch,
    });
    expect(verifyRes.ok).toBe(true);
    if (!verifyRes.ok) return;
    expect(verifyRes.receipt?.freeCityPlayerId).toBe(uidA);
    expect(verifyRes.order?.freeCityPlayerId).toBe(uidA);

    // Seed provisional identity doc to verify Discord linking upgrades provisional ID cleanly
    getCol("playerIdentities").set("firebase_uid_alpha", {
      userId: "firebase_uid_alpha",
      discordUserId: "",
      freeCityPlayerId: uidA,
      locked: true,
      createdAt: "2026-11-30T00:00:00Z",
      updatedAt: "2026-11-30T00:00:00Z",
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(mockFetch);
    const state = await issueOAuthState(
      "firebase_uid_alpha",
      "https://portal.freecity.gg/discord/callback",
    );
    const linkRes = await completeMemberDiscordLink({
      userId: "firebase_uid_alpha",
      code: "code_upgrade",
      state,
    });
    expect(linkRes.ok).toBe(true);
    if (linkRes.ok) {
      expect(linkRes.freeCityPlayerId).toBe("FC-777666555444333222");
    }
    const upgradedIdentity = getCol("playerIdentities").get("firebase_uid_alpha");
    expect(upgradedIdentity?.["freeCityPlayerId"]).toBe("FC-777666555444333222");
    expect(upgradedIdentity?.["provisionalPlayerId"]).toBe(uidA);
  });
});
