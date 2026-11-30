import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getTierActionForMember,
  getVipPackagesForCurrency,
  resolveMemberVipState,
} from "@/lib/vip";

const memoryCollections = new Map<string, Map<string, Record<string, unknown>>>();

function getCol(name: string): Map<string, Record<string, unknown>> {
  let col = memoryCollections.get(name);
  if (!col) {
    col = new Map();
    memoryCollections.set(name, col);
  }
  return col;
}

const mockUser = {
  uid: "uid-vip-1",
  email: "vipmember@gmail.com",
  emailVerified: true,
  displayName: "Ayo Citizen",
  getIdToken: vi.fn().mockResolvedValue("mock-id-token"),
} as unknown as User;

const fetchDiscordConnectionMock = vi.fn();
const fetchMemberPaymentTransactionsMock = vi.fn();
const fetchMemberVipStatusMock = vi.fn();
const fetchPaymentConfigMock = vi.fn();

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: () => (options: { component: () => ReactNode }) => ({
      options,
      useRouteContext: () => ({ user: mockUser }),
    }),
    Link: ({ to, children, ...props }: { to: string; children: ReactNode }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("@/lib/firebase", () => ({
  auth: { name: "mock-auth", currentUser: null },
  fetchDiscordConnection: (...args: unknown[]) => fetchDiscordConnectionMock(...args),
  fetchMemberPlayerIdentity: vi.fn().mockResolvedValue(null),
  fetchMemberPaymentTransactions: (...args: unknown[]) =>
    fetchMemberPaymentTransactionsMock(...args),
  isAdminUser: vi.fn(() => false),
  formatFirestoreDate: vi.fn((val: unknown) => {
    if (!val) return "—";
    const d = new Date(String(val));
    return Number.isNaN(d.getTime()) ? String(val) : d.toISOString().slice(0, 10);
  }),
}));

vi.mock("@/lib/payments-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/payments-client")>();
  return {
    ...actual,
    checkGooglePayEligibility: vi.fn().mockResolvedValue({
      status: "awaiting_merchant_config",
      eligible: false,
      reason: "Awaiting merchant setup.",
    }),
    fetchMemberVipStatus: (...args: unknown[]) => fetchMemberVipStatusMock(...args),
    fetchPaymentConfig: (...args: unknown[]) => fetchPaymentConfigMock(...args),
  };
});

vi.mock("@/lib/firebase-admin.server", () => ({
  verifyFirebaseIdToken: vi.fn(),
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
  firestoreQueryByField: vi.fn().mockResolvedValue([]),
  firestoreGetDocWithUserToken: vi.fn().mockResolvedValue(null),
  firestoreQueryByFieldWithUserToken: vi.fn().mockResolvedValue([]),
}));

const { initiatePaystackTopUp, resetPaystackRuntimeMemoryForTests, verifyPaystackTransaction } =
  await import("@/lib/paystack.server");
const { Route } = await import("@/routes/_authenticated/dashboard/vip");
const VipTitansPage = Route.options.component!;

function renderVipPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <VipTitansPage />
    </QueryClientProvider>,
  );
}

