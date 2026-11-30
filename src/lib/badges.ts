// Single unified Free City Role, Verification, and Badge System.
// Shared across client UI, Firestore persistence, and server API validation.
// Never create a parallel/duplicate role system elsewhere.

import type {
  DiscordConnectionDoc,
  MemberApplicationDoc,
  PaymentTransactionDoc,
  UserProfileDoc,
} from "./firebase";
import { resolveMemberVipState, type VipSubscriptionDoc } from "./vip";

// Designated Owner identity anchors (Website & Project Owner).
// Identified strictly by verified Firebase Auth email (and exact UID when pinned via env).
export const DESIGNATED_OWNER_UID = "";
export const DESIGNATED_OWNER_EMAIL = "freecity354@gmail.com";

export type BadgeCategory =
  | "Leadership"
  | "Community"
  | "Development"
  | "Verification"
  | "VIP"
  | "Achievements"
  | "Citizenship";

export const BADGE_CATEGORIES: readonly BadgeCategory[] = [
  "Leadership",
  "Community",
  "Development",
  "Verification",
  "VIP",
  "Achievements",
  "Citizenship",
] as const;

export type FreeCityBadgeId =
  // Leadership
  | "founder"
  | "chief_administrator"
  | "administrator"
  | "deputy_administrator"
  // Community
  | "community_admin"
  | "community_manager"
  | "senior_moderator"
  | "moderator"
  | "community_support"
  // Development
  | "web_developer"
  | "backend_developer"
  | "frontend_developer"
  | "technical_team"
  // Verification
  | "verified_member"
  | "official_staff"
  // VIP
  | "bronze_vip"
  | "silver_vip"
  | "gold_vip"
  | "private_jet_vip"
  // Achievements
  | "veteran"
  | "early_supporter"
  | "event_champion"
  | "top_contributor"
  | "community_legend"
  // Citizenship
  | "citizen"
  | "active_citizen"
  | "trusted_citizen";

export type FreeCityRoleId =
  | "citizen"
  | "community_support"
  | "moderator"
  | "senior_moderator"
  | "community_manager"
  | "community_admin"
  | "technical_team"
  | "frontend_developer"
  | "backend_developer"
  | "web_developer"
  | "deputy_administrator"
  | "administrator"
  | "chief_administrator"
  | "founder";

export type BadgeGrantMode =
  | "default_citizen"
  | "owner_identity"
  | "firebase_email_verified"
  | "vip_subscription"
  | "activity_or_admin"
  | "admin_only";

export type BadgeVisualTone =
  "gold" | "royal" | "emerald" | "electric" | "bronze" | "silver" | "amber" | "slate";

export type FreeCityBadgeDefinition = {
  id: FreeCityBadgeId;
  name: string;
  category: BadgeCategory;
  description: string;
  eligibilityHint: string;
  grantMode: BadgeGrantMode;
  assignableByAdmin: boolean;
  protectedOwnerOnly: boolean;
  tone: BadgeVisualTone;
};

