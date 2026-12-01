import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const memoryCollections = new Map<string, Map<string, Record<string, unknown>>>();

function getCol(name: string): Map<string, Record<string, unknown>> {
  let col = memoryCollections.get(name);
  if (!col) {
    col = new Map();
    memoryCollections.set(name, col);
  }
  return col;
}

const verifyAllowUnverifiedMock = vi.fn();
const verifyVerifiedMock = vi.fn();
const isFirestoreAdminConfiguredMock = vi.fn().mockResolvedValue(true);

vi.mock("@/lib/firebase-admin.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/firebase-admin.server")>();
  return {
    ...actual,
    verifyFirebaseIdTokenAllowUnverified: verifyAllowUnverifiedMock,
    verifyFirebaseIdToken: verifyVerifiedMock,
    isFirestoreAdminConfigured: isFirestoreAdminConfiguredMock,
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
        const out: Array<Record<string, unknown> & { id: string }> = [];
        for (const [id, doc] of getCol(collection).entries()) {
          if (doc[fieldPath] === value) {
            out.push({ id, ...structuredClone(doc) });
            if (out.length >= maxResults) break;
          }
        }
        return out;
      },
    ),
    firestoreListDocs: vi.fn(async (collection: string, limit = 100) => {
      const out: Array<Record<string, unknown> & { id: string }> = [];
      for (const [id, doc] of getCol(collection).entries()) {
        out.push({ id, ...structuredClone(doc) });
        if (out.length >= limit) break;
      }
      return out;
    }),
    firestoreFindConnectionByDiscordUserId: vi.fn(async (discordUserId: string) => {
      for (const [id, doc] of getCol("discordConnections").entries()) {
        if (doc["discordUserId"] === discordUserId) {
          return { userId: String(doc["userId"] ?? id) };
        }
      }
      return null;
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
  };
});

const { resetAuthBootstrapMemoryForTests } = await import("@/lib/firebase-admin.server");
const { handleAuthApiRequest, resetAuthApiWelcomeCacheForTests } =
  await import("@/lib/auth-api.server");
const { resetDiscordRuntimeMemoryForTests, syncMemberDiscordAndBot } =
  await import("@/lib/discord.server");
const { handleIntegrationApiRequest } = await import("@/lib/discord-api.server");
const { initiatePaystackTopUp, processPaystackWebhook, resetPaystackRuntimeMemoryForTests } =
  await import("@/lib/paystack.server");
const { resolveStoredEmailCredentials, sendReceiptEmail } = await import("@/lib/receipts.server");
const {
  resetAdminRuntimeMemoryForTests,
  seedAdminRuntimeMemberForTests,
  updateMemberGovernance,
  updateMemberRestrictionOrSuspension,
} = await import("@/lib/admin.server");

