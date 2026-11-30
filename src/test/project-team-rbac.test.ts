import { beforeEach, describe, expect, it, vi } from "vitest";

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
    isServerAuthorizedAdmin: vi.fn(
      async (user: { email?: string; emailVerified?: boolean } | null) =>
        Boolean(
          user?.emailVerified && user.email?.trim().toLowerCase() === "freecity354@gmail.com",
        ),
    ),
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
    firestoreListDocs: vi.fn(async (collection: string, limit = 200) => {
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

const { handleRbacApiRequest, handlePublicWebsiteApiRequest, handleProjectTeamApiRequest } =
  await import("@/lib/project-team-api.server");
const { handleAdminApiRequest } = await import("@/lib/admin-api.server");
const { resetRbacRuntimeMemoryForTests } = await import("@/lib/rbac.server");
const { resetProjectTeamRuntimeMemoryForTests } = await import("@/lib/project-team.server");
const { resetAdminRuntimeMemoryForTests } = await import("@/lib/admin.server");
const { resetPaystackRuntimeMemoryForTests } = await import("@/lib/paystack.server");

const OWNER_USER = {
  uid: "owner-uid-001",
  email: "freecity354@gmail.com",
  emailVerified: true,
  name: "Project Owner",
  picture: null,
};

const MEMBER_USER = {
  uid: "member-uid-101",
  email: "citizen101@example.com",
  emailVerified: true,
  name: "Regular Citizen",
  picture: null,
};

const PT_FINANCE_USER = {
  uid: "pt-fin-uid-201",
  email: "treasury.lead@example.com",
  emailVerified: true,
  name: "Treasury Lead",
  picture: null,
};

const ADMIN_USER = {
  uid: "admin-uid-301",
  email: "city.admin@example.com",
  emailVerified: true,
  name: "City Administrator",
  picture: null,
};

function makeRequest(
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

function asTokenFor(user: typeof OWNER_USER | null): string | null {
  if (!user) return null;
  verifyFirebaseIdTokenMock.mockResolvedValue(user);
  return `token-for-${user.uid}`;
}

describe("Free City Project Team, Administrator & Citizen Isolation RBAC", () => {
  beforeEach(() => {
    memoryCollections.clear();
    resetRbacRuntimeMemoryForTests();
    resetProjectTeamRuntimeMemoryForTests();
    resetAdminRuntimeMemoryForTests();
    resetPaystackRuntimeMemoryForTests();
    verifyFirebaseIdTokenMock.mockReset();
    counterSeq = 1;

    getCol("users").set(OWNER_USER.uid, {
      uid: OWNER_USER.uid,
      email: OWNER_USER.email,
      fullName: OWNER_USER.name,
      role: "founder",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    getCol("users").set(MEMBER_USER.uid, {
      uid: MEMBER_USER.uid,
      email: MEMBER_USER.email,
      fullName: MEMBER_USER.name,
      role: "citizen",
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:00:00.000Z",
    });
    getCol("users").set(PT_FINANCE_USER.uid, {
      uid: PT_FINANCE_USER.uid,
      email: PT_FINANCE_USER.email,
      fullName: PT_FINANCE_USER.name,
      role: "citizen",
      createdAt: "2026-02-05T00:00:00.000Z",
      updatedAt: "2026-02-05T00:00:00.000Z",
    });
    getCol("users").set(ADMIN_USER.uid, {
      uid: ADMIN_USER.uid,
      email: ADMIN_USER.email,
      fullName: ADMIN_USER.name,
      role: "citizen",
      createdAt: "2026-02-06T00:00:00.000Z",
      updatedAt: "2026-02-06T00:00:00.000Z",
    });

    // Seed real successful transaction so revenue & analytics compute genuine data
    getCol("paymentTransactions").set("FC-TXN-2026-0001", {
      reference: "FC-TXN-2026-0001",
      userId: MEMBER_USER.uid,
      userEmail: MEMBER_USER.email,
      itemType: "topup",
      packageId: "pack_starter",
      amountMinor: 500000,
      currency: "NGN",
      status: "success",
      verified: true,
      createdAt: "2026-03-01T10:00:00.000Z",
      paidAt: "2026-03-01T10:01:00.000Z",
    });
  });

  it("rejects unauthenticated requests with 401 and restricts ordinary members strictly to Member Dashboard", async () => {
    const unauthRbac = await handleRbacApiRequest(makeRequest("/api/rbac/me"));
    expect(unauthRbac?.status).toBe(401);

    const unauthPt = await handleProjectTeamApiRequest(makeRequest("/api/project-team/overview"));
    expect(unauthPt?.status).toBe(401);

    const memberToken = asTokenFor(MEMBER_USER);
    const rbacRes = await handleRbacApiRequest(makeRequest("/api/rbac/me", { token: memberToken }));
    expect(rbacRes?.status).toBe(200);
    const rbacBody = (await rbacRes?.json()) as {
      ok: boolean;
      rbac: {
        memberDashboardAllowed: boolean;
        adminDashboardAllowed: boolean;
        projectTeamDashboardAllowed: boolean;
      };
    };
    expect(rbacBody.ok).toBe(true);
    expect(rbacBody.rbac.memberDashboardAllowed).toBe(true);
    expect(rbacBody.rbac.adminDashboardAllowed).toBe(false);
    expect(rbacBody.rbac.projectTeamDashboardAllowed).toBe(false);

    const deniedPt = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/overview", { token: memberToken }),
    );
    expect(deniedPt?.status).toBe(403);

    const deniedAdmin = await handleAdminApiRequest(
      makeRequest("/api/admin/overview", { token: memberToken }),
    );
    expect(deniedAdmin?.status).toBe(403);
  });

  it("isolates Project Team members from Member & Admin dashboards and enforces per-module CRUD", async () => {
    const ownerToken = asTokenFor(OWNER_USER);
    const assignRes = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/rbac/assign", {
        method: "POST",
        token: ownerToken,
        body: {
          targetUid: PT_FINANCE_USER.uid,
          targetEmail: PT_FINANCE_USER.email,
          targetDisplayName: PT_FINANCE_USER.name,
          assignedRoleIds: ["project_finance"],
        },
      }),
    );
    expect(assignRes?.status).toBe(200);

    const ptToken = asTokenFor(PT_FINANCE_USER);
    const meRes = await handleRbacApiRequest(makeRequest("/api/rbac/me", { token: ptToken }));
    const meBody = (await meRes?.json()) as {
      rbac: {
        memberDashboardAllowed: boolean;
        adminDashboardAllowed: boolean;
        projectTeamDashboardAllowed: boolean;
      };
    };

    // Critical isolation invariant: Project Team user cannot enter Member Portal or Admin Portal
    expect(meBody.rbac.projectTeamDashboardAllowed).toBe(true);
    expect(meBody.rbac.memberDashboardAllowed).toBe(false);
    expect(meBody.rbac.adminDashboardAllowed).toBe(false);

    // Allowed modules for project_finance: overview, bank (CRUD), analytics (read)
    const bankGet = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/bank", { token: ptToken }),
    );
    expect(bankGet?.status).toBe(200);
    const bankJson = (await bankGet?.json()) as {
      bank: { totalRevenueMinor: number; availableBalanceMinor: number };
    };
    expect(bankJson.bank.totalRevenueMinor).toBe(500000);

    const wdPost = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/bank/withdrawals", {
        method: "POST",
        token: ptToken,
        body: {
          amountMinor: 100000,
          destinationBank: "Access Bank",
          accountName: "Free City Ops",
          accountNumberLast4: "4421",
          reason: "Server hosting invoice",
        },
      }),
    );
    expect(wdPost?.status).toBe(200);

    // Unpermitted modules must fail with 403
    const rbacDenied = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/rbac", { token: ptToken }),
    );
    expect(rbacDenied?.status).toBe(403);

    const settingsDenied = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/settings", {
        method: "POST",
        token: ptToken,
        body: { siteName: "Hijacked" },
      }),
    );
    expect(settingsDenied?.status).toBe(403);

    const adminDenied = await handleAdminApiRequest(
      makeRequest("/api/admin/overview", { token: ptToken }),
    );
    expect(adminDenied?.status).toBe(403);
  });

  it("allows Administrators assigned via Central RBAC to manage Factions, Announcements & Events while blocking /api/project-team/*", async () => {
    const ownerToken = asTokenFor(OWNER_USER);
    const assignAdmin = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/rbac/assign", {
        method: "POST",
        token: ownerToken,
        body: {
          targetUid: ADMIN_USER.uid,
          targetEmail: ADMIN_USER.email,
          targetDisplayName: ADMIN_USER.name,
          assignedRoleIds: ["administrator"],
        },
      }),
    );
    expect(assignAdmin?.status).toBe(200);

    const adminToken = asTokenFor(ADMIN_USER);
    const meRes = await handleRbacApiRequest(makeRequest("/api/rbac/me", { token: adminToken }));
    const meBody = (await meRes?.json()) as {
      rbac: {
        memberDashboardAllowed: boolean;
        adminDashboardAllowed: boolean;
        projectTeamDashboardAllowed: boolean;
      };
    };

    expect(meBody.rbac.adminDashboardAllowed).toBe(true);
    expect(meBody.rbac.memberDashboardAllowed).toBe(true);
    expect(meBody.rbac.projectTeamDashboardAllowed).toBe(false);

    // Must be denied from Project Team APIs
    const ptBlocked = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/overview", { token: adminToken }),
    );
    expect(ptBlocked?.status).toBe(403);

    // Allowed in Administrator Control Center: Factions, Announcements, Events
    const factionCreate = await handleAdminApiRequest(
      makeRequest("/api/admin/factions", {
        method: "POST",
        token: adminToken,
        body: {
          name: "Los Santos Police Department",
          code: "LSPD",
          type: "law_enforcement",
          leaderName: "Chief Mercer",
          recruiting: true,
          status: "active",
          memberCount: 24,
        },
      }),
    );
    expect(factionCreate?.status).toBe(200);

    const annCreate = await handleAdminApiRequest(
      makeRequest("/api/admin/announcements", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Season 4 Whitelist Wave",
          content: "Citizen onboarding is open this weekend.",
          published: true,
          audience: "public",
        },
      }),
    );
    expect(annCreate?.status).toBe(200);

    const eventCreate = await handleAdminApiRequest(
      makeRequest("/api/admin/events", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Grand Downtown Drift Night",
          startsAt: "2026-12-10 21:00 UTC",
          location: "Maze Bank Arena",
          description: "Live community racing championship.",
          published: true,
        },
      }),
    );
    expect(eventCreate?.status).toBe(200);

    // Revoking administrator role immediately revokes /api/admin/* access
    const revokeToken = asTokenFor(OWNER_USER);
    await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/rbac/assign", {
        method: "POST",
        token: revokeToken,
        body: {
          targetUid: ADMIN_USER.uid,
          targetEmail: ADMIN_USER.email,
          assignedRoleIds: ["citizen"],
          status: "active",
        },
      }),
    );

    const adminAfterRevoke = asTokenFor(ADMIN_USER);
    const deniedAfterRevoke = await handleAdminApiRequest(
      makeRequest("/api/admin/factions", { token: adminAfterRevoke }),
    );
    expect(deniedAfterRevoke?.status).toBe(403);
  });

  it("supports custom RBAC roles, secret write-only protection, Modules F–K persistence, and real analytics aggregation", async () => {
    const ownerToken = asTokenFor(OWNER_USER);

    // Protected owner role cannot be deleted
    const deleteOwnerRole = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/rbac/roles/project_owner", {
        method: "DELETE",
        token: ownerToken,
      }),
    );
    expect(deleteOwnerRole?.status).toBe(400);

    // Create custom permission & custom role, then assign dynamically
    const permRes = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/rbac/custom-permissions", {
        method: "POST",
        token: ownerToken,
        body: {
          permissionId: "deploy_hotfix",
          name: "Deploy Hotfix",
          description: "Can publish Game Ops updates.",
          moduleId: "game_ops",
        },
      }),
    );
    expect(permRes?.status).toBe(200);

    const customRoleRes = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/rbac/roles", {
        method: "POST",
        token: ownerToken,
        body: {
          name: "Release Engineer",
          description: "Can read/create in Projects and Game Ops.",
          environment: "project_team",
          dashboards: ["project_team"],
          projectTeamModules: {
            overview: { read: true, create: false, edit: false, delete: false },
            projects: { read: true, create: true, edit: true, delete: false },
            game_ops: { read: true, create: true, edit: true, delete: false },
          },
          customPermissions: ["deploy_hotfix"],
        },
      }),
    );
    expect(customRoleRes?.status).toBe(200);
    const createdRole = ((await customRoleRes?.json()) as { role: { roleId: string } }).role;

    await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/rbac/assign", {
        method: "POST",
        token: ownerToken,
        body: {
          targetUid: MEMBER_USER.uid,
          targetEmail: MEMBER_USER.email,
          assignedRoleIds: [createdRole.roleId],
        },
      }),
    );

    // Member now has custom release engineer access inside Project Team
    const memberAsEngToken = asTokenFor(MEMBER_USER);
    const gameUpdateRes = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/game-ops/updates", {
        method: "POST",
        token: memberAsEngToken,
        body: {
          version: "v2.4.1",
          title: "Physics & Economy Tune",
          summary: "Improved vehicle handling stability.",
          type: "patch",
          published: true,
        },
      }),
    );
    expect(gameUpdateRes?.status).toBe(200);

    // Owner writes secret keys; GET /settings must NEVER return secret values
    const ownerAgain = asTokenFor(OWNER_USER);
    const settingsSave = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/settings", {
        method: "POST",
        token: ownerAgain,
        body: {
          patch: { siteName: "Free City Hub" },
          secretUpdates: { paystackWebhookSecret: "whsec_live_super_secret_12345" },
        },
      }),
    );
    expect(settingsSave?.status).toBe(200);
    const settingsText = await (
      await handleProjectTeamApiRequest(
        makeRequest("/api/project-team/settings", { token: ownerAgain }),
      )
    )?.text();
    expect(settingsText).toBeDefined();
    expect(settingsText).not.toContain("whsec_live_super_secret_12345");
    const parsedSettings = JSON.parse(settingsText!) as {
      secretStatus: { paystackSecretConfigured: boolean };
    };
    expect(parsedSettings.secretStatus.paystackSecretConfigured).toBe(true);

    // Website announcement + public endpoint check
    await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/website/announcements", {
        method: "POST",
        token: ownerAgain,
        body: {
          tag: "Notice",
          title: "City Council Live Broadcast",
          content: "Join the mayor broadcast tonight at 8PM UTC.",
          published: true,
          audience: "public",
        },
      }),
    );
    const publicRes = await handlePublicWebsiteApiRequest(makeRequest("/api/website/public"));
    expect(publicRes?.status).toBe(200);
    const publicJson = (await publicRes?.json()) as {
      announcements: Array<{ title: string }>;
    };
    expect(publicJson.announcements.some((a) => a.title === "City Council Live Broadcast")).toBe(
      true,
    );

    // Real Analytics check
    const analyticsRes = await handleProjectTeamApiRequest(
      makeRequest("/api/project-team/analytics", { token: ownerAgain }),
    );
    expect(analyticsRes?.status).toBe(200);
    const analyticsJson = (await analyticsRes?.json()) as {
      analytics: {
        totals: { accounts: number; successfulRevenueMinor: number; totalTransactions: number };
      };
    };
    expect(analyticsJson.analytics.totals.accounts).toBe(4);
    expect(analyticsJson.analytics.totals.successfulRevenueMinor).toBe(500000);
    expect(analyticsJson.analytics.totals.totalTransactions).toBe(1);
  });
});
