import { describe, expect, it, vi } from "vitest";
import blueprint from "../../firebase-blueprint.json";

const addDoc = vi.fn().mockResolvedValue({ id: "doc_1" });
const getDoc = vi.fn();
const getDocFromServer = vi.fn().mockResolvedValue({ exists: () => false });

vi.mock("firebase/app", () => ({
  getApp: vi.fn(),
  getApps: vi.fn(() => [{}]),
  initializeApp: vi.fn(() => ({})),
}));

vi.mock("firebase/auth", () => ({
  GoogleAuthProvider: class {
    setCustomParameters = vi.fn();
  },
  getAuth: vi.fn(() => ({
    currentUser: {
      uid: "uid_1",
      email: "member@gmail.com",
      emailVerified: true,
      getIdToken: vi.fn().mockResolvedValue("mock-id-token"),
    },
  })),
}));

vi.mock("firebase/firestore", () => ({
  addDoc,
  collection: vi.fn((_db, name) => ({ path: name })),
  doc: vi.fn((_db, name, id) => ({ path: `${name}/${id}` })),
  getDoc,
  getDocFromServer,
  getDocs: vi.fn(),
  getFirestore: vi.fn(() => ({})),
  initializeFirestore: vi.fn(() => ({})),
  query: vi.fn(),
  serverTimestamp: vi.fn(() => "SERVER_TIMESTAMP"),
  setDoc: vi.fn(),
  Timestamp: class {},
  updateDoc: vi.fn(),
  where: vi.fn(),
}));

const {
  ADMIN_EMAIL,
  OWNER_UID,
  fetchDiscordConnection,
  formatFirestoreDate,
  isAdminUser,
  publishCommunityEvent,
  submitMemberApplication,
} = await import("@/lib/firebase");

