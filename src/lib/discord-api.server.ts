// Server-side HTTP route handler for Discord OAuth2 and Free City Railway Bot API integration.
// Mounted inside src/server.ts before SSR handling.
import {
  buildAuthorizeUrl,
  DISCORD_CALLBACK_PATH,
  DISCORD_OAUTH_MESSAGE_TYPE,
  DISCORD_OAUTH_STORAGE_KEY,
  normalizeRedirectOrigin,
} from "./discord";
import {
  completeMemberDiscordLink,
  discordEnv,
  disconnectMemberDiscord,
  getMemberDiscordConnectionSummary,
  getMemberPermanentPlayerIdentity,
  issueOAuthState,
  syncMemberDiscordAndBot,
} from "./discord.server";
import * as firebaseAdmin from "./firebase-admin.server";
import { isFirestoreAdminConfigured, verifyFirebaseIdToken } from "./firebase-admin.server";
import { probeRailwayBotHealth, railwayBotEnv } from "./freecity-bot.server";

function isDesignatedTechnicalOperator(user: {
  uid: string;
  email: string;
  emailVerified: boolean;
}): boolean {
  try {
    if (typeof firebaseAdmin.isServerDesignatedOwner === "function") {
      return firebaseAdmin.isServerDesignatedOwner(user);
    }
  } catch {
    // Fall back when partial test mocks omit isServerDesignatedOwner.
  }
  const expectedUid = (process.env["FREE_CITY_OWNER_UID"] ?? "").trim();
  const expectedEmail = (process.env["FREE_CITY_OWNER_EMAIL"] ?? "freecity354@gmail.com")
    .trim()
    .toLowerCase();
  return (
    user.emailVerified &&
    user.email.trim().toLowerCase() === expectedEmail &&
    (!expectedUid || user.uid.trim() === expectedUid)
  );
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

function safeJsonForHtml(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function renderDiscordPopupCallbackHtml(params: {
  code: string | null;
  state: string | null;
  error: string | null;
}): Response {
  const payload = {
    type: DISCORD_OAUTH_MESSAGE_TYPE,
    code: params.code,
    state: params.state,
    error: params.error,
  };
  const serialized = safeJsonForHtml(payload);
  const storageKey = safeJsonForHtml(DISCORD_OAUTH_STORAGE_KEY);
  const callbackPath = safeJsonForHtml(DISCORD_CALLBACK_PATH);

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Connecting Discord — Free City Organization</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #090612;
        color: #f8f7ff;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        padding: 24px;
        text-align: center;
      }
      .card {
        max-width: 420px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(20, 14, 38, 0.88);
        border-radius: 18px;
        padding: 28px 24px;
      }
      p { margin: 0; line-height: 1.5; color: #c7c3d8; font-size: 14px; }
      h1 { margin: 0 0 10px; font-size: 18px; letter-spacing: 0.04em; text-transform: uppercase; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Free City Discord Link</h1>
      <p id="status">Completing your Discord connection…</p>
    </div>
    <script>
      (function () {
        var payload = ${serialized};
        if (window.opener) {
          try {
            window.opener.postMessage(payload, "*");
            window.close();
          } catch (e) {}
          var el = document.getElementById("status");
          if (el) {
            el.textContent = payload.error
              ? "Discord authorization cancelled. You can close this window."
              : "Authorization received. Finishing setup in your Free City dashboard — you may close this window.";
          }
          return;
        }
        try {
          sessionStorage.setItem(${storageKey}, JSON.stringify(payload));
        } catch (e) {}
        window.location.replace(${callbackPath});
      })();
    </script>
  </body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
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

export async function handleIntegrationApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (path === DISCORD_CALLBACK_PATH && request.method === "GET") {
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const oauthError = url.searchParams.get("error");
    if (code || oauthError) {
      return renderDiscordPopupCallbackHtml({ code, state, error: oauthError });
    }
    return null;
  }

  if (!path.startsWith("/api/discord") && path !== "/api/integration/status") {
    return null;
  }

  const authHeader = request.headers.get("authorization");
  const userIdToken = extractBearerToken(authHeader);
  const user = await verifyFirebaseIdToken(authHeader);
  if (!user) {
    return jsonResponse({ error: "Please sign in with a verified account first." }, 401);
  }

  try {
    // Designated technical operator infrastructure status probe
    if (path === "/api/integration/status" && request.method === "GET") {
      if (!isDesignatedTechnicalOperator(user)) {
        return jsonResponse(
          { error: "Infrastructure status is restricted to the technical operator." },
          403,
        );
      }

      const discord = discordEnv();
      const railway = railwayBotEnv();
      const firestoreAdminConfigured = await isFirestoreAdminConfigured();
      const shouldProbe = url.searchParams.get("probe") === "1";

      const health = shouldProbe
        ? await probeRailwayBotHealth()
        : {
            configured: railway.configured,
            apiHost: railway.apiHost,
            reachable: null,
            statusCode: null,
            message: railway.configured
              ? "Community sync service configured."
              : "Community sync service is not configured.",
          };

      return jsonResponse({
        botApiConfigured: health.configured,
        botApiHost: health.apiHost,
        botApiReachable: health.reachable,
        botApiStatusCode: health.statusCode,
        botApiMessage: health.message,
        oauthConfigured: discord.oauthConfigured,
        guildConfigured: discord.guildConfigured,
        firestoreAdminConfigured,
      });
    }

    if (path === "/api/discord/start" && request.method === "POST") {
      const discord = discordEnv();
      if (!discord.oauthConfigured) {
        return jsonResponse(
          { error: "Discord linking is temporarily unavailable. Please try again later." },
          503,
        );
      }

      const body = await readJsonBody(request);
      const rawOrigin = typeof body?.["origin"] === "string" ? body["origin"] : "";
      const origin = normalizeRedirectOrigin(rawOrigin);
      if (!origin) {
        return jsonResponse({ error: "Invalid redirect origin for Discord authorization." }, 400);
      }

      const redirectUri = `${origin}${DISCORD_CALLBACK_PATH}`;
      const state = await issueOAuthState(user.uid, redirectUri);

      return jsonResponse({
        ok: true,
        url: buildAuthorizeUrl(discord.clientId, redirectUri, state),
        redirectUri,
      });
    }

    if (path === "/api/discord/connection" && request.method === "GET") {
      const [connection, identity] = await Promise.all([
        getMemberDiscordConnectionSummary(user.uid, userIdToken),
        getMemberPermanentPlayerIdentity(user.uid, userIdToken),
      ]);
      return jsonResponse({
        ok: true,
        linked: Boolean(connection?.discordUserId),
        connection,
        identity,
      });
    }

    if (path === "/api/discord/complete" && request.method === "POST") {
      const body = await readJsonBody(request);
      const code = typeof body?.["code"] === "string" ? body["code"].trim() : "";
      const state = typeof body?.["state"] === "string" ? body["state"].trim() : "";
      if (!code || code.length > 512 || !state || state.length < 16 || state.length > 256) {
        return jsonResponse({ error: "Missing or malformed Discord OAuth parameters." }, 400);
      }

      const result = await completeMemberDiscordLink({
        userId: user.uid,
        code,
        state,
        ...(userIdToken ? { userIdToken } : {}),
      });

      if (!result.ok) {
        return jsonResponse({ error: result.message }, result.status);
      }

      return jsonResponse({
        ok: true,
        botSyncStatus: result.botSyncStatus,
        freeCityPlayerId: result.freeCityPlayerId,
        ...(result.message ? { message: result.message } : {}),
      });
    }

    if (path === "/api/discord/sync" && request.method === "POST") {
      const result = await syncMemberDiscordAndBot(user.uid, userIdToken);
      if (!result.ok) {
        return jsonResponse({ error: result.message }, result.status);
      }
      return jsonResponse({
        ok: true,
        botSyncStatus: result.botSyncStatus,
        ...(result.freeCityPlayerId ? { freeCityPlayerId: result.freeCityPlayerId } : {}),
        ...(result.message ? { message: result.message } : {}),
      });
    }

    if (path === "/api/discord/disconnect" && request.method === "POST") {
      await disconnectMemberDiscord(user.uid);
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: "Not found." }, 404);
  } catch (err) {
    console.error("Integration API error:", err);
    return jsonResponse(
      { error: "Request could not be completed right now. Please try again shortly." },
      500,
    );
  }
}
