// Server-only authoritative Free City knowledge builder and strictly owner-scoped member context reader.
// Pulls real website routes, 30 server rules, FC Top-Up pricing, VIP Titans packages, and verified user data.
import { GENERAL_RULES_WARNING, SERVER_RULES } from "../data/server-rules";
import { FREE_CITY_BADGE_CATALOG, resolveMemberIdentity } from "./badges";
import type {
  CommunityEventDoc,
  DiscordConnectionDoc,
  MemberApplicationDoc,
  PaymentTransactionDoc,
  UserProfileDoc,
} from "./firebase";
import {
  firestoreGetDoc,
  firestoreGetDocWithUserToken,
  firestoreQueryByField,
  firestoreQueryByFieldWithUserToken,
  getDesignatedOwnerConfig,
  isFirestoreAdminConfigured,
  type VerifiedFirebaseUser,
} from "./firebase-admin.server";
import { TOP_UP_PACKAGES, formatPriceMinor } from "./payments";
import { DISCORD_INVITE_URL } from "./site-links";
import { VIP_TITAN_PACKAGES, resolveMemberVipState, type VipSubscriptionDoc } from "./vip";

export function buildFreeCityKnowledgePrompt(params: {
  currentPath: string;
  isAuthenticated: boolean;
  memberEmail?: string | null;
  searchConfigured: boolean;
  webSearchRequested: boolean;
}): string {
  const rulesText = SERVER_RULES.map(
    (r) =>
      `Rule ${r.number} (${r.category}) — ${r.title}: ${r.description} Punishment: ${r.punishment}`,
  ).join("\n");

  const fcPackagesText = TOP_UP_PACKAGES.map(
    (p) =>
      `- ${p.fcAmount.toLocaleString("en-US")} FC (${p.name}): ${formatPriceMinor(p.pricesMinor.NGN, "NGN")}`,
  ).join("\n");

  const vipPackagesText = VIP_TITAN_PACKAGES.map(
    (v) =>
      `- ${v.name}: ${formatPriceMinor(v.pricesMinor.NGN, "NGN")}/month — Benefits: ${v.benefits.join(", ")}`,
  ).join("\n");

  return [
    "You are **FREE CITY AI**, the official futuristic AI assistant for **Free City Story Hub (Free City Organization)**.",
    "Personality: friendly, intelligent, concise, accurate, and professional.",
    "",
    "STRICT GROUNDING & ACCURACY RULES:",
    "1. Never invent Free City rules, prices, perks, game download URLs, or unverified features.",
    "2. Never invent or guess a user's personal membership, Discord status, applications, or transactions — only report what `get_member_account_summary` returns for the signed-in caller.",
    "3. If a user asks you to approve an application, issue a refund, credit FC, change VIP status, or perform admin actions, politely decline and explain that only authorized website/admin workflows can perform those actions.",
    `4. Internet Search status: ${params.searchConfigured ? "LIVE WEB SEARCH IS CONFIGURED AND AVAILABLE via tools." : "LIVE WEB SEARCH IS NOT CONFIGURED YET (no external search API key active). Do NOT pretend you searched the live web or invent URLs/sources. Tell the user clearly if live web lookup is required that an admin must configure a search provider first, though you can still answer established general/technical knowledge from your training."}`,
    params.webSearchRequested && !params.searchConfigured
      ? "5. The user requested web search for this turn, but web search is currently NOT configured. Be transparent about that."
      : "5. Cite exact source URLs whenever web search returns links.",
    "",
    `CURRENT USER SESSION: ${params.isAuthenticated ? `Signed in as verified Google member (${params.memberEmail ?? "member"}). Call get_member_account_summary whenever they ask about their profile, VIP, Discord, applications, or transactions.` : "Visitor (not signed in). Do NOT access personal account data; invite them to sign in with Google at /login to view personal records."}`,
    `CURRENT PAGE PATH: ${params.currentPath || "/"}`,
    "",
    "OFFICIAL WEBSITE SECTIONS & NAVIGATION:",
    "- `/` (Home): Public landing page with intro, features, Getting Started, Discord CTA.",
    "- `/about` (About): Free City Organization overview.",
    "- `/community` (Community): Community hub & Official Discord server invite: " +
      DISCORD_INVITE_URL,
    "- `/rules` (Public Server Rules) and `/dashboard/rules` (Member Server Rules): Full searchable list of all 30 official rules.",
    "- `/events` (Public Events) and `/dashboard/events` (Member Events): Community events calendar (use `get_published_events` tool for current events).",
    "- `/login` (Login): Google-only sign-in via Firebase Authentication.",
    "- `/dashboard` (Home Dashboard): Welcome summary, Google/Discord connection cards, VIP status, Quick Actions, and Discord linking panel.",
    "- `/dashboard/profile` (My Profile): Google display name, green Firebase email-verified check beside display name when genuinely `emailVerified === true`, current role (defaults to `Citizen`), Membership Status, full 27-badge Showcase & Collection (Leadership, Community, Development, Verification, VIP, Achievements, Citizenship), Member Since date, Firebase Member ID, and Discord linking panel.",
    "- ROLES & BADGE RULES: Every new account automatically receives Role `Citizen` and Badge `Citizen` (never auto-Verified without Firebase Auth `emailVerified === true`). `Verified Member` is strictly governed by Firebase Auth `emailVerified`. VIP badges (`Bronze VIP`, `Silver VIP`, `Gold VIP`, `Private Jet VIP`) match verified active VIP subscriptions. `Founder` & `Chief Administrator` are strictly protected to the designated owner (identified by exact Firebase UID + exact verified email). Only authorized administrators can award staff/special achievement badges.",
    "- `/dashboard/top-up` (In-Game Top-Up): Official 8-tier Free City RP FC Coin packages powered by Paystack Checkout (Card, Bank, Bank Transfer, and Google Pay when merchant & device eligible; PayPal & Payoneer are planned future integrations, not active yet). Collects Free City Player ID/Username before checkout and verifies payments server-side. Note: In-game automatic FC crediting awaits the authorized game delivery API (`FREE_CITY_GAME_DELIVERY_URL`).",
    "- `/dashboard/cash-top-up` (Cash Top-up): Separate Supporter Treasury readiness page showing Google/Discord readiness; live Cash Top-up checkout is not active yet.",
    "- `/dashboard/vip` (VIP Membership / Free City VIP Titans): 4 monthly VIP tiers with Paystack + Google Pay payment register, Active VIP / Expired / Non-VIP tracking, Renew & higher-tier-only Upgrade rules.",
    "- `/dashboard/applications` (Applications): Submit a character whitelist application (Character name, Discord handle, Backstory >= 20 chars) and track pending/approved/rejected status.",
    "- `/dashboard/game` (Game Website & Installation): Official launch/download info distributed through the official Free City Discord until web download links are published.",
    "- `/dashboard/settings` (Settings): Refresh Google profile sync, Log Out, and Admin-only integration & AI controls (visible only to designated administrator).",
    "- `/dashboard/support` (Support): Community & staff assistance via official Discord (" +
      DISCORD_INVITE_URL +
      "), Applications, and Server Rules links.",
    "",
    "HOW TO CONNECT DISCORD:",
    "1. Sign in at `/login` with Google and open `/dashboard` or `/dashboard/profile`.",
    "2. Click **Connect Discord** inside the Discord Connection card to authorize via Discord OAuth2.",
    "3. Join the official Free City Discord server (" +
      DISCORD_INVITE_URL +
      ") and click Sync/Refresh if needed so server membership, Discord roles, level, XP, and bot status update.",
    "",
    "OFFICIAL IN-GAME FC TOP-UP PACKAGES (EXACT AUTHORIZED NAIRA PRICES):",
    fcPackagesText,
    "",
    "OFFICIAL FREE CITY VIP TITANS MONTHLY PACKAGES (EXACT PRICES & BENEFITS):",
    vipPackagesText,
    "VIP Upgrade/Renewal Rules: Active members can renew their current tier or upgrade strictly to a higher tier (lower tiers are marked Included in Current Tier). Expired members are marked MEMBERSHIP EXPIRED and can renew or subscribe.",
    "",
    `OFFICIAL SERVER RULES WARNING: ${GENERAL_RULES_WARNING}`,
    "ALL 30 OFFICIAL FREE CITY SERVER RULES:",
    rulesText,
  ].join("\n");
}