export const FREE_CITY_BADGE_CATALOG: readonly FreeCityBadgeDefinition[] = [
  // Leadership
  {
    id: "founder",
    name: "Founder",
    category: "Leadership",
    description: "Founder and designated owner of Free City Organization and Story Hub.",
    eligibilityHint: "Reserved strictly for the verified designated owner UID and email.",
    grantMode: "owner_identity",
    assignableByAdmin: false,
    protectedOwnerOnly: true,
    tone: "gold",
  },
  {
    id: "chief_administrator",
    name: "Chief Administrator",
    category: "Leadership",
    description:
      "Highest administrative authority overseeing all Free City operations and security.",
    eligibilityHint: "Reserved strictly for the verified designated owner UID and email.",
    grantMode: "owner_identity",
    assignableByAdmin: false,
    protectedOwnerOnly: true,
    tone: "gold",
  },
  {
    id: "administrator",
    name: "Administrator",
    category: "Leadership",
    description:
      "Authorized senior administrator with platform and community governance oversight.",
    eligibilityHint: "Designated owner or authorized staff promotion.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "royal",
  },
  {
    id: "deputy_administrator",
    name: "Deputy Administrator",
    category: "Leadership",
    description: "Executive deputy supporting server leadership and policy enforcement.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "royal",
  },

  // Community
  {
    id: "community_admin",
    name: "Community Admin",
    category: "Community",
    description: "Oversees Free City community leadership, staff coordination, and events.",
    eligibilityHint: "Designated owner or authorized administrator award.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },
  {
    id: "community_manager",
    name: "Community Manager",
    category: "Community",
    description: "Leads community engagement, member onboarding, and Discord coordination.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },
  {
    id: "senior_moderator",
    name: "Senior Moderator",
    category: "Community",
    description: "Experienced moderator guiding moderation teams and complex rule reviews.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },
  {
    id: "moderator",
    name: "Moderator",
    category: "Community",
    description: "Keeps Free City roleplay and community spaces fair and respectful.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },
  {
    id: "community_support",
    name: "Community Support",
    category: "Community",
    description: "Assists Free City citizens with onboarding, questions, and support tickets.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },

  // Development
  {
    id: "web_developer",
    name: "Web Developer",
    category: "Development",
    description: "Builds and maintains the official Free City Story Hub web platform.",
    eligibilityHint: "Designated owner or authorized administrator award.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },
  {
    id: "backend_developer",
    name: "Backend Developer",
    category: "Development",
    description: "Engineers APIs, security controls, payment verification, and infrastructure.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },
  {
    id: "frontend_developer",
    name: "Frontend Developer",
    category: "Development",
    description: "Crafts responsive interfaces and visual experiences across Free City.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },
  {
    id: "technical_team",
    name: "Technical Team",
    category: "Development",
    description: "Core technical contributor supporting Free City servers, bots, and tooling.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },

  // Verification
  {
    id: "verified_member",
    name: "Verified Member",
    category: "Verification",
    description: "Email ownership confirmed directly by Firebase Authentication.",
    eligibilityHint: "Granted automatically only when Firebase emailVerified is true.",
    grantMode: "firebase_email_verified",
    assignableByAdmin: false,
    protectedOwnerOnly: false,
    tone: "emerald",
  },
  {
    id: "official_staff",
    name: "Official Staff",
    category: "Verification",
    description: "Recognized official Free City staff member.",
    eligibilityHint: "Awarded exclusively by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "emerald",
  },

  // VIP
  {
    id: "bronze_vip",
    name: "Bronze VIP",
    category: "VIP",
    description: "Active Bronze VIP Titans monthly tier supporter.",
    eligibilityHint: "Synced strictly from an active verified Bronze VIP subscription.",
    grantMode: "vip_subscription",
    assignableByAdmin: false,
    protectedOwnerOnly: false,
    tone: "bronze",
  },
  {
    id: "silver_vip",
    name: "Silver VIP",
    category: "VIP",
    description: "Active Silver VIP Titans monthly tier supporter.",
    eligibilityHint: "Synced strictly from an active verified Silver VIP subscription.",
    grantMode: "vip_subscription",
    assignableByAdmin: false,
    protectedOwnerOnly: false,
    tone: "silver",
  },
  {
    id: "gold_vip",
    name: "Gold VIP",
    category: "VIP",
    description: "Active Gold VIP Titans monthly tier supporter.",
    eligibilityHint: "Synced strictly from an active verified Gold VIP subscription.",
    grantMode: "vip_subscription",
    assignableByAdmin: false,
    protectedOwnerOnly: false,
    tone: "gold",
  },
  {
    id: "private_jet_vip",
    name: "Private Jet VIP",
    category: "VIP",
    description: "Active Private Jet VIP Titans premier monthly tier supporter.",
    eligibilityHint: "Synced strictly from an active verified Private Jet VIP subscription.",
    grantMode: "vip_subscription",
    assignableByAdmin: false,
    protectedOwnerOnly: false,
    tone: "royal",
  },

  // Achievements
  {
    id: "veteran",
    name: "Veteran",
    category: "Achievements",
    description: "Long-standing Free City member recognized for sustained commitment.",
    eligibilityHint: "180+ days verified Free City tenure or authorized administrator award.",
    grantMode: "activity_or_admin",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "amber",
  },
  {
    id: "early_supporter",
    name: "Early Supporter",
    category: "Achievements",
    description: "Supporter who backed Free City with verified platform contributions.",
    eligibilityHint: "Verified successful Paystack contribution or authorized administrator award.",
    grantMode: "activity_or_admin",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "amber",
  },
  {
    id: "event_champion",
    name: "Event Champion",
    category: "Achievements",
    description: "Winner of an official Free City community event or tournament.",
    eligibilityHint: "Awarded by an authorized administrator for event victories.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "amber",
  },
  {
    id: "top_contributor",
    name: "Top Contributor",
    category: "Achievements",
    description: "High-impact community contributor driving Free City discussions and roleplay.",
    eligibilityHint:
      "Verified Level 15+ / 5,000+ XP Discord activity or authorized administrator award.",
    grantMode: "activity_or_admin",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "amber",
  },
  {
    id: "community_legend",
    name: "Community Legend",
    category: "Achievements",
    description: "Distinguished honor reserved for iconic Free City community figures.",
    eligibilityHint: "Awarded by an authorized administrator.",
    grantMode: "admin_only",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "gold",
  },

  // Citizenship
  {
    id: "citizen",
    name: "Citizen",
    category: "Citizenship",
    description: "Registered Free City Story Hub citizen.",
    eligibilityHint: "Automatically granted to every newly registered account.",
    grantMode: "default_citizen",
    assignableByAdmin: false,
    protectedOwnerOnly: false,
    tone: "slate",
  },
  {
    id: "active_citizen",
    name: "Active Citizen",
    category: "Citizenship",
    description: "Verified Free City Discord server member or approved roleplay citizen.",
    eligibilityHint:
      "Verified Free City Discord server membership, approved character, or admin award.",
    grantMode: "activity_or_admin",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "electric",
  },
  {
    id: "trusted_citizen",
    name: "Trusted Citizen",
    category: "Citizenship",
    description:
      "Established citizen in good standing with verified identity and active RP participation.",
    eligibilityHint: "Verified email, Discord membership, approved character, or admin award.",
    grantMode: "activity_or_admin",
    assignableByAdmin: true,
    protectedOwnerOnly: false,
    tone: "emerald",
  },
] as const;

export const ROLE_LABELS: Record<FreeCityRoleId, string> = {
  citizen: "Citizen",
  community_support: "Community Support",
  moderator: "Moderator",
  senior_moderator: "Senior Moderator",
  community_manager: "Community Manager",
  community_admin: "Community Admin",
  technical_team: "Technical Team",
  frontend_developer: "Frontend Developer",
  backend_developer: "Backend Developer",
  web_developer: "Web Developer",
  deputy_administrator: "Deputy Administrator",
  administrator: "Administrator",
  chief_administrator: "Chief Administrator",
  founder: "Founder & Chief Administrator",
};

export const PROTECTED_OWNER_BADGE_IDS: readonly FreeCityBadgeId[] = [
  "founder",
  "chief_administrator",
];

export const PROTECTED_OWNER_ROLE_IDS: readonly FreeCityRoleId[] = [
  "founder",
  "chief_administrator",
];

export const DESIGNATED_OWNER_BADGE_IDS: readonly FreeCityBadgeId[] = [
  "founder",
  "chief_administrator",
  "community_admin",
  "web_developer",
  "verified_member",
  "administrator",
  "citizen",
];

export type StoredBadgeGrant = {
  badgeId: string;
  awardedAt: string;
  awardedBy?: string;
  reason?: string;
};

export type ResolvedAwardedBadge = FreeCityBadgeDefinition & {
  awardedAt: string;
  awardSource: string;
};

export type ResolvedMemberIdentity = {
  uid: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  isDesignatedOwner: boolean;
  roleId: FreeCityRoleId;
  roleLabel: string;
  membershipStatus: string;
  awardedBadges: ResolvedAwardedBadge[];
};

const BADGE_MAP = new Map<FreeCityBadgeId, FreeCityBadgeDefinition>(
  FREE_CITY_BADGE_CATALOG.map((badge) => [badge.id, badge]),
);

export function getBadgeDefinition(id: string): FreeCityBadgeDefinition | null {
  return BADGE_MAP.get(id as FreeCityBadgeId) ?? null;
}

export function isValidFreeCityBadgeId(value: unknown): value is FreeCityBadgeId {
  return typeof value === "string" && BADGE_MAP.has(value as FreeCityBadgeId);
}

export function isValidFreeCityRoleId(value: unknown): value is FreeCityRoleId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ROLE_LABELS, value);
}

export function getRoleLabel(roleId: FreeCityRoleId): string {
  return ROLE_LABELS[roleId];
}

export function canAdminAssignBadge(badgeId: FreeCityBadgeId): boolean {
  const def = BADGE_MAP.get(badgeId);
  if (!def) return false;
  if (def.protectedOwnerOnly) return false;
  return def.assignableByAdmin;
}

export function canAdminAssignRole(roleId: FreeCityRoleId): boolean {
  return !PROTECTED_OWNER_ROLE_IDS.includes(roleId);
}

/**
 * Identifies the designated website owner strictly via BOTH:
 * 1) Verified Firebase Auth `emailVerified === true`
 * 2) Exact Firebase Auth `uid` matching the configured owner UID
 * 3) Exact normalized `email` matching the configured owner email
 * Never matches on displayName or first-login order.
 */
export function isDesignatedOwnerIdentity(
  user:
    | {
        uid?: string | null;
        email?: string | null;
        emailVerified?: boolean | null;
      }
    | null
    | undefined,
  ownerConfig?: { ownerUid?: string; ownerEmail?: string },
): boolean {
  if (!user || user.emailVerified !== true) return false;
  const expectedUid = (ownerConfig?.ownerUid ?? DESIGNATED_OWNER_UID).trim();
  const expectedEmail = (ownerConfig?.ownerEmail ?? DESIGNATED_OWNER_EMAIL).trim().toLowerCase();
  if (!expectedEmail) return false;
  const actualUid = (user.uid ?? "").trim();
  const actualEmail = (user.email ?? "").trim().toLowerCase();
  if (!actualUid || actualEmail !== expectedEmail) return false;
  if (expectedUid) {
    return actualUid === expectedUid;
  }
  return true;
}

function toIsoDateOrFallback(value: unknown, fallbackIso: string): string {
  if (typeof value === "string" && value.trim()) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: unknown }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return fallbackIso;
}

const VIP_TIER_TO_BADGE: Record<string, FreeCityBadgeId> = {
  vip_bronze: "bronze_vip",
  vip_silver: "silver_vip",
  vip_gold: "gold_vip",
  vip_private_jet: "private_jet_vip",
};

export function resolveMemberIdentity(params: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  accountCreatedAt?: unknown;
  profile?: UserProfileDoc | null;
  discordConnection?: DiscordConnectionDoc | null;
  vipSubscription?: VipSubscriptionDoc | null;
  applications?: MemberApplicationDoc[];
  transactions?: PaymentTransactionDoc[];
  ownerConfig?: { ownerUid?: string; ownerEmail?: string };
  nowMs?: number;
}): ResolvedMemberIdentity {
  const nowMs = params.nowMs ?? Date.now();
  const fallbackIso = toIsoDateOrFallback(
    params.profile?.createdAt ?? params.accountCreatedAt,
    new Date(nowMs).toISOString(),
  );

  const isOwner = isDesignatedOwnerIdentity(
    {
      uid: params.uid,
      email: params.email,
      emailVerified: params.emailVerified,
    },
    params.ownerConfig,
  );

  const storedRole = params.profile?.role;
  let roleId: FreeCityRoleId = "citizen";
  if (isOwner) {
    roleId = "founder";
  } else if (isValidFreeCityRoleId(storedRole) && !PROTECTED_OWNER_ROLE_IDS.includes(storedRole)) {
    roleId = storedRole;
  }

  const earnedMap = new Map<FreeCityBadgeId, { awardedAt: string; awardSource: string }>();
  const addBadge = (badgeId: FreeCityBadgeId, awardedAt: string, awardSource: string) => {
    if (!earnedMap.has(badgeId)) {
      earnedMap.set(badgeId, { awardedAt, awardSource });
    }
  };

  // 1. Designated Owner Badges (Founder, Chief Administrator, Community Admin, Web Developer, Administrator + Verified Member when emailVerified)
  if (isOwner) {
    addBadge("founder", fallbackIso, "Designated Owner");
    addBadge("chief_administrator", fallbackIso, "Designated Owner");
    addBadge("administrator", fallbackIso, "Designated Owner");
    addBadge("community_admin", fallbackIso, "Designated Owner");
    addBadge("web_developer", fallbackIso, "Designated Owner");
  }

  // 2. Real Verified Member Badge — strictly governed by Firebase Auth emailVerified === true
  if (params.emailVerified === true) {
    addBadge("verified_member", fallbackIso, "Firebase Auth Verified");
  }

  // 3. VIP Badges — strictly governed by verified active VIP subscription or verified bot premium
  const vipState = resolveMemberVipState({
    vipSubscription: params.vipSubscription ?? null,
    discordConnection: params.discordConnection ?? null,
    nowMs,
  });
  if (vipState.status === "active" && vipState.currentTier) {
    const vipBadgeId = VIP_TIER_TO_BADGE[vipState.currentTier.id];
    if (vipBadgeId) {
      addBadge(
        vipBadgeId,
        toIsoDateOrFallback(vipState.startsAt ?? params.vipSubscription?.updatedAt, fallbackIso),
        vipState.source === "paystack_verified"
          ? "Verified VIP Subscription"
          : "Synced Free City VIP",
      );
    }
  }

  // 4. Default Citizen Badge (Every registered account)
  const storedCitizen = params.profile?.awardedBadges?.find((g) => g.badgeId === "citizen");
  addBadge(
    "citizen",
    toIsoDateOrFallback(storedCitizen?.awardedAt, fallbackIso),
    "Default Citizen Registration",
  );

  // 5. Real Qualifying Activity Achievements & Citizenship Progression (zero fabricated rewards)
  const conn = params.discordConnection ?? null;
  const hasActiveServerMember = Boolean(
    conn && conn.guildStatus === "member" && conn.guildPending === false,
  );
  const approvedApp = (params.applications ?? []).find((app) => app.status === "approved");

  if (hasActiveServerMember || approvedApp) {
    const activeAt = hasActiveServerMember
      ? toIsoDateOrFallback(conn?.connectedAt, fallbackIso)
      : toIsoDateOrFallback(approvedApp?.updatedAt ?? approvedApp?.createdAt, fallbackIso);
    addBadge("active_citizen", activeAt, "Qualifying Community Activity");
  }

  if (params.emailVerified && hasActiveServerMember && approvedApp) {
    addBadge(
      "trusted_citizen",
      toIsoDateOrFallback(approvedApp.updatedAt ?? conn?.connectedAt, fallbackIso),
      "Verified Citizen Standing",
    );
  }

  const successfulTx = (params.transactions ?? []).find((tx) => tx.status === "successful");
  if (successfulTx) {
    addBadge(
      "early_supporter",
      toIsoDateOrFallback(successfulTx.verifiedAt ?? successfulTx.createdAt, fallbackIso),
      "Verified Paystack Support",
    );
  }

  if (
    conn &&
    ((typeof conn.level === "number" && conn.level >= 15) ||
      (typeof conn.xp === "number" && conn.xp >= 5000))
  ) {
    addBadge(
      "top_contributor",
      toIsoDateOrFallback(conn.botSyncedAt ?? conn.updatedAt, fallbackIso),
      "Verified Bot Progression",
    );
  }

  const memberSinceMs = Date.parse(fallbackIso);
  if (!Number.isNaN(memberSinceMs) && nowMs - memberSinceMs >= 180 * 24 * 60 * 60 * 1000) {
    addBadge(
      "veteran",
      new Date(memberSinceMs + 180 * 24 * 60 * 60 * 1000).toISOString(),
      "180-Day Membership Tenure",
    );
  }

  // 6. Explicitly Admin-Awarded Badges (filter out protected owner badges, verified_member, and VIP badges so they can NEVER be spoofed)
  for (const grant of params.profile?.awardedBadges ?? []) {
    if (!isValidFreeCityBadgeId(grant.badgeId)) continue;
    const def = BADGE_MAP.get(grant.badgeId);
    if (!def || !def.assignableByAdmin || def.protectedOwnerOnly) continue;
    addBadge(
      grant.badgeId,
      toIsoDateOrFallback(grant.awardedAt, fallbackIso),
      grant.reason?.trim()
        ? `Admin Award · ${grant.reason.trim()}`
        : "Authorized Administrator Award",
    );
  }

  // Preserve canonical catalog order when returning earned badges
  const awardedBadges: ResolvedAwardedBadge[] = [];
  for (const def of FREE_CITY_BADGE_CATALOG) {
    const grant = earnedMap.get(def.id);
    if (grant) {
      awardedBadges.push({
        ...def,
        awardedAt: grant.awardedAt,
        awardSource: grant.awardSource,
      });
    }
  }

  const membershipStatus =
    vipState.status === "active"
      ? `Active VIP · ${vipState.displayTierName ?? "VIP Titans"}`
      : vipState.status === "expired"
        ? `VIP Expired · ${hasActiveServerMember ? "Active Free City Member" : "Citizen"}`
        : hasActiveServerMember
          ? "Active Free City Member"
          : params.emailVerified
            ? "Verified Citizen Member"
            : "Unverified Citizen Member";

  return {
    uid: params.uid,
    displayName: params.displayName,
    email: params.email,
    emailVerified: params.emailVerified,
    isDesignatedOwner: isOwner,
    roleId,
    roleLabel: ROLE_LABELS[roleId],
    membershipStatus,
    awardedBadges,
  };
}
