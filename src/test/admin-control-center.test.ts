import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_SIDEBAR_SECTIONS,
  ALL_ADMIN_PERMISSION_KEYS,
  resolveEffectivePermissions,
} from "@/lib/admin";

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
let counterSeq = 1;

vi.mock("@/lib/firebase-admin.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/firebase-admin.server")>();
  return {
    ...actual,
    verifyFirebaseIdToken: verifyFirebaseIdTokenMock,
    isFirestoreAdminConfigured: vi.fn().mockResolvedValue(true),
    isServerAuthorizedAdmin: vi.fn().mockResolvedValue(false),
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
      async (collection: string, fieldPath: string, value: string | boolean) => {
        const out: Array<Record<string, unknown> & { id: string }> = [];
        for (const [id, doc] of getCol(collection).entries()) {
          if (doc[fieldPath] === value) {
            out.push({ id, ...structuredClone(doc) });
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
    firestoreIncrementCounter: vi.fn(async () => counterSeq++),
  };
});

const { handleAdminApiRequest } = await import("@/lib/admin-api.server");
const { resetAdminRuntimeMemoryForTests } = await import("@/lib/admin.server");
const { resetPaystackRuntimeMemoryForTests } = await import("@/lib/paystack.server");

const OWNER_USER = {
  uid: "dmwcA0f3bcZ7IAGIYgc9rpKmWi72",
  email: "michalmark496@gmail.com",
  emailVerified: true,
  name: "Founder Owner",
  picture: null,
};

const ORDINARY_MEMBER = {
  uid: "member-uid-001",
  email: "citizen01@example.com",
  emailVerified: true,
  name: "Citizen Zero",
  picture: null,
};

const MODERATOR_USER = {
  uid: "mod-uid-001",
  email: "moderator@example.com",
  emailVerified: true,
  name: "Site Mod",
  picture: null,
};

const FINANCE_USER = {
  uid: "fin-uid-001",
  email: "finance@example.com",
  emailVerified: true,
  name: "Finance Lead",
  picture: null,
};

function makeAdminRequest(
  path: string,
  options: { method?: string; token?: string | null; body?: unknown } = {},
): Request {
  const headers = new Headers();
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  return new Request(`https://freecity.org${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

describe("Free City Administration Control Center — RBAC, Security & API Workflows", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    memoryCollections.clear();
    resetAdminRuntimeMemoryForTests();
    resetPaystackRuntimeMemoryForTests();
    counterSeq = 1;

    // Seed registered users
    getCol("users").set(OWNER_USER.uid, {
      uid: OWNER_USER.uid,
      email: OWNER_USER.email,
      fullName: "Founder Owner",
      role: "founder",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    getCol("users").set(ORDINARY_MEMBER.uid, {
      uid: ORDINARY_MEMBER.uid,
      email: ORDINARY_MEMBER.email,
      fullName: "Ordinary Citizen",
      role: "member",
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:00:00.000Z",
    });
    getCol("users").set(MODERATOR_USER.uid, {
      uid: MODERATOR_USER.uid,
      email: MODERATOR_USER.email,
      fullName: "Site Moderator",
      role: "member",
      createdAt: "2026-02-02T00:00:00.000Z",
      updatedAt: "2026-02-02T00:00:00.000Z",
    });
    getCol("users").set(FINANCE_USER.uid, {
      uid: FINANCE_USER.uid,
      email: FINANCE_USER.email,
      fullName: "Finance Lead",
      role: "member",
      createdAt: "2026-02-03T00:00:00.000Z",
      updatedAt: "2026-02-03T00:00:00.000Z",
    });

    // Seed adminRoster for moderator and finance admin
    getCol("adminRoster").set(MODERATOR_USER.uid, {
      uid: MODERATOR_USER.uid,
      email: MODERATOR_USER.email,
      username: "SiteMod",
      displayName: "Site Mod",
      role: "website_moderator",
      customAllowPermissions: [],
      customDenyPermissions: [],
      status: "active",
      presenceStatus: "online",
      appointedByUid: OWNER_USER.uid,
      appointedByEmail: OWNER_USER.email,
      appointedAt: "2026-02-02T00:00:00.000Z",
      updatedAt: "2026-02-02T00:00:00.000Z",
    });
    getCol("adminRoster").set(FINANCE_USER.uid, {
      uid: FINANCE_USER.uid,
      email: FINANCE_USER.email,
      username: "FinanceLead",
      displayName: "Finance Lead",
      role: "finance_administrator",
      customAllowPermissions: [],
      customDenyPermissions: [],
      status: "active",
      presenceStatus: "online",
      appointedByUid: OWNER_USER.uid,
      appointedByEmail: OWNER_USER.email,
      appointedAt: "2026-02-03T00:00:00.000Z",
      updatedAt: "2026-02-03T00:00:00.000Z",
    });

    verifyFirebaseIdTokenMock.mockImplementation(async (authHeader: string | null) => {
      const token = (authHeader ?? "").replace(/^Bearer\s+/i, "").trim();
      if (token === "owner-token") return OWNER_USER;
      if (token === "member-token") return ORDINARY_MEMBER;
      if (token === "mod-token") return MODERATOR_USER;
      if (token === "fin-token") return FINANCE_USER;
      return null;
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("defines all 13 mandatory sidebar sections and resolves Founder permissions completely", () => {
    expect(ADMIN_SIDEBAR_SECTIONS).toHaveLength(13);
    const founderPerms = resolveEffectivePermissions({
      role: "founder",
      isDesignatedOwner: true,
    });
    expect(founderPerms).toEqual([...ALL_ADMIN_PERMISSION_KEYS]);
  });

  it("blocks unauthenticated calls (401) and ordinary members (403)", async () => {
    const unauth = await handleAdminApiRequest(makeAdminRequest("/api/admin/overview"));
    expect(unauth?.status).toBe(401);

    const memberOverview = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/overview", { token: "member-token" }),
    );
    expect(memberOverview?.status).toBe(403);

    const memberMe = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/me", { token: "member-token" }),
    );
    expect(memberMe?.status).toBe(200);
    const meJson = (await memberMe!.json()) as { isAuthorizedAdmin: boolean };
    expect(meJson.isAuthorizedAdmin).toBe(false);
  });

  it("restricts Website Moderators from Finance, Admin Management, Email Credentials, and Security Settings, unless Founder grants overrides", async () => {
    const blockedRoutes = [
      "/api/admin/payments",
      "/api/admin/roster/appoint",
      "/api/admin/communications/config",
      "/api/admin/paystack/settings",
    ];
    for (const path of blockedRoutes) {
      const res = await handleAdminApiRequest(
        makeAdminRequest(path, {
          method: path.includes("appoint") || path.includes("config") ? "POST" : "GET",
          token: "mod-token",
          body: path.includes("appoint")
            ? { targetIdentifier: ORDINARY_MEMBER.uid, role: "website_moderator" }
            : path.includes("config")
              ? { gmailFromEmail: "hacked@example.com" }
              : undefined,
        }),
      );
      expect(res?.status).toBe(403);
    }

    const modReportsRes = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/reports", { token: "mod-token" }),
    );
    // Website Moderator lacks reports.view by default -> 403
    expect(modReportsRes?.status).toBe(403);

    // Founder grants payments.view + reports.view (still no reports.financial) to Website Moderator
    const grantRes = await handleAdminApiRequest(
      makeAdminRequest(`/api/admin/roster/${MODERATOR_USER.uid}`, {
        method: "PATCH",
        token: "owner-token",
        body: {
          customAllowPermissions: ["payments.view", "reports.view"],
        },
      }),
    );
    expect(grantRes?.status).toBe(200);

    const unlockedPayments = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/payments", { token: "mod-token" }),
    );
    expect(unlockedPayments?.status).toBe(200);

    const unlockedReport = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/reports", { token: "mod-token" }),
    );
    expect(unlockedReport?.status).toBe(200);
    const reportJson = (await unlockedReport!.json()) as { financialIncluded: boolean };
    expect(reportJson.financialIncluded).toBe(false);
  });

  it("enforces anti-self-appointment, Designated Owner protection, anti-self-approval, and audit log immutability", async () => {
    // Ordinary member cannot self-appoint
    const selfAppoint = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/roster/appoint", {
        method: "POST",
        token: "member-token",
        body: { targetIdentifier: ORDINARY_MEMBER.uid, role: "head_administrator" },
      }),
    );
    expect(selfAppoint?.status).toBe(403);

    // Appoint a Head Administrator, verify they cannot modify Designated Owner or elevate themselves to Founder
    const appointHead = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/roster/appoint", {
        method: "POST",
        token: "owner-token",
        body: { targetIdentifier: ORDINARY_MEMBER.email, role: "head_administrator" },
      }),
    );
    expect(appointHead?.status).toBe(201);

    const touchOwner = await handleAdminApiRequest(
      makeAdminRequest(`/api/admin/roster/${OWNER_USER.uid}`, {
        method: "PATCH",
        token: "member-token",
        body: { status: "suspended" },
      }),
    );
    expect(touchOwner?.status).toBe(403);

    const selfElevate = await handleAdminApiRequest(
      makeAdminRequest(`/api/admin/roster/${ORDINARY_MEMBER.uid}`, {
        method: "PATCH",
        token: "member-token",
        body: { role: "founder" },
      }),
    );
    expect(selfElevate?.status).toBe(403);

    // Anti-self-approval on requests
    const createReq = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/requests", {
        method: "POST",
        token: "mod-token",
        body: {
          category: "permission_request",
          title: "Need CSV export access",
          details: "Needed for weekly moderation digest.",
          requestedPermission: "reports.export",
        },
      }),
    );
    expect(createReq?.status).toBe(201);
    const createdJson = (await createReq!.json()) as { item: { requestId: string } };

    const selfApprove = await handleAdminApiRequest(
      makeAdminRequest(`/api/admin/requests/${createdJson.item.requestId}`, {
        method: "PATCH",
        token: "mod-token",
        body: { status: "approved", decisionNote: "Approving my own request" },
      }),
    );
    expect(selfApprove?.status).toBe(403);

    // Audit log immutability
    for (const method of ["POST", "PATCH", "DELETE"]) {
      const res = await handleAdminApiRequest(
        makeAdminRequest("/api/admin/audit-logs", { method, token: "owner-token", body: {} }),
      );
      expect(res?.status).toBe(405);
    }
  });

  it("strictly separates ordinary website members from verified in-game citizens", async () => {
    const initialCitizens = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/citizens", { token: "owner-token" }),
    );
    expect(initialCitizens?.status).toBe(200);
    const initialJson = (await initialCitizens!.json()) as { citizens: unknown[] };
    expect(initialJson.citizens).toHaveLength(0);

    // Seed a pending character application and approve + verify citizen
    getCol("applications").set("app-101", {
      id: "app-101",
      userId: ORDINARY_MEMBER.uid,
      email: ORDINARY_MEMBER.email,
      fullName: "Ordinary Citizen",
      characterName: "Marcus Vance",
      discordHandle: "marcus#0001",
      backstory: "Former mechanic entering Free City.",
      status: "pending",
      createdAt: "2026-02-10T00:00:00.000Z",
    });

    const reviewRes = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/citizens/applications/app-101/review", {
        method: "POST",
        token: "owner-token",
        body: {
          decision: "approved",
          verifyAsCitizen: true,
          factionOrDepartment: "Los Santos Mechanics",
          inGameId: "FC-IG-404",
        },
      }),
    );
    expect(reviewRes?.status).toBe(200);

    const updatedCitizens = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/citizens", { token: "owner-token" }),
    );
    const updatedJson = (await updatedCitizens!.json()) as {
      citizens: Array<{ uid: string; citizenStatus: string; inGameId: string | null }>;
    };
    expect(updatedJson.citizens).toHaveLength(1);
    expect(updatedJson.citizens[0]?.uid).toBe(ORDINARY_MEMBER.uid);
    expect(updatedJson.citizens[0]?.citizenStatus).toBe("verified_citizen");
    expect(updatedJson.citizens[0]?.inGameId).toBe("FC-IG-404");
  });

  it("issues disciplinary actions with 3-channel dispatch, recomputes standing on revoke, and initiates Paystack refunds", async () => {
    const issueRes = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/discipline", {
        method: "POST",
        token: "owner-token",
        body: {
          targetUid: ORDINARY_MEMBER.uid,
          actionType: "strike_1",
          reason: "Metagaming violation",
          evidenceOrNotes: "Log #4482 confirmed by 2 witnesses",
        },
      }),
    );
    expect(issueRes?.status).toBe(201);
    const issued = (await issueRes!.json()) as {
      record: {
        recordId: string;
        notificationDispatch?: {
          websiteNotified: boolean;
          discordDmStatus: string;
          emailStatus: string;
        };
      };
    };
    expect(issued.record.notificationDispatch?.websiteNotified).toBe(true);

    const revokeRes = await handleAdminApiRequest(
      makeAdminRequest(`/api/admin/discipline/${issued.record.recordId}`, {
        method: "PATCH",
        token: "owner-token",
        body: { nextStatus: "revoked", amendmentReason: "Appeal upheld after replay review" },
      }),
    );
    expect(revokeRes?.status).toBe(200);

    const dossierRes = await handleAdminApiRequest(
      makeAdminRequest(`/api/admin/members/${ORDINARY_MEMBER.uid}`, { token: "owner-token" }),
    );
    const dossierJson = (await dossierRes!.json()) as {
      dossier: { summary: { disciplinaryStatus: string } };
    };
    expect(dossierJson.dossier.summary.disciplinaryStatus).toBe("clear");

    // Seed successful payment + delivery order and test Finance Admin Paystack refund
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_mock_secret";
    getCol("paymentTransactions").set("FC-TXN-000099", {
      reference: "FC-TXN-000099",
      userId: ORDINARY_MEMBER.uid,
      email: ORDINARY_MEMBER.email,
      packageId: "fc_2000",
      packageName: "2,000 FC",
      fcAmount: 2000,
      amountMinor: 100_000,
      currency: "NGN",
      paymentMethod: "paystack_card_bank",
      inGameAccountId: "FC-IG-404",
      status: "successful",
      createdAt: "2026-02-11T00:00:00.000Z",
      updatedAt: "2026-02-11T00:00:00.000Z",
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: true, message: "Refund queued by Paystack" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const refundRes = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/payments/FC-TXN-000099/refund", {
        method: "POST",
        token: "fin-token",
        body: { reason: "Duplicate transaction verified by finance" },
      }),
    );
    expect(refundRes?.status).toBe(200);
    const refundJson = (await refundRes!.json()) as {
      transaction: { status: string };
    };
    expect(refundJson.transaction.status).toBe("refunded");
  });

  it("masks write-only email credentials and exports CSV reports", async () => {
    const saveCreds = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/communications/config", {
        method: "POST",
        token: "owner-token",
        body: {
          gmailFromEmail: "official@freecity.org",
          gmailRefreshToken: "super-secret-refresh-token",
        },
      }),
    );
    expect(saveCreds?.status).toBe(200);

    const commsHub = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/communications", { token: "owner-token" }),
    );
    expect(commsHub?.status).toBe(200);
    const hubText = await commsHub!.text();
    expect(hubText).not.toContain("super-secret-refresh-token");
    expect(hubText).toContain("official@freecity.org");

    const csvRes = await handleAdminApiRequest(
      makeAdminRequest("/api/admin/reports?format=csv", { token: "fin-token" }),
    );
    expect(csvRes?.status).toBe(200);
    expect(csvRes?.headers.get("content-type")).toContain("text/csv");
    const csvText = await csvRes!.text();
    expect(csvText).toContain("Metric,Value");
    expect(csvText).toContain("Total Registered Members");
  });
});
