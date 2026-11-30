import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { SiteHeader } from "@/components/site/SiteHeader";
import { DISCORD_INVITE_URL } from "@/lib/site-links";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      to,
      hash,
      children,
      ...props
    }: {
      to: string;
      hash?: string;
      children: ReactNode;
    }) => (
      <a href={hash ? `${to}#${hash}` : to} {...props}>
        {children}
      </a>
    ),
    useNavigate: () => mockNavigate,
    useRouter: () => ({ invalidate: vi.fn().mockResolvedValue(undefined) }),
    useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
      select({ location: { pathname: "/" } }),
  };
});

vi.mock("firebase/auth", () => ({
  browserLocalPersistence: {},
  browserSessionPersistence: {},
  createUserWithEmailAndPassword: vi.fn(),
  getRedirectResult: vi.fn().mockResolvedValue(null),
  onAuthStateChanged: vi.fn(() => vi.fn()),
  sendEmailVerification: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  setPersistence: vi.fn().mockResolvedValue(undefined),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn().mockResolvedValue(undefined),
  updateProfile: vi.fn(),
}));

const mockFetchDiscordConnection = vi.fn();
const mockUpdateMemberCustomProfile = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/firebase", () => ({
  auth: {
    currentUser: null,
    authStateReady: vi.fn().mockResolvedValue(undefined),
  },
  googleProvider: {},
  syncUserProfile: vi.fn().mockResolvedValue(undefined),
  fetchDiscordConnection: (...args: unknown[]) => mockFetchDiscordConnection(...args),
  fetchMemberPlayerIdentity: vi.fn().mockResolvedValue(null),
  fetchPublishedEvents: vi.fn().mockResolvedValue([]),
  formatFirestoreDate: vi.fn(() => "Nov 28, 2026"),
  isAdminUser: vi.fn(() => false),
  updateMemberCustomProfile: (...args: unknown[]) => mockUpdateMemberCustomProfile(...args),
}));

vi.mock("@/hooks/use-session-user", () => ({
  useSessionUser: () => ({ user: null, ready: true }),
}));

vi.mock("@/hooks/use-member-profile", () => ({
  profileInitials: (name: string) => name.slice(0, 2).toUpperCase(),
  useMemberProfile: () => ({
    isPending: false,
    isError: false,
    data: {
      uid: "fc-uid-999",
      email: "player@gmail.com",
      fullName: "Nora Skyline",
      avatarUrl: "https://lh3.googleusercontent.com/gmail-photo-should-not-appear",
      aboutMe: "Chief pilot in Downtown Free City.",
      bannerTheme: "coastal_skyline",
    },
    refetch: vi.fn(),
  }),
}));

vi.mock("@/lib/badges-client", () => ({
  fetchResolvedMemberIdentity: vi.fn().mockResolvedValue({
    roleId: "citizen",
    roleLabel: "Citizen",
    membershipStatus: "Verified Citizen",
    emailVerified: true,
    awardedBadges: [],
  }),
}));

vi.mock("@/components/site/DiscordPanel", () => ({
  DiscordPanel: () => <div data-testid="discord-panel-stub" />,
}));

const { Route: HomeRoute } = await import("@/routes/index");
const { Route: LoginRoute } = await import("@/routes/login");
const { Route: ProfileRoute } = await import("@/routes/_authenticated/dashboard/profile");

