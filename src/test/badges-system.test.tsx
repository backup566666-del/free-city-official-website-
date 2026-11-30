import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VerifiedCheckBadge } from "@/components/badges/VerifiedCheckBadge";
import {
  BADGE_CATEGORIES,
  DESIGNATED_OWNER_EMAIL,
  DESIGNATED_OWNER_UID,
  FREE_CITY_BADGE_CATALOG,
  isDesignatedOwnerIdentity,
  resolveMemberIdentity,
} from "@/lib/badges";

const profileRouteUser: { user: User } = {
  user: {
    uid: "new-citizen-1",
    email: "ordinary.player@gmail.com",
    emailVerified: false,
    displayName: "Ordinary Citizen",
    photoURL: null,
    metadata: { creationTime: "2026-11-10T00:00:00.000Z" },
    getIdToken: vi.fn().mockResolvedValue("member-jwt"),
  } as unknown as User,
};

const useMemberProfileMock = vi.fn();
const fetchResolvedMemberIdentityMock = vi.fn();
const fetchAdminBadgeMembersMock = vi.fn();
const awardMemberBadgeOrRoleMock = vi.fn();
const revokeMemberBadgeMock = vi.fn();

const verifyFirebaseIdTokenMock = vi.fn();
const verifyFirebaseIdTokenAllowUnverifiedMock = vi.fn();
const isFirestoreAdminConfiguredMock = vi.fn().mockResolvedValue(false);
const isServerAuthorizedAdminMock = vi.fn();
const firestoreGetDocMock = vi.fn().mockResolvedValue(null);
const firestoreSetDocMock = vi.fn().mockResolvedValue(undefined);
const firestoreListDocsMock = vi.fn().mockResolvedValue([]);
const firestoreQueryByFieldMock = vi.fn().mockResolvedValue([]);

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: () => (options: { component: () => ReactNode }) => ({
      options,
      useRouteContext: () => ({ user: profileRouteUser.user }),
    }),
    Link: ({ to, children, ...props }: { to: string; children: ReactNode }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("@/hooks/use-member-profile", () => ({
  profileInitials: (name: string) =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join(""),
  useMemberProfile: (...args: unknown[]) => useMemberProfileMock(...args),
}));

vi.mock("@/components/site/DiscordPanel", () => ({
  DiscordPanel: () => <div data-testid="discord-panel-stub">Discord Panel</div>,
}));

vi.mock("@/lib/badges-client", () => ({
  fetchResolvedMemberIdentity: (...args: unknown[]) => fetchResolvedMemberIdentityMock(...args),
  fetchAdminBadgeMembers: (...args: unknown[]) => fetchAdminBadgeMembersMock(...args),
  awardMemberBadgeOrRole: (...args: unknown[]) => awardMemberBadgeOrRoleMock(...args),
  revokeMemberBadge: (...args: unknown[]) => revokeMemberBadgeMock(...args),
}));

vi.mock("@/lib/firebase-admin.server", () => ({
  DEFAULT_OWNER_UID: "",
  DEFAULT_OWNER_EMAIL: "freecity354@gmail.com",
  getDesignatedOwnerConfig: () => ({
    ownerUid: "",
    ownerEmail: "freecity354@gmail.com",
  }),
  verifyFirebaseIdToken: (...args: unknown[]) => verifyFirebaseIdTokenMock(...args),
  verifyFirebaseIdTokenAllowUnverified: (...args: unknown[]) =>
    verifyFirebaseIdTokenAllowUnverifiedMock(...args),
  isFirestoreAdminConfigured: (...args: unknown[]) => isFirestoreAdminConfiguredMock(...args),
  isServerAuthorizedAdmin: (...args: unknown[]) => isServerAuthorizedAdminMock(...args),
  firestoreGetDoc: (...args: unknown[]) => firestoreGetDocMock(...args),
  firestoreSetDoc: (...args: unknown[]) => firestoreSetDocMock(...args),
  firestoreListDocs: (...args: unknown[]) => firestoreListDocsMock(...args),
  firestoreQueryByField: (...args: unknown[]) => firestoreQueryByFieldMock(...args),
  firestoreGetDocWithUserToken: vi.fn().mockResolvedValue(null),
  firestoreQueryByFieldWithUserToken: vi.fn().mockResolvedValue([]),
}));

const { handleBadgesApiRequest } = await import("@/lib/badges-api.server");
const { Route: ProfileRoute } = await import("@/routes/_authenticated/dashboard/profile");
const ProfilePage = ProfileRoute.options.component!;

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("Free City Role, Verification, Designated Owner & 27-Badge System", () => {
  beforeEach(() => {
    useMemberProfileMock.mockReset();
    fetchResolvedMemberIdentityMock.mockReset();
    fetchAdminBadgeMembersMock.mockReset().mockResolvedValue([]);
    awardMemberBadgeOrRoleMock.mockReset().mockResolvedValue(undefined);
    revokeMemberBadgeMock.mockReset().mockResolvedValue(undefined);

    verifyFirebaseIdTokenMock.mockReset();
    verifyFirebaseIdTokenAllowUnverifiedMock.mockReset();
    isFirestoreAdminConfiguredMock.mockReset().mockResolvedValue(false);
    isServerAuthorizedAdminMock.mockReset();
    firestoreGetDocMock.mockReset().mockResolvedValue(null);
    firestoreSetDocMock.mockReset().mockResolvedValue(undefined);
    firestoreListDocsMock.mockReset().mockResolvedValue([]);
    firestoreQueryByFieldMock.mockReset().mockResolvedValue([]);
  });

  it("includes all 27 official badges across the 7 required categories", () => {
    expect(BADGE_CATEGORIES).toEqual([
      "Leadership",
      "Community",
      "Development",
      "Verification",
      "VIP",
      "Achievements",
      "Citizenship",
    ]);
    expect(FREE_CITY_BADGE_CATALOG).toHaveLength(27);

    const namesByCategory = Object.fromEntries(
      BADGE_CATEGORIES.map((category) => [
        category,
        FREE_CITY_BADGE_CATALOG.filter((b) => b.category === category).map((b) => b.name),
      ]),
    );

    expect(namesByCategory["Leadership"]).toEqual([
      "Founder",
      "Chief Administrator",
      "Administrator",
      "Deputy Administrator",
    ]);
    expect(namesByCategory["Community"]).toEqual([
      "Community Admin",
      "Community Manager",
      "Senior Moderator",
      "Moderator",
      "Community Support",
    ]);
    expect(namesByCategory["Development"]).toEqual([
      "Web Developer",
      "Backend Developer",
      "Frontend Developer",
      "Technical Team",
    ]);
    expect(namesByCategory["Verification"]).toEqual(["Verified Member", "Official Staff"]);
    expect(namesByCategory["VIP"]).toEqual([
      "Bronze VIP",
      "Silver VIP",
      "Gold VIP",
      "Private Jet VIP",
    ]);
    expect(namesByCategory["Achievements"]).toEqual([
      "Veteran",
      "Early Supporter",
      "Event Champion",
      "Top Contributor",
      "Community Legend",
    ]);
    expect(namesByCategory["Citizenship"]).toEqual([
      "Citizen",
      "Active Citizen",
      "Trusted Citizen",
    ]);
  });

  it("grants ordinary new accounts Role: Citizen + Badge: Citizen only and removes Verified badge when emailVerified is false", () => {
    const unverifiedNewUser = resolveMemberIdentity({
      uid: "regular-user-1",
      email: "player@gmail.com",
      displayName: "Mike", // Display name alone MUST NEVER grant ownership or verified status
      emailVerified: false,
      profile: {
        uid: "regular-user-1",
        email: "player@gmail.com",
        fullName: "Mike",
        role: "founder", // Even spoofed Firestore role must be ignored for non-owner!
        awardedBadges: [
          { badgeId: "founder", awardedAt: "2026-11-01T00:00:00Z" },
          { badgeId: "verified_member", awardedAt: "2026-11-01T00:00:00Z" },
          { badgeId: "gold_vip", awardedAt: "2026-11-01T00:00:00Z" },
        ],
        createdAt: "2026-11-01T00:00:00Z",
        updatedAt: "2026-11-01T00:00:00Z",
      },
    });

    expect(unverifiedNewUser.isDesignatedOwner).toBe(false);
    expect(unverifiedNewUser.roleId).toBe("citizen");
    expect(unverifiedNewUser.roleLabel).toBe("Citizen");
    expect(unverifiedNewUser.awardedBadges.map((b) => b.id)).toEqual(["citizen"]);
  });

  it("identifies the designated owner strictly via verified owner email and pinned UID when configured", () => {
    const testOwnerUid = DESIGNATED_OWNER_UID || "owner-uid-001";
    expect(
      isDesignatedOwnerIdentity({
        uid: testOwnerUid,
        email: DESIGNATED_OWNER_EMAIL,
        emailVerified: true,
      }),
    ).toBe(true);

    // Wrong UID when owner UID is pinned -> rejected
    expect(
      isDesignatedOwnerIdentity(
        {
          uid: "hijacked-other-uid",
          email: DESIGNATED_OWNER_EMAIL,
          emailVerified: true,
        },
        { ownerUid: "pinned-owner-uid", ownerEmail: DESIGNATED_OWNER_EMAIL },
      ),
    ).toBe(false);

    // Right UID with unverified email -> rejected
    expect(
      isDesignatedOwnerIdentity({
        uid: testOwnerUid,
        email: DESIGNATED_OWNER_EMAIL,
        emailVerified: false,
      }),
    ).toBe(false);

    const ownerIdentity = resolveMemberIdentity({
      uid: testOwnerUid,
      email: DESIGNATED_OWNER_EMAIL,
      displayName: "Mike",
      emailVerified: true,
      accountCreatedAt: "2026-11-01T00:00:00Z",
    });

    expect(ownerIdentity.isDesignatedOwner).toBe(true);
    expect(ownerIdentity.roleLabel).toBe("Founder & Chief Administrator");
    const ids = ownerIdentity.awardedBadges.map((b) => b.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "founder",
        "chief_administrator",
        "administrator",
        "community_admin",
        "web_developer",
        "verified_member",
        "citizen",
      ]),
    );

    // If Firebase reports emailVerified: false for owner, Verified Member badge is NOT awarded
    const unverifiedOwner = resolveMemberIdentity({
      uid: testOwnerUid,
      email: DESIGNATED_OWNER_EMAIL,
      displayName: "Mike",
      emailVerified: false,
    });
    expect(unverifiedOwner.isDesignatedOwner).toBe(false);
    expect(unverifiedOwner.awardedBadges.map((b) => b.id)).not.toContain("verified_member");
  });

  it("syncs VIP badge exclusively from an active verified VIP subscription and removes it when expired", () => {
    const activeVip = resolveMemberIdentity({
      uid: "vip-member-1",
      email: "vip@gmail.com",
      displayName: "VIP Player",
      emailVerified: true,
      vipSubscription: {
        userId: "vip-member-1",
        tierId: "vip_gold",
        tierName: "GOLD VIP",
        tierRank: 3,
        amountMinor: 3000000,
        currency: "NGN",
        status: "active",
        inGameDeliveryStatus: "awaiting_game_ledger",
        startsAt: "2026-11-01T00:00:00Z",
        expiresAt: "2026-12-01T00:00:00Z",
        lastTransactionReference: "FC-VIP-1",
        updatedAt: "2026-11-01T00:00:00Z",
      },
      nowMs: Date.parse("2026-11-15T00:00:00Z"),
    });

    expect(activeVip.awardedBadges.map((b) => b.id)).toEqual(
      expect.arrayContaining(["verified_member", "gold_vip", "citizen"]),
    );

    const expiredVip = resolveMemberIdentity({
      uid: "vip-member-1",
      email: "vip@gmail.com",
      displayName: "VIP Player",
      emailVerified: true,
      vipSubscription: {
        userId: "vip-member-1",
        tierId: "vip_gold",
        tierName: "GOLD VIP",
        tierRank: 3,
        amountMinor: 3000000,
        currency: "NGN",
        status: "active",
        inGameDeliveryStatus: "awaiting_game_ledger",
        startsAt: "2026-09-01T00:00:00Z",
        expiresAt: "2026-10-01T00:00:00Z",
        lastTransactionReference: "FC-VIP-1",
        updatedAt: "2026-09-01T00:00:00Z",
      },
      nowMs: Date.parse("2026-11-15T00:00:00Z"),
    });

    expect(expiredVip.awardedBadges.map((b) => b.id)).not.toContain("gold_vip");
  });

  it("renders green VerifiedCheckBadge beside display name ONLY when verified is true", () => {
    const { rerender } = render(<VerifiedCheckBadge verified={false} />);
    expect(screen.queryByTestId("verified-check-badge")).not.toBeInTheDocument();

    rerender(<VerifiedCheckBadge verified={true} />);
    expect(screen.getByTestId("verified-check-badge")).toBeInTheDocument();
  });

  it("renders ProfilePage with Citizen defaults for unverified members, verified badge when verified, and AdminBadgeManager only for admins", async () => {
    // 1. Unverified ordinary user: no green check, Citizen role, no AdminBadgeManager
    profileRouteUser.user = {
      uid: "citizen-1",
      email: "citizen1@gmail.com",
      emailVerified: false,
      displayName: "Amina Cole",
      photoURL: null,
      metadata: { creationTime: "2026-11-10T00:00:00.000Z" },
      getIdToken: vi.fn().mockResolvedValue("member-jwt"),
    } as unknown as User;

    useMemberProfileMock.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        uid: "citizen-1",
        email: "citizen1@gmail.com",
        fullName: "Amina Cole",
        role: "citizen",
        createdAt: "2026-11-10T00:00:00.000Z",
        updatedAt: "2026-11-10T00:00:00.000Z",
      },
    });
    fetchResolvedMemberIdentityMock.mockResolvedValue(
      resolveMemberIdentity({
        uid: "citizen-1",
        email: "citizen1@gmail.com",
        displayName: "Amina Cole",
        emailVerified: false,
        accountCreatedAt: "2026-11-10T00:00:00.000Z",
      }),
    );

    const view = renderWithQuery(<ProfilePage />);

    await waitFor(() => {
      expect(screen.getByTestId("badge-collection-section")).toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { name: "Amina Cole" })).toBeInTheDocument();
    expect(screen.queryByTestId("verified-check-badge")).not.toBeInTheDocument();
    expect(screen.getAllByText("Citizen").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId("badge-card-citizen")).toHaveAttribute("data-earned", "true");
    expect(screen.queryByTestId("admin-badge-manager")).not.toBeInTheDocument();

    // Filter tabs work cleanly across all 27 badges
    fireEvent.click(screen.getByRole("tab", { name: /^All \(27\)/i }));
    expect(screen.getByTestId("badge-card-founder")).toHaveAttribute("data-earned", "false");
    expect(screen.getByTestId("badge-card-citizen")).toHaveAttribute("data-earned", "true");

    view.unmount();

    // 2. Verified designated owner (freecity354@gmail.com): green verified check, Founder badges, AdminBadgeManager visible
    const testOwnerUid = DESIGNATED_OWNER_UID || "owner-uid-001";
    profileRouteUser.user = {
      uid: testOwnerUid,
      email: DESIGNATED_OWNER_EMAIL,
      emailVerified: true,
      displayName: "Mike",
      photoURL: null,
      metadata: { creationTime: "2026-11-01T00:00:00.000Z" },
      getIdToken: vi.fn().mockResolvedValue("owner-jwt"),
    } as unknown as User;

    useMemberProfileMock.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        uid: testOwnerUid,
        email: DESIGNATED_OWNER_EMAIL,
        fullName: "Mike",
        role: "founder",
        createdAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
    });
    fetchResolvedMemberIdentityMock.mockResolvedValue(
      resolveMemberIdentity({
        uid: testOwnerUid,
        email: DESIGNATED_OWNER_EMAIL,
        displayName: "Mike",
        emailVerified: true,
        accountCreatedAt: "2026-11-01T00:00:00.000Z",
      }),
    );
    fetchAdminBadgeMembersMock.mockResolvedValue([
      {
        uid: "citizen-1",
        email: "citizen1@gmail.com",
        fullName: "Amina Cole",
        role: "citizen",
        awardedBadges: [],
        createdAt: "2026-11-10T00:00:00.000Z",
        updatedAt: "2026-11-10T00:00:00.000Z",
      },
    ]);

    renderWithQuery(<ProfilePage />);

    await waitFor(() => {
      expect(screen.getByTestId("admin-badge-manager")).toBeInTheDocument();
    });
    expect(screen.getByTestId("verified-check-badge")).toBeInTheDocument();
    expect(screen.getByText("Founder & Chief Administrator")).toBeInTheDocument();
    expect(screen.getByTestId("badge-card-founder")).toHaveAttribute("data-earned", "true");
    expect(screen.getByTestId("badge-card-chief_administrator")).toHaveAttribute(
      "data-earned",
      "true",
    );
    expect(screen.getByTestId("badge-card-web_developer")).toHaveAttribute("data-earned", "true");
    expect(screen.getByTestId("badge-card-verified_member")).toHaveAttribute("data-earned", "true");
  });

  it("enforces /api/badges/* permission boundaries and blocks protected badge/role escalation", async () => {
    // Unauthenticated -> 401
    verifyFirebaseIdTokenAllowUnverifiedMock.mockResolvedValueOnce(null);
    const unauthMe = await handleBadgesApiRequest(
      new Request("http://localhost:3000/api/badges/me"),
    );
    expect(unauthMe?.status).toBe(401);

    // Regular member trying to award self Moderator or Founder -> 403
    verifyFirebaseIdTokenMock.mockResolvedValueOnce({
      uid: "regular-1",
      email: "member@gmail.com",
      emailVerified: true,
    });
    isServerAuthorizedAdminMock.mockResolvedValueOnce(false);
    const memberAwardAttempt = await handleBadgesApiRequest(
      new Request("http://localhost:3000/api/badges/award", {
        method: "POST",
        headers: {
          Authorization: "Bearer member-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ targetUid: "regular-1", badgeId: "official_staff" }),
      }),
    );
    expect(memberAwardAttempt?.status).toBe(403);

    // Even authorized admin CANNOT manually assign Founder, Verified Member, or Gold VIP -> 403
    for (const forbiddenPayload of [
      { targetUid: "regular-1", badgeId: "founder" },
      { targetUid: "regular-1", badgeId: "chief_administrator" },
      { targetUid: "regular-1", badgeId: "verified_member" },
      { targetUid: "regular-1", badgeId: "gold_vip" },
      { targetUid: "regular-1", roleId: "founder" },
      { targetUid: "regular-1", roleId: "chief_administrator" },
    ]) {
      verifyFirebaseIdTokenMock.mockResolvedValueOnce({
        uid: DESIGNATED_OWNER_UID || "owner-uid-001",
        email: DESIGNATED_OWNER_EMAIL,
        emailVerified: true,
      });
      isServerAuthorizedAdminMock.mockResolvedValueOnce(true);
      const blocked = await handleBadgesApiRequest(
        new Request("http://localhost:3000/api/badges/award", {
          method: "POST",
          headers: {
            Authorization: "Bearer owner-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(forbiddenPayload),
        }),
      );
      expect(blocked?.status).toBe(403);
    }

    // Authorized admin awarding allowed badge + role succeeds -> 200
    verifyFirebaseIdTokenMock.mockResolvedValueOnce({
      uid: DESIGNATED_OWNER_UID || "owner-uid-001",
      email: DESIGNATED_OWNER_EMAIL,
      emailVerified: true,
    });
    isServerAuthorizedAdminMock.mockResolvedValueOnce(true);
    isFirestoreAdminConfiguredMock.mockResolvedValueOnce(true);
    firestoreGetDocMock.mockResolvedValueOnce({
      uid: "regular-1",
      email: "member@gmail.com",
      role: "citizen",
      awardedBadges: [],
      createdAt: "2026-11-10T00:00:00Z",
    });

    const allowedAward = await handleBadgesApiRequest(
      new Request("http://localhost:3000/api/badges/award", {
        method: "POST",
        headers: {
          Authorization: "Bearer owner-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          targetUid: "regular-1",
          badgeId: "event_champion",
          roleId: "moderator",
          reason: "Drift Finals Winner",
        }),
      }),
    );
    expect(allowedAward?.status).toBe(200);
    expect(firestoreSetDocMock).toHaveBeenCalledWith(
      "users",
      "regular-1",
      expect.objectContaining({
        uid: "regular-1",
        role: "moderator",
        awardedBadges: expect.arrayContaining([
          expect.objectContaining({ badgeId: "citizen" }),
          expect.objectContaining({
            badgeId: "event_champion",
            reason: "Drift Finals Winner",
          }),
        ]),
      }),
    );
  });
});
