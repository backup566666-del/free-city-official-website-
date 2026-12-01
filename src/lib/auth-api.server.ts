// Server-side HTTP route handler for Firebase Auth account bootstrap & session verification (/api/auth/*).
// Mounted in src/server.ts before SSR handling.
import * as firebaseAdmin from "./firebase-admin.server";
import {
  bootstrapAuthUserRecords,
  firestoreGetDoc,
  firestoreGetDocWithUserToken,
  getFirestoreAdminStatus,
  isFirestoreAdminConfigured,
  verifyFirebaseIdTokenAllowUnverified,
} from "./firebase-admin.server";
import type { DiscordConnectionDoc } from "./firebase";
import { sendRegistrationConfirmationEmail } from "./receipts.server";
import { resolvePaymentPlayerId, type PlayerIdentityRecord } from "./topup-system";

const dispatchedWelcomeEmailUids = new Set<string>();

export function resetAuthApiWelcomeCacheForTests(): void {
  dispatchedWelcomeEmailUids.clear();
}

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

export async function handleAuthApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (!path.startsWith("/api/auth")) {
    return null;
  }

  try {
    const authHeader = request.headers.get("authorization");
    const userIdToken = extractBearerToken(authHeader);
    const user = await verifyFirebaseIdTokenAllowUnverified(authHeader);

    if (!user) {
      return jsonResponse({ error: "Valid Firebase ID token is required." }, 401);
    }

    if (path === "/api/auth/bootstrap" && request.method === "POST") {
      const body = await readJsonBody(request);
      const fullName = typeof body?.["fullName"] === "string" ? body["fullName"].trim() : undefined;
      const avatarUrl =
        typeof body?.["avatarUrl"] === "string" ? body["avatarUrl"].trim() : undefined;

      const result = await bootstrapAuthUserRecords({
        user,
        ...(fullName ? { fullName } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
      });

      let welcomeEmailStatus: string | undefined;
      const isNewUser = (result as { isNewUser?: boolean }).isNewUser === true;
      if (isNewUser && user.email && !dispatchedWelcomeEmailUids.has(user.uid)) {
        dispatchedWelcomeEmailUids.add(user.uid);
        try {
          const emailRes = await sendRegistrationConfirmationEmail({
            to: user.email,
            ...(fullName ? { fullName } : {}),
            freeCityPlayerId: result.freeCityPlayerId,
            emailVerified: user.emailVerified,
          });
          welcomeEmailStatus = emailRes.status;
        } catch (emailErr) {
          console.warn("Registration confirmation email dispatch skipped:", emailErr);
          welcomeEmailStatus = "failed";
        }
      }

      return jsonResponse({
        ok: true,
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        ...result,
        ...(welcomeEmailStatus ? { welcomeEmailStatus } : {}),
      });
    }

    if (path === "/api/auth/session-status" && request.method === "GET") {
      const adminReady = await isFirestoreAdminConfigured();
      let identity: PlayerIdentityRecord | null = null;
      let discord: DiscordConnectionDoc | null = null;

      if (adminReady) {
        [identity, discord] = await Promise.all([
          firestoreGetDoc<PlayerIdentityRecord>("playerIdentities", user.uid).catch(() => null),
          firestoreGetDoc<DiscordConnectionDoc>("discordConnections", user.uid).catch(() => null),
        ]);
      } else if (user.emailVerified && userIdToken) {
        [identity, discord] = await Promise.all([
          firestoreGetDocWithUserToken<PlayerIdentityRecord>(
            "playerIdentities",
            user.uid,
            userIdToken,
          ).catch(() => null),
          firestoreGetDocWithUserToken<DiscordConnectionDoc>(
            "discordConnections",
            user.uid,
            userIdToken,
          ).catch(() => null),
        ]);
      }

      const resolved = resolvePaymentPlayerId({
        freeCityPlayerId: identity?.freeCityPlayerId || discord?.freeCityPlayerId,
        discordUserId: identity?.discordUserId || discord?.discordUserId,
        userId: user.uid,
      });

      const firestoreAdmin =
        typeof firebaseAdmin.getFirestoreAdminStatus === "function"
          ? await getFirestoreAdminStatus()
          : {
              configured: adminReady,
              credentialSource: adminReady ? ("service_account_json" as const) : ("none" as const),
              projectId: "",
              databaseId: "",
            };

      return jsonResponse({
        ok: true,
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        freeCityPlayerId: resolved.id,
        isPermanent: resolved.isPermanent,
        discordLinked: Boolean(discord?.discordUserId || identity?.discordUserId),
        firestoreAdmin: {
          configured: firestoreAdmin.configured,
          credentialSource: firestoreAdmin.credentialSource,
          projectId: firestoreAdmin.projectId,
          databaseId: firestoreAdmin.databaseId,
        },
      });
    }

    return jsonResponse({ error: "Auth endpoint not found." }, 404);
  } catch (err) {
    console.error("Auth API error:", err);
    return jsonResponse({ error: "Authentication status check could not be completed." }, 500);
  }
}
