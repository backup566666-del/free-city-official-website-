import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from "firebase/auth";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import chopperArtwork from "@/assets/images/freecity_hero_chopper_1795942595685.jpg";
import freeCityEmblem from "@/assets/images/freecity_logo_emblem_1795942597308.jpg";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import { GoogleButton } from "@/components/site/GoogleButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DEFAULT_FIREBASE_AUTH_DOMAIN,
  isSameOriginAuthProxyActive,
  probeDefaultFirebaseAuthReachable,
  setSameOriginAuthProxyActive,
  syncAuthDomainOnLoad,
} from "@/lib/auth-domain";
import {
  auth,
  bootstrapMemberAccountOnServer,
  googleProvider,
  syncUserProfile,
} from "@/lib/firebase";
import { fetchRbacMe } from "@/lib/rbac-client";
import { cn } from "@/lib/utils";

const CONNECT_DISCORD_FLAG_KEY = "fc_connect_discord_after_login";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign In & Create Account — Free City Organization" },
      {
        name: "description",
        content:
          "Sign in or create your Free City Organization citizen account via Google, Discord linking, or verified email.",
      },
      { property: "og:title", content: "Sign In — Free City Organization" },
      {
        property: "og:description",
        content:
          "Access your Free City Organization member portal with Google, Discord, or email authentication.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LoginPage,
});

function getAuthErrorCode(err: unknown): string {
  if (err && typeof err === "object" && "code" in err) {
    return String((err as { code: unknown }).code);
  }
  return "";
}

function formatAuthError(
  err: unknown,
  providerHint: "google" | "discord" | "email" | "reset" = "email",
): string {
  const code = getAuthErrorCode(err);
  if (code) {
    switch (code) {
      case "auth/popup-closed-by-user":
      case "auth/cancelled-popup-request":
        return "Sign-in popup was cancelled. Please try again, or open the portal in a new tab.";
      case "auth/popup-blocked":
        return "Your browser blocked the sign-in popup. Open the portal in a new tab or use Redirect Sign-In below.";
      case "auth/internal-error":
        return "Google sign-in popup could not complete inside this embedded window. Open the portal in a new tab or try Redirect Sign-In below.";
      case "auth/web-storage-unsupported":
        return "Browser storage is blocked in this embedded frame. Open the portal in a new browser tab to sign in.";
      case "auth/unauthorized-domain": {
        const host = typeof window !== "undefined" ? window.location.hostname : "";
        return host
          ? `This domain (${host}) is not authorized for Firebase sign-in yet. Add it under Firebase Console → Authentication → Settings → Authorized domains.`
          : "This domain is not authorized for Firebase sign-in yet. Add it under Firebase Console → Authentication → Settings → Authorized domains.";
      }
      case "auth/app-not-authorized":
      case "auth/invalid-api-key":
        return "Sign-in is temporarily unavailable from this address. Please open the official Free City portal or try again later.";
      case "auth/account-exists-with-different-credential":
        return "An account with this email already exists using a different sign-in method. Sign in with that method first.";
      case "auth/user-disabled":
        return "This account has been disabled. Please contact Free City support.";
      case "auth/invalid-email":
        return "Please enter a valid email address.";
      case "auth/operation-not-allowed":
        if (providerHint === "google" || providerHint === "discord") {
          return "Google sign-in is temporarily unavailable. Please try another sign-in option or check back shortly.";
        }
        return "Email sign-in is temporarily unavailable. Please try Continue with Google above.";
      case "auth/email-already-in-use":
        return "An account with this email already exists. Try signing in or use Forgot Password.";
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
        return "Incorrect email or password. If you registered on the previous Free City backend with email/password, use Create Account below to re-establish your credentials on the new portal, or sign in with Google.";
      case "auth/weak-password":
        return "Password must be at least 6 characters long.";
      case "auth/too-many-requests":
        return "Too many login attempts. Please wait a moment and try again.";
      case "auth/network-request-failed":
        return "Network error while contacting authentication servers. Check your connection and try again.";
      default:
        break;
    }
  }
  return err instanceof Error && err.message
    ? err.message
    : "Authentication didn't complete. Please try again.";
}