describe("Firebase blueprint & Firestore validation", () => {
  it("defines the expected Firestore collections in firebase-blueprint.json", () => {
    expect(Object.keys(blueprint.firestore)).toEqual([
      "/users/{userId}",
      "/discordConnections/{userId}",
      "/discordOAuthStates/{stateHash}",
      "/discordOAuthTokens/{userId}",
      "/events/{eventId}",
      "/applications/{applicationId}",
      "/admins/{userId}",
      "/botMembers/{discordUserId}",
      "/paymentTransactions/{reference}",
      "/paymentWebhookEvents/{eventId}",
      "/vipSubscriptions/{userId}",
      "/aiConfig/{configId}",
      "/aiUsage/{bucketId}",
      "/aiSecrets/{secretId}",
      "/paymentConfig/{configId}",
      "/paymentSecrets/{secretId}",
      "/playerIdentities/{userId}",
      "/paymentReceipts/{reference}",
      "/deliveryOrders/{orderId}",
      "/topUpAuditLogs/{logId}",
      "/counters/{counterId}",
      "/adminRoster/{userId}",
      "/memberGovernance/{userId}",
      "/disciplinaryRecords/{recordId}",
      "/moderationReports/{reportId}",
      "/adminRequests/{requestId}",
      "/memberAdminNotes/{noteId}",
      "/memberNotifications/{notificationId}",
      "/communicationTemplates/{templateId}",
      "/communicationLogs/{commId}",
      "/emailConfig/{configId}",
      "/emailSecrets/{secretId}",
      "/adminAuditLogs/{logId}",
      "/rbacRoles/{roleId}",
      "/rbacCustomPermissions/{permissionId}",
      "/rbacAssignments/{userId}",
      "/rbacAuditLogs/{logId}",
      "/platformSettings/{configId}",
      "/platformSecrets/{secretId}",
      "/bankWithdrawals/{withdrawalId}",
      "/bankLedgerEntries/{entryId}",
      "/websiteConfig/{configId}",
      "/websiteAnnouncements/{announcementId}",
      "/projectRoadmapItems/{itemId}",
      "/projectTasks/{taskId}",
      "/projectBugReports/{bugId}",
      "/projectFeatureRequests/{featureId}",
      "/projectReleases/{releaseId}",
      "/projectAnnouncements/{announcementId}",
      "/projectDocuments/{docId}",
      "/storeProducts/{productId}",
      "/gameOpsConfig/{configId}",
      "/gameUpdates/{updateId}",
      "/securityAlerts/{alertId}",
      "/factions/{factionId}",
    ]);
  });

  it("recognizes verified designated owner only when emailVerified is true and email matches ADMIN_EMAIL", () => {
    const activeUid = OWNER_UID || "owner-uid-001";
    expect(isAdminUser(null)).toBe(false);
    expect(isAdminUser({ uid: activeUid, email: ADMIN_EMAIL, emailVerified: false } as never)).toBe(
      false,
    );
    expect(isAdminUser({ uid: "", email: ADMIN_EMAIL, emailVerified: true } as never)).toBe(false);
    expect(
      isAdminUser({ uid: activeUid, email: "other@example.com", emailVerified: true } as never),
    ).toBe(false);
    expect(isAdminUser({ uid: activeUid, email: ADMIN_EMAIL, emailVerified: true } as never)).toBe(
      true,
    );
  });

  it("enforces member application field bounds before writing to Firestore", async () => {
    await expect(
      submitMemberApplication("uid_1", {
        characterName: "A",
        discordHandle: "user",
        backstory: "Long enough backstory for Free City roleplay.",
      }),
    ).rejects.toThrow("Character name must be at least 2 characters.");

    await expect(
      submitMemberApplication("uid_1", {
        characterName: "Elena Vance",
        discordHandle: "elena",
        backstory: "Too short",
      }),
    ).rejects.toThrow("Character backstory must be at least 20 characters.");

    addDoc.mockClear();
    const id = await submitMemberApplication("uid_1", {
      characterName: "Elena Vance",
      discordHandle: "elenavance",
      backstory: "Former dockside mechanic looking for a fresh start in Free City.",
    });
    expect(id).toBe("doc_1");
    expect(addDoc).toHaveBeenCalledWith(
      { path: "applications" },
      expect.objectContaining({
        userId: "uid_1",
        characterName: "Elena Vance",
        discordHandle: "elenavance",
        status: "pending",
      }),
    );
  });

  it("enforces event validation and omits empty optional location", async () => {
    addDoc.mockClear();
    await publishCommunityEvent("admin_uid", {
      title: "Midnight Meet",
      startsAt: "2026-12-01 20:00 UTC",
      description: "Community meetup at Del Perro Pier.",
      location: "   ",
    });
    const payload = addDoc.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload["published"]).toBe(true);
    expect("location" in payload).toBe(false);
  });

  it("formats Firestore date strings safely", () => {
    expect(formatFirestoreDate("")).toBe("—");
    expect(formatFirestoreDate("not-a-date")).toBe("—");
    expect(formatFirestoreDate("2026-01-15T00:00:00Z")).not.toBe("—");
  });

  it("falls back to authenticated Firestore REST API when getDoc fails because client is offline", async () => {
    getDoc.mockRejectedValueOnce(
      Object.assign(new Error("Failed to get document because the client is offline."), {
        code: "unavailable",
      }),
    );
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 404 }));

    await expect(fetchDiscordConnection("uid_1")).resolves.toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/documents/discordConnections/uid_1"),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer mock-id-token" }),
      }),
    );

    getDoc.mockRejectedValueOnce(
      Object.assign(new Error("Failed to get document because the client is offline."), {
        code: "unavailable",
      }),
    );
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          fields: {
            userId: { stringValue: "uid_1" },
            discordUserId: { stringValue: "99887766" },
            username: { stringValue: "citizen" },
            guildStatus: { stringValue: "member" },
            guildPending: { booleanValue: false },
            xp: { integerValue: "420" },
          },
        }),
        { status: 200 },
      ),
    );

    await expect(fetchDiscordConnection("uid_1")).resolves.toEqual({
      userId: "uid_1",
      discordUserId: "99887766",
      username: "citizen",
      guildStatus: "member",
      guildPending: false,
      xp: 420,
    });

    fetchSpy.mockRestore();
  });

  it("still reports FirestoreErrorInfo JSON when permission is denied", async () => {
    getDoc.mockRejectedValueOnce(
      Object.assign(new Error("Missing or insufficient permissions."), {
        code: "permission-denied",
      }),
    );
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(fetchDiscordConnection("uid_other")).rejects.toThrow(
      '"operationType":"get","path":"discordConnections/uid_other"',
    );
    errSpy.mockRestore();
  });

  it("returns null / [] gracefully without hitting Firestore when auth.currentUser is null (e.g. sign-out race)", async () => {
    const fb = await import("@/lib/firebase");
    const mutableAuth = fb.auth as unknown as { currentUser: unknown };
    const saved = mutableAuth.currentUser;
    mutableAuth.currentUser = null;
    try {
      await expect(fetchDiscordConnection("LlqebhlK1GQatb3PEr9ZUm0RZ6H2")).resolves.toBeNull();
      await expect(fb.fetchMemberApplications("LlqebhlK1GQatb3PEr9ZUm0RZ6H2")).resolves.toEqual([]);
    } finally {
      mutableAuth.currentUser = saved;
    }
  });
});
