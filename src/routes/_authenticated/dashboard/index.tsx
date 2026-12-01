import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { sendEmailVerification } from "firebase/auth";
import {
  ArrowUpRight,
  Banknote,
  CalendarDays,
  Check,
  ClipboardList,
  Coins,
  Copy,
  Crown,
  FileText,
  Gamepad2,
  Mail,
  Radio,
  ReceiptText,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import chopperArtwork from "@/assets/images/freecity_hero_chopper_1795942595685.jpg";
import { VerifiedCheckBadge } from "@/components/badges/VerifiedCheckBadge";
import {
  buildRecentActivityEntries,
  RecentActivityWidget,
} from "@/components/dashboard/RecentActivityWidget";
import { DiscordButton } from "@/components/site/DiscordButton";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import { DiscordPanel } from "@/components/site/DiscordPanel";
import { Button } from "@/components/ui/button";
import { profileInitials, useMemberProfile } from "@/hooks/use-member-profile";
import { fetchAdminMe } from "@/lib/admin-client";
import { resolveMemberIdentity } from "@/lib/badges";
import { fetchDiscordConnectionFromApi, startDiscordOAuth } from "@/lib/discord-client";
import {
  auth,
  fetchDiscordConnection,
  fetchMemberApplications,
  fetchMemberPlayerIdentity,
  fetchPublishedEvents,
  formatFirestoreDate,
  isAdminUser,
} from "@/lib/firebase";
import { fetchMemberTransactionsFromApi, fetchMemberVipStatus } from "@/lib/payments-client";
import { DISCORD_INVITE_URL } from "@/lib/site-links";
import { resolvePaymentPlayerId } from "@/lib/topup-system";

const CONNECT_DISCORD_FLAG_KEY = "fc_connect_discord_after_login";

export const Route = createFileRoute("/_authenticated/dashboard/")({
  head: () => ({
    meta: [
      { title: "Member Dashboard — Free City Organization" },
      {
        name: "description",
        content: "Your personal Free City Organization member home dashboard.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardHome,
});

function DashboardHome() {
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const profileQuery = useMemberProfile(user);
  const autoConnectRanRef = useRef(false);

  const [copiedUid, setCopiedUid] = useState(false);
  const [copiedPlayerId, setCopiedPlayerId] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [pendingDiscordConnect, setPendingDiscordConnect] = useState(false);
  const [launchingDiscordConnect, setLaunchingDiscordConnect] = useState(false);

  const isVerified = user.emailVerified === true;

  const connectionQuery = useQuery({
    queryKey: ["discord-connection", user.uid],
    enabled: isVerified,
    queryFn: async () => {
      const dbConn = await fetchDiscordConnection(user.uid).catch(() => null);
      if (dbConn?.discordUserId) return dbConn;
      const apiRes = await fetchDiscordConnectionFromApi(user);
      return apiRes?.connection ?? dbConn;
    },
  });

  const playerIdentityQuery = useQuery({
    queryKey: ["player-identity", user.uid],
    enabled: isVerified,
    queryFn: async () => {
      const dbIdentity = await fetchMemberPlayerIdentity(user.uid).catch(() => null);
      if (dbIdentity?.freeCityPlayerId) return dbIdentity;
      const apiRes = await fetchDiscordConnectionFromApi(user);
      return apiRes?.identity ?? dbIdentity;
    },
  });

  const applicationsQuery = useQuery({
    queryKey: ["applications", user.uid],
    enabled: isVerified,
    queryFn: () => fetchMemberApplications(user.uid),
  });

  const canUseIdToken = isVerified && typeof user.getIdToken === "function";

  const eventsQuery = useQuery({
    queryKey: ["published-events"],
    queryFn: fetchPublishedEvents,
  });

  const vipStatusQuery = useQuery({
    queryKey: ["vip-status", user.uid],
    enabled: canUseIdToken,
    staleTime: 60_000,
    queryFn: () => fetchMemberVipStatus(user).catch(() => null),
  });

  const transactionsQuery = useQuery({
    queryKey: ["payment-transactions", user.uid],
    enabled: canUseIdToken,
    staleTime: 60_000,
    queryFn: () => fetchMemberTransactionsFromApi(user).catch(() => []),
  });

  const profile = profileQuery.data;
  const connection = connectionQuery.data ?? null;
  const resolvedPlayerIdentity = resolvePaymentPlayerId({
    freeCityPlayerId:
      playerIdentityQuery.data?.freeCityPlayerId ?? connection?.freeCityPlayerId ?? null,
    discordUserId: connection?.discordUserId,
    userId: user.uid,
  });
  const freeCityPlayerId = resolvedPlayerIdentity.id;
  const isPermanentPlayerId = resolvedPlayerIdentity.isPermanent;
  const adminMeQuery = useQuery({
    queryKey: ["admin-me", user.uid],
    enabled: isVerified,
    staleTime: 60_000,
    queryFn: () => fetchAdminMe(user).catch(() => null),
  });

  const isAdmin = Boolean(adminMeQuery.data?.isAuthorizedAdmin) || isAdminUser(user, profile);
  const applications = applicationsQuery.data ?? [];
  const events = eventsQuery.data ?? [];

  // Show an actionable Discord connect prompt when arriving from /login#discord instead of triggering a blocked auto-redirect inside iframes or losing mobile user-gesture activation.
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      autoConnectRanRef.current ||
      !isVerified ||
      connectionQuery.isPending ||
      connection
    ) {
      return;
    }
    const shouldConnect = window.sessionStorage.getItem(CONNECT_DISCORD_FLAG_KEY) === "1";
    if (!shouldConnect) return;

    autoConnectRanRef.current = true;
    window.sessionStorage.removeItem(CONNECT_DISCORD_FLAG_KEY);
    setPendingDiscordConnect(true);
  }, [connection, connectionQuery.isPending, isVerified]);

  async function handleStartPendingDiscordConnect() {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setLaunchingDiscordConnect(true);
    const inIframe = typeof window !== "undefined" && window.self !== window.top;
    const popup =
      typeof window !== "undefined"
        ? window.open("about:blank", "discord_oauth", "width=600,height=720")
        : null;
    try {
      const res = await startDiscordOAuth(currentUser);
      if (popup && !popup.closed) {
        popup.location.href = res.url;
        popup.focus();
        setPendingDiscordConnect(false);
        return;
      }
      if (!inIframe && typeof window !== "undefined") {
        window.location.assign(res.url);
        return;
      }
      toast.info("Use the Discord panel below if your browser blocked the authorization popup.");
    } catch (err) {
      if (popup && !popup.closed) {
        try {
          popup.close();
        } catch {
          // Ignore close failure
        }
      }
      toast.error(err instanceof Error ? err.message : "Could not launch Discord link.");
    } finally {
      setLaunchingDiscordConnect(false);
    }
  }

  const displayName =
    profile?.fullName || user.displayName || profile?.email || user.email || "Member";

  const avatarUrl = connection?.avatarUrl || profile?.avatarUrl || user.photoURL || null;

  const memberIdentity = resolveMemberIdentity({
    uid: user.uid,
    email: profile?.email || user.email || "",
    displayName,
    emailVerified: user.emailVerified === true,
    accountCreatedAt: user.metadata?.creationTime,
    profile: profile ?? null,
    discordConnection: connection,
    applications,
  });

  const hasNumericXp = typeof connection?.xp === "number";
  const hasNumericLevel = typeof connection?.level === "number";
  const hasRealProgression = hasNumericXp || hasNumericLevel;
  const hasApplicationsOrEvents = applications.length > 0 || events.length > 0;

  const googleStatusValue = user.emailVerified ? "Connected & Verified" : "Connected";
  const googleDetail = profile?.email || user.email || "Signed in with Google";

  const discordStatusValue =
    isVerified && connectionQuery.isPending
      ? "Checking…"
      : connection
        ? `Connected (${connection.globalName ?? connection.username})`
        : "Not Connected";
  const discordDetail =
    isVerified && connectionQuery.isPending
      ? "Looking up Discord link"
      : connection
        ? connection.guildStatus === "member"
          ? "Verified member of the Free City Discord server"
          : connection.guildStatus === "not_member"
            ? "Linked, not currently in the Free City Discord server"
            : "Linked — server membership check pending"
        : "Connect your Discord account below to sync roles and server status";

  const membershipStatusValue =
    isVerified && connectionQuery.isPending
      ? "Checking…"
      : connection?.guildStatus === "member"
        ? connection.guildPending
          ? "Joined · Rules Screening Pending"
          : "Active Free City Member"
        : "Website Member";
  const membershipDetail =
    profile?.createdAt !== undefined
      ? `Member since ${formatFirestoreDate(profile.createdAt)}`
      : "Signed in to Free City Organization";

  const vipStatusValue =
    isVerified && connectionQuery.isPending
      ? "Checking…"
      : !connection
        ? "Discord Not Connected"
        : typeof connection.premiumActive === "boolean"
          ? connection.premiumActive
            ? connection.premiumTier
              ? `Active · ${connection.premiumTier}`
              : "Active"
            : "Standard Access"
          : connection.vipStatus || "Not synchronized yet";
  const vipDetail = !connection
    ? "Connect Discord to check synced VIP & AI status"
    : connection.premiumExpiresAt
      ? `Expires ${formatFirestoreDate(connection.premiumExpiresAt)}`
      : typeof connection.aiAccessEnabled === "boolean"
        ? connection.aiAccessEnabled
          ? `AI Access: ${connection.aiAccessTier || "Enabled"}`
          : "AI Access: Not enabled"
        : "Synced with your Free City profile";

  async function handleCopyUid() {
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      toast.success("Website Account UID copied.");
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      toast.error("Could not copy Account UID.");
    }
  }

  async function handleCopyPlayerId() {
    if (!freeCityPlayerId) return;
    try {
      await navigator.clipboard.writeText(freeCityPlayerId);
      setCopiedPlayerId(true);
      toast.success(
        isPermanentPlayerId
          ? "Permanent Free City Player ID copied."
          : "Provisional Free City Payment UID copied.",
      );
      setTimeout(() => setCopiedPlayerId(false), 2000);
    } catch {
      toast.error("Could not copy Free City Player ID.");
    }
  }

  async function handleResendVerification() {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setSendingVerify(true);
    try {
      await sendEmailVerification(currentUser);
      toast.success("Verification email sent. Check your inbox and spam folder.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send verification email.");
    } finally {
      setSendingVerify(false);
    }
  }

  async function handleCheckVerification() {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setCheckingVerify(true);
    try {
      await currentUser.reload();
      await queryClient.invalidateQueries();
      if (auth.currentUser?.emailVerified) {
        toast.success("Email verified! Full Free City member access unlocked.");
      } else {
        toast.info("Email not verified yet. Open the verification link sent to your inbox.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not check verification status.");
    } finally {
      setCheckingVerify(false);
    }
  }

  const activityEntries = buildRecentActivityEntries({
    profile,
    connection,
    vipSubscription: vipStatusQuery.data?.subscription ?? null,
    applications,
    transactions: transactionsQuery.data ?? [],
  });

  return (
    <section className="space-y-8 pb-10">
      {/* Pending Discord Handoff Prompt */}
      {isVerified && pendingDiscordConnect && !connection && (
        <div className="glass-obsidian flex flex-col justify-between gap-4 rounded-2xl border border-indigo-400/50 bg-[#5865F2]/15 p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-300">
              Finish Connecting Discord
            </p>
            <p className="mt-1 text-sm text-zinc-200">
              Your Free City account is signed in. Click below to authorize Discord and upgrade your
              provisional UID into a permanent <code className="text-gold">FC-ID</code>.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="neon"
              size="default"
              disabled={launchingDiscordConnect}
              onClick={() => void handleStartPendingDiscordConnect()}
            >
              <DiscordIcon className="h-4 w-4" />
              {launchingDiscordConnect ? "Opening Discord…" : "Authorize Discord Now"}
            </Button>
            <Button
              type="button"
              variant="glass"
              size="default"
              onClick={() => setPendingDiscordConnect(false)}
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {/* Unverified Email Action Notice */}
      {!isVerified && (
        <div className="glass-obsidian flex flex-col justify-between gap-4 rounded-2xl border border-amber-400/45 bg-amber-500/10 p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
              Email Verification Pending
            </p>
            <p className="mt-1 text-sm text-zinc-200">
              Verify <span className="font-semibold text-foreground">{user.email}</span> to enable
              Discord linking, VIP &amp; FC store checkouts, and badge synchronization.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="gold"
              size="default"
              disabled={sendingVerify}
              onClick={() => void handleResendVerification()}
            >
              {sendingVerify ? "Sending…" : "Resend Verification"}
            </Button>
            <Button
              type="button"
              variant="glass"
              size="default"
              disabled={checkingVerify}
              onClick={() => void handleCheckVerification()}
            >
              <RefreshCw className={checkingVerify ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              I&apos;ve Verified
            </Button>
          </div>
        </div>
      )}

      {/* 1. Welcome to Free City Hero Overview */}
      {profileQuery.isPending ? (
        <div
          className="glass-obsidian h-48 animate-pulse rounded-3xl"
          aria-label="Loading your dashboard"
        />
      ) : profileQuery.isError ? (
        <div className="glass-obsidian rounded-3xl p-6 md:p-8">
          <p className="text-muted-foreground">
            We couldn&apos;t load your member dashboard right now.
          </p>
          <Button variant="glass" size="xl" className="mt-6" onClick={() => profileQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="animate-fade-up glass-obsidian relative overflow-hidden rounded-3xl border border-neon/35 p-6 md:p-8">
          <img
            src={chopperArtwork}
            alt=""
            aria-hidden
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-20"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#06040b]/95 via-[#06040b]/82 to-[#06040b]/65"
          />

          <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={`${displayName}'s profile picture`}
                  referrerPolicy="no-referrer"
                  width={84}
                  height={84}
                  className="h-20 w-20 shrink-0 rounded-2xl border border-gold/55 object-cover shadow-gold"
                />
              ) : (
                <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-gradient-neon font-display text-3xl font-black text-primary-foreground shadow-neon">
                  {profileInitials(displayName)}
                </span>
              )}

              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.38em] text-gold">
                  Welcome to Free City
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                  <h1 className="hero-title text-balance break-words font-display text-4xl font-black uppercase leading-[0.92] md:text-5xl">
                    {displayName}
                  </h1>
                  <VerifiedCheckBadge verified={user.emailVerified === true} size="md" />
                </div>
                <p className="mt-2 text-sm text-zinc-300">
                  {connection ? `@${connection.username} · ` : ""}
                  Role:{" "}
                  <span className="font-semibold text-foreground">
                    {memberIdentity.roleLabel}
                  </span>{" "}
                  ·{" "}
                  {profile?.createdAt
                    ? `Member since ${formatFirestoreDate(profile.createdAt)}`
                    : "Active Member Session"}
                </p>

                {/* Permanent / Provisional Free City Player ID & Website Account UID */}
                <div className="mt-2.5 space-y-1.5 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold uppercase tracking-[0.16em] text-gold">
                      {isPermanentPlayerId ? "Free City Player ID:" : "Provisional Payment UID:"}
                    </span>
                    {freeCityPlayerId ? (
                      <>
                        <code className="rounded-lg border border-gold/35 bg-gold/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-foreground">
                          {freeCityPlayerId}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyPlayerId()}
                          aria-label="Copy Free City Player ID"
                          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-gold hover:underline"
                        >
                          {copiedPlayerId ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedPlayerId ? "Copied" : "Copy"}
                        </button>
                        {!isPermanentPlayerId && (
                          <span className="text-[11px] text-amber-200">
                            (Active for payments until Discord links)
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-[11px] text-amber-200">
                        Connect Discord below to mint your permanent FC-ID
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold uppercase tracking-[0.16em] text-electric">
                      Website Account UID:
                    </span>
                    <code className="rounded-lg border border-white/10 bg-black/45 px-2.5 py-0.5 font-mono text-[11px] text-foreground">
                      {user.uid}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyUid()}
                      aria-label="Copy Website Account UID"
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-electric hover:underline"
                    >
                      {copiedUid ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedUid ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap lg:shrink-0">
              <Button
                asChild
                variant="glass"
                size="xl"
                className="w-full whitespace-nowrap sm:w-auto"
              >
                <Link to="/dashboard/profile">
                  <UserRound className="h-4 w-4" /> My Profile
                </Link>
              </Button>
              <Button
                asChild
                variant="glass"
                size="xl"
                className="w-full whitespace-nowrap sm:w-auto"
              >
                <Link to="/dashboard/rules">
                  <ScrollText className="h-4 w-4" /> Server Rules
                </Link>
              </Button>
              <DiscordButton className="w-full whitespace-nowrap sm:w-auto">
                Join Free City Discord
              </DiscordButton>
            </div>
          </div>
        </div>
      )}

      {/* 2. Player Account & Membership Overview Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="glass-obsidian rounded-2xl border border-white/12 p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-electric/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
              Discord Status
            </span>
            <DiscordIcon className="h-5 w-5 shrink-0 text-electric" />
          </div>
          <p className="mt-3 text-lg font-bold text-foreground">{discordStatusValue}</p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{discordDetail}</p>
        </article>

        <article className="glass-obsidian rounded-2xl border border-white/12 p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-electric/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
              Email &amp; Auth Status
            </span>
            <Mail className="h-5 w-5 shrink-0 text-electric" />
          </div>
          <p className="mt-3 text-lg font-bold text-foreground">{googleStatusValue}</p>
          <p className="mt-1.5 break-all text-xs leading-relaxed text-muted-foreground">
            {googleDetail}
          </p>
        </article>

        <article className="glass-obsidian rounded-2xl border border-white/12 p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-neon/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
              Free City Membership
            </span>
            <ShieldCheck className="h-5 w-5 shrink-0 text-neon" />
          </div>
          <p className="mt-3 text-lg font-bold text-foreground">{membershipStatusValue}</p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{membershipDetail}</p>
        </article>

        <article className="glass-gold rounded-2xl p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-gold/70">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-gold">
              VIP Membership
            </span>
            <Crown className="h-5 w-5 shrink-0 text-gold" />
          </div>
          <p className="mt-3 text-lg font-bold text-foreground">{vipStatusValue}</p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{vipDetail}</p>
        </article>
      </div>

      {/* 3. Real XP / Level & Applications / Events Summaries */}
      {(hasRealProgression || hasApplicationsOrEvents) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {hasRealProgression && (
            <div className="glass-obsidian rounded-3xl border border-white/12 p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2.5 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground">
                  <Sparkles className="h-5 w-5 text-gold" /> Level &amp; XP Progress
                </h2>
                <span className="text-xs text-muted-foreground">Synced from Free City Bot</span>
              </div>
              <dl className="mt-5 grid gap-3 sm:grid-cols-3">
                {hasNumericLevel && (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                    <dt className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                      Level
                    </dt>
                    <dd className="mt-1 font-display text-3xl font-black text-foreground tabular-nums">
                      {connection!.level}
                    </dd>
                  </div>
                )}
                {hasNumericXp && (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                    <dt className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                      XP
                    </dt>
                    <dd className="mt-1 font-display text-3xl font-black text-foreground tabular-nums">
                      {connection!.xp}
                    </dd>
                  </div>
                )}
                {typeof connection?.messageCount === "number" && (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                    <dt className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                      Messages
                    </dt>
                    <dd className="mt-1 font-display text-3xl font-black text-foreground tabular-nums">
                      {connection.messageCount}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          {hasApplicationsOrEvents && (
            <div className="glass-obsidian rounded-3xl border border-white/12 p-6">
              <h2 className="flex items-center gap-2.5 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground">
                <CalendarDays className="h-5 w-5 text-electric" /> Applications &amp; Events
              </h2>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {applications.length > 0 && (
                  <Link
                    to="/dashboard/applications"
                    className="group rounded-2xl border border-white/10 bg-white/[0.02] p-4 transition-all hover:border-neon/60 hover:bg-white/5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                        Applications
                      </span>
                      <FileText className="h-4 w-4 text-electric" />
                    </div>
                    <p className="mt-2 font-display text-3xl font-black text-foreground tabular-nums">
                      {applications.length}
                    </p>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      Latest: {applications[0]!.characterName} ({applications[0]!.status})
                    </p>
                  </Link>
                )}

                {events.length > 0 && (
                  <Link
                    to="/dashboard/events"
                    className="group rounded-2xl border border-white/10 bg-white/[0.02] p-4 transition-all hover:border-gold/60 hover:bg-white/5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                        Published Events
                      </span>
                      <CalendarDays className="h-4 w-4 text-gold" />
                    </div>
                    <p className="mt-2 font-display text-3xl font-black text-foreground tabular-nums">
                      {events.length}
                    </p>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      Next: {events[0]!.title} · {events[0]!.startsAt}
                    </p>
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. Quick Access Action Cards */}
      <div className="animate-fade-up glass-obsidian rounded-3xl border border-white/12 p-6 md:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.35em] text-gold">Fast Access</p>
            <h2 className="mt-1 font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">
              Quick Actions
            </h2>
          </div>
          <p className="text-sm text-muted-foreground">
            Jump directly to top-ups, VIP membership, game setup, events, or Discord.
          </p>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <Link
            to="/dashboard/top-up"
            className="glass-obsidian group flex min-h-[124px] flex-col justify-between rounded-2xl border border-white/12 p-5 transition-all duration-300 hover:-translate-y-1 hover:border-gold/70 hover:shadow-gold"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold/40 bg-gold/15 text-gold">
                <Coins className="h-5 w-5" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-gold" />
            </div>
            <div className="mt-4">
              <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                Game Top-up
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                8 official Free City Cash packs.
              </p>
            </div>
          </Link>

          <Link
            to="/dashboard/cash-top-up"
            className="glass-obsidian group flex min-h-[124px] flex-col justify-between rounded-2xl border border-white/12 p-5 transition-all duration-300 hover:-translate-y-1 hover:border-neon/70 hover:shadow-neon"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-neon-pink/40 bg-neon-pink/15 text-neon-pink">
                <Banknote className="h-5 w-5" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-neon-pink" />
            </div>
            <div className="mt-4">
              <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                Cash Top-up
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Citizen wallet readiness &amp; links.
              </p>
            </div>
          </Link>

          <Link
            to="/dashboard/vip"
            className="glass-gold group flex min-h-[124px] flex-col justify-between rounded-2xl p-5 transition-all duration-300 hover:-translate-y-1 hover:border-gold/85"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold/50 bg-gold/20 text-gold">
                <Crown className="h-5 w-5" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-gold" />
            </div>
            <div className="mt-4">
              <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                VIP Membership
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Bronze, Silver, Gold &amp; Jet Titans.
              </p>
            </div>
          </Link>

          <Link
            to="/dashboard/game"
            className="glass-obsidian group flex min-h-[124px] flex-col justify-between rounded-2xl border border-white/12 p-5 transition-all duration-300 hover:-translate-y-1 hover:border-electric/70 hover:shadow-electric"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-electric/40 bg-electric/15 text-electric">
                <Gamepad2 className="h-5 w-5" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-electric" />
            </div>
            <div className="mt-4">
              <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                Game Installation
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Game website &amp; launch guide.
              </p>
            </div>
          </Link>

          <Link
            to="/dashboard/transactions"
            className="glass-obsidian group flex min-h-[124px] flex-col justify-between rounded-2xl border border-white/12 p-5 transition-all duration-300 hover:-translate-y-1 hover:border-electric/70 hover:shadow-electric"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-electric/40 bg-electric/15 text-electric">
                <ReceiptText className="h-5 w-5" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-electric" />
            </div>
            <div className="mt-4">
              <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                Receipts &amp; Orders
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                24h delivery tracker &amp; PDF receipts.
              </p>
            </div>
          </Link>

          {isAdmin && (
            <Link
              to="/admin"
              className="glass-gold group flex min-h-[124px] flex-col justify-between rounded-2xl p-5 transition-all duration-300 hover:-translate-y-1 hover:border-gold/85"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold/50 bg-gold/20 text-gold">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-gold" />
              </div>
              <div className="mt-4">
                <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                  Control Center
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Members, Citizens, Moderation &amp; Refunds.
                </p>
              </div>
            </Link>
          )}

          {isAdmin && (
            <Link
              to="/dashboard/admin-orders"
              className="glass-gold group flex min-h-[124px] flex-col justify-between rounded-2xl p-5 transition-all duration-300 hover:-translate-y-1 hover:border-gold/85"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold/50 bg-gold/20 text-gold">
                  <ClipboardList className="h-5 w-5" />
                </span>
                <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-gold" />
              </div>
              <div className="mt-4">
                <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                  Admin Orders Queue
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Deliver top-ups, resend receipts &amp; logs.
                </p>
              </div>
            </Link>
          )}

          <a
            href={DISCORD_INVITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="glass-obsidian group flex min-h-[124px] flex-col justify-between rounded-2xl border border-white/12 p-5 transition-all duration-300 hover:-translate-y-1 hover:border-electric/70 hover:shadow-electric sm:col-span-2 lg:col-span-2 xl:col-span-1"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-electric/40 bg-electric/15 text-electric">
                <DiscordIcon className="h-5 w-5" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-electric" />
            </div>
            <div className="mt-4">
              <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                Join Discord
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Enter official Free City server.
              </p>
            </div>
          </a>
        </div>
      </div>

      {/* 5. Account Status & Latest Updates */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="glass-obsidian rounded-3xl border border-white/12 p-6">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-4">
            <h2 className="flex items-center gap-2.5 font-display text-2xl font-extrabold uppercase tracking-wide">
              <Radio className="h-5 w-5 text-electric" /> Account &amp; Profile Status
            </h2>
            <span className="text-xs font-bold uppercase tracking-[0.16em] text-electric">
              {connection?.botSyncStatus === "synced" ? "Synced" : "Active"}
            </span>
          </div>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3">
              <dt className="text-muted-foreground">Account Security</dt>
              <dd className="font-semibold text-emerald-400">Active</dd>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3">
              <dt className="text-muted-foreground">Store &amp; VIP Checkout</dt>
              <dd className="font-semibold text-electric">Available</dd>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3">
              <dt className="text-muted-foreground">Community Profile Sync</dt>
              <dd className="font-semibold text-foreground">
                {connection?.botSyncStatus === "synced"
                  ? `Synced (${formatFirestoreDate(connection.botSyncedAt)})`
                  : connection
                    ? "Connected"
                    : "Link Discord to sync"}
              </dd>
            </div>
          </dl>
        </div>

        <div className="glass-obsidian rounded-3xl border border-white/12 p-6">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-4">
            <h2 className="flex items-center gap-2.5 font-display text-2xl font-extrabold uppercase tracking-wide">
              <CalendarDays className="h-5 w-5 text-gold" /> Latest Updates &amp; Events
            </h2>
            <Link
              to="/dashboard/events"
              className="text-xs font-bold uppercase tracking-[0.16em] text-gold hover:underline"
            >
              View All →
            </Link>
          </div>

          {eventsQuery.isPending ? (
            <div className="mt-4 h-28 animate-pulse rounded-2xl border border-white/10" />
          ) : events.length === 0 ? (
            <div className="mt-4 space-y-2 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
              <p className="font-semibold text-foreground">Free City Portal Updates Active</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                No scheduled events are posted yet. Check the official Discord announcements channel
                or submit a character whitelist application anytime.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {events.slice(0, 3).map((ev) => (
                <li
                  key={ev.id}
                  className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3"
                >
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-electric">
                    {ev.startsAt}
                    {ev.location ? ` · ${ev.location}` : ""}
                  </p>
                  <p className="mt-0.5 font-semibold text-foreground">{ev.title}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* 6. Recent Member Activity (Last 5 Actions from Real Persisted Data) */}
      <RecentActivityWidget
        entries={activityEntries}
        isLoading={
          profileQuery.isPending ||
          (isVerified && (connectionQuery.isPending || applicationsQuery.isPending)) ||
          (canUseIdToken && (vipStatusQuery.isPending || transactionsQuery.isPending))
        }
      />

      {/* 7. Live Discord Connection & Sync Controls */}
      <DiscordPanel userId={user.uid} emailVerified={isVerified} />
    </section>
  );
}
