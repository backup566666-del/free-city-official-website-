// Client helpers for Free City Role & Badge System.
// Combines verified Firebase Auth/Firestore records with permission-checked /api/badges endpoints.
import type { User } from "firebase/auth";
import {
  resolveMemberIdentity,
  type FreeCityBadgeId,
  type FreeCityRoleId,
  type ResolvedMemberIdentity,
} from "./badges";
import {
  fetchAllUserProfilesForAdmin,
  fetchDiscordConnection,
  fetchMemberApplications,
  fetchMemberPaymentTransactions,
  fetchUserProfile,
  updateMemberRoleAndBadgesClient,
  type MemberBadgeGrantDoc,
  type UserProfileDoc,
} from "./firebase";
import { fetchMemberVipStatus } from "./payments-client";

async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown; message?: unknown };
    if (typeof body.error === "string" && body.error.trim()) return body.error;
    if (typeof body.message === "string" && body.message.trim()) return body.message;
  } catch {
    // Ignore non-JSON error bodies
  }
  return fallback;
}

export async function fetchResolvedMemberIdentity(
  user: User,
  profileOverride?: UserProfileDoc | null,
): Promise<ResolvedMemberIdentity> {
  const isVerified = user.emailVerified === true;
  const [profile, discord, vipStatusRes, applications, transactions] = isVerified
    ? await Promise.all([
        profileOverride !== undefined
          ? Promise.resolve(profileOverride)
          : fetchUserProfile(user.uid).catch(() => null),
        fetchDiscordConnection(user.uid).catch(() => null),
        fetchMemberVipStatus(user).catch(() => null),
        fetchMemberApplications(user.uid).catch(() => []),
        fetchMemberPaymentTransactions(user.uid).catch(() => []),
      ])
    : [profileOverride ?? null, null, null, [], []];

  const fallbackName =
    profile?.fullName || user.displayName || profile?.email || user.email || "Member";

  return resolveMemberIdentity({
    uid: user.uid,
    email: profile?.email || user.email || "",
    displayName: fallbackName,
    emailVerified: user.emailVerified === true,
    accountCreatedAt: user.metadata?.creationTime,
    profile,
    discordConnection: discord,
    vipSubscription: vipStatusRes?.subscription ?? null,
    applications,
    transactions,
  });
}

export async function fetchAdminBadgeMembers(adminUser: User): Promise<UserProfileDoc[]> {
  const token = await adminUser.getIdToken();
  const res = await fetch("/api/badges/members", {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(await readApiError(res, "Could not load member list."));
  }
  const data = (await res.json()) as {
    firestoreAdminConfigured?: boolean;
    members?: Array<{ uid: string; displayName: string; email: string; roleId: FreeCityRoleId }>;
  };
  if (data.firestoreAdminConfigured) {
    const clientRows = await fetchAllUserProfilesForAdmin().catch(() => []);
    if (clientRows.length > 0) return clientRows;
    return (data.members ?? []).map((m) => ({
      uid: m.uid,
      email: m.email,
      fullName: m.displayName,
      role: m.roleId,
      createdAt: "",
      updatedAt: "",
    }));
  }
  return await fetchAllUserProfilesForAdmin();
}

export async function awardMemberBadgeOrRole(params: {
  adminUser: User;
  targetProfile: UserProfileDoc;
  badgeId?: FreeCityBadgeId;
  roleId?: FreeCityRoleId;
  reason?: string;
}): Promise<void> {
  const token = await params.adminUser.getIdToken();
  const res = await fetch("/api/badges/award", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      targetUid: params.targetProfile.uid,
      ...(params.badgeId ? { badgeId: params.badgeId } : {}),
      ...(params.roleId ? { roleId: params.roleId } : {}),
      ...(params.reason ? { reason: params.reason } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(await readApiError(res, "Could not award badge or role."));
  }
  const result = (await res.json()) as {
    firestoreAdminConfigured: boolean;
    badgeGrant?: MemberBadgeGrantDoc;
    roleId?: FreeCityRoleId;
  };

  // When server Firestore Admin credentials aren't configured locally, execute the
  // firestore.rules-enforced update as the verified admin client.
  if (!result.firestoreAdminConfigured) {
    const existingBadges = Array.isArray(params.targetProfile.awardedBadges)
      ? [...params.targetProfile.awardedBadges]
      : [];
    if (!existingBadges.some((b) => b.badgeId === "citizen")) {
      existingBadges.unshift({
        badgeId: "citizen",
        awardedAt: new Date().toISOString(),
        awardedBy: "system",
        reason: "Default Free City registration badge",
      });
    }
    if (result.badgeGrant) {
      const nextList = existingBadges.filter((b) => b.badgeId !== result.badgeGrant!.badgeId);
      nextList.push(result.badgeGrant);
      existingBadges.splice(0, existingBadges.length, ...nextList);
    }
    const nextRole = result.roleId ?? params.targetProfile.role ?? "citizen";
    await updateMemberRoleAndBadgesClient(params.targetProfile.uid, {
      role: nextRole,
      awardedBadges: existingBadges,
    });
  }
}

export async function revokeMemberBadge(params: {
  adminUser: User;
  targetProfile: UserProfileDoc;
  badgeId: FreeCityBadgeId;
}): Promise<void> {
  const token = await params.adminUser.getIdToken();
  const res = await fetch("/api/badges/revoke", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      targetUid: params.targetProfile.uid,
      badgeId: params.badgeId,
    }),
  });
  if (!res.ok) {
    throw new Error(await readApiError(res, "Could not revoke badge."));
  }
  const result = (await res.json()) as { firestoreAdminConfigured: boolean };

  if (!result.firestoreAdminConfigured) {
    const nextBadges = (params.targetProfile.awardedBadges ?? []).filter(
      (b) => b.badgeId !== params.badgeId,
    );
    await updateMemberRoleAndBadgesClient(params.targetProfile.uid, {
      role: params.targetProfile.role ?? "citizen",
      awardedBadges: nextBadges,
    });
  }
}
