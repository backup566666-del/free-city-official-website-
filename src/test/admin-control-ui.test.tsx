import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_SIDEBAR_SECTIONS,
  ALL_ADMIN_PERMISSION_KEYS,
  resolveEffectivePermissions,
  type AdminCallerContext,
  type MemberFullDossier,
} from "@/lib/admin";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ to, children, ...props }: { to: string; children: ReactNode }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  };
});

const fetchMemberFullDossierMock = vi.fn();
const fetchAdminMembersMock = vi.fn().mockResolvedValue({
  members: [
    {
      uid: "member-uid-1",
      email: "member1@example.com",
      fullName: "Member One",
      username: "MemberOne",
      avatarUrl: null,
      freeCityPlayerId: "FC-1234567890",
      discordUserId: "1234567890",
      discordUsername: "memberone",
      inGameId: "IG-100",
      memberCategory: "website_member",
      citizenStatus: "none",
      factionOrDepartment: null,
      roleId: "member",
      roleLabel: "Member",
      adminRole: null,
      registrationDate: "2026-01-10T00:00:00.000Z",
      accountStatus: "active",
      restrictedFeatures: [],
      disciplinaryStatus: "clear",
      guildStatus: "member",
      vipTierName: null,
      totalSpentMinor: 0,
      warningsAndStrikesCount: 0,
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
});
const fetchDisciplinaryRecordsMock = vi.fn().mockResolvedValue([]);
const issueDisciplinaryActionClientMock = vi.fn();

vi.mock("@/lib/admin-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/admin-client")>();
  return {
    ...actual,
    fetchMemberFullDossier: fetchMemberFullDossierMock,
    fetchAdminMembers: fetchAdminMembersMock,
    fetchDisciplinaryRecords: fetchDisciplinaryRecordsMock,
    issueDisciplinaryActionClient: issueDisciplinaryActionClientMock,
  };
});

const { AdminControlShell } = await import("@/components/admin/AdminControlShell");
const { AdminMemberDossierModal } = await import("@/components/admin/AdminMemberDossierModal");
const { AdminDisciplinarySection } = await import("@/components/admin/AdminDisciplinarySection");

const mockUser = {
  uid: "dmwcA0f3bcZ7IAGIYgc9rpKmWi72",
  email: "michalmark496@gmail.com",
  emailVerified: true,
  getIdToken: vi.fn().mockResolvedValue("mock-token"),
} as unknown as User;

