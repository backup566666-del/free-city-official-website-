import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Award,
  CalendarDays,
  Check,
  ClipboardList,
  Copy,
  Crown,
  Edit3,
  Mail,
  Palette,
  ReceiptText,
  Save,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import gameLauncherArt from "@/assets/images/freecity_game_launcher_1795942598030.jpg";
import chopperArtwork from "@/assets/images/freecity_hero_chopper_1795942595685.jpg";
import coastalBanner from "@/assets/images/freecity_profile_banner_1795942598801.jpg";
import sunsetMetroBanner from "@/assets/images/member_sunset_city_bg_1794835966438.jpg";
import vipVaultBanner from "@/assets/images/vip_titans_banner_1794924808889.jpg";
import { AdminBadgeManager } from "@/components/badges/AdminBadgeManager";
import { MemberBadgeShowcase } from "@/components/badges/MemberBadgeShowcase";
import { VerifiedCheckBadge } from "@/components/badges/VerifiedCheckBadge";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import { DiscordPanel } from "@/components/site/DiscordPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { profileInitials, useMemberProfile } from "@/hooks/use-member-profile";
import { fetchAdminMe } from "@/lib/admin-client";
import { resolveMemberIdentity } from "@/lib/badges";
import { fetchResolvedMemberIdentity } from "@/lib/badges-client";
import { fetchDiscordConnectionFromApi } from "@/lib/discord-client";
import {
  fetchDiscordConnection,
  fetchMemberPlayerIdentity,
  formatFirestoreDate,
  isAdminUser,
  updateMemberCustomProfile,
  type ProfileBannerTheme,
} from "@/lib/firebase";
import { formatFreeCityPlayerId } from "@/lib/topup-system";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/profile")({
  head: () => ({
    meta: [
      { title: "My Profile — Member Dashboard — Free City Organization" },
      {
        name: "description",
        content:
          "Your Free City citizen profile with Discord avatar, banner customization, badges, role, and account links.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProfilePage,
});

const BANNER_PRESETS: Array<{
  id: ProfileBannerTheme;
  label: string;
  image: string;
  alt: string;
}> = [
  {
    id: "coastal_skyline",
    label: "Coastal Skyline",
    image: coastalBanner,
    alt: "Free City coastal bay night skyline banner",
  },
  {
    id: "chopper_ops",
    label: "Tactical Aviation",
    image: chopperArtwork,
    alt: "Free City tactical helicopter skyline banner",
  },
  {
    id: "penthouse_garage",
    label: "Penthouse Fleet",
    image: gameLauncherArt,
    alt: "Free City penthouse hypercar garage banner",
  },
  {
    id: "vip_vault",
    label: "VIP Titans Gold",
    image: vipVaultBanner,
    alt: "Free City VIP Titans private jet & skyline banner",
  },
  {
    id: "sunset_metro",
    label: "Sunset Metropolis",
    image: sunsetMetroBanner,
    alt: "Free City sunset neon cityscape banner",
  },
];

function ProfilePage() {
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const profileQuery = useMemberProfile(user);

  const isVerified = user.emailVerified === true;

  // Discord connection provides the Discord avatar & username prioritized on My Profile (never Gmail photoURL).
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

  const profile = profileQuery.data ?? null;
  const connection = connectionQuery.data ?? null;
  const freeCityPlayerId =
    playerIdentityQuery.data?.freeCityPlayerId ??
    connection?.freeCityPlayerId ??
    formatFreeCityPlayerId(connection?.discordUserId);

  const identityQuery = useQuery({
    queryKey: ["member-identity", user.uid, profile?.role, profile?.awardedBadges?.length ?? 0],
    enabled: !profileQuery.isPending && !profileQuery.isError,
    queryFn: () => fetchResolvedMemberIdentity(user, profile),
  });

  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editAboutMe, setEditAboutMe] = useState("");
  const [editBannerTheme, setEditBannerTheme] = useState<ProfileBannerTheme>("coastal_skyline");
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedPlayerId, setCopiedPlayerId] = useState(false);

  const name = profile?.fullName || profile?.email || user.displayName || user.email || "Member";
  const aboutMe = profile?.aboutMe?.trim() || "";
  const activeBannerTheme: ProfileBannerTheme = profile?.bannerTheme ?? "coastal_skyline";
  const activeBanner =
    BANNER_PRESETS.find((preset) => preset.id === activeBannerTheme) ?? BANNER_PRESETS[0]!;

  useEffect(() => {
    setEditName(profile?.fullName || user.displayName || "");
    setEditAboutMe(profile?.aboutMe || "");
    setEditBannerTheme(profile?.bannerTheme ?? "coastal_skyline");
  }, [profile?.aboutMe, profile?.bannerTheme, profile?.fullName, user.displayName]);

  const fallbackIdentity = resolveMemberIdentity({
    uid: user.uid,
    email: profile?.email || user.email || "",
    displayName: name,
    emailVerified: isVerified,
    accountCreatedAt: user.metadata?.creationTime,
    profile,
    discordConnection: connection,
  });

  const adminMeQuery = useQuery({
    queryKey: ["admin-me", user.uid],
    enabled: isVerified,
    staleTime: 60_000,
    queryFn: () => fetchAdminMe(user).catch(() => null),
  });

  const identity = identityQuery.data ?? fallbackIdentity;
  const isAdmin = Boolean(adminMeQuery.data?.isAuthorizedAdmin) || isAdminUser(user, profile);

  // Strictly prioritize Discord avatar on My Profile; never display Gmail user.photoURL here.
  const discordAvatarUrl = connection?.avatarUrl || null;

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await updateMemberCustomProfile(user.uid, {
        fullName: editName.trim() || name,
        aboutMe: editAboutMe.trim(),
        bannerTheme: editBannerTheme,
      });
      await queryClient.invalidateQueries({ queryKey: ["profile", user.uid] });
      setEditing(false);
      toast.success("Profile customizations saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile updates.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyUid() {
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedId(true);
      toast.success("Website Account UID copied.");
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      toast.error("Could not copy Account UID.");
    }
  }

  async function handleCopyPlayerId() {
    if (!freeCityPlayerId) return;
    try {
      await navigator.clipboard.writeText(freeCityPlayerId);
      setCopiedPlayerId(true);
      toast.success("Permanent Free City Player ID copied.");
      setTimeout(() => setCopiedPlayerId(false), 2000);
    } catch {
      toast.error("Could not copy Player ID.");
    }
  }

  return (
    <section className="space-y-8 pb-10">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.4em] text-gold">
            Citizen Identity &amp; Dossier
          </p>
          <h1 className="hero-title mt-2 font-display text-4xl font-black uppercase leading-[0.95] md:text-5xl">
            My Profile
          </h1>
        </div>
        {!profileQuery.isPending && !profileQuery.isError && (
          <Button
            type="button"
            variant={editing ? "glass" : "gold"}
            size="default"
            onClick={() => setEditing((v) => !v)}
            className="w-full sm:w-auto"
          >
            {editing ? (
              <>
                <X className="h-4 w-4" /> Cancel Editing
              </>
            ) : (
              <>
                <Edit3 className="h-4 w-4" /> Edit Profile
              </>
            )}
          </Button>
        )}
      </div>

      {profileQuery.isPending ? (
        <div
          className="glass-obsidian h-64 animate-pulse rounded-3xl"
          aria-label="Loading your profile"
        />
      ) : profileQuery.isError ? (
        <div className="glass-obsidian rounded-3xl p-6 md:p-8">
          <p className="text-muted-foreground">We couldn&apos;t load your profile right now.</p>
          <Button variant="glass" size="xl" className="mt-6" onClick={() => profileQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          {/* Profile Hero Card with Banner + Discord Avatar + Role + Account Indicators */}
          <div className="animate-fade-up glass-obsidian overflow-hidden rounded-3xl border border-white/15">
            {/* Customizable Profile Banner */}
            <div className="relative h-44 w-full overflow-hidden sm:h-56">
              <img
                src={activeBanner.image}
                alt={activeBanner.alt}
                className="h-full w-full object-cover object-center"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06040b] via-[#06040b]/40 to-transparent"
              />
            </div>

            <div className="relative px-6 pb-8 md:px-8">
              <div className="-mt-12 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
                <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-end">
                  {discordAvatarUrl ? (
                    <img
                      src={discordAvatarUrl}
                      alt={`${connection?.username ?? name}'s Discord profile picture`}
                      referrerPolicy="no-referrer"
                      width={104}
                      height={104}
                      className="h-24 w-24 shrink-0 rounded-2xl border-2 border-gold bg-[#06040b] object-cover shadow-gold sm:h-28 sm:w-28"
                    />
                  ) : (
                    <span
                      aria-label={`${name} monogram avatar`}
                      className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border-2 border-neon bg-gradient-neon font-display text-3xl font-black text-primary-foreground shadow-neon sm:h-28 sm:w-28"
                    >
                      {profileInitials(name)}
                    </span>
                  )}

                  <div className="min-w-0 pt-1">
                    <p className="text-xs font-bold uppercase tracking-[0.25em] text-electric">
                      Free City Citizen Profile
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2.5">
                      <h2 className="break-words font-display text-3xl font-black uppercase tracking-wide text-foreground sm:text-4xl">
                        {name}
                      </h2>
                      <VerifiedCheckBadge verified={isVerified} size="lg" />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {connection
                        ? `Discord: @${connection.username}`
                        : "Connect Discord below to display your Discord profile picture & handle"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3">
                  <div className="rounded-2xl border border-gold/45 bg-gold/10 px-4 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-gold">
                      Current Role
                    </p>
                    <p className="mt-0.5 font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
                      {identity.roleLabel}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/12 bg-white/[0.03] px-4 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-electric">
                      Membership Status
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-foreground">
                      {identity.membershipStatus}
                    </p>
                  </div>
                </div>
              </div>

              {/* Inline Profile Editor */}
              {editing && (
                <form
                  onSubmit={handleSaveProfile}
                  className="mt-6 space-y-5 rounded-2xl border border-gold/35 bg-black/40 p-5 md:p-6"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <h3 className="flex items-center gap-2 font-display text-xl font-extrabold uppercase tracking-wide text-gold">
                      <Palette className="h-5 w-5" /> Customize Citizen Dossier
                    </h3>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="profile-fullname">Citizen Display Name</Label>
                      <Input
                        id="profile-fullname"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        maxLength={120}
                        placeholder="Your Free City name"
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Profile Banner Theme</Label>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {BANNER_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => setEditBannerTheme(preset.id)}
                            className={cn(
                              "cursor-pointer rounded-xl border px-2.5 py-2 text-left text-[11px] font-bold transition-all",
                              editBannerTheme === preset.id
                                ? "border-gold bg-gold/20 text-foreground"
                                : "border-white/10 bg-white/[0.02] text-muted-foreground hover:border-white/25",
                            )}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="profile-aboutme">About Me</Label>
                    <Textarea
                      id="profile-aboutme"
                      value={editAboutMe}
                      onChange={(e) => setEditAboutMe(e.target.value)}
                      maxLength={400}
                      rows={3}
                      placeholder="Write a short bio about your Free City character, faction role, or playstyle…"
                    />
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {editAboutMe.length} / 400 characters
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <Button type="submit" variant="gold" size="lg" disabled={saving}>
                      <Save className="h-4 w-4" />
                      {saving ? "Saving…" : "Save Changes"}
                    </Button>
                    <Button
                      type="button"
                      variant="glass"
                      size="lg"
                      onClick={() => setEditing(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              )}

              {/* About Me Section */}
              <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-muted-foreground">
                  About Me
                </p>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-zinc-200">
                  {aboutMe ||
                    "No citizen bio added yet. Select Edit Profile to customize your About Me note and banner style."}
                </p>
              </div>

              {/* Active Awarded Badges Quick Strip */}
              <div className="mt-6 border-t border-white/10 pt-5">
                <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-muted-foreground">
                  <Award className="h-4 w-4 text-gold" aria-hidden />
                  Active Awarded Badges ({identity.awardedBadges.length})
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {identity.awardedBadges.map((badge) => (
                    <span
                      key={badge.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs font-bold text-foreground"
                    >
                      <Crown className="h-3.5 w-3.5 text-gold" aria-hidden />
                      {badge.name}
                    </span>
                  ))}
                </div>
              </div>

              {/* Explicit Identity & Connection Details */}
              <dl className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="rounded-2xl border border-gold/35 bg-gold/5 p-4">
                  <dt className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.18em] text-gold">
                    <span>Free City Player ID</span>
                    {freeCityPlayerId && (
                      <button
                        type="button"
                        onClick={() => void handleCopyPlayerId()}
                        className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-gold hover:underline"
                      >
                        {copiedPlayerId ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedPlayerId ? "Copied" : "Copy"}
                      </button>
                    )}
                  </dt>
                  <dd className="mt-2 break-all font-mono text-xs font-bold text-foreground">
                    {freeCityPlayerId ?? "Link Discord to mint FC-ID"}
                  </dd>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Permanent Discord-bound purchase ID
                  </p>
                </div>

                <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4">
                  <dt className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground">
                    <DiscordIcon className="h-4 w-4 text-electric" /> Discord Status
                  </dt>
                  <dd className="mt-2 text-sm font-semibold text-foreground">
                    {connection ? `Discord Connected (@${connection.username})` : "Not Connected"}
                  </dd>
                </div>

                <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4">
                  <dt className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground">
                    <Mail className="h-4 w-4 text-electric" /> Email Connected
                  </dt>
                  <dd className="mt-2 break-all text-sm font-semibold text-foreground">
                    {profile?.email || user.email || "—"}
                  </dd>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {isVerified ? "Email Verified" : "Verification pending"}
                  </p>
                </div>

                <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4">
                  <dt className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground">
                    <CalendarDays className="h-4 w-4 text-gold" /> Registration Date
                  </dt>
                  <dd className="mt-2 text-sm font-semibold text-foreground tabular-nums">
                    {formatFirestoreDate(profile?.createdAt)}
                  </dd>
                </div>

                <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4">
                  <dt className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground">
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-electric" /> Website Account UID
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyUid()}
                      className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-gold hover:underline"
                    >
                      {copiedId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedId ? "Copied" : "Copy"}
                    </button>
                  </dt>
                  <dd className="mt-2 break-all font-mono text-xs text-muted-foreground">
                    {user.uid}
                  </dd>
                </div>
              </dl>

              <div className="mt-5 flex flex-wrap gap-3">
                <Button asChild variant="glass" size="default">
                  <Link to="/dashboard/transactions">
                    <ReceiptText className="h-4 w-4" /> Purchase History &amp; Receipts
                  </Link>
                </Button>
                {isAdmin && (
                  <>
                    <Button asChild variant="gold" size="default">
                      <Link to="/admin">
                        <ShieldCheck className="h-4 w-4" /> Administration Control Center
                      </Link>
                    </Button>
                    <Button asChild variant="glass" size="default">
                      <Link to="/dashboard/admin-orders">
                        <ClipboardList className="h-4 w-4" /> Admin Delivery Queue
                      </Link>
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>

          <MemberBadgeShowcase identity={identity} />
        </>
      )}

      <DiscordPanel userId={user.uid} emailVerified={isVerified} />

      {isAdmin && <AdminBadgeManager adminUser={user} />}
    </section>
  );
}
