// Server-side HTTP route handler for FREE CITY AI assistant and Admin AI Controls.
// Mounted inside src/server.ts before SSR handling.
import {
  getAdminAiSettingsView,
  getPublicAiStatus,
  updateAdminAiSettings,
} from "./ai-config.server";
import * as firebaseAdmin from "./firebase-admin.server";
import { verifyFirebaseIdToken } from "./firebase-admin.server";
import { generateFreeCityAiReply, type IncomingChatTurn } from "./freecity-ai.server";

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

function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("cf-connecting-ip")?.trim() || "local";
}

export async function handleAiApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (!path.startsWith("/api/ai")) {
    return null;
  }

  try {
    if (path === "/api/ai/status" && request.method === "GET") {
      const status = await getPublicAiStatus();
      return jsonResponse(status);
    }

    if (path === "/api/ai/chat" && request.method === "POST") {
      const authHeader = request.headers.get("authorization");
      let user = null;
      let userIdToken: string | null = null;
      if (authHeader) {
        userIdToken = extractBearerToken(authHeader);
        user = await verifyFirebaseIdToken(authHeader);
        if (!user) {
          return jsonResponse(
            { error: "Your Google session could not be verified. Please sign in again." },
            401,
          );
        }
      }

      const body = await readJsonBody(request);
      const rawMessages = Array.isArray(body?.["messages"]) ? body["messages"] : [];
      const messages: IncomingChatTurn[] = rawMessages
        .filter((item): item is { role: unknown; content: unknown } =>
          Boolean(item && typeof item === "object"),
        )
        .map((item) => ({
          role: item.role === "assistant" ? "assistant" : "user",
          content: typeof item.content === "string" ? item.content : "",
        }));

      const currentPath =
        typeof body?.["currentPath"] === "string" ? body["currentPath"].slice(0, 120) : "/";
      const useWebSearch = body?.["useWebSearch"] === true;

      const result = await generateFreeCityAiReply({
        messages,
        currentPath,
        useWebSearch,
        user,
        userIdToken,
        clientIp: extractClientIp(request),
      });

      if (!result.ok) {
        return jsonResponse({ error: result.message }, result.status);
      }

      return jsonResponse({
        ok: true,
        reply: result.reply,
        sources: result.sources,
        personalDataUsed: result.personalDataUsed,
        webSearchUsed: result.webSearchUsed,
        searchConfigured: result.searchConfigured,
        model: result.model,
        remainingQuota: result.remainingQuota,
      });
    }

    if (path === "/api/ai/admin/settings") {
      const user = await verifyFirebaseIdToken(request.headers.get("authorization"));
      if (!user) {
        return jsonResponse({ error: "Please sign in with a verified Google account first." }, 401);
      }
      if (!isDesignatedTechnicalOperator(user)) {
        return jsonResponse(
          { error: "AI infrastructure controls are restricted to the technical operator." },
          403,
        );
      }

      if (request.method === "GET") {
        const view = await getAdminAiSettingsView();
        return jsonResponse(view);
      }

      if (request.method === "PUT") {
        const body = await readJsonBody(request);
        if (!body) {
          return jsonResponse({ error: "Invalid JSON settings payload." }, 400);
        }
        const updated = await updateAdminAiSettings({
          adminUid: user.uid,
          input: body,
        });
        return jsonResponse(updated);
      }
    }

    return jsonResponse({ error: "Not found." }, 404);
  } catch (err) {
    console.error("AI API error:", err);
    return jsonResponse({ error: "FREE CITY AI could not process your request right now." }, 500);
  }
}
