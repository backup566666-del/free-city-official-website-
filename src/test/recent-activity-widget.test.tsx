import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PaymentTransactionSummary } from "@/lib/payments";

vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: null },
  formatFirestoreDate: vi.fn((val: unknown) => (val ? String(val).slice(0, 10) : "—")),
}));

const { MAX_RECENT_ACTIVITY_ITEMS, RecentActivityWidget, buildRecentActivityEntries } =
  await import("@/components/dashboard/RecentActivityWidget");

function makeTx(overrides: Partial<PaymentTransactionSummary>): PaymentTransactionSummary {
  return {
    reference: "FC-TXN-000001",
    userId: "user-1",
    email: "member@example.com",
    packageId: "fc_100k",
    packageName: "100,000 FC Cash",
    catalogType: "fc_topup",
    fcAmount: 100000,
    amountMinor: 500000,
    currency: "NGN",
    playerIdentifier: "FC-UID-AABBCC112233",
    paymentMethod: "paystack_all",
    provider: "paystack",
    status: "successful",
    deliveryStatus: "awaiting_game_ledger",
    createdAt: "2026-11-25T10:00:00.000Z",
    updatedAt: "2026-11-25T10:05:00.000Z",
    verifiedAt: "2026-11-25T10:05:00.000Z",
    ...overrides,
  };
}

describe("RecentActivityWidget", () => {
  it("displays 'VIP Tier Upgraded', 'Discord Sync Successful', and caps output to the last 5 actions", () => {
    const entries = buildRecentActivityEntries({
      profile: {
        uid: "user-1",
        email: "member@example.com",
        fullName: "Jordan Vega",
        createdAt: "2026-11-20T09:00:00.000Z",
        updatedAt: "2026-11-21T09:00:00.000Z",
      },
      connection: {
        userId: "user-1",
        discordUserId: "123456789012345678",
        username: "jordan_fc",
        guildStatus: "member",
        guildPending: false,
        roles: ["Citizen", "VIP Gold"],
        botSyncStatus: "synced",
        connectedAt: "2026-11-22T12:00:00.000Z",
        botSyncedAt: "2026-11-27T14:00:00.000Z",
      },
      vipSubscription: {
        userId: "user-1",
        tierId: "vip_gold",
        tierName: "Gold Titans",
        tierRank: 3,
        amountMinor: 1500000,
        currency: "NGN",
        status: "active",
        inGameDeliveryStatus: "delivered",
        startsAt: "2026-11-28T10:00:00.000Z",
        expiresAt: "2026-12-28T10:00:00.000Z",
        lastTransactionReference: "FC-TXN-000099",
        previousTierId: "vip_silver",
        updatedAt: "2026-11-28T10:00:00.000Z",
      },
      transactions: [
        makeTx({
          reference: "FC-TXN-000099",
          packageId: "vip_gold",
          packageName: "Gold Titans VIP",
          catalogType: "vip_subscription",
          vipAction: "upgrade",
          fcAmount: 0,
          verifiedAt: "2026-11-28T10:00:00.000Z",
        }),
        makeTx({
          reference: "FC-TXN-000050",
          packageName: "500,000 FC Cash",
          fcAmount: 500000,
          verifiedAt: "2026-11-26T10:00:00.000Z",
        }),
        makeTx({
          reference: "FC-TXN-000040",
          packageName: "100,000 FC Cash",
          fcAmount: 100000,
          verifiedAt: "2026-11-25T10:00:00.000Z",
        }),
      ],
      applications: [
        {
          id: "app-1",
          characterName: "Jordan Vance",
          discordHandle: "@jordan_fc",
          status: "approved",
          createdAt: "2026-11-24T08:00:00.000Z",
        },
      ],
    });

    expect(MAX_RECENT_ACTIVITY_ITEMS).toBe(5);
    expect(entries).toHaveLength(5);
    expect(entries[0]?.title).toBe("VIP Tier Upgraded");
    expect(entries[1]?.title).toBe("Discord Sync Successful");

    render(<RecentActivityWidget entries={entries} isLoading={false} />);

    expect(screen.getByText("Recent Activity")).toBeInTheDocument();
    expect(screen.getByText("VIP Tier Upgraded")).toBeInTheDocument();
    expect(screen.getByText("Discord Sync Successful")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
  });

  it("renders loading and empty states cleanly", () => {
    const { rerender } = render(<RecentActivityWidget entries={[]} isLoading />);
    expect(screen.getByLabelText("Loading recent activity")).toBeInTheDocument();

    rerender(<RecentActivityWidget entries={[]} isLoading={false} />);
    expect(screen.getByText(/No activity recorded yet/i)).toBeInTheDocument();
  });
});