describe("Backend Integration Repairs (Firebase Auth Welcome, Discord Fallbacks, Resend, Paystack)", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    memoryCollections.clear();
    resetAuthBootstrapMemoryForTests();
    resetAuthApiWelcomeCacheForTests();
    resetDiscordRuntimeMemoryForTests();
    resetPaystackRuntimeMemoryForTests();
    resetAdminRuntimeMemoryForTests();
    isFirestoreAdminConfiguredMock.mockResolvedValue(true);
    verifyAllowUnverifiedMock.mockReset();
    verifyVerifiedMock.mockReset();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("dispatches a deduplicated Resend registration confirmation email only on initial /api/auth/bootstrap", async () => {
    process.env["RESEND_API_KEY"] = "re_welcome_test_123";
    process.env["EMAIL_FROM"] = "Free City Portal <welcome@freecity.org>";

    const resendCalls: Array<{ to: string[]; subject: string; html: string }> = [];
    globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://api.resend.com/emails") {
        resendCalls.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ id: "email_welcome_1" }), { status: 200 });
      }
      return new Response("Not mocked", { status: 500 });
    }) as typeof fetch;

    verifyAllowUnverifiedMock.mockResolvedValue({
      uid: "signup_user_abc",
      email: "newplayer@example.com",
      emailVerified: false,
    });

    const firstRes = await handleAuthApiRequest(
      new Request("http://127.0.0.1:3000/api/auth/bootstrap", {
        method: "POST",
        headers: { Authorization: "Bearer token-1", "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: "Marcus Vance" }),
      }),
    );
    expect(firstRes?.status).toBe(200);
    const firstJson = (await firstRes!.json()) as {
      isNewUser: boolean;
      welcomeEmailStatus?: string;
      freeCityPlayerId: string;
    };
    expect(firstJson.isNewUser).toBe(true);
    expect(firstJson.welcomeEmailStatus).toBe("sent");
    expect(resendCalls).toHaveLength(1);
    expect(resendCalls[0]?.to).toEqual(["newplayer@example.com"]);
    expect(resendCalls[0]?.subject).toContain("Registration Confirmed");
    expect(resendCalls[0]?.html).toContain(firstJson.freeCityPlayerId);

    // Second login bootstrap for same account must NOT resend welcome email
    const secondRes = await handleAuthApiRequest(
      new Request("http://127.0.0.1:3000/api/auth/bootstrap", {
        method: "POST",
        headers: { Authorization: "Bearer token-1", "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(secondRes?.status).toBe(200);
    const secondJson = (await secondRes!.json()) as {
      isNewUser: boolean;
      welcomeEmailStatus?: string;
    };
    expect(secondJson.isNewUser).toBe(false);
    expect(secondJson.welcomeEmailStatus).toBeUndefined();
    expect(resendCalls).toHaveLength(1);
  });

  it("handles Discord OAuth link, connection lookup, expired-token sync, and disconnect cleanly without Firestore Admin", async () => {
    isFirestoreAdminConfiguredMock.mockResolvedValue(false);
    process.env["DISCORD_CLIENT_ID"] = "discord_client_fallback";
    process.env["DISCORD_CLIENT_SECRET"] = "discord_secret_fallback";
    delete process.env["DISCORD_GUILD_ID"];
    delete process.env["FREE_CITY_BOT_API_URL"];

    verifyVerifiedMock.mockResolvedValue({
      uid: "member_no_admin_1",
      email: "member@example.com",
      emailVerified: true,
    });

    // 1. Start OAuth -> issues signed state
    const startRes = await handleIntegrationApiRequest(
      new Request("http://127.0.0.1:3000/api/discord/start", {
        method: "POST",
        headers: { Authorization: "Bearer member-token", "Content-Type": "application/json" },
        body: JSON.stringify({ origin: "https://portal.freecity.org" }),
      }),
    );
    expect(startRes?.status).toBe(200);
    const startJson = (await startRes!.json()) as { url: string };
    const state = new URL(startJson.url).searchParams.get("state")!;
    expect(state).toMatch(/^fc1\./);

    // 2. Complete OAuth -> exchanges code & stores runtime connection + permanent FC-{ID}
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/oauth2/token")) {
        return new Response(
          JSON.stringify({
            access_token: "discord_access_1",
            refresh_token: "discord_refresh_1",
            expires_in: -10, // immediately expired so sync triggers refresh
            token_type: "Bearer",
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/users/@me")) {
        return new Response(
          JSON.stringify({
            id: "778899001122334455",
            username: "nightowl_fc",
            global_name: "Night Owl",
            avatar: null,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/oauth2/token/revoke")) {
        return new Response("", { status: 200 });
      }
      return new Response("Unexpected fetch", { status: 500 });
    }) as typeof fetch;

    const completeRes = await handleIntegrationApiRequest(
      new Request("http://127.0.0.1:3000/api/discord/complete", {
        method: "POST",
        headers: { Authorization: "Bearer member-token", "Content-Type": "application/json" },
        body: JSON.stringify({ code: "auth_code_1", state }),
      }),
    );
    expect(completeRes?.status).toBe(200);
    const completeJson = (await completeRes!.json()) as { ok: boolean; freeCityPlayerId: string };
    expect(completeJson.freeCityPlayerId).toBe("FC-778899001122334455");

    // 3. GET /api/discord/connection returns stored link without 500
    const getConnRes = await handleIntegrationApiRequest(
      new Request("http://127.0.0.1:3000/api/discord/connection", {
        method: "GET",
        headers: { Authorization: "Bearer member-token" },
      }),
    );
    expect(getConnRes?.status).toBe(200);
    const getConnJson = (await getConnRes!.json()) as {
      linked: boolean;
      identity: { freeCityPlayerId: string };
    };
    expect(getConnJson.linked).toBe(true);
    expect(getConnJson.identity.freeCityPlayerId).toBe("FC-778899001122334455");

    // 4. Expired token + failed refresh marks guildStatus = reconnect_required
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/oauth2/token")) {
        return new Response("invalid_grant", { status: 400 });
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const syncRes = await syncMemberDiscordAndBot("member_no_admin_1");
    expect(syncRes.ok).toBe(true);

    const afterSyncConnRes = await handleIntegrationApiRequest(
      new Request("http://127.0.0.1:3000/api/discord/connection", {
        method: "GET",
        headers: { Authorization: "Bearer member-token" },
      }),
    );
    const afterSyncJson = (await afterSyncConnRes!.json()) as {
      connection: { guildStatus: string };
    };
    expect(afterSyncJson.connection.guildStatus).toBe("reconnect_required");

    // 5. Disconnect works without crashing
    const discRes = await handleIntegrationApiRequest(
      new Request("http://127.0.0.1:3000/api/discord/disconnect", {
        method: "POST",
        headers: { Authorization: "Bearer member-token" },
      }),
    );
    expect(discRes?.status).toBe(200);
  });

  it("uses Admin-stored Resend credentials for receipts and recovers customer email during Paystack webhook reconstruction", async () => {
    delete process.env["RESEND_API_KEY"];
    delete process.env["EMAIL_FROM"];
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_webhook_secret_001";
    process.env["PAYSTACK_PUBLIC_KEY"] = "pk_test_webhook_public_001";
    process.env["PAYSTACK_CURRENCY"] = "NGN";

    // Seed Admin-configured Resend credentials inside Firestore
    getCol("emailConfig").set("settings", {
      gmailFromEmail: "Free City Billing <billing@freecity.gg>",
    });
    getCol("emailSecrets").set("credentials", {
      resendApiKey: "re_stored_firestore_key_999",
      gmailFromEmail: "Free City Billing <billing@freecity.gg>",
    });

    const resolvedCreds = await resolveStoredEmailCredentials();
    expect(resolvedCreds.resendApiKey).toBe("re_stored_firestore_key_999");

    const resendPayloads: Array<{ authorization: string; body: Record<string, unknown> }> = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/transaction/initialize")) {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as {
          metadata?: Record<string, unknown>;
        };
        expect(parsed.metadata?.["email"]).toBe("vipbuyer@example.com");
        return new Response(
          JSON.stringify({
            status: true,
            data: {
              authorization_url: "https://checkout.paystack.com/xyz",
              access_code: "acc_xyz",
              reference: "FC-00001",
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/transaction/verify/FC-00001")) {
        return new Response(
          JSON.stringify({
            status: true,
            data: {
              status: "success",
              reference: "FC-00001",
              amount: 350000,
              currency: "NGN",
              channel: "card",
              customer: { email: "vipbuyer@example.com" },
              metadata: {
                userId: "buyer_uid_1",
                email: "vipbuyer@example.com",
                packageId: "fc_10000",
                inGameAccountId: "NightBlade99",
                paymentMethod: "paystack_card_bank",
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url === "https://api.resend.com/emails") {
        const headers = new Headers(init?.headers);
        resendPayloads.push({
          authorization: headers.get("Authorization") || "",
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(JSON.stringify({ id: "receipt_email_1" }), { status: 200 });
      }
      return new Response("Unexpected fetch", { status: 500 });
    }) as typeof fetch;

    // 1. Verify initiate includes email in metadata
    const initRes = await initiatePaystackTopUp({
      user: { uid: "buyer_uid_1", email: "vipbuyer@example.com" },
      packageId: "fc_10000",
      playerIdentifier: "NightBlade99",
      paymentMethod: "paystack_card_bank",
      origin: "https://portal.freecity.org",
      fetchImpl: fetchMock,
    });
    expect(initRes.ok).toBe(true);

    // 2. Simulate cold worker webhook reconstruction (wipe in-memory & DB transaction doc)
    memoryCollections.get("paymentTransactions")?.clear();
    memoryCollections.get("deliveryOrders")?.clear();
    memoryCollections.get("paymentReceipts")?.clear();
    resetPaystackRuntimeMemoryForTests();

    const webhookBody = JSON.stringify({
      id: "evt_001",
      event: "charge.success",
      data: { reference: "FC-00001" },
    });
    const rawBuffer = Buffer.from(webhookBody, "utf8");
    const sig = createHmac("sha512", "sk_test_webhook_secret_001").update(rawBuffer).digest("hex");

    const webhookRes = await processPaystackWebhook({
      rawBody: rawBuffer,
      signatureHeader: sig,
      fetchImpl: fetchMock,
    });
    expect(webhookRes.ok).toBe(true);
    if (webhookRes.ok) {
      expect(webhookRes.deduplicated).toBe(false);
      expect(webhookRes.reference).toBe("FC-00001");
    }
    expect(resendPayloads).toHaveLength(1);
    expect(resendPayloads[0]?.authorization).toBe("Bearer re_stored_firestore_key_999");
    expect(resendPayloads[0]?.body["from"]).toBe("Free City Billing <billing@freecity.gg>");
    expect(resendPayloads[0]?.body["to"]).toEqual(["vipbuyer@example.com"]);

    // 3. Direct sendReceiptEmail respects explicit credentials
    const directRes = await sendReceiptEmail(
      {
        receiptId: "RCP-FC-00002",
        paymentReference: "FC-00002",
        orderId: "ORD-FC-00002",
        userId: "buyer_uid_1",
        memberEmail: "vipbuyer@example.com",
        inGameAccountId: "NightBlade99",
        itemPurchased: "100 FC Pack",
        packageId: "fc_10000",
        catalogType: "fc_topup",
        fcAmount: 100,
        amountMinor: 350000,
        currency: "NGN",
        formattedAmount: "₦3,500.00",
        paymentMethod: "paystack_card_bank",
        paymentMethodLabel: "Card / Bank",
        paymentStatus: "SUCCESSFUL",
        deliveryStatus: "Awaiting Delivery",
        deliveryNotice: "Delivered within 24h",
        issuedAt: new Date().toISOString(),
        emailStatus: "pending",
        discordDmStatus: "not_linked",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      fetchMock,
      resolvedCreds,
    );
    expect(directRes.ok).toBe(true);
  });

  it("dispatches official Resend notification emails on citizen verification and suspension/reinstatement", async () => {
    process.env["RESEND_API_KEY"] = "re_admin_notices_123";
    process.env["EMAIL_FROM"] = "Free City Admin <admin@freecity.org>";

    const sentEmails: Array<{ to: string[]; subject: string }> = [];
    globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://api.resend.com/emails") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { to: string[]; subject: string };
        sentEmails.push(parsed);
        return new Response(JSON.stringify({ id: "admin_notice_email" }), { status: 200 });
      }
      return new Response("Unexpected fetch", { status: 500 });
    }) as typeof fetch;

    const targetUid = "citizen_target_1";
    seedAdminRuntimeMemberForTests({
      profile: {
        uid: targetUid,
        email: "citizen.one@example.com",
        fullName: "Citizen One",
        role: "citizen",
        awardedBadges: [],
        createdAt: "2026-04-01T00:00:00.000Z",
        updatedAt: "2026-04-01T00:00:00.000Z",
      },
    });

    const caller = {
      uid: "owner_uid",
      email: "freecity354@gmail.com",
      username: "founder",
      displayName: "Founder",
      role: "founder" as const,
      roleLabel: "Founder",
      isDesignatedOwner: true,
      permissions: [],
    };

    const govRes = await updateMemberGovernance({
      caller,
      targetUid,
      citizenStatus: "verified_citizen",
      factionOrDepartment: "LSPD",
    });
    expect(govRes.ok).toBe(true);

    const suspRes = await updateMemberRestrictionOrSuspension({
      caller,
      targetUid,
      accountStatus: "suspended",
      reason: "Rule 4 violation review",
    });
    expect(suspRes.ok).toBe(true);

    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[0]?.to).toEqual(["citizen.one@example.com"]);
    expect(sentEmails[0]?.subject).toContain("VERIFIED CITIZEN");
    expect(sentEmails[1]?.to).toEqual(["citizen.one@example.com"]);
    expect(sentEmails[1]?.subject).toContain("SUSPENDED");
  });

  it("preserves linked Discord ID and permanent FC-{ID} inside Paystack checkout initiation even when Firestore Admin is offline", async () => {
    isFirestoreAdminConfiguredMock.mockResolvedValue(false);
    process.env["DISCORD_CLIENT_ID"] = "discord_client_checkout";
    process.env["DISCORD_CLIENT_SECRET"] = "discord_secret_checkout";
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_checkout_discord_check";
    process.env["PAYSTACK_PUBLIC_KEY"] = "pk_test_checkout_discord_check";
    process.env["PAYSTACK_CURRENCY"] = "NGN";

    verifyVerifiedMock.mockResolvedValue({
      uid: "checkout_user_1",
      email: "checkout.member@example.com",
      emailVerified: true,
    });

    const startRes = await handleIntegrationApiRequest(
      new Request("http://127.0.0.1:3000/api/discord/start", {
        method: "POST",
        headers: { Authorization: "Bearer checkout-tok", "Content-Type": "application/json" },
        body: JSON.stringify({ origin: "https://portal.freecity.org" }),
      }),
    );
    const { url } = (await startRes!.json()) as { url: string };
    const state = new URL(url).searchParams.get("state")!;

    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const target =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.endsWith("/oauth2/token")) {
        return new Response(
          JSON.stringify({
            access_token: "acc_tok_1",
            refresh_token: "ref_tok_1",
            expires_in: 3600,
            token_type: "Bearer",
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/users/@me")) {
        return new Response(
          JSON.stringify({
            id: "998877665544332211",
            username: "linked_rp_player",
            global_name: "Linked RP",
            avatar: null,
          }),
          { status: 200 },
        );
      }
      return new Response("Unexpected fetch", { status: 500 });
    }) as typeof fetch;

    const completeRes = await handleIntegrationApiRequest(
      new Request("http://127.0.0.1:3000/api/discord/complete", {
        method: "POST",
        headers: { Authorization: "Bearer checkout-tok", "Content-Type": "application/json" },
        body: JSON.stringify({ code: "code_checkout_1", state }),
      }),
    );
    expect(completeRes?.status).toBe(200);

    const paystackFetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const target =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.endsWith("/transaction/initialize")) {
        const payload = JSON.parse(String(init?.body ?? "{}")) as {
          metadata?: Record<string, unknown>;
        };
        expect(payload.metadata?.["discordUserId"]).toBe("998877665544332211");
        expect(payload.metadata?.["freeCityPlayerId"]).toBe("FC-998877665544332211");
        return new Response(
          JSON.stringify({
            status: true,
            data: {
              authorization_url: "https://checkout.paystack.com/linked_chk",
              access_code: "acc_linked_chk",
              reference: "FC-TXN-000001",
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Unexpected fetch", { status: 500 });
    }) as typeof fetch;

    const initRes = await initiatePaystackTopUp({
      user: { uid: "checkout_user_1", email: "checkout.member@example.com" },
      packageId: "fc_10000",
      playerIdentifier: "Linked_RP",
      paymentMethod: "paystack_card_bank",
      origin: "https://portal.freecity.org",
      fetchImpl: paystackFetchMock,
    });
    expect(initRes.ok).toBe(true);
    if (initRes.ok) {
      expect(initRes.transaction.discordUserId).toBe("998877665544332211");
      expect(initRes.transaction.freeCityPlayerId).toBe("FC-998877665544332211");
    }
  });
});
