import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAiControlsCard } from "@/components/ai/AdminAiControlsCard";
import { FreeCityAiWidget } from "@/components/ai/FreeCityAiWidget";

const sessionState: { user: User | null } = { user: null };
const verifyTokenMock = vi.fn();
const firestoreGetDocMock = vi.fn().mockResolvedValue(null);
const firestoreSetDocMock = vi.fn().mockResolvedValue(undefined);
const firestoreQueryByFieldMock = vi.fn().mockResolvedValue([]);
const isFirestoreAdminConfiguredMock = vi.fn().mockResolvedValue(false);

const fetchAiPublicStatusMock = vi.fn();
const sendAiChatMessageMock = vi.fn();
const fetchAdminAiSettingsMock = vi.fn();
const updateAdminAiSettingsClientMock = vi.fn();

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      to,
      children,
      ...props
    }: {
      to: string;
      children: ReactNode;
      onClick?: () => void;
    }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
    useRouterState: ({
      select,
    }: {
      select: (state: { location: { pathname: string } }) => unknown;
    }) => select({ location: { pathname: "/dashboard/top-up" } }),
  };
});

vi.mock("@/hooks/use-session-user", () => ({
  useSessionUser: () => ({ user: sessionState.user, loading: false }),
}));

vi.mock("@/lib/ai-client", () => ({
  fetchAiPublicStatus: (...args: unknown[]) => fetchAiPublicStatusMock(...args),
  sendAiChatMessage: (...args: unknown[]) => sendAiChatMessageMock(...args),
  fetchAdminAiSettings: (...args: unknown[]) => fetchAdminAiSettingsMock(...args),
  updateAdminAiSettingsClient: (...args: unknown[]) => updateAdminAiSettingsClientMock(...args),
}));

vi.mock("@/lib/firebase-admin.server", () => ({
  getDesignatedOwnerConfig: () => ({
    ownerUid: "dmwcA0f3bcZ7IAGIYgc9rpKmWi72",
    ownerEmail: "michalmark496@gmail.com",
  }),
  verifyFirebaseIdToken: (...args: unknown[]) => verifyTokenMock(...args),
  isFirestoreAdminConfigured: (...args: unknown[]) => isFirestoreAdminConfiguredMock(...args),
  firestoreGetDoc: (...args: unknown[]) => firestoreGetDocMock(...args),
  firestoreSetDoc: (...args: unknown[]) => firestoreSetDocMock(...args),
  firestoreQueryByField: (...args: unknown[]) => firestoreQueryByFieldMock(...args),
  firestoreGetDocWithUserToken: vi.fn().mockResolvedValue(null),
  firestoreQueryByFieldWithUserToken: vi.fn().mockResolvedValue([]),
  isServerAuthorizedAdmin: vi.fn(
    async (user: { uid: string; email: string; emailVerified: boolean } | null) =>
      Boolean(
        user &&
        user.emailVerified &&
        user.uid === "dmwcA0f3bcZ7IAGIYgc9rpKmWi72" &&
        user.email.trim().toLowerCase() === "michalmark496@gmail.com",
      ),
  ),
}));

const { resetAiRuntimeMemoryForTests } = await import("@/lib/ai-config.server");
const { handleAiApiRequest } = await import("@/lib/ai-api.server");
const { buildFreeCityKnowledgePrompt } = await import("@/lib/freecity-ai-knowledge.server");
const { generateFreeCityAiReply } = await import("@/lib/freecity-ai.server");
const { runExternalWebSearch } = await import("@/lib/web-search.server");

function renderWithQueryClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("FREE CITY AI assistant, knowledge grounding, search, and admin controls", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env["GEMINI_API_KEY"];
    delete process.env["AI_SEARCH_PROVIDER"];
    delete process.env["AI_SEARCH_API_KEY"];
    delete process.env["AI_SEARCH_ENGINE_ID"];
    resetAiRuntimeMemoryForTests();
    window.localStorage.clear();

    sessionState.user = null;
    verifyTokenMock.mockReset();
    firestoreGetDocMock.mockReset().mockResolvedValue(null);
    firestoreSetDocMock.mockReset().mockResolvedValue(undefined);
    firestoreQueryByFieldMock.mockReset().mockResolvedValue([]);
    isFirestoreAdminConfiguredMock.mockReset().mockResolvedValue(false);

    fetchAiPublicStatusMock.mockReset().mockResolvedValue({
      enabled: true,
      model: "gemini-4-hydrogen",
      geminiConfigured: false,
      searchProvider: "none",
      searchConfigured: false,
      maintenanceMessage: "Paused",
      memberHourlyLimit: 40,
      guestHourlyLimit: 12,
      maxInputChars: 1500,
    });
    sendAiChatMessageMock.mockReset();
    fetchAdminAiSettingsMock.mockReset();
    updateAdminAiSettingsClientMock.mockReset();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("grounds system knowledge in all 30 server rules, exact FC prices, and all 4 VIP tiers", () => {
    const prompt = buildFreeCityKnowledgePrompt({
      currentPath: "/dashboard/top-up",
      isAuthenticated: true,
      memberEmail: "citizen@gmail.com",
      searchConfigured: false,
      webSearchRequested: true,
    });

    for (let i = 1; i <= 30; i += 1) {
      expect(prompt).toContain(`Rule ${String(i).padStart(2, "0")}`);
    }
    expect(prompt).toContain("2,000 FC");
    expect(prompt).toContain("₦1,000");
    expect(prompt).toContain("20,000 FC");
    expect(prompt).toContain("₦6,000");
    expect(prompt).toContain("500,000 FC");
    expect(prompt).toContain("₦70,000");
    expect(prompt).toContain("BRONZE VIP: ₦5,000/month");
    expect(prompt).toContain("SILVER VIP: ₦10,000/month");
    expect(prompt).toContain("GOLD VIP: ₦30,000/month");
    expect(prompt).toContain("PRIVATE JET VIP: ₦50,000/month");
    expect(prompt).toContain("LIVE WEB SEARCH IS NOT CONFIGURED YET");
  });

  it("returns unconfigured honestly when search is disabled and extracts real URLs when Tavily/Serper responds", async () => {
    const disabled = await runExternalWebSearch({
      query: "GTA RP server optimization",
      provider: "none",
      searchApiKey: "",
    });
    expect(disabled).toMatchObject({ ok: false, configured: false, provider: "none" });

    const missingKey = await runExternalWebSearch({
      query: "GTA RP server optimization",
      provider: "tavily",
      searchApiKey: "",
    });
    expect(missingKey).toMatchObject({ ok: false, configured: false, provider: "tavily" });

    const tavilyFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              title: "Official Roleplay Guide",
              url: "https://example.org/rp-guide",
              content: "Helpful RP setup tips.",
            },
            {
              title: "Unsafe Link",
              url: "javascript:alert(1)",
              content: "Should be stripped",
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const tavilyRes = await runExternalWebSearch({
      query: "roleplay guide",
      provider: "tavily",
      searchApiKey: "tvly-test-key",
      fetchImpl: tavilyFetch as unknown as typeof fetch,
    });
    expect(tavilyRes).toEqual({
      ok: true,
      configured: true,
      provider: "tavily",
      query: "roleplay guide",
      results: [
        {
          title: "Official Roleplay Guide",
          url: "https://example.org/rp-guide",
          snippet: "Helpful RP setup tips.",
        },
      ],
    });
  });

  it("enforces admin-only access on /api/ai/admin/settings and keeps API keys masked", async () => {
    const statusRes = await handleAiApiRequest(new Request("http://localhost:3000/api/ai/status"));
    expect(statusRes?.status).toBe(200);
    const statusJson = (await statusRes?.json()) as Record<string, unknown>;
    expect(statusJson["geminiConfigured"]).toBe(false);
    expect(statusJson["searchConfigured"]).toBe(false);

    // Unauthenticated -> 401
    verifyTokenMock.mockResolvedValueOnce(null);
    const unauthRes = await handleAiApiRequest(
      new Request("http://localhost:3000/api/ai/admin/settings"),
    );
    expect(unauthRes?.status).toBe(401);

    // Non-admin member -> 403
    verifyTokenMock.mockResolvedValueOnce({
      uid: "member-1",
      email: "regularmember@gmail.com",
      emailVerified: true,
    });
    const forbiddenRes = await handleAiApiRequest(
      new Request("http://localhost:3000/api/ai/admin/settings", {
        headers: { Authorization: "Bearer member-token" },
      }),
    );
    expect(forbiddenRes?.status).toBe(403);

    // Admin update -> 200 with write-only masked secret (never plaintext)
    verifyTokenMock.mockResolvedValue({
      uid: "dmwcA0f3bcZ7IAGIYgc9rpKmWi72",
      email: "michalmark496@gmail.com",
      emailVerified: true,
    });
    const putRes = await handleAiApiRequest(
      new Request("http://localhost:3000/api/ai/admin/settings", {
        method: "PUT",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gemini-3.1-flash-lite",
          searchProvider: "tavily",
          geminiApiKey: "AIzaSecretValue12345",
          searchApiKey: "tvly-secret-9876",
          memberHourlyLimit: 55,
        }),
      }),
    );
    expect(putRes?.status).toBe(200);
    const putBody = await putRes?.text();
    expect(putBody).not.toContain("AIzaSecretValue12345");
    expect(putBody).not.toContain("tvly-secret-9876");
    const parsedPut = JSON.parse(putBody ?? "{}") as {
      settings: { model: string; searchProvider: string; memberHourlyLimit: number };
      credentials: { geminiKeyMasked: string; searchKeyMasked: string };
    };
    expect(parsedPut.settings.model).toBe("gemini-3.1-flash-lite");
    expect(parsedPut.settings.searchProvider).toBe("tavily");
    expect(parsedPut.settings.memberHourlyLimit).toBe(55);
    expect(parsedPut.credentials.geminiKeyMasked).toBe("••••2345");
    expect(parsedPut.credentials.searchKeyMasked).toBe("••••9876");
  });

  it("restricts personal account tool access to verified signed-in caller UID only", async () => {
    process.env["GEMINI_API_KEY"] = "test-server-gemini-key";

    // Guest session: get_member_account_summary must NOT be registered in tool declarations
    const guestGenerateMock = vi.fn().mockResolvedValueOnce({
      text: "20,000 FC costs ₦6,000.",
      candidates: [{ content: { role: "model", parts: [{ text: "20,000 FC costs ₦6,000." }] } }],
    });

    const guestRes = await generateFreeCityAiReply({
      messages: [{ role: "user", content: "What is the price of 20,000 FC?" }],
      currentPath: "/",
      useWebSearch: false,
      user: null,
      userIdToken: null,
      clientIp: "127.0.0.1",
      aiClientOverride: { models: { generateContent: guestGenerateMock } } as never,
    });
    expect(guestRes).toMatchObject({
      ok: true,
      reply: "20,000 FC costs ₦6,000.",
      personalDataUsed: false,
    });
    const guestTools = guestGenerateMock.mock.calls[0]?.[0]?.config?.tools ?? [];
    const guestFnNames = guestTools.flatMap(
      (t: { functionDeclarations?: Array<{ name: string }> }) =>
        (t.functionDeclarations ?? []).map((f) => f.name),
    );
    expect(guestFnNames).not.toContain("get_member_account_summary");

    // Signed-in member: Gemini invokes get_member_account_summary -> queries ONLY caller uid
    isFirestoreAdminConfiguredMock.mockResolvedValue(true);
    firestoreGetDocMock.mockImplementation(async (col: string, id: string) => {
      if (col === "users" && id === "uid-caller-123") {
        return { uid: "uid-caller-123", email: "citizen@gmail.com", fullName: "Ayo Citizen" };
      }
      if (col === "discordConnections" && id === "uid-caller-123") {
        return {
          userId: "uid-caller-123",
          discordUserId: "9988",
          username: "ayoroleplay",
          guildStatus: "member",
        };
      }
      return null;
    });

    const memberGenerateMock = vi
      .fn()
      .mockResolvedValueOnce({
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                { functionCall: { name: "get_member_account_summary", args: { focus: "all" } } },
              ],
            },
          },
        ],
        functionCalls: [{ id: "fc-1", name: "get_member_account_summary", args: { focus: "all" } }],
      })
      .mockResolvedValueOnce({
        text: "Your Discord (@ayoroleplay) is connected and your VIP status is checked.",
        candidates: [],
      });

    const memberRes = await generateFreeCityAiReply({
      messages: [{ role: "user", content: "Check my VIP and Discord status" }],
      currentPath: "/dashboard",
      useWebSearch: false,
      user: { uid: "uid-caller-123", email: "citizen@gmail.com", emailVerified: true },
      userIdToken: "member-jwt",
      clientIp: "127.0.0.1",
      aiClientOverride: { models: { generateContent: memberGenerateMock } } as never,
    });

    expect(memberRes).toMatchObject({
      ok: true,
      personalDataUsed: true,
      reply: "Your Discord (@ayoroleplay) is connected and your VIP status is checked.",
    });
    expect(firestoreGetDocMock).toHaveBeenCalledWith("users", "uid-caller-123");
    expect(firestoreGetDocMock).toHaveBeenCalledWith("discordConnections", "uid-caller-123");
    expect(firestoreGetDocMock).toHaveBeenCalledWith("vipSubscriptions", "uid-caller-123");
  });

  it("renders floating bottom-left button, supports minimize/maximize/close, chat, sources, and clear", async () => {
    fetchAiPublicStatusMock.mockResolvedValue({
      enabled: true,
      model: "gemini-4-hydrogen",
      geminiConfigured: true,
      searchProvider: "tavily",
      searchConfigured: true,
      maintenanceMessage: "Paused",
      memberHourlyLimit: 40,
      guestHourlyLimit: 12,
      maxInputChars: 1500,
    });

    sendAiChatMessageMock.mockResolvedValueOnce({
      ok: true,
      reply: "**20,000 FC** costs **₦6,000** on the /dashboard/top-up page.",
      sources: [{ title: "Official Free City Hub", url: "https://freecity.example/docs" }],
      personalDataUsed: false,
      webSearchUsed: true,
      searchConfigured: true,
      model: "gemini-4-hydrogen",
      remainingQuota: 11,
    });

    renderWithQueryClient(<FreeCityAiWidget />);

    // Floating button present
    const openBtn = screen.getByRole("button", { name: "Open FREE CITY AI Assistant" });
    expect(openBtn).toBeInTheDocument();
    fireEvent.click(openBtn);

    // Chat dialog opens with welcome & suggested questions
    expect(screen.getByRole("dialog", { name: "FREE CITY AI Assistant" })).toBeInTheDocument();
    expect(screen.getByText(/guide to the entire Free City Story Hub/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "What is the price of 20,000 FC?" }),
    ).toBeInTheDocument();

    // Minimize & restore
    fireEvent.click(screen.getByRole("button", { name: "Minimize FREE CITY AI" }));
    expect(screen.getByText(/Minimized · Click to restore/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Minimized · Click to restore/i));

    // Maximize & restore
    fireEvent.click(screen.getByRole("button", { name: "Maximize FREE CITY AI" }));
    expect(screen.getByRole("button", { name: "Restore chat size" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore chat size" }));

    // Send suggested question using the live restored button
    fireEvent.click(screen.getByRole("button", { name: "What is the price of 20,000 FC?" }));

    await waitFor(() => {
      expect(screen.getByText("Official Free City Hub")).toBeInTheDocument();
    });
    expect(screen.getByText(/₦6,000/)).toBeInTheDocument();

    // Clear conversation resets back to welcome state
    fireEvent.click(screen.getByRole("button", { name: "Clear conversation" }));
    expect(screen.queryByText("Official Free City Hub")).not.toBeInTheDocument();

    // Close returns floating orb button
    fireEvent.click(screen.getByRole("button", { name: "Close FREE CITY AI" }));
    expect(screen.getByRole("button", { name: "Open FREE CITY AI Assistant" })).toBeInTheDocument();
  });

  it("renders AdminAiControlsCard with usage monitoring, model select, and write-only secret inputs", async () => {
    const adminUser = {
      uid: "dmwcA0f3bcZ7IAGIYgc9rpKmWi72",
      email: "michalmark496@gmail.com",
      emailVerified: true,
      getIdToken: vi.fn().mockResolvedValue("admin-jwt"),
    } as unknown as User;

    fetchAdminAiSettingsMock.mockResolvedValue({
      settings: {
        enabled: true,
        model: "gemini-4-hydrogen",
        searchProvider: "none",
        memberHourlyLimit: 40,
        guestHourlyLimit: 12,
        maxInputChars: 1500,
        maintenanceMessage: "Paused",
        updatedAt: null,
        updatedBy: null,
      },
      credentials: {
        geminiKeyConfigured: false,
        geminiKeySource: "none",
        geminiKeyMasked: null,
        searchKeyConfigured: false,
        searchKeySource: "none",
        searchKeyMasked: null,
        searchEngineIdConfigured: false,
        searchEngineIdMasked: null,
      },
      usage: {
        totalRequests: 7,
        memberRequests: 5,
        guestRequests: 2,
        searchRequests: 1,
        errorCount: 0,
        lastRequestAt: null,
      },
      persistenceMode: "runtime_memory",
    });

    renderWithQueryClient(<AdminAiControlsCard user={adminUser} />);

    await waitFor(() => {
      expect(screen.getByText("7")).toBeInTheDocument();
    });
    expect(screen.getByText("FREE CITY AI Controls (Admin Only)")).toBeInTheDocument();
    expect(screen.getByLabelText("Gemini AI Model")).toHaveValue("gemini-4-hydrogen");
    expect(screen.getByLabelText("Gemini API Key")).toHaveAttribute("type", "password");
  });
});