function LoginPage() {
  const navigate = useNavigate();
  const router = useRouter();

  const [mode, setMode] = useState<"signin" | "signup" | "reset">("signin");
  const [discordIntent, setDiscordIntent] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const signingInRef = useRef(false);
  const [busyProvider, setBusyProvider] = useState<"google" | "discord" | "email" | "reset" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [lastErrorSource, setLastErrorSource] = useState<"social" | "email" | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [copiedRedirectUri, setCopiedRedirectUri] = useState(false);
  const [authHandlerBlocked, setAuthHandlerBlocked] = useState(false);
  const [sameOriginProxy, setSameOriginProxy] = useState(false);
  const [popupBlockedInFrame, setPopupBlockedInFrame] = useState(false);
  const [suggestAccountMigration, setSuggestAccountMigration] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const hasDiscordIntentInUrl = () => {
    if (typeof window === "undefined") return false;
    const hash = window.location.hash.replace(/^#/, "").toLowerCase();
    const params = new URLSearchParams(window.location.search);
    return hash === "discord" || params.get("intent")?.toLowerCase() === "discord";
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash.replace(/^#/, "").toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const paramMode = params.get("mode")?.toLowerCase();
    const paramIntent = params.get("intent")?.toLowerCase();

    if (hash === "signup" || paramMode === "signup") {
      setMode("signup");
    } else if (hash === "reset" || paramMode === "reset") {
      setMode("reset");
    }
    if (hash === "discord" || paramIntent === "discord") {
      setDiscordIntent(true);
    }

    syncAuthDomainOnLoad(auth);
    setSameOriginProxy(isSameOriginAuthProxyActive(auth));

    let mounted = true;
    void probeDefaultFirebaseAuthReachable().then((reachable) => {
      if (mounted && !reachable) {
        setAuthHandlerBlocked(true);
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  // Keep Firebase Auth persistence synchronized with the "Remember me" toggle before click events.
  useEffect(() => {
    if (typeof setPersistence !== "function") return;
    void setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence,
    ).catch(() => {
      // Non-blocking fallback when browser storage restricts persistence changes.
    });
  }, [rememberMe]);

  // Complete any pending signInWithRedirect return flow and navigate already signed-in users.
  useEffect(() => {
    let active = true;

    const redirectToDashboard = async () => {
      if ((discordIntent || hasDiscordIntentInUrl()) && typeof window !== "undefined") {
        window.sessionStorage.setItem(CONNECT_DISCORD_FLAG_KEY, "1");
      }
      const cur = auth.currentUser;
      let target: "/dashboard" | "/project-team" | "/admin" = "/dashboard";
      if (cur) {
        try {
          const rbac = await fetchRbacMe(cur);
          if (!rbac.memberDashboardAllowed && rbac.projectTeamDashboardAllowed) {
            target = "/project-team";
          } else if (!rbac.memberDashboardAllowed && rbac.adminDashboardAllowed) {
            target = "/admin";
          }
        } catch {
          target = "/dashboard";
        }
      }
      navigate({ to: target, replace: true });
    };

    const handleRedirectAndSession = async () => {
      if (typeof getRedirectResult === "function") {
        try {
          const result = await getRedirectResult(auth);
          if (active && result?.user) {
            signingInRef.current = true;
            try {
              await Promise.all([
                syncUserProfile(result.user),
                bootstrapMemberAccountOnServer(result.user),
              ]);
            } catch {
              // Profile sync is retried inside the dashboard.
            }
            await router.invalidate();
            if (active) {
              void redirectToDashboard();
            }
            return;
          }
        } catch (err) {
          if (active) {
            const code = getAuthErrorCode(err);
            if (code === "auth/unauthorized-domain") {
              const host =
                typeof window !== "undefined" && window.location.hostname
                  ? window.location.hostname
                  : "localhost";
              setUnauthorizedDomain(host);
              setCopiedDomain(false);
            }
            const message = formatAuthError(err, "google");
            setLastErrorSource("social");
            setError(message);
            toast.error(message);
          }
        }
      }

      if (typeof auth.authStateReady === "function") {
        await auth.authStateReady();
      }
      if (active && auth.currentUser && !signingInRef.current) {
        void redirectToDashboard();
      }
    };

    void handleRedirectAndSession();

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (active && firebaseUser && !signingInRef.current) {
        void redirectToDashboard();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [discordIntent, navigate, router]);

  async function applySessionPersistence() {
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    } catch {
      // Non-blocking fallback when browser storage restricts persistence changes.
    }
  }

  function handleAuthFailure(err: unknown, providerKey: "google" | "discord" | "email" | "reset") {
    const code = getAuthErrorCode(err);
    const inIframe = typeof window !== "undefined" && window.self !== window.top;
    if (code === "auth/unauthorized-domain") {
      const host =
        typeof window !== "undefined" && window.location.hostname
          ? window.location.hostname
          : "localhost";
      setUnauthorizedDomain(host);
      setCopiedDomain(false);
    } else {
      setUnauthorizedDomain(null);
    }
    if (
      code === "auth/popup-blocked" ||
      (inIframe &&
        (code === "auth/internal-error" ||
          code === "auth/web-storage-unsupported" ||
          code === "auth/cancelled-popup-request" ||
          code === "auth/popup-closed-by-user"))
    ) {
      setPopupBlockedInFrame(true);
    }
    if (
      (providerKey === "google" || providerKey === "discord") &&
      (code === "auth/popup-closed-by-user" ||
        code === "auth/network-request-failed" ||
        code === "auth/internal-error")
    ) {
      void probeDefaultFirebaseAuthReachable().then((reachable) => {
        if (!reachable) {
          setAuthHandlerBlocked(true);
        }
      });
    }
    const message = formatAuthError(err, providerKey);
    setSuggestAccountMigration(
      providerKey === "email" &&
        mode === "signin" &&
        (code === "auth/invalid-credential" ||
          code === "auth/user-not-found" ||
          code === "auth/wrong-password"),
    );
    setLastErrorSource(providerKey === "google" || providerKey === "discord" ? "social" : "email");
    setError(message);
    toast.error(message);
  }

  async function handleCopyDomain() {
    if (!unauthorizedDomain || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(unauthorizedDomain);
      setCopiedDomain(true);
      toast.success(`Copied ${unauthorizedDomain}`);
    } catch {
      toast.error("Could not copy domain to clipboard.");
    }
  }

  async function handleCopyProxyRedirectUri() {
    if (typeof window === "undefined" || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    const redirectUri = `${window.location.origin}/__/auth/handler`;
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedRedirectUri(true);
      toast.success(`Copied ${redirectUri}`);
    } catch {
      toast.error("Could not copy redirect URI to clipboard.");
    }
  }

  function handleToggleSameOriginProxy(nextEnabled: boolean) {
    const nextDomain = setSameOriginAuthProxyActive(auth, nextEnabled);
    setSameOriginProxy(nextEnabled);
    setCopiedRedirectUri(false);
    setError(null);
    setStatusMessage(
      nextEnabled
        ? `Same-origin Google Auth proxy enabled (${nextDomain}). Tap Continue with Google above to sign in.`
        : `Switched back to default Firebase Auth domain (${nextDomain}).`,
    );
  }

  async function handleGoogle(connectDiscordAfter = false) {
    setError(null);
    setLastErrorSource(null);
    setUnauthorizedDomain(null);
    setPopupBlockedInFrame(false);
    setStatusMessage(null);
    const providerKey = connectDiscordAfter ? "discord" : "google";
    setBusyProvider(providerKey);
    signingInRef.current = true;

    const wantsDiscord = connectDiscordAfter || discordIntent || hasDiscordIntentInUrl();
    if (wantsDiscord && typeof window !== "undefined") {
      window.sessionStorage.setItem(CONNECT_DISCORD_FLAG_KEY, "1");
    }

    try {
      // Call signInWithPopup synchronously before any await so mobile and desktop browsers
      // preserve the user-gesture activation needed to open the OAuth popup.
      const credential = await signInWithPopup(auth, googleProvider);
      try {
        await Promise.all([
          syncUserProfile(credential.user),
          bootstrapMemberAccountOnServer(credential.user),
        ]);
      } catch {
        // Profile sync is retried inside the dashboard so transient Firestore errors never block sign-in.
      }
      await router.invalidate();
      let postLoginTarget: "/dashboard" | "/project-team" | "/admin" = "/dashboard";
      try {
        const rbac = await fetchRbacMe(credential.user);
        if (!rbac.memberDashboardAllowed && rbac.projectTeamDashboardAllowed) {
          postLoginTarget = "/project-team";
        } else if (!rbac.memberDashboardAllowed && rbac.adminDashboardAllowed) {
          postLoginTarget = "/admin";
        }
      } catch {
        postLoginTarget = "/dashboard";
      }
      navigate({ to: postLoginTarget, replace: true });
    } catch (err) {
      signingInRef.current = false;
      if (connectDiscordAfter && !discordIntent && typeof window !== "undefined") {
        window.sessionStorage.removeItem(CONNECT_DISCORD_FLAG_KEY);
      }
      handleAuthFailure(err, providerKey);
      setBusyProvider(null);
    }
  }

  async function handleGoogleRedirect() {
    setError(null);
    setLastErrorSource(null);
    setUnauthorizedDomain(null);
    setPopupBlockedInFrame(false);
    setBusyProvider("google");
    if ((discordIntent || hasDiscordIntentInUrl()) && typeof window !== "undefined") {
      window.sessionStorage.setItem(CONNECT_DISCORD_FLAG_KEY, "1");
    }
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      handleAuthFailure(err, "google");
      setBusyProvider(null);
    }
  }

  async function handleEmailSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLastErrorSource(null);
    setUnauthorizedDomain(null);
    setPopupBlockedInFrame(false);
    setStatusMessage(null);

    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      setLastErrorSource("email");
      setError("Please enter your email address.");
      return;
    }

    if (mode === "reset") {
      setBusyProvider("reset");
      try {
        await sendPasswordResetEmail(auth, normalizedEmail);
        setStatusMessage(
          `Password reset link sent to ${normalizedEmail}. Check your inbox and spam folder.`,
        );
        toast.success("Password reset email sent.");
      } catch (err) {
        handleAuthFailure(err, "reset");
      } finally {
        setBusyProvider(null);
      }
      return;
    }

    if (password.length < 6) {
      setLastErrorSource("email");
      setError("Password must be at least 6 characters.");
      return;
    }

    if (mode === "signup") {
      if (!fullName.trim()) {
        setLastErrorSource("email");
        setError("Please enter your citizen or display name.");
        return;
      }
      if (password !== confirmPassword) {
        setLastErrorSource("email");
        setError("Passwords do not match.");
        return;
      }
    }

    setBusyProvider("email");
    signingInRef.current = true;
    try {
      await applySessionPersistence();
      if (mode === "signup") {
        const credential = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
        const trimmedName = fullName.trim();
        await updateProfile(credential.user, { displayName: trimmedName });
        try {
          await Promise.all([
            syncUserProfile(credential.user),
            bootstrapMemberAccountOnServer(credential.user, { fullName: trimmedName }),
          ]);
        } catch {
          // Profile sync is retried inside the dashboard.
        }
        try {
          await sendEmailVerification(credential.user);
          toast.success("Account created! Check your email for your verification link.");
        } catch {
          toast.info("Account created. You can send a verification email inside your dashboard.");
        }
      } else {
        const credential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
        try {
          await Promise.all([
            syncUserProfile(credential.user),
            bootstrapMemberAccountOnServer(credential.user),
          ]);
        } catch {
          // Profile sync is retried inside the dashboard.
        }
      }
      if ((discordIntent || hasDiscordIntentInUrl()) && typeof window !== "undefined") {
        window.sessionStorage.setItem(CONNECT_DISCORD_FLAG_KEY, "1");
      }
      await router.invalidate();
      let postEmailTarget: "/dashboard" | "/project-team" | "/admin" = "/dashboard";
      if (auth.currentUser) {
        try {
          const rbac = await fetchRbacMe(auth.currentUser);
          if (!rbac.memberDashboardAllowed && rbac.projectTeamDashboardAllowed) {
            postEmailTarget = "/project-team";
          } else if (!rbac.memberDashboardAllowed && rbac.adminDashboardAllowed) {
            postEmailTarget = "/admin";
          }
        } catch {
          postEmailTarget = "/dashboard";
        }
      }
      navigate({ to: postEmailTarget, replace: true });
    } catch (err) {
      signingInRef.current = false;
      handleAuthFailure(err, "email");
      setBusyProvider(null);
    }
  }

  function renderErrorAlert() {
    if (!error) return null;
    return (
      <div
        role="alert"
        className="space-y-2.5 rounded-xl border border-destructive/45 bg-destructive/15 px-3.5 py-2.5 text-xs leading-relaxed text-red-200"
      >
        <p>{error}</p>
        {unauthorizedDomain && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5">
            <code className="break-all font-mono text-[11px] text-white">{unauthorizedDomain}</code>
            <button
              type="button"
              onClick={() => void handleCopyDomain()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-electric/50 bg-electric/15 px-2.5 py-1 text-[11px] font-semibold text-electric transition-colors hover:bg-electric/25"
            >
              {copiedDomain ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedDomain ? "Copied domain" : "Copy domain"}
            </button>
          </div>
        )}
        {popupBlockedInFrame && (
          <div className="flex flex-wrap gap-2 pt-0.5">
            <a
              href={typeof window !== "undefined" ? window.location.href : "/login"}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-electric/50 bg-electric/15 px-3 py-1.5 text-[11px] font-semibold text-electric transition-colors hover:bg-electric/25"
            >
              <ExternalLink className="h-3 w-3" />
              Open Portal in New Tab
            </a>
            <button
              type="button"
              onClick={() => void handleGoogleRedirect()}
              disabled={busyProvider !== null}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
            >
              Try Redirect Sign-In
            </button>
          </div>
        )}
        {suggestAccountMigration && mode === "signin" && (
          <div className="flex flex-wrap gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
                setSuggestAccountMigration(false);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gold/50 bg-gold/15 px-3 py-1.5 text-[11px] font-semibold text-gold transition-colors hover:bg-gold/25"
            >
              Re-register on New Portal
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("reset");
                setError(null);
                setSuggestAccountMigration(false);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-white/20"
            >
              Reset Password
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-6xl px-4 pb-20 pt-24 sm:px-6 md:px-8 md:pb-28 md:pt-32">
      <div className="grid gap-8 lg:grid-cols-[1.05fr_1fr] lg:items-stretch">
        {/* Left Cinematic Free City Showcase Panel (Desktop + Tablet Banner) */}
        <div className="glass-obsidian relative flex flex-col justify-between overflow-hidden rounded-3xl border border-neon/35 p-6 sm:p-8 md:p-10">
          {!heroImgFailed ? (
            <img
              src={chopperArtwork}
              alt="Free City helicopter soaring above illuminated night skyline"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
            />
          ) : (
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_20%,_rgba(168,85,247,0.35),_#06040b_75%)]" />
          )}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06040b] via-[#06040b]/78 to-[#06040b]/45"
          />

          <div className="relative z-10 flex items-center gap-3">
            <img
              src={freeCityEmblem}
              alt="Free City Organization crest"
              width={44}
              height={44}
              className="h-11 w-11 rounded-xl border border-gold/50 object-cover shadow-gold"
            />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.34em] text-gold">
                Free City Organization
              </p>
              <p className="font-display text-lg font-black uppercase tracking-[0.2em] text-foreground">
                Citizen Portal
              </p>
            </div>
          </div>

          <div className="relative z-10 mt-10 space-y-5 lg:mt-20">
            <h1 className="hero-title text-balance font-display text-4xl font-black uppercase leading-[0.9] text-foreground sm:text-5xl">
              Enter the <span className="text-gradient-neon">Night City</span>
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-zinc-200 sm:text-base">
              Access your member dossier, link your Discord profile, manage applications, unlock
              official VIP Titans tiers, and track FC transactions in one secure portal.
            </p>

            <ul className="grid gap-3 border-t border-white/15 pt-5 text-xs text-zinc-200 sm:grid-cols-2">
              <li className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-electric" />
                <span>Verified Account Security</span>
              </li>
              <li className="flex items-center gap-2.5">
                <DiscordIcon className="h-4 w-4 shrink-0 text-neon" />
                <span>Discord Community &amp; Role Sync</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 shrink-0 text-gold" />
                <span>27 Citizen &amp; Staff Badges</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>Account Email Verification</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Right Interactive Obsidian Authentication Card */}
        <div className="glass-obsidian flex flex-col justify-between rounded-3xl border border-white/15 p-6 sm:p-8 md:p-10">
          <div>
            {/* Mode Switch Tabs */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-black/40 p-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signin"}
                onClick={() => {
                  setMode("signin");
                  setError(null);
                  setUnauthorizedDomain(null);
                  setPopupBlockedInFrame(false);
                  setStatusMessage(null);
                }}
                className={cn(
                  "min-h-[42px] cursor-pointer rounded-xl px-4 text-xs font-extrabold uppercase tracking-[0.18em] transition-all",
                  mode === "signin"
                    ? "bg-gradient-neon text-primary-foreground shadow-neon"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signup"}
                onClick={() => {
                  setMode("signup");
                  setError(null);
                  setUnauthorizedDomain(null);
                  setPopupBlockedInFrame(false);
                  setStatusMessage(null);
                }}
                className={cn(
                  "min-h-[42px] cursor-pointer rounded-xl px-4 text-xs font-extrabold uppercase tracking-[0.18em] transition-all",
                  mode === "signup"
                    ? "bg-gradient-gold text-zinc-950 shadow-gold"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Create Account
              </button>
            </div>

            <div className="mt-6">
              <h2 className="font-display text-3xl font-black uppercase tracking-wide text-foreground">
                {mode === "signup"
                  ? "Create Citizen Account"
                  : mode === "reset"
                    ? "Reset Your Password"
                    : "Welcome Back, Citizen"}
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {mode === "signup"
                  ? "Register with email & verify your inbox, or continue instantly with Google."
                  : mode === "reset"
                    ? "Enter the email linked to your Free City account and we will send a reset link."
                    : "Sign in with Google, Discord-linked access, or your verified email credentials."}
              </p>
            </div>

            {/* Social / OAuth Sign-In Row */}
            <div className="mt-6 space-y-3">
              <GoogleButton
                onClick={() => void handleGoogle(false)}
                disabled={busyProvider !== null}
              >
                {busyProvider === "google" ? "Signing in with Google…" : "Continue with Google"}
              </GoogleButton>

              <button
                type="button"
                onClick={() => void handleGoogle(true)}
                disabled={busyProvider !== null}
                className="flex h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border border-indigo-400/50 bg-[#5865F2]/20 px-4 text-sm font-semibold text-white transition-all hover:border-indigo-300/80 hover:bg-[#5865F2]/35 hover:shadow-electric disabled:cursor-wait disabled:opacity-60"
              >
                <DiscordIcon className="h-4 w-4 text-indigo-300" />
                <span>
                  {busyProvider === "discord"
                    ? "Opening Free City Discord Link…"
                    : "Continue with Discord"}
                </span>
              </button>
              <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
                Discord linking signs you into Free City first, then opens your Discord OAuth
                authorization inside the portal.
              </p>

              {lastErrorSource === "social" && renderErrorAlert()}

              {(authHandlerBlocked || sameOriginProxy) && (
                <div className="space-y-2 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-100">
                  <p className="font-semibold text-amber-200">
                    {sameOriginProxy
                      ? "Same-Origin Auth Proxy Active"
                      : "Mobile / Network Block Detected (ERR_QUIC_PROTOCOL_ERROR)"}
                  </p>
                  <p className="text-[11px] text-zinc-200">
                    {sameOriginProxy
                      ? `Google sign-in is routing through ${typeof window !== "undefined" ? window.location.host : "this server"}/__/auth/handler instead of ${DEFAULT_FIREBASE_AUTH_DOMAIN}. Make sure this redirect URI is added in Google Cloud OAuth Client if prompted with redirect_uri_mismatch.`
                      : `Your browser could not reach ${DEFAULT_FIREBASE_AUTH_DOMAIN} directly (common on mobile 4G/4.5G networks due to HTTP/3 QUIC). You can switch to this site's built-in auth proxy, disable QUIC in Chrome, or sign in with Email below.`}
                  </p>
                  {typeof window !== "undefined" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5">
                      <code className="break-all font-mono text-[10px] text-zinc-100">
                        {`${window.location.origin}/__/auth/handler`}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyProxyRedirectUri()}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-electric/50 bg-electric/15 px-2 py-1 text-[10px] font-semibold text-electric transition-colors hover:bg-electric/25"
                      >
                        {copiedRedirectUri ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedRedirectUri ? "Copied URI" : "Copy redirect URI"}
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleSameOriginProxy(!sameOriginProxy)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300/50 bg-amber-400/20 px-3 py-1.5 text-[11px] font-semibold text-amber-100 transition-colors hover:bg-amber-400/30"
                    >
                      {sameOriginProxy
                        ? "Switch Back to Default Auth"
                        : "Use Same-Origin Auth Proxy"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="my-6 flex items-center gap-3">
              <span className="h-px flex-1 bg-white/12" />
              <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-muted-foreground">
                Or Email Authentication
              </span>
              <span className="h-px flex-1 bg-white/12" />
            </div>

            {/* Email & Password Form */}
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              {mode === "signup" && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-fullname">Display Name</Label>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="auth-fullname"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Jordan Vega"
                      className="pl-10"
                      autoComplete="name"
                      required
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="auth-email">Email Address</Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="citizen@freecity.org"
                    className="pl-10"
                    autoComplete="email"
                    required
                  />
                </div>
              </div>

              {mode !== "reset" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="auth-password">Password</Label>
                    {mode === "signin" && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode("reset");
                          setError(null);
                          setUnauthorizedDomain(null);
                          setPopupBlockedInFrame(false);
                          setStatusMessage(null);
                        }}
                        className="cursor-pointer text-xs font-semibold text-electric underline-offset-4 hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="auth-password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="pl-10 pr-11"
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      minLength={6}
                      required
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === "signup" && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-confirm-password">Confirm Password</Label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="auth-confirm-password"
                      type={showConfirmPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm your password"
                      className="pl-10 pr-11"
                      autoComplete="new-password"
                      minLength={6}
                      required
                    />
                    <button
                      type="button"
                      aria-label={
                        showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                      }
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {mode !== "reset" && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="h-4 w-4 rounded border-white/25 bg-black/50 accent-purple-500"
                    />
                    <span>Remember me on this device</span>
                  </label>

                  {mode === "signup" && (
                    <span className="text-[11px] font-medium text-electric">
                      Email verification sent on signup
                    </span>
                  )}
                </div>
              )}

              {lastErrorSource !== "social" && renderErrorAlert()}

              {statusMessage && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-200"
                >
                  {statusMessage}
                </div>
              )}

              <Button
                type="submit"
                variant={mode === "signup" ? "gold" : "neon"}
                size="xl"
                disabled={busyProvider !== null}
                className="w-full rounded-2xl"
              >
                {busyProvider === "email"
                  ? mode === "signup"
                    ? "Creating Account…"
                    : "Signing In…"
                  : busyProvider === "reset"
                    ? "Sending Reset Link…"
                    : mode === "signup"
                      ? "Create Free City Account"
                      : mode === "reset"
                        ? "Send Password Reset Email"
                        : "Sign In with Email"}
                <ArrowRight className="h-4 w-4" />
              </Button>

              {mode === "reset" && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setError(null);
                    setUnauthorizedDomain(null);
                    setPopupBlockedInFrame(false);
                    setStatusMessage(null);
                  }}
                  className="w-full cursor-pointer py-1 text-center text-xs font-semibold text-electric hover:underline"
                >
                  Back to Sign In
                </button>
              )}
            </form>
          </div>

          <p className="mt-6 border-t border-white/10 pt-4 text-xs leading-relaxed text-muted-foreground">
            Protected by the new Free City Firebase Authentication backend. Returning Google members
            can sign straight in; returning email/password members can use Create Account to
            re-establish credentials. Review our{" "}
            <Link to="/rules" className="font-semibold text-electric hover:underline">
              Official Server Rules
            </Link>{" "}
            before entering Free City.
          </p>
        </div>
      </div>
    </section>
  );
}
