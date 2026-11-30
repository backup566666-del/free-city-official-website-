import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatProvisionalPlayerId } from "@/lib/topup-system";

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
const getFirestoreAdminStatusMock = vi.fn().mockResolvedValue({
  configured: true,
  credentialSource: "service_account_json",
  projectId: "gen-lang-client-0996936501",
  databaseId: "ai-studio-freecityofficial-22368aa9-6f38-41ed-9166-6aaa1378b2ef",
});
const firestoreListDocsWithUserTokenMock = vi.fn().mockResolvedValue([]);

vi.mock("@/lib/firebase-admin.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/firebase-admin.server")>();
  return {
    ...actual,
    verifyFirebaseIdTokenAllowUnverified: verifyAllowUnverifiedMock,
    verifyFirebaseIdToken: verifyVerifiedMock,
    isFirestoreAdminConfigured: isFirestoreAdminConfiguredMock,
    getFirestoreAdminStatus: getFirestoreAdminStatusMock,
    firestoreGetDoc: vi.fn(async (collection: string, docId: string) => {
      const val = getCol(collection).get(docId);
      return val ? structuredClone(val) : null;
    }),
    firestoreSetDoc: vi.fn(
      async (collection: string, docId: string, data: Record<string, unknown>) => {
        getCol(collection).set(docId, structuredClone(data));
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
    firestoreListDocsWithUserToken: firestoreListDocsWithUserTokenMock,
    bootstrapAuthUserRecords: vi.fn(
      async (params: {
        user: { uid: string; email: string; emailVerified: boolean };
        fullName?: string;
        avatarUrl?: string;
      }) => {
        const adminReady = await isFirestoreAdminConfiguredMock();
        const provisional = formatProvisionalPlayerId(params.user.uid) || "FC-UID-DEFAULT0001";
        if (!adminReady) {
          return {
            firestoreAdminConfigured: false,
            profilePersisted: false,
            identityPersisted: false,
            freeCityPlayerId: provisional,
            isPermanent: false,
          };
        }
        const now = new Date().toISOString();
        const existingUser = getCol("users").get(params.user.uid);
        if (!existingUser) {
          getCol("users").set(params.user.uid, {
            uid: params.user.uid,
            email: params.user.email,
            role: "citizen",
            awardedBadges: [{ badgeId: "citizen", awardedAt: now, awardedBy: "system" }],
            ...(params.fullName ? { fullName: params.fullName } : {}),
            createdAt: now,
            updatedAt: now,
          });
        }
        const existingIdent = getCol("playerIdentities").get(params.user.uid);
        const existingId = existingIdent?.["freeCityPlayerId"];
        const isPermanent = typeof existingId === "string" && /^FC-\d{5,30}$/.test(existingId);
        if (!isPermanent) {
          getCol("playerIdentities").set(params.user.uid, {
            userId: params.user.uid,
            discordUserId: "",
            freeCityPlayerId: provisional,
            provisionalPlayerId: provisional,
            locked: false,
            createdAt: now,
            updatedAt: now,
          });
        }
        return {
          firestoreAdminConfigured: true,
          profilePersisted: true,
          identityPersisted: true,
          freeCityPlayerId: isPermanent ? String(existingId) : provisional,
          isPermanent,
        };
      },
    ),
  };
});

const { handleAuthApiRequest } = await import("@/lib/auth-api.server");
const { listAdminMembers, resetAdminRuntimeMemoryForTests } = await import("@/lib/admin.server");
const { getPublicPaymentConfig, paystackEnv, resetPaystackRuntimeMemoryForTests } =
  await import("@/lib/paystack.server");