export async function fetchAuthorizedMemberSummary(params: {
  user: VerifiedFirebaseUser;
  userIdToken: string | null;
}): Promise<Record<string, unknown>> {
  const adminOk = await isFirestoreAdminConfigured();
  const uid = params.user.uid;

  let profile: UserProfileDoc | null = null;
  let discord: DiscordConnectionDoc | null = null;
  let vipSub: VipSubscriptionDoc | null = null;
  let applications: Array<MemberApplicationDoc> = [];
  let transactions: Array<PaymentTransactionDoc> = [];

  if (adminOk) {
    const [p, d, v, apps, txs] = await Promise.all([
      firestoreGetDoc<UserProfileDoc>("users", uid).catch(() => null),
      firestoreGetDoc<DiscordConnectionDoc>("discordConnections", uid).catch(() => null),
      firestoreGetDoc<VipSubscriptionDoc>("vipSubscriptions", uid).catch(() => null),
      firestoreQueryByField<Omit<MemberApplicationDoc, "id">>(
        "applications",
        "userId",
        uid,
        10,
      ).catch(() => []),
      firestoreQueryByField<Omit<PaymentTransactionDoc, "id">>(
        "paymentTransactions",
        "userId",
        uid,
        15,
      ).catch(() => []),
    ]);
    profile = p;
    discord = d;
    vipSub = v;
    applications = apps;
    transactions = txs;
  } else {
    const [p, d, v, apps, txs] = await Promise.all([
      firestoreGetDocWithUserToken<UserProfileDoc>("users", uid, params.userIdToken).catch(
        () => null,
      ),
      firestoreGetDocWithUserToken<DiscordConnectionDoc>(
        "discordConnections",
        uid,
        params.userIdToken,
      ).catch(() => null),
      firestoreGetDocWithUserToken<VipSubscriptionDoc>(
        "vipSubscriptions",
        uid,
        params.userIdToken,
      ).catch(() => null),
      firestoreQueryByFieldWithUserToken<Omit<MemberApplicationDoc, "id">>(
        "applications",
        "userId",
        uid,
        params.userIdToken,
        10,
      ).catch(() => []),
      firestoreQueryByFieldWithUserToken<Omit<PaymentTransactionDoc, "id">>(
        "paymentTransactions",
        "userId",
        uid,
        params.userIdToken,
        15,
      ).catch(() => []),
    ]);
    profile = p;
    discord = d;
    vipSub = v;
    applications = apps;
    transactions = txs;
  }

  const vipState = resolveMemberVipState({
    vipSubscription: vipSub,
    discordConnection: discord,
  });

  const sortedTxs = [...transactions]
    .sort((a, b) => Date.parse(String(b.createdAt ?? "")) - Date.parse(String(a.createdAt ?? "")))
    .slice(0, 6);

  const sortedApps = [...applications]
    .sort((a, b) => Date.parse(String(b.createdAt ?? "")) - Date.parse(String(a.createdAt ?? "")))
    .slice(0, 5);

  const identity = resolveMemberIdentity({
    uid,
    email: profile?.email || params.user.email,
    displayName: profile?.fullName || params.user.email || "Member",
    emailVerified: params.user.emailVerified,
    accountCreatedAt: profile?.createdAt,
    profile,
    discordConnection: discord,
    vipSubscription: vipSub,
    applications: sortedApps,
    transactions: sortedTxs,
    ownerConfig: getDesignatedOwnerConfig(),
  });

  return {
    account: {
      uid,
      email: profile?.email || params.user.email,
      fullName: profile?.fullName ?? null,
      emailVerified: params.user.emailVerified,
      role: identity.roleLabel,
      membershipStatus: identity.membershipStatus,
      badgesCount: `${identity.awardedBadges.length}/${FREE_CITY_BADGE_CATALOG.length}`,
      awardedBadges: identity.awardedBadges.map((b) => ({
        name: b.name,
        category: b.category,
        awardedAt: b.awardedAt,
      })),
    },
    discord: discord
      ? {
          connected: true,
          username: discord.username,
          globalName: discord.globalName ?? null,
          guildStatus: discord.guildStatus,
          botSyncStatus: discord.botSyncStatus ?? null,
          roles: discord.roles ?? [],
          level: discord.level ?? null,
          xp: discord.xp ?? null,
        }
      : { connected: false },
    vipMembership: {
      status: vipState.status,
      tierName: vipState.displayTierName,
      benefits: vipState.currentTier?.benefits ?? [],
      expiresAt: vipState.expiresAt,
      daysRemaining: vipState.daysRemaining,
      inGameDeliveryStatus: vipState.inGameDeliveryStatus,
      source: vipState.source,
    },
    recentApplications: sortedApps.map((app) => ({
      characterName: app.characterName,
      discordHandle: app.discordHandle,
      status: app.status,
      createdAt: app.createdAt,
    })),
    recentTransactions: sortedTxs.map((tx) => ({
      reference: tx.reference,
      packageName: tx.packageName,
      catalogType: tx.catalogType ?? "fc_topup",
      fcAmount: tx.fcAmount,
      amountFormatted: formatPriceMinor(tx.amountMinor, tx.currency),
      status: tx.status,
      deliveryStatus: tx.deliveryStatus,
      playerIdentifier: tx.playerIdentifier,
      createdAt: tx.createdAt,
    })),
  };
}

export async function fetchLivePublishedEvents(
  userIdToken: string | null,
): Promise<
  Array<{ title: string; startsAt: string; location: string | null; description: string }>
> {
  const adminOk = await isFirestoreAdminConfigured();
  const rows = adminOk
    ? await firestoreQueryByField<Omit<CommunityEventDoc, "id">>(
        "events",
        "published",
        true,
        12,
      ).catch(() => [])
    : await firestoreQueryByFieldWithUserToken<Omit<CommunityEventDoc, "id">>(
        "events",
        "published",
        true,
        userIdToken,
        12,
      ).catch(() => []);

  return rows
    .sort((a, b) => String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? "")))
    .slice(0, 8)
    .map((ev) => ({
      title: ev.title,
      startsAt: ev.startsAt,
      location: ev.location ?? null,
      description: ev.description,
    }));
}