describe("Free City VIP Titans membership page & subscription logic", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    memoryCollections.clear();
    resetPaystackRuntimeMemoryForTests();
    fetchDiscordConnectionMock.mockReset();
    fetchMemberPaymentTransactionsMock.mockReset();
    fetchMemberVipStatusMock.mockReset();
    fetchPaymentConfigMock.mockReset();

    fetchMemberPaymentTransactionsMock.mockResolvedValue([]);
    fetchPaymentConfigMock.mockResolvedValue({
      provider: "paystack",
      providerConfigured: false,
      publicKeyConfigured: false,
      publicKey: null,
      isTestMode: true,
      currency: "NGN",
      packages: [],
      googlePay: {
        environment: "TEST",
        gatewayMerchantIdConfigured: false,
        gatewayMerchantId: null,
        merchantIdConfigured: false,
        merchantId: null,
      },
      firestoreAdminConfigured: true,
      gameDeliveryConfigured: false,
      futureMethods: [
        { id: "paypal", name: "PayPal", status: "planned" },
        { id: "payoneer", name: "Payoneer", status: "planned" },
      ],
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("defines the exact 4 authoritative VIP Titans packages, prices, and benefits without invented extras", () => {
    const packages = getVipPackagesForCurrency("NGN");
    expect(
      packages.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.formattedPrice,
        benefits: p.benefits,
      })),
    ).toEqual([
      {
        id: "vip_bronze",
        name: "BRONZE VIP",
        price: "₦5,000",
        benefits: ["10M Game Cash", "1 Eco House", "1 Car"],
      },
      {
        id: "vip_silver",
        name: "SILVER VIP",
        price: "₦10,000",
        benefits: ["20M Game Cash", "1 Luxury House", "1 Ship"],
      },
      {
        id: "vip_gold",
        name: "GOLD VIP",
        price: "₦30,000",
        benefits: ["50M Game Cash", "1 Mansion", "2 Ships", "1 Chopper", "1 Business"],
      },
      {
        id: "vip_private_jet",
        name: "PRIVATE JET VIP",
        price: "₦50,000",
        benefits: ["1 Private Jet"],
      },
    ]);
  });

  it("never reports expired subscriptions as active and restricts lower-tier downgrades while active", () => {
    const nowMs = Date.parse("2026-11-17T12:00:00.000Z");
    const packages = getVipPackagesForCurrency("NGN");

    const expiredState = resolveMemberVipState({
      vipSubscription: {
        userId: "u1",
        tierId: "vip_gold",
        tierName: "GOLD VIP",
        tierRank: 3,
        amountMinor: 3_000_000,
        currency: "NGN",
        status: "active", // stale flag in record
        inGameDeliveryStatus: "awaiting_game_ledger",
        startsAt: "2026-09-01T00:00:00.000Z",
        expiresAt: "2026-10-01T00:00:00.000Z", // in the past!
        lastTransactionReference: "FC_OLD_1",
        updatedAt: "2026-09-01T00:00:00.000Z",
      },
      discordConnection: null,
      nowMs,
    });
    expect(expiredState.status).toBe("expired");
    expect(expiredState.currentTier?.id).toBe("vip_gold");
    expect(getTierActionForMember(packages[2]!, expiredState)).toMatchObject({
      kind: "renew",
      isPreviousExpiredPackage: true,
      canPurchase: true,
    });

    const activeSilver = resolveMemberVipState({
      vipSubscription: {
        userId: "u1",
        tierId: "vip_silver",
        tierName: "SILVER VIP",
        tierRank: 2,
        amountMinor: 1_000_000,
        currency: "NGN",
        status: "active",
        inGameDeliveryStatus: "awaiting_game_ledger",
        startsAt: "2026-11-01T00:00:00.000Z",
        expiresAt: "2026-12-01T00:00:00.000Z",
        lastTransactionReference: "FC_ACT_1",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
      discordConnection: null,
      nowMs,
    });
    expect(activeSilver.status).toBe("active");
    expect(getTierActionForMember(packages[0]!, activeSilver)).toMatchObject({
      kind: "included_in_higher_tier",
      canPurchase: false,
    });
    expect(getTierActionForMember(packages[1]!, activeSilver)).toMatchObject({
      kind: "renew",
      isCurrentPackage: true,
      canPurchase: true,
    });
    expect(getTierActionForMember(packages[2]!, activeSilver)).toMatchObject({
      kind: "upgrade",
      canPurchase: true,
    });
  });

  it("renders all 4 VIP packages for non-VIP members and opens the shared payment register on Upgrade", async () => {
    fetchDiscordConnectionMock.mockResolvedValue(null);
    fetchMemberVipStatusMock.mockResolvedValue({
      ok: true,
      firestoreAdminConfigured: true,
      currency: "NGN",
      vipPackages: getVipPackagesForCurrency("NGN"),
      subscription: null,
      resolvedState: null,
    });

    renderVipPage();

    await waitFor(() => {
      expect(screen.getByText("No Active VIP Subscription")).toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { name: "BRONZE VIP" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "SILVER VIP" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "GOLD VIP" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "PRIVATE JET VIP" })).toBeInTheDocument();

    const upgradeButtons = screen.getAllByRole("button", { name: /^Upgrade$/i });
    expect(upgradeButtons).toHaveLength(4);

    fireEvent.click(upgradeButtons[0]!);

    await waitFor(() => {
      expect(screen.getByText("Free City VIP Titans Register")).toBeInTheDocument();
    });
    expect(screen.getAllByText("vipmember@gmail.com").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/10M Game Cash · 1 Eco House · 1 Car/)).toBeInTheDocument();
    expect(screen.getByText("Amount to Pay")).toBeInTheDocument();
    expect(screen.getByLabelText("Selected payment details")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pay ₦5,000 · Card & Bank/i })).toBeInTheDocument();

    expect(screen.queryByText("PayPal")).not.toBeInTheDocument();
    expect(screen.queryByText("Payoneer")).not.toBeInTheDocument();
    expect(screen.queryByText(/Config Needed/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Bank Transfer & USSD/i }));
    expect(
      screen.getByText(/Your one-time Bank Account Number and Bank Name for this ₦5,000 transfer/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Pay ₦5,000 via Transfer \/ USSD/i }),
    ).toBeInTheDocument();
  });

  it("renders ACTIVE VIP status, current benefits, renewal, and higher-tier upgrades for active subscribers", async () => {
    const futureExpiry = new Date(Date.now() + 18 * 24 * 60 * 60 * 1000).toISOString();
    fetchDiscordConnectionMock.mockResolvedValue(null);
    fetchMemberVipStatusMock.mockResolvedValue({
      ok: true,
      firestoreAdminConfigured: true,
      currency: "NGN",
      vipPackages: getVipPackagesForCurrency("NGN"),
      subscription: {
        userId: mockUser.uid,
        tierId: "vip_silver",
        tierName: "SILVER VIP",
        tierRank: 2,
        amountMinor: 1_000_000,
        currency: "NGN",
        status: "active",
        inGameDeliveryStatus: "awaiting_game_ledger",
        startsAt: new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString(),
        expiresAt: futureExpiry,
        lastTransactionReference: "FC_VIP_SILVER_1",
        updatedAt: new Date().toISOString(),
      },
      resolvedState: null,
    });

    renderVipPage();

    await waitFor(() => {
      expect(screen.getByText("ACTIVE VIP")).toBeInTheDocument();
    });
    expect(screen.getByText("Active VIP · Current Plan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Included in Current Tier/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Renew Membership$/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Upgrade to GOLD VIP/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Upgrade to PRIVATE JET VIP/i })).toBeEnabled();
  });

  it("renders MEMBERSHIP EXPIRED with previous plan and renewal CTA when expiry has passed", async () => {
    const pastExpiry = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    fetchDiscordConnectionMock.mockResolvedValue(null);
    fetchMemberVipStatusMock.mockResolvedValue({
      ok: true,
      firestoreAdminConfigured: true,
      currency: "NGN",
      vipPackages: getVipPackagesForCurrency("NGN"),
      subscription: {
        userId: mockUser.uid,
        tierId: "vip_gold",
        tierName: "GOLD VIP",
        tierRank: 3,
        amountMinor: 3_000_000,
        currency: "NGN",
        status: "active",
        inGameDeliveryStatus: "awaiting_game_ledger",
        startsAt: new Date(Date.now() - 35 * 24 * 60 * 60 * 1000).toISOString(),
        expiresAt: pastExpiry,
        lastTransactionReference: "FC_VIP_GOLD_OLD",
        updatedAt: pastExpiry,
      },
      resolvedState: null,
    });

    renderVipPage();

    await waitFor(() => {
      expect(screen.getByText("MEMBERSHIP EXPIRED")).toBeInTheDocument();
    });
    expect(screen.queryByText("ACTIVE VIP")).not.toBeInTheDocument();
    expect(screen.getByText("Expired · Previous Plan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Renew GOLD VIP/i })).toBeEnabled();
  });

  it("activates VIP subscription server-side only after Paystack verification and blocks downgrades while active", async () => {
    process.env["PAYSTACK_SECRET_KEY"] = "sk_test_vip_secret";
    process.env["PAYSTACK_CURRENCY"] = "NGN";

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            data: {
              authorization_url: "https://checkout.paystack.com/vip_silver_acc",
              access_code: "vip_silver_acc",
              reference: "ignored",
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            data: {
              status: "success",
              amount: 1_000_000,
              currency: "NGN",
              channel: "card",
            },
          }),
          { status: 200 },
        ),
      );

    // Replace reference in second mock lazily by inspecting paymentTransactions
    const initRes = await initiatePaystackTopUp({
      user: { uid: "uid_vip_srv", email: "citizen@gmail.com" },
      packageId: "vip_silver",
      playerIdentifier: "Titan_One",
      paymentMethod: "paystack_card_bank",
      origin: "https://freecity.example.com",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(initRes.ok).toBe(true);
    if (!initRes.ok) throw new Error("Expected init ok");
    expect(initRes.transaction.catalogType).toBe("vip_subscription");
    expect(initRes.transaction.vipAction).toBe("subscribe");

    // Re-mock verify response with exact generated reference
    const verifyFetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            status: "success",
            reference: initRes.reference,
            amount: 1_000_000,
            currency: "NGN",
            channel: "card",
          },
        }),
        { status: 200 },
      ),
    );

    const verified = await verifyPaystackTransaction({
      reference: initRes.reference,
      expectedUserId: "uid_vip_srv",
      fetchImpl: verifyFetchMock as unknown as typeof fetch,
    });
    expect(verified.ok).toBe(true);

    const storedSub = getCol("vipSubscriptions").get("uid_vip_srv");
    expect(storedSub?.["tierId"]).toBe("vip_silver");
    expect(storedSub?.["status"]).toBe("active");
    expect(storedSub?.["inGameDeliveryStatus"]).toBe("awaiting_game_ledger");

    // Attempting to purchase Bronze VIP while Silver VIP is active is rejected server-side
    const downgradeAttempt = await initiatePaystackTopUp({
      user: { uid: "uid_vip_srv", email: "citizen@gmail.com" },
      packageId: "vip_bronze",
      playerIdentifier: "Titan_One",
      paymentMethod: "paystack_card_bank",
      fetchImpl: verifyFetchMock as unknown as typeof fetch,
    });
    expect(downgradeAttempt).toMatchObject({ ok: false, status: 400 });
  });
});