describe("Auth bootstrap, Admin UID visibility & Paystack env alias resolution", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    memoryCollections.clear();
    resetAdminRuntimeMemoryForTests();
    resetPaystackRuntimeMemoryForTests();
    isFirestoreAdminConfiguredMock.mockResolvedValue(true);
    getFirestoreAdminStatusMock.mockResolvedValue({
      configured: true,
      credentialSource: "service_account_json",
      projectId: "gen-lang-client-0996936501",
      databaseId: "ai-studio-freecityofficial-22368aa9-6f38-41ed-9166-6aaa1378b2ef",
    });
    firestoreListDocsWithUserTokenMock.mockResolvedValue([]);
    verifyAllowUnverifiedMock.mockReset();
    verifyVerifiedMock.mockReset();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("enforces 401 on /api/auth/* without token and bootstraps provisional Player UID for unverified signups", async () => {
    verifyAllowUnverifiedMock.mockResolvedValueOnce(null);
    const unauthRes = await handleAuthApiRequest(
      new Request("http://127.0.0.1:3000/api/auth/bootstrap", { method: "POST" }),
    );
    expect(unauthRes?.status).toBe(401);

    const newUid = "firebase_new_user_001";
    verifyAllowUnverifiedMock.mockResolvedValue({
      uid: newUid,
      email: "new.citizen@example.com",
      emailVerified: false,
    });

    const bootRes = await handleAuthApiRequest(
      new Request("http://127.0.0.1:3000/api/auth/bootstrap", {
        method: "POST",
        headers: {
          Authorization: "Bearer new-user-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ fullName: "Jordan Vega" }),
      }),
    );
    expect(bootRes?.status).toBe(200);
    const bootJson = (await bootRes!.json()) as {
      ok: boolean;
      freeCityPlayerId: string;
      isPermanent: boolean;
      profilePersisted: boolean;
      identityPersisted: boolean;
    };
    expect(bootJson.ok).toBe(true);
    expect(bootJson.profilePersisted).toBe(true);
    expect(bootJson.identityPersisted).toBe(true);
    expect(bootJson.isPermanent).toBe(false);
    expect(bootJson.freeCityPlayerId).toBe(formatProvisionalPlayerId(newUid));

    // Verify stored records match strict defaults (citizen role, deterministic provisional UID)
    expect(getCol("users").get(newUid)?.["role"]).toBe("citizen");
    expect(getCol("users").get(newUid)?.["fullName"]).toBe("Jordan Vega");
    expect(getCol("playerIdentities").get(newUid)?.["freeCityPlayerId"]).toBe(
      formatProvisionalPlayerId(newUid),
    );

    const statusRes = await handleAuthApiRequest(
      new Request("http://127.0.0.1:3000/api/auth/session-status", {
        method: "GET",
        headers: { Authorization: "Bearer new-user-token" },
      }),
    );
    expect(statusRes?.status).toBe(200);
    const statusJson = (await statusRes!.json()) as {
      freeCityPlayerId: string;
      isPermanent: boolean;
      firestoreAdmin: { configured: boolean; credentialSource: string };
    };
    expect(statusJson.freeCityPlayerId).toBe(formatProvisionalPlayerId(newUid));
    expect(statusJson.isPermanent).toBe(false);
    expect(statusJson.firestoreAdmin.configured).toBe(true);
    // Must never leak private keys or service account email
    expect(JSON.stringify(statusJson)).not.toContain("iam.gserviceaccount.com");
  });

  it("displays both provisional FC-UID and permanent Discord FC-{ID} in listAdminMembers, including owner token fallback", async () => {
    const uidProv = "member_provisional_123";
    const uidPerm = "member_discord_456";
    getCol("users").set(uidProv, {
      uid: uidProv,
      email: "prov@example.com",
      fullName: "Provisional Citizen",
      role: "citizen",
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
    });
    getCol("users").set(uidPerm, {
      uid: uidPerm,
      email: "perm@example.com",
      fullName: "Discord Citizen",
      role: "citizen",
      createdAt: "2026-03-02T00:00:00.000Z",
      updatedAt: "2026-03-02T00:00:00.000Z",
    });
    getCol("playerIdentities").set(uidProv, {
      userId: uidProv,
      discordUserId: "",
      freeCityPlayerId: formatProvisionalPlayerId(uidProv),
      locked: false,
    });
    getCol("discordConnections").set(uidPerm, {
      userId: uidPerm,
      discordUserId: "998877665544332211",
      freeCityPlayerId: "FC-998877665544332211",
      username: "discord_hero",
      guildStatus: "member",
    });

    const ownerCaller = {
      uid: "owner-uid-001",
      email: "freecity354@gmail.com",
      emailVerified: true,
    };

    const result = await listAdminMembers({ caller: ownerCaller, pageSize: 50 });
    const provRow = result.members.find((m) => m.uid === uidProv);
    const permRow = result.members.find((m) => m.uid === uidPerm);
    expect(provRow?.freeCityPlayerId).toBe(formatProvisionalPlayerId(uidProv));
    expect(permRow?.freeCityPlayerId).toBe("FC-998877665544332211");
    expect(result.firestoreAdminConfigured).toBe(true);

    // Owner token fallback path when Admin SDK is not configured
    isFirestoreAdminConfiguredMock.mockResolvedValue(false);
    getFirestoreAdminStatusMock.mockResolvedValue({
      configured: false,
      credentialSource: "none",
      projectId: "gen-lang-client-0996936501",
      databaseId: "ai-studio-freecityofficial-22368aa9-6f38-41ed-9166-6aaa1378b2ef",
    });
    firestoreListDocsWithUserTokenMock.mockImplementation(async (col: string) => {
      if (col === "users") {
        return [
          {
            id: "owner_fallback_u1",
            uid: "owner_fallback_u1",
            email: "fallback@example.com",
            fullName: "Fallback Member",
            role: "citizen",
            createdAt: "2026-03-03T00:00:00.000Z",
            updatedAt: "2026-03-03T00:00:00.000Z",
          },
        ];
      }
      return [];
    });

    const fallbackRes = await listAdminMembers({
      caller: ownerCaller,
      userIdToken: "verified-owner-id-token",
    });
    expect(fallbackRes.firestoreAdminConfigured).toBe(false);
    expect(fallbackRes.members.some((m) => m.uid === "owner_fallback_u1")).toBe(true);
  });

  it("supports standard Paystack key aliases in paystackEnv() without leaking secrets in getPublicPaymentConfig()", async () => {
    delete process.env["PAYSTACK_SECRET_KEY"];
    delete process.env["PAYSTACK_PUBLIC_KEY"];
    process.env["PAYSTACK_TEST_SECRET_KEY"] = "sk_test_alias_secret_999";
    process.env["VITE_PAYSTACK_PUBLIC_KEY"] = "pk_test_alias_public_888";

    const env = paystackEnv();
    expect(env.configured).toBe(true);
    expect(env.secretKey).toBe("sk_test_alias_secret_999");
    expect(env.publicKey).toBe("pk_test_alias_public_888");

    const publicConfig = await getPublicPaymentConfig("https://freecity.org");
    expect(publicConfig.providerConfigured).toBe(true);
    expect(publicConfig.publicKey).toBe("pk_test_alias_public_888");
    expect(JSON.stringify(publicConfig)).not.toContain("sk_test_alias_secret_999");
  });
});
