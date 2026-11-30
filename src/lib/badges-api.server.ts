// Server-side HTTP route handler for Free City Role, Verification & Badge System.
// Mounted inside src/server.ts before SSR handling.
import {
  canAdminAssignBadge,
  canAdminAssignRole,
  isValidFreeCityBadgeId,
  isValidFreeCityRoleId,
  resolveMemberIdentity,
  type FreeCityRoleId,
} from "./badges";
import type {
  DiscordConnectionDoc,
  MemberApplicationDoc,
  MemberBadgeGrantDoc,
  PaymentTransactionDoc,
  UserProfileDoc,
} from "./firebase";
import {
  firestoreGetDoc,
  firestoreGetDocWithUserToken,
  firestoreListDocs,
  firestoreQueryByField,
  firestoreQueryByFieldWithUserToken,
  firestoreSetDoc,
  getDesignatedOwnerConfig,
  isFirestoreAdminConfigured,
  isServerAuthorizedAdmin,
  verifyFirebaseIdToken,
  verifyFirebaseIdTokenAllowUnverified,
} from "./firebase-admin.server";
import type { VipSubscriptionDoc } from "./vip";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader || !authorizationHeader.startsWith("Bearer ")) return null;
  const token = authorizationHeader.slice("Bearer ".length).trim();
  return token || null;
}

