import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const firebaseState: {
  currentUser: User | null;
  authCallbacks: Array<(user: User | null) => void>;
} = {
  currentUser: null,
  authCallbacks: [],
};

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, cb: (user: User | null) => void) => {
    firebaseState.authCallbacks.push(cb);
    return () => {
      firebaseState.authCallbacks = firebaseState.authCallbacks.filter((fn) => fn !== cb);
    };
  },
}));

vi.mock("@/lib/firebase", () => ({
  auth: {
    get currentUser() {
      return firebaseState.currentUser;
    },
  },
}));

vi.mock("@/lib/ai-client", () => ({
  fetchAiPublicStatus: vi.fn().mockResolvedValue({
    enabled: true,
    model: "gemini-4-hydrogen",
    geminiConfigured: true,
    searchProvider: "none",
    searchConfigured: false,
    maintenanceMessage: "Paused",
    memberHourlyLimit: 40,
    guestHourlyLimit: 12,
    maxInputChars: 1500,
  }),
  sendAiChatMessage: vi.fn(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      to,
      children,
      activeOptions: _activeOptions,
      ...props
    }: {
      to: string;
      children: ReactNode;
      activeOptions?: unknown;
    }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
    useRouterState: ({
      select,
    }: {
      select: (state: { location: { pathname: string } }) => unknown;
    }) => select({ location: { pathname: "/" } }),
  };
});

const { CityBackground } = await import("@/components/site/CityBackground");
const { SiteHeader } = await import("@/components/site/SiteHeader");
const { SiteFooter } = await import("@/components/site/SiteFooter");
const { FreeCityAiWidget } = await import("@/components/ai/FreeCityAiWidget");

function AppShellTree({ queryClient }: { queryClient: QueryClient }) {
  return (
    <QueryClientProvider client={queryClient}>
      <CityBackground />
      <SiteHeader />
      <main>Free City</main>
      <SiteFooter />
      <FreeCityAiWidget />
    </QueryClientProvider>
  );
}

describe("SSR hydration and root shell script safety", () => {
  beforeEach(() => {
    firebaseState.currentUser = null;
    firebaseState.authCallbacks = [];
    window.localStorage.clear();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("does not render any <script> tags inside React JSX in src/routes/__root.tsx", () => {
    const rootSource = readFileSync(resolve(process.cwd(), "src/routes/__root.tsx"), "utf8");
    expect(rootSource).not.toMatch(/<script[\s>]/i);
    expect(rootSource).not.toContain("dangerouslySetInnerHTML");
  });

  it("hydrates SSR markup cleanly without mismatches even when auth.currentUser and localStorage exist on client", async () => {
    // 1. Server render (auth.currentUser is null on SSR)
    firebaseState.currentUser = null;
    const ssrQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ssrHtml = renderToString(<AppShellTree queryClient={ssrQueryClient} />);

    // 2. Client environment before hydration: Firebase user restored & chat stored in localStorage
    firebaseState.currentUser = {
      uid: "member-hydrate-1",
      email: "member@gmail.com",
      emailVerified: true,
    } as unknown as User;

    window.localStorage.setItem(
      "freecity_ai_chat_v1_member-hydrate-1",
      JSON.stringify([
        {
          id: "u1",
          role: "user",
          content: "Saved question from previous session",
          createdAt: "2026-11-28T10:00:00.000Z",
        },
      ]),
    );

    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    const recoverableErrors: unknown[] = [];
    const clientQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(container, <AppShellTree queryClient={clientQueryClient} />, {
        onRecoverableError: (err) => {
          recoverableErrors.push(err);
        },
      });
    });

    expect(recoverableErrors).toHaveLength(0);

    // After useEffect runs, signed-in session state updates to Dashboard / member mode cleanly
    await waitFor(() => {
      expect(container.textContent).toContain("Dashboard");
    });

    await act(async () => {
      root?.unmount();
    });
  });
});
