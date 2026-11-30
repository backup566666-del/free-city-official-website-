import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { handleAdminApiRequest } from "./lib/admin-api.server";
import { handleAiApiRequest } from "./lib/ai-api.server";
import { handleAuthApiRequest } from "./lib/auth-api.server";
import { handleBadgesApiRequest } from "./lib/badges-api.server";
import { handleIntegrationApiRequest } from "./lib/discord-api.server";
import { handleFirebaseAuthProxyRequest } from "./lib/firebase-auth-proxy.server";
import { handlePaymentsApiRequest } from "./lib/payments-api.server";
import {
  handleProjectTeamApiRequest,
  handlePublicWebsiteApiRequest,
  handleRbacApiRequest,
} from "./lib/project-team-api.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const authProxyResponse = await handleFirebaseAuthProxyRequest(request);
      if (authProxyResponse) return authProxyResponse;

      const authApiResponse = await handleAuthApiRequest(request);
      if (authApiResponse) return authApiResponse;

      const rbacResponse = await handleRbacApiRequest(request);
      if (rbacResponse) return rbacResponse;

      const publicWebsiteResponse = await handlePublicWebsiteApiRequest(request);
      if (publicWebsiteResponse) return publicWebsiteResponse;

      const apiResponse = await handleIntegrationApiRequest(request);
      if (apiResponse) return apiResponse;

      const paymentsResponse = await handlePaymentsApiRequest(request);
      if (paymentsResponse) return paymentsResponse;

      const badgesResponse = await handleBadgesApiRequest(request);
      if (badgesResponse) return badgesResponse;

      const aiResponse = await handleAiApiRequest(request);
      if (aiResponse) return aiResponse;

      const adminResponse = await handleAdminApiRequest(request);
      if (adminResponse) return adminResponse;

      const projectTeamResponse = await handleProjectTeamApiRequest(request);
      if (projectTeamResponse) return projectTeamResponse;

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