describe("Free City Latest Redesign UI & Mobile Browser Guarantees", () => {
  it("keeps mobile header as a normal website with top-left hamburger drawer and zero bottom nav bars", () => {
    const { container } = render(<SiteHeader />);

    const hamburger = screen.getByRole("button", { name: /open menu/i });
    expect(hamburger).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /free city/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /join free city discord/i })).toHaveAttribute(
      "href",
      DISCORD_INVITE_URL,
    );

    // Explicitly assert NO fixed bottom app-style tab bar exists
    expect(screen.queryByRole("navigation", { name: /bottom/i })).toBeNull();
    expect(container.querySelector('[class*="bottom-0"][class*="fixed"]')).toBeNull();
    expect(screen.queryByText(/^Shorts$/i)).toBeNull();
    expect(screen.queryByText(/^Nexora$/i)).toBeNull();
  });

  it("renders redesigned public homepage with WELCOME TO FREE CITY, auth buttons, and organization stats", () => {
    const Home = HomeRoute.options.component!;
    render(<Home />);

    expect(screen.getByRole("heading", { name: /welcome to\s+free city/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^sign in$/i })).toHaveAttribute("href", "/login");
    const createAccountLinks = screen.getAllByRole("link", { name: /create account/i });
    expect(createAccountLinks.length).toBeGreaterThanOrEqual(2);
    createAccountLinks.forEach((link) => expect(link).toHaveAttribute("href", "/login#signup"));
    expect(screen.getByRole("link", { name: /connect with discord/i })).toHaveAttribute(
      "href",
      "/login#discord",
    );
    expect(screen.getByText(/official server rules/i)).toBeInTheDocument();
    expect(screen.getByText(/latest announcements/i)).toBeInTheDocument();
    expect(screen.getByText(/upcoming events/i)).toBeInTheDocument();
  });

  it("renders Authentication portal with Sign In / Create Account tabs, Google & Discord options, password toggle, Remember me, and Forgot password", () => {
    const Login = LoginRoute.options.component!;
    render(<Login />);

    expect(screen.getByRole("button", { name: /continue with google/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /continue with discord/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/remember me on this device/i)).toBeInTheDocument();

    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;
    expect(passwordInput.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: /show password/i }));
    expect(passwordInput.type).toBe("text");

    fireEvent.click(screen.getByRole("tab", { name: /create account/i }));
    expect(screen.getByLabelText(/^display name$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^confirm password$/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /^sign in$/i }));
    fireEvent.click(screen.getByRole("button", { name: /forgot password\?/i }));
    expect(screen.getByRole("button", { name: /send password reset email/i })).toBeInTheDocument();
  });

  it("prioritizes Discord avatar over Gmail photoURL on My Profile and omits follower/following counts", async () => {
    mockFetchDiscordConnection.mockResolvedValue({
      discordUserId: "9988776655",
      username: "norapilot",
      globalName: "Nora Pilot",
      avatarUrl: "https://cdn.discordapp.com/avatars/9988776655/custom_discord.png",
      guildStatus: "member",
    });

    const mockUser = {
      uid: "fc-uid-999",
      email: "player@gmail.com",
      displayName: "Nora Skyline",
      photoURL: "https://lh3.googleusercontent.com/gmail-photo-should-not-appear",
      emailVerified: true,
      metadata: { creationTime: "2026-01-01T00:00:00Z" },
    } as unknown as User;

    vi.spyOn(ProfileRoute, "useRouteContext").mockReturnValue({
      user: mockUser,
    } as ReturnType<typeof ProfileRoute.useRouteContext>);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const ProfilePage = ProfileRoute.options.component!;

    render(
      <QueryClientProvider client={queryClient}>
        <ProfilePage />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      const avatarImg = screen.getByAltText(/discord profile picture/i) as HTMLImageElement;
      expect(avatarImg.src).toContain("cdn.discordapp.com/avatars/9988776655/custom_discord.png");
    });

    // Never render Gmail photoURL on ProfilePage
    expect(screen.queryByRole("img", { name: /nora skyline/i })).toBeNull();
    // No followers / following social metrics
    expect(screen.queryByText(/followers/i)).toBeNull();
    expect(screen.queryByText(/following/i)).toBeNull();

    // About Me & Free City Unique ID are visible
    expect(screen.getByText(/chief pilot in downtown free city/i)).toBeInTheDocument();
    expect(screen.getByText("fc-uid-999")).toBeInTheDocument();
  });

  it("shows exact domain with Copy button on auth/unauthorized-domain and recovery actions on auth/popup-blocked", async () => {
    const { signInWithPopup, signInWithRedirect } = await import("firebase/auth");
    const mockPopup = vi.mocked(signInWithPopup);
    const mockRedirect = vi.mocked(signInWithRedirect);
    const Login = LoginRoute.options.component!;

    mockPopup.mockRejectedValueOnce({ code: "auth/unauthorized-domain" });
    render(<Login />);

    fireEvent.click(screen.getByRole("button", { name: /continue with google/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /copy domain/i })).toBeInTheDocument();
    });

    // Social auth error box should render above the Email Address input for mobile visibility
    const alertEl = screen.getByRole("alert");
    const emailInput = screen.getByLabelText(/email address/i);
    expect(
      alertEl.compareDocumentPosition(emailInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    mockPopup.mockRejectedValueOnce({ code: "auth/popup-blocked" });
    fireEvent.click(screen.getByRole("button", { name: /continue with google/i }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /open portal in new tab/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /try redirect sign-in/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /try redirect sign-in/i }));
    await waitFor(() => {
      expect(mockRedirect).toHaveBeenCalledTimes(1);
    });
  });
});