function renderWithQuery(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const SAMPLE_DOSSIER: MemberFullDossier = {
  summary: {
    uid: "member-uid-1",
    email: "member1@example.com",
    fullName: "Member One",
    username: "MemberOne",
    avatarUrl: null,
    freeCityPlayerId: "FC-1234567890",
    discordUserId: "1234567890",
    discordUsername: "memberone",
    inGameId: "IG-100",
    memberCategory: "website_member",
    citizenStatus: "none",
    factionOrDepartment: null,
    roleId: "member",
    roleLabel: "Member",
    adminRole: null,
    registrationDate: "2026-01-10T00:00:00.000Z",
    accountStatus: "active",
    restrictedFeatures: [],
    disciplinaryStatus: "clear",
    guildStatus: "member",
    vipTierName: null,
    totalSpentMinor: 0,
    warningsAndStrikesCount: 0,
  },
  accountInfo: {
    uid: "member-uid-1",
    email: "member1@example.com",
    aboutMe: "Free City explorer",
    bannerTheme: "coastal_skyline",
    createdAt: "2026-01-10T00:00:00.000Z",
    updatedAt: "2026-01-10T00:00:00.000Z",
    lastActiveAt: null,
    accountStatus: "active",
    restrictedFeatures: [],
    suspendedUntil: null,
  },
  discordInfo: {
    linked: true,
    discordUserId: "1234567890",
    freeCityPlayerId: "FC-1234567890",
    username: "memberone",
    globalName: "Member One",
    guildStatus: "member",
    guildPending: false,
    roles: ["Verified Citizen"],
    level: 4,
    xp: 420,
    messageCount: 35,
    botSyncStatus: "synced",
    botSyncedAt: "2026-01-11T00:00:00.000Z",
  },
  rolesAndMembership: {
    roleId: "member",
    roleLabel: "Member",
    memberCategory: "website_member",
    citizenStatus: "none",
    citizenVerifiedAt: null,
    factionOrDepartment: null,
    vipTierName: null,
    vipStatus: null,
    vipExpiresAt: null,
    awardedBadges: [],
  },
  disciplinaryHistory: [],
  paymentHistory: { transactions: [], totalSpentMinor: 0 },
  supportHistory: { applications: [], requests: [], moderationReports: [] },
  adminNotes: [],
  accountActivity: [],
};

describe("Free City Administration Control Center UI", () => {
  beforeEach(() => {
    fetchMemberFullDossierMock.mockResolvedValue(SAMPLE_DOSSIER);
  });

  it("renders all 13 sections for Founder and hides Finance/Admin/Settings sections for Website Moderator", () => {
    const founderCaller: AdminCallerContext = {
      uid: mockUser.uid,
      email: "michalmark496@gmail.com",
      username: "Founder",
      displayName: "Founder",
      avatarUrl: null,
      isDesignatedOwner: true,
      isAuthorizedAdmin: true,
      role: "founder",
      roleLabel: "Founder & Super Administrator",
      status: "active",
      presenceStatus: "online",
      permissions: [...ALL_ADMIN_PERMISSION_KEYS],
      visibleSections: ADMIN_SIDEBAR_SECTIONS.map((s) => s.id),
      appointedAt: null,
      lastLoginAt: null,
    };

    const { unmount } = renderWithQuery(
      <AdminControlShell
        caller={founderCaller}
        activeSection="overview"
        onSelectSection={vi.fn()}
        onChangePresence={vi.fn()}
      >
        <div>Body</div>
      </AdminControlShell>,
    );

    const founderNav = screen.getByRole("navigation", {
      name: "Administration Control Center sections",
    });
    const founderButtons = within(founderNav).getAllByRole("button");
    expect(founderButtons).toHaveLength(13);
    expect(within(founderNav).getByText("Payments & Refunds")).toBeInTheDocument();
    expect(within(founderNav).getByText("Administrator Management")).toBeInTheDocument();
    unmount();

    const modPerms = resolveEffectivePermissions({ role: "website_moderator" });
    const modCaller: AdminCallerContext = {
      ...founderCaller,
      isDesignatedOwner: false,
      role: "website_moderator",
      roleLabel: "Website Moderator",
      permissions: modPerms,
      visibleSections: ["overview", "members", "citizens", "moderation", "discipline", "requests"],
    };

    renderWithQuery(
      <AdminControlShell
        caller={modCaller}
        activeSection="overview"
        onSelectSection={vi.fn()}
        onChangePresence={vi.fn()}
      >
        <div>Body</div>
      </AdminControlShell>,
    );

    const modNav = screen.getByRole("navigation", {
      name: "Administration Control Center sections",
    });
    expect(within(modNav).getByText("Website Moderation")).toBeInTheDocument();
    expect(within(modNav).queryByText("Payments & Refunds")).not.toBeInTheDocument();
    expect(within(modNav).queryByText("Administrator Management")).not.toBeInTheDocument();
    expect(within(modNav).queryByText("Administration Settings")).not.toBeInTheDocument();
  });

  it("opens the 9-tab Member Dossier modal and switches across tabs A–I", async () => {
    const founderCaller: AdminCallerContext = {
      uid: mockUser.uid,
      email: "michalmark496@gmail.com",
      username: "Founder",
      displayName: "Founder",
      avatarUrl: null,
      isDesignatedOwner: true,
      isAuthorizedAdmin: true,
      role: "founder",
      roleLabel: "Founder & Super Administrator",
      status: "active",
      presenceStatus: "online",
      permissions: [...ALL_ADMIN_PERMISSION_KEYS],
      visibleSections: ADMIN_SIDEBAR_SECTIONS.map((s) => s.id),
      appointedAt: null,
      lastLoginAt: null,
    };

    renderWithQuery(
      <AdminMemberDossierModal
        open={true}
        onOpenChange={vi.fn()}
        user={mockUser}
        caller={founderCaller}
        targetUid="member-uid-1"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("MemberOne")).toBeInTheDocument();
    });

    const expectedTabs = [
      "A. Overview",
      "B. Account Info",
      "C. Discord Info",
      "D. Roles & Membership",
      "E. Disciplinary History",
      "F. Payment History",
      "G. Support History",
      "H. Admin Notes",
      "I. Account Activity",
    ];
    for (const label of expectedTabs) {
      expect(screen.getByRole("tab", { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("tab", { name: "C. Discord Info" }));
    expect(screen.getByText("FC-1234567890")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "H. Admin Notes" }));
    expect(screen.getByPlaceholderText(/Record internal staff context/i)).toBeInTheDocument();
  });

  it("requires an explicit confirmation dialog before issuing a disciplinary action", async () => {
    const founderCaller: AdminCallerContext = {
      uid: mockUser.uid,
      email: "michalmark496@gmail.com",
      username: "Founder",
      displayName: "Founder",
      avatarUrl: null,
      isDesignatedOwner: true,
      isAuthorizedAdmin: true,
      role: "founder",
      roleLabel: "Founder & Super Administrator",
      status: "active",
      presenceStatus: "online",
      permissions: [...ALL_ADMIN_PERMISSION_KEYS],
      visibleSections: ADMIN_SIDEBAR_SECTIONS.map((s) => s.id),
      appointedAt: null,
      lastLoginAt: null,
    };

    renderWithQuery(<AdminDisciplinarySection user={mockUser} caller={founderCaller} />);

    await waitFor(() => {
      expect(screen.getByRole("option", { name: /MemberOne/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Target member"), {
      target: { value: "member-uid-1" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Clear rule citation/i), {
      target: { value: "Rule 3.2 FailRP" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Message IDs, report references/i), {
      target: { value: "Clip #882" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Review & Issue Disciplinary Action/i }));

    await waitFor(() => {
      expect(screen.getByText("Confirm Disciplinary Action")).toBeInTheDocument();
    });
    expect(issueDisciplinaryActionClientMock).not.toHaveBeenCalled();
  });
});