export async function handleBadgesApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (!path.startsWith("/api/badges")) {
    return null;
  }

  try {
    const authHeader = request.headers.get("authorization");

    if (path === "/api/badges/me" && request.method === "GET") {
      const caller = await verifyFirebaseIdTokenAllowUnverified(authHeader);
      if (!caller) {
        return jsonResponse({ error: "Please sign in with Google first." }, 401);
      }

      const idToken = extractBearerToken(authHeader);
      const adminOk = await isFirestoreAdminConfigured();
      const ownerConfig = getDesignatedOwnerConfig();

      let profile: UserProfileDoc | null = null;
      let discord: DiscordConnectionDoc | null = null;
      let vipSub: VipSubscriptionDoc | null = null;
      let applications: MemberApplicationDoc[] = [];
      let transactions: PaymentTransactionDoc[] = [];

      if (adminOk) {
        [profile, discord, vipSub, applications, transactions] = await Promise.all([
          firestoreGetDoc<UserProfileDoc>("users", caller.uid).catch(() => null),
          firestoreGetDoc<DiscordConnectionDoc>("discordConnections", caller.uid).catch(() => null),
          firestoreGetDoc<VipSubscriptionDoc>("vipSubscriptions", caller.uid).catch(() => null),
          firestoreQueryByField<Omit<MemberApplicationDoc, "id">>(
            "applications",
            "userId",
            caller.uid,
            15,
          ).catch(() => []),
          firestoreQueryByField<Omit<PaymentTransactionDoc, "id">>(
            "paymentTransactions",
            "userId",
            caller.uid,
            20,
          ).catch(() => []),
        ]);
      } else if (caller.emailVerified) {
        [profile, discord, vipSub, applications, transactions] = await Promise.all([
          firestoreGetDocWithUserToken<UserProfileDoc>("users", caller.uid, idToken).catch(
            () => null,
          ),
          firestoreGetDocWithUserToken<DiscordConnectionDoc>(
            "discordConnections",
            caller.uid,
            idToken,
          ).catch(() => null),
          firestoreGetDocWithUserToken<VipSubscriptionDoc>(
            "vipSubscriptions",
            caller.uid,
            idToken,
          ).catch(() => null),
          firestoreQueryByFieldWithUserToken<Omit<MemberApplicationDoc, "id">>(
            "applications",
            "userId",
            caller.uid,
            idToken,
            15,
          ).catch(() => []),
          firestoreQueryByFieldWithUserToken<Omit<PaymentTransactionDoc, "id">>(
            "paymentTransactions",
            "userId",
            caller.uid,
            idToken,
            20,
          ).catch(() => []),
        ]);
      }

      const identity = resolveMemberIdentity({
        uid: caller.uid,
        email: profile?.email || caller.email,
        displayName: profile?.fullName || caller.email || "Member",
        emailVerified: caller.emailVerified,
        accountCreatedAt: profile?.createdAt,
        profile,
        discordConnection: discord,
        vipSubscription: vipSub,
        applications,
        transactions,
        ownerConfig,
      });

      return jsonResponse({
        ok: true,
        firestoreAdminConfigured: adminOk,
        identity,
      });
    }

    // All admin badge management endpoints require verified email + authorized admin check
    const adminUser = await verifyFirebaseIdToken(authHeader);
    if (!adminUser) {
      return jsonResponse({ error: "Please sign in with a verified Google account first." }, 401);
    }

    const authorizedAdmin = await isServerAuthorizedAdmin(adminUser);
    if (!authorizedAdmin) {
      return jsonResponse(
        { error: "Only authorized Free City administrators can manage member roles and badges." },
        403,
      );
    }

    const ownerConfig = getDesignatedOwnerConfig();
    const adminOk = await isFirestoreAdminConfigured();

    if (path === "/api/badges/members" && request.method === "GET") {
      if (!adminOk) {
        return jsonResponse({
          ok: true,
          firestoreAdminConfigured: false,
          members: [],
        });
      }

      const rawProfiles = await firestoreListDocs<UserProfileDoc>("users", 100);
      const members = await Promise.all(
        rawProfiles.map(async (prof) => {
          const targetUid = prof.uid || prof.id;
          const [discord, vipSub] = await Promise.all([
            firestoreGetDoc<DiscordConnectionDoc>("discordConnections", targetUid).catch(
              () => null,
            ),
            firestoreGetDoc<VipSubscriptionDoc>("vipSubscriptions", targetUid).catch(() => null),
          ]);
          const isTargetOwner =
            targetUid === ownerConfig.ownerUid &&
            (prof.email ?? "").trim().toLowerCase() === ownerConfig.ownerEmail;
          return resolveMemberIdentity({
            uid: targetUid,
            email: prof.email ?? "",
            displayName: prof.fullName || prof.email || targetUid,
            emailVerified: isTargetOwner, // Client SDK/Auth governs live emailVerified for self; admin view marks designated owner verified
            accountCreatedAt: prof.createdAt,
            profile: prof,
            discordConnection: discord,
            vipSubscription: vipSub,
            ownerConfig,
          });
        }),
      );

      return jsonResponse({
        ok: true,
        firestoreAdminConfigured: true,
        members,
      });
    }

    if (path === "/api/badges/award" && request.method === "POST") {
      const body = await readJsonBody(request);
      const targetUid = typeof body?.["targetUid"] === "string" ? body["targetUid"].trim() : "";
      const rawBadgeId = body?.["badgeId"];
      const rawRoleId = body?.["roleId"];
      const reason =
        typeof body?.["reason"] === "string" ? body["reason"].trim().slice(0, 140) : "";

      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        return jsonResponse({ error: "Invalid target member UID." }, 400);
      }

      if (rawBadgeId !== undefined && rawBadgeId !== null && rawBadgeId !== "") {
        if (!isValidFreeCityBadgeId(rawBadgeId)) {
          return jsonResponse({ error: "Unknown Free City badge identifier." }, 400);
        }
        if (!canAdminAssignBadge(rawBadgeId)) {
          return jsonResponse(
            {
              error:
                "That badge is protected or automatically verified (Founder, Chief Administrator, Verified Member, VIP, and Citizen cannot be manually assigned).",
            },
            403,
          );
        }
      }

      if (rawRoleId !== undefined && rawRoleId !== null && rawRoleId !== "") {
        if (!isValidFreeCityRoleId(rawRoleId)) {
          return jsonResponse({ error: "Unknown Free City role identifier." }, 400);
        }
        if (!canAdminAssignRole(rawRoleId)) {
          return jsonResponse(
            {
              error:
                "Founder and Chief Administrator roles are locked strictly to the designated owner.",
            },
            403,
          );
        }
      }

      const validBadgeId = isValidFreeCityBadgeId(rawBadgeId) ? rawBadgeId : null;
      const validRoleId = isValidFreeCityRoleId(rawRoleId) ? rawRoleId : null;

      if (!validBadgeId && !validRoleId) {
        return jsonResponse({ error: "Select a badge or role to update." }, 400);
      }

      const grant: MemberBadgeGrantDoc | null = validBadgeId
        ? {
            badgeId: validBadgeId,
            awardedAt: new Date().toISOString(),
            awardedBy: adminUser.uid,
            ...(reason ? { reason } : {}),
          }
        : null;

      if (!adminOk) {
        return jsonResponse({
          ok: true,
          firestoreAdminConfigured: false,
          validated: true,
          targetUid,
          ...(grant ? { badgeGrant: grant } : {}),
          ...(rawRoleId && isValidFreeCityRoleId(rawRoleId) ? { roleId: rawRoleId } : {}),
        });
      }

      const existingProfile = await firestoreGetDoc<UserProfileDoc>("users", targetUid);
      if (!existingProfile) {
        return jsonResponse({ error: "Target member profile was not found in Firestore." }, 404);
      }

      const currentBadges = Array.isArray(existingProfile.awardedBadges)
        ? [...existingProfile.awardedBadges]
        : [];
      if (!currentBadges.some((b) => b.badgeId === "citizen")) {
        currentBadges.unshift({
          badgeId: "citizen",
          awardedAt:
            typeof existingProfile.createdAt === "string"
              ? existingProfile.createdAt
              : new Date().toISOString(),
          awardedBy: "system",
          reason: "Default Free City registration badge",
        });
      }
      if (grant) {
        const filtered = currentBadges.filter((b) => b.badgeId !== grant.badgeId);
        filtered.push(grant);
        currentBadges.splice(0, currentBadges.length, ...filtered);
      }

      const nextRole: FreeCityRoleId =
        rawRoleId && isValidFreeCityRoleId(rawRoleId)
          ? rawRoleId
          : isValidFreeCityRoleId(existingProfile.role)
            ? existingProfile.role
            : "citizen";

      await firestoreSetDoc("users", targetUid, {
        ...existingProfile,
        uid: targetUid,
        role: nextRole,
        awardedBadges: currentBadges,
        updatedAt: new Date().toISOString(),
      });

      return jsonResponse({
        ok: true,
        firestoreAdminConfigured: true,
        targetUid,
        roleId: nextRole,
        awardedBadges: currentBadges,
      });
    }

    if (path === "/api/badges/revoke" && request.method === "POST") {
      const body = await readJsonBody(request);
      const targetUid = typeof body?.["targetUid"] === "string" ? body["targetUid"].trim() : "";
      const rawBadgeId = body?.["badgeId"];

      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        return jsonResponse({ error: "Invalid target member UID." }, 400);
      }
      if (!isValidFreeCityBadgeId(rawBadgeId) || !canAdminAssignBadge(rawBadgeId)) {
        return jsonResponse(
          {
            error:
              "Protected, automatic Verification, VIP, and Citizen badges cannot be manually revoked.",
          },
          403,
        );
      }

      if (!adminOk) {
        return jsonResponse({
          ok: true,
          firestoreAdminConfigured: false,
          validated: true,
          targetUid,
          revokedBadgeId: rawBadgeId,
        });
      }

      const existingProfile = await firestoreGetDoc<UserProfileDoc>("users", targetUid);
      if (!existingProfile) {
        return jsonResponse({ error: "Target member profile was not found in Firestore." }, 404);
      }

      const nextBadges = (existingProfile.awardedBadges ?? []).filter(
        (b) => b.badgeId !== rawBadgeId,
      );
      await firestoreSetDoc("users", targetUid, {
        ...existingProfile,
        uid: targetUid,
        awardedBadges: nextBadges,
        updatedAt: new Date().toISOString(),
      });

      return jsonResponse({
        ok: true,
        firestoreAdminConfigured: true,
        targetUid,
        awardedBadges: nextBadges,
      });
    }

    return jsonResponse({ error: "Not found." }, 404);
  } catch (err) {
    console.error("Badges API error:", err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Badge API request failed." },
      500,
    );
  }
}
