// Server-side HTTP API handler for Free City Administration Control Center (/api/admin/*).
// Mounted in src/server.ts before SSR handling. Enforce authentication, verified email,
// active appointment, and granular RBAC permissions on every single route.

import {
  ADMIN_PERMISSION_META,
  hasAdminPermission,
  isValidAdminPermissionKey,
  isValidAdminRoleKey,
  type AdminPermissionKey,
  type AdminPresenceStatus,
  type AdminRequestCategory,
  type AdminRequestStatus,
  type CitizenStatus,
  type CommunicationTemplate,
  type DisciplinaryActionType,
  type MemberAccountStatus,
  type MemberAdminNote,
  type MemberCategory,
  type ModerationQueueStatus,
  type ModerationTargetType,
} from "./admin";
import {
  actOnModerationReport,
  addMemberAdminNote,
  amendOrRevokeDisciplinaryRecord,
  appendAdminAuditLog,
  appointAdminMember,
  assertCallerPermission,
  computeAdminReports,
  createAdminRequest,
  createModerationReport,
  getAdminOverviewDashboard,
  getCommunicationsHub,
  getMemberFullDossier,
  issueDisciplinaryAction,
  listAdminMembers,
  listAdminRequests,
  listAdminRoster,
  listCitizensAndApplications,
  listDisciplinaryRecords,
  listModerationReports,
  listMemberGovernanceStatusForSelf,
  listUnifiedAuditLogs,
  resolveAdminRequest,
  resolveServerAdminContext,
  reviewCitizenApplication,
  sendAdminOfficialEmail,
  updateAdminPresence,
  updateAdminRosterMember,
  updateEmailTransportConfig,
  updateMemberGovernance,
  updateMemberRestrictionOrSuspension,
  upsertCommunicationTemplate,
} from "./admin.server";
import { serializeReportToCsv } from "./admin";
import { getAdminAiSettingsView, updateAdminAiSettings } from "./ai-config.server";
import { discordEnv } from "./discord.server";
import { isFirestoreAdminConfigured, verifyFirebaseIdToken } from "./firebase-admin.server";
import { probeRailwayBotHealth, railwayBotEnv } from "./freecity-bot.server";
import {
  assignAdminDeliveryOrder,
  getAdminPaystackSettings,
  getReceiptForMemberOrAdmin,
  initiatePaystackRefund,
  listAdminDeliveryOrders,
  listAllAdminPaymentTransactions,
  resendReceiptForOrder,
  testAdminPaystackConnection,
  updateAdminOrderStatus,
  updateAdminPaystackSettings,
} from "./paystack.server";
import { generateReceiptPdfBuffer } from "./receipts.server";
import type { OrderDeliveryStatus } from "./topup-system";
import {
  deleteCommunityEvent,
  deleteFaction,
  deleteWebsiteAnnouncement,
  getWebsiteManagementState,
  listAllEventsForGovernance,
  listFactions,
  upsertCommunityEvent,
  upsertFaction,
  upsertWebsiteAnnouncement,
} from "./project-team.server";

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

function resolveRequestOrigin(request: Request, url: URL): string {
  const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const fwdProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (fwdHost && /^[a-zA-Z0-9.:-]+$/.test(fwdHost)) {
    return `${fwdProto === "http" ? "http" : "https"}://${fwdHost}`;
  }
  const host = request.headers.get("host")?.trim();
  if (host && /^[a-zA-Z0-9.:-]+$/.test(host)) {
    const proto = host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https";
    return `${proto}://${host}`;
  }
  return url.origin;
}

const VALID_PRESENCE_STATUSES = new Set<AdminPresenceStatus>(["online", "busy", "offline"]);
const VALID_CITIZEN_STATUSES = new Set<CitizenStatus>([
  "none",
  "pending",
  "verified_citizen",
  "revoked",
]);
const VALID_MEMBER_CATEGORIES = new Set<MemberCategory>([
  "website_member",
  "verified_citizen",
  "vip_supporter",
  "staff",
]);
const VALID_ACCOUNT_STATUSES = new Set<MemberAccountStatus>([
  "active",
  "restricted",
  "suspended",
  "banned",
]);
const VALID_NOTE_CATEGORIES = new Set<MemberAdminNote["category"]>([
  "general",
  "moderation",
  "finance",
  "citizenship",
]);
const VALID_MOD_QUEUES = new Set<ModerationQueueStatus>([
  "new",
  "under_review",
  "action_taken",
  "resolved",
  "appealed",
]);
const VALID_MOD_TARGET_TYPES = new Set<ModerationTargetType>(["post", "comment", "account"]);
const VALID_DISCIPLINARY_ACTIONS = new Set<DisciplinaryActionType>([
  "verbal_warning",
  "written_warning",
  "strike_1",
  "strike_2",
  "strike_3",
  "temp_suspension",
  "permanent_ban",
  "custom_penalty",
]);
const VALID_REQUEST_CATEGORIES = new Set<AdminRequestCategory>([
  "admin_request",
  "permission_request",
  "refund_request",
  "member_appeal",
  "moderation_appeal",
  "account_restoration",
  "technical_request",
  "website_improvement",
]);
const VALID_MEMBER_SELF_APPEAL_CATEGORIES = new Set<AdminRequestCategory>([
  "member_appeal",
  "moderation_appeal",
  "account_restoration",
]);
const VALID_TEMPLATE_CATEGORIES = new Set<CommunicationTemplate["category"]>([
  "disciplinary",
  "receipt",
  "appeal",
  "citizen",
  "announcement",
]);
const ALLOWED_DELIVERY_STATUSES = new Set<OrderDeliveryStatus>([
  "Awaiting Delivery",
  "Processing",
  "Delivered",
  "Failed",
  "Refunded",
]);

export async function handleAdminApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (!path.startsWith("/api/admin")) {
    return null;
  }

  try {
    const authHeader = request.headers.get("authorization");
    const userIdToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.slice("Bearer ".length).trim() || null
        : null;
    const user = await verifyFirebaseIdToken(authHeader);
    if (!user) {
      return jsonResponse({ error: "Please sign in with a verified Google account first." }, 401);
    }

    const requestOrigin = resolveRequestOrigin(request, url);

    // -----------------------------------------------------------------------
    // 1. Caller RBAC Resolution (/api/admin/me) — accessible to any signed-in user
    // -----------------------------------------------------------------------
    if (path === "/api/admin/me" && request.method === "GET") {
      const caller = await resolveServerAdminContext(user);
      const isAuthorizedAdmin = Boolean(caller?.isAuthorizedAdmin && caller.status === "active");
      return jsonResponse({
        ok: true,
        isAuthorizedAdmin,
        caller: isAuthorizedAdmin ? caller : null,
      });
    }

    // -----------------------------------------------------------------------
    // 2. Member Self-Service Standing, Appeals & Content Reporting
    // -----------------------------------------------------------------------
    if (path === "/api/admin/member-self/status" && request.method === "GET") {
      const data = await listMemberGovernanceStatusForSelf(user.uid);
      return jsonResponse({ ok: true, ...data });
    }

    if (path === "/api/admin/member-self/appeal" && request.method === "POST") {
      const body = await readJsonBody(request);
      const rawCat = typeof body?.["category"] === "string" ? body["category"].trim() : "";
      if (!VALID_MEMBER_SELF_APPEAL_CATEGORIES.has(rawCat as AdminRequestCategory)) {
        return jsonResponse(
          {
            error:
              "Appeal category must be member_appeal, moderation_appeal, or account_restoration.",
          },
          400,
        );
      }
      const title = typeof body?.["title"] === "string" ? body["title"] : "";
      const details = typeof body?.["details"] === "string" ? body["details"] : "";
      const relatedReference =
        typeof body?.["relatedReference"] === "string" ? body["relatedReference"] : undefined;
      const result = await createAdminRequest({
        category: rawCat as AdminRequestCategory,
        title,
        details,
        requesterUid: user.uid,
        requesterEmail: user.email,
        requesterName: user.email.split("@")[0] || user.uid,
        ...(relatedReference ? { relatedReference } : {}),
      });
      if (!result.ok) {
        return jsonResponse({ error: result.message }, result.status);
      }
      return jsonResponse({ ok: true, item: result.item }, 201);
    }

    if (path === "/api/admin/member-self/report" && request.method === "POST") {
      const body = await readJsonBody(request);
      const rawType = typeof body?.["targetType"] === "string" ? body["targetType"].trim() : "";
      if (!VALID_MOD_TARGET_TYPES.has(rawType as ModerationTargetType)) {
        return jsonResponse({ error: "targetType must be post, comment, or account." }, 400);
      }
      const targetId = typeof body?.["targetId"] === "string" ? body["targetId"].trim() : "";
      const targetAuthorName =
        typeof body?.["targetAuthorName"] === "string" ? body["targetAuthorName"].trim() : "";
      const contentSnippet =
        typeof body?.["contentSnippet"] === "string" ? body["contentSnippet"].trim() : "";
      const category =
        typeof body?.["category"] === "string" ? body["category"].trim() : "rule_violation";
      const reason = typeof body?.["reason"] === "string" ? body["reason"].trim() : "";
      if (!targetId || reason.length < 4) {
        return jsonResponse(
          { error: "Provide a targetId and clear reason (min 4 characters)." },
          400,
        );
      }
      const report = await createModerationReport({
        targetType: rawType as ModerationTargetType,
        targetId,
        ...(typeof body?.["targetUid"] === "string" && body["targetUid"].trim()
          ? { targetUid: body["targetUid"].trim() }
          : {}),
        targetAuthorName: targetAuthorName || "Member",
        contentSnippet: contentSnippet || reason,
        category,
        reason,
        reporterUid: user.uid,
        reporterName: user.email.split("@")[0] || user.email,
      });
      return jsonResponse({ ok: true, report }, 201);
    }

    // -----------------------------------------------------------------------
    // 3. Appointed Active Administrator Gate for all Control Center routes
    // -----------------------------------------------------------------------
    const caller = await resolveServerAdminContext(user);
    if (!caller || !caller.isAuthorizedAdmin || caller.status !== "active") {
      return jsonResponse(
        {
          error:
            "Active Free City Administration appointment is required. Contact Founder or Project Team.",
        },
        403,
      );
    }

    // Presence switcher (any active appointed admin)
    if (path === "/api/admin/presence" && request.method === "POST") {
      const body = await readJsonBody(request);
      const nextPresence =
        typeof body?.["presenceStatus"] === "string" ? body["presenceStatus"].trim() : "";
      if (!VALID_PRESENCE_STATUSES.has(nextPresence as AdminPresenceStatus)) {
        return jsonResponse({ error: "presenceStatus must be online, busy, or offline." }, 400);
      }
      const updated = await updateAdminPresence(caller, nextPresence as AdminPresenceStatus);
      return jsonResponse({ ok: true, caller: updated });
    }

    // Overview Dashboard
    if (path === "/api/admin/overview" && request.method === "GET") {
      const check = assertCallerPermission(caller, "overview.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const data = await getAdminOverviewDashboard(check.caller);
      return jsonResponse({ ok: true, ...data });
    }

    // -----------------------------------------------------------------------
    // 4. All Members Directory & 9-Tab Member Dossier
    // -----------------------------------------------------------------------
    if (path === "/api/admin/members" && request.method === "GET") {
      const check = assertCallerPermission(caller, "members.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const page = Number(url.searchParams.get("page") ?? "1");
      const pageSize = Number(url.searchParams.get("pageSize") ?? "20");
      const sortDir = url.searchParams.get("sortDir") === "asc" ? "asc" : "desc";
      const result = await listAdminMembers({
        caller: user,
        userIdToken,
        search: url.searchParams.get("search") ?? "",
        memberCategory: url.searchParams.get("memberCategory") ?? "all",
        citizenStatus: url.searchParams.get("citizenStatus") ?? "all",
        accountStatus: url.searchParams.get("accountStatus") ?? "all",
        disciplinaryStatus: url.searchParams.get("disciplinaryStatus") ?? "all",
        sortBy: url.searchParams.get("sortBy") ?? "registrationDate",
        sortDir,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 20,
      });
      return jsonResponse({ ok: true, ...result });
    }

    const memberGovMatch = path.match(
      /^\/api\/admin\/members\/([a-zA-Z0-9_-]{1,128})\/governance$/,
    );
    if (memberGovMatch && request.method === "POST") {
      const canManageCitizens = hasAdminPermission(caller.permissions, "citizens.manage");
      const canDisciplineMember = hasAdminPermission(caller.permissions, "members.discipline");
      if (!canManageCitizens && !canDisciplineMember) {
        return jsonResponse(
          { error: "Permission denied: citizens.manage or members.discipline required." },
          403,
        );
      }
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);

      const rawCitizenStatus = body["citizenStatus"];
      if (
        rawCitizenStatus !== undefined &&
        !VALID_CITIZEN_STATUSES.has(rawCitizenStatus as CitizenStatus)
      ) {
        return jsonResponse({ error: "Invalid citizenStatus." }, 400);
      }
      if (rawCitizenStatus !== undefined && !canManageCitizens) {
        return jsonResponse(
          { error: "Permission denied: modifying citizen verification requires citizens.manage." },
          403,
        );
      }
      const rawCategory = body["memberCategory"];
      if (
        rawCategory !== undefined &&
        !VALID_MEMBER_CATEGORIES.has(rawCategory as MemberCategory)
      ) {
        return jsonResponse({ error: "Invalid memberCategory." }, 400);
      }

      const res = await updateMemberGovernance({
        caller,
        targetUid: memberGovMatch[1]!,
        ...(typeof body["username"] === "string" ? { username: body["username"] } : {}),
        ...(typeof body["inGameId"] === "string" ? { inGameId: body["inGameId"] } : {}),
        ...(typeof body["factionOrDepartment"] === "string"
          ? { factionOrDepartment: body["factionOrDepartment"] }
          : {}),
        ...(rawCitizenStatus !== undefined
          ? { citizenStatus: rawCitizenStatus as CitizenStatus }
          : {}),
        ...(rawCategory !== undefined ? { memberCategory: rawCategory as MemberCategory } : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, governance: res.governance });
    }

    const memberRestrictMatch = path.match(
      /^\/api\/admin\/members\/([a-zA-Z0-9_-]{1,128})\/restrict$/,
    );
    if (memberRestrictMatch && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const rawStatus =
        typeof body["accountStatus"] === "string" ? body["accountStatus"].trim() : "";
      if (!VALID_ACCOUNT_STATUSES.has(rawStatus as MemberAccountStatus)) {
        return jsonResponse(
          { error: "accountStatus must be active, restricted, suspended, or banned." },
          400,
        );
      }
      const requiredPerm: AdminPermissionKey =
        rawStatus === "suspended" || rawStatus === "banned" || rawStatus === "active"
          ? "members.suspend"
          : "members.restrict";
      const permCheck =
        hasAdminPermission(caller.permissions, requiredPerm) ||
        (rawStatus === "active" && hasAdminPermission(caller.permissions, "members.restrict"));
      if (!permCheck) {
        return jsonResponse(
          { error: `Permission denied: "${requiredPerm}" is required for this status update.` },
          403,
        );
      }
      const restrictedFeatures = Array.isArray(body["restrictedFeatures"])
        ? body["restrictedFeatures"].filter((f): f is string => typeof f === "string")
        : undefined;
      const res = await updateMemberRestrictionOrSuspension({
        caller,
        targetUid: memberRestrictMatch[1]!,
        accountStatus: rawStatus as MemberAccountStatus,
        ...(restrictedFeatures !== undefined ? { restrictedFeatures } : {}),
        ...(typeof body["suspendedUntil"] === "string" || body["suspendedUntil"] === null
          ? { suspendedUntil: body["suspendedUntil"] as string | null }
          : {}),
        reason: typeof body["reason"] === "string" ? body["reason"] : "",
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, governance: res.governance });
    }

    const memberNotesMatch = path.match(/^\/api\/admin\/members\/([a-zA-Z0-9_-]{1,128})\/notes$/);
    if (memberNotesMatch && request.method === "POST") {
      const check = assertCallerPermission(caller, "members.notes");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const rawCat = typeof body["category"] === "string" ? body["category"].trim() : "general";
      const category = VALID_NOTE_CATEGORIES.has(rawCat as MemberAdminNote["category"])
        ? (rawCat as MemberAdminNote["category"])
        : "general";
      const res = await addMemberAdminNote({
        caller,
        targetUid: memberNotesMatch[1]!,
        category,
        content: typeof body["content"] === "string" ? body["content"] : "",
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, note: res.note }, 201);
    }

    const memberDetailMatch = path.match(/^\/api\/admin\/members\/([a-zA-Z0-9_-]{1,128})$/);
    if (memberDetailMatch && request.method === "GET") {
      const check = assertCallerPermission(caller, "members.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const dossier = await getMemberFullDossier({
        targetUid: memberDetailMatch[1]!,
        includePayments: hasAdminPermission(caller.permissions, "payments.view"),
      });
      if (!dossier) return jsonResponse({ error: "Member dossier not found." }, 404);
      return jsonResponse({ ok: true, dossier });
    }

    // -----------------------------------------------------------------------
    // 5. Citizens Management (Strictly Separated Verified Citizens)
    // -----------------------------------------------------------------------
    if (path === "/api/admin/citizens" && request.method === "GET") {
      const check = assertCallerPermission(caller, "citizens.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const data = await listCitizensAndApplications(user, userIdToken);
      return jsonResponse({ ok: true, ...data });
    }

    const reviewAppMatch = path.match(
      /^\/api\/admin\/citizens\/applications\/([a-zA-Z0-9_-]{1,128})\/review$/,
    );
    if (reviewAppMatch && request.method === "POST") {
      const check = assertCallerPermission(caller, "citizens.manage");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      const decision =
        body?.["decision"] === "approved" || body?.["decision"] === "rejected"
          ? body["decision"]
          : null;
      if (!decision) {
        return jsonResponse({ error: "decision must be 'approved' or 'rejected'." }, 400);
      }
      const res = await reviewCitizenApplication({
        caller,
        applicationId: reviewAppMatch[1]!,
        decision,
        ...(typeof body?.["factionOrDepartment"] === "string"
          ? { factionOrDepartment: body["factionOrDepartment"] }
          : {}),
        ...(typeof body?.["inGameId"] === "string" ? { inGameId: body["inGameId"] } : {}),
        ...(typeof body?.["verifyAsCitizen"] === "boolean"
          ? { verifyAsCitizen: body["verifyAsCitizen"] }
          : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, application: res.application });
    }

    // -----------------------------------------------------------------------
    // 6. Administrator Management Roster & Founder Permission Matrix
    // -----------------------------------------------------------------------
    if (path === "/api/admin/roster" && request.method === "GET") {
      if (
        !hasAdminPermission(caller.permissions, "admins.view") &&
        !hasAdminPermission(caller.permissions, "admins.manage")
      ) {
        return jsonResponse({ error: "Permission denied: admins.view required." }, 403);
      }
      const data = await listAdminRoster(caller);
      return jsonResponse({ ok: true, ...data, permissionMeta: ADMIN_PERMISSION_META });
    }

    if (path === "/api/admin/roster/appoint" && request.method === "POST") {
      const check = assertCallerPermission(caller, "admins.manage");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const role = body["role"];
      if (!isValidAdminRoleKey(role)) {
        return jsonResponse({ error: "Invalid administrator role key." }, 400);
      }
      const res = await appointAdminMember({
        caller,
        targetIdentifier:
          typeof body["targetIdentifier"] === "string" ? body["targetIdentifier"] : "",
        role,
        ...(typeof body["notes"] === "string" ? { notes: body["notes"] } : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, record: res.record }, 201);
    }

    const rosterUpdateMatch = path.match(/^\/api\/admin\/roster\/([a-zA-Z0-9_-]{1,128})$/);
    if (rosterUpdateMatch && request.method === "PATCH") {
      const check = assertCallerPermission(caller, "admins.manage");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);

      const rawRole = body["role"];
      if (rawRole !== undefined && !isValidAdminRoleKey(rawRole)) {
        return jsonResponse({ error: "Invalid administrator role." }, 400);
      }
      const rawStatus = body["status"];
      if (
        rawStatus !== undefined &&
        rawStatus !== "active" &&
        rawStatus !== "suspended" &&
        rawStatus !== "revoked"
      ) {
        return jsonResponse({ error: "status must be active, suspended, or revoked." }, 400);
      }

      const allowPerms = Array.isArray(body["customAllowPermissions"])
        ? body["customAllowPermissions"].filter((p): p is AdminPermissionKey =>
            isValidAdminPermissionKey(p),
          )
        : undefined;
      const denyPerms = Array.isArray(body["customDenyPermissions"])
        ? body["customDenyPermissions"].filter((p): p is AdminPermissionKey =>
            isValidAdminPermissionKey(p),
          )
        : undefined;

      const res = await updateAdminRosterMember({
        caller,
        targetUid: rosterUpdateMatch[1]!,
        ...(rawRole !== undefined ? { role: rawRole } : {}),
        ...(rawStatus !== undefined ? { status: rawStatus } : {}),
        ...(allowPerms !== undefined ? { customAllowPermissions: allowPerms } : {}),
        ...(denyPerms !== undefined ? { customDenyPermissions: denyPerms } : {}),
        ...(typeof body["notes"] === "string" ? { notes: body["notes"] } : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, record: res.record });
    }

    // -----------------------------------------------------------------------
    // 7. Website Moderation Queues
    // -----------------------------------------------------------------------
    if (path === "/api/admin/moderation" && request.method === "GET") {
      const check = assertCallerPermission(caller, "moderation.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const queue = url.searchParams.get("queue") ?? "all";
      const reports = await listModerationReports(queue);
      return jsonResponse({ ok: true, reports });
    }

    if (path === "/api/admin/moderation" && request.method === "POST") {
      if (
        !hasAdminPermission(caller.permissions, "moderation.act") &&
        !hasAdminPermission(caller.permissions, "moderation.view")
      ) {
        return jsonResponse({ error: "Permission denied: moderation access required." }, 403);
      }
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const rawType = typeof body["targetType"] === "string" ? body["targetType"].trim() : "post";
      if (!VALID_MOD_TARGET_TYPES.has(rawType as ModerationTargetType)) {
        return jsonResponse({ error: "targetType must be post, comment, or account." }, 400);
      }
      const targetId = typeof body["targetId"] === "string" ? body["targetId"].trim() : "";
      const reason = typeof body["reason"] === "string" ? body["reason"].trim() : "";
      if (!targetId || reason.length < 4) {
        return jsonResponse({ error: "Provide targetId and a reason (min 4 chars)." }, 400);
      }
      const report = await createModerationReport({
        targetType: rawType as ModerationTargetType,
        targetId,
        ...(typeof body["targetUid"] === "string" && body["targetUid"].trim()
          ? { targetUid: body["targetUid"].trim() }
          : {}),
        targetAuthorName:
          typeof body["targetAuthorName"] === "string" && body["targetAuthorName"].trim()
            ? body["targetAuthorName"].trim()
            : "Member",
        contentSnippet:
          typeof body["contentSnippet"] === "string" && body["contentSnippet"].trim()
            ? body["contentSnippet"].trim()
            : reason,
        category: typeof body["category"] === "string" ? body["category"] : "rule_violation",
        reason,
        reporterUid: caller.uid,
        reporterName: caller.username,
      });
      return jsonResponse({ ok: true, report }, 201);
    }

    const moderationPatchMatch = path.match(/^\/api\/admin\/moderation\/([a-zA-Z0-9_-]{1,128})$/);
    if (moderationPatchMatch && request.method === "PATCH") {
      const check = assertCallerPermission(caller, "moderation.act");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const queueStatus = typeof body["queueStatus"] === "string" ? body["queueStatus"].trim() : "";
      if (!VALID_MOD_QUEUES.has(queueStatus as ModerationQueueStatus)) {
        return jsonResponse(
          { error: "queueStatus must be new, under_review, action_taken, resolved, or appealed." },
          400,
        );
      }
      const restrictFeatures = Array.isArray(body["restrictTargetFeatures"])
        ? body["restrictTargetFeatures"].filter((f): f is string => typeof f === "string")
        : undefined;
      const res = await actOnModerationReport({
        caller,
        reportId: moderationPatchMatch[1]!,
        queueStatus: queueStatus as ModerationQueueStatus,
        ...(typeof body["contentRemoved"] === "boolean"
          ? { contentRemoved: body["contentRemoved"] }
          : {}),
        ...(typeof body["actionSummary"] === "string"
          ? { actionSummary: body["actionSummary"] }
          : {}),
        ...(typeof body["responseToReporter"] === "string"
          ? { responseToReporter: body["responseToReporter"] }
          : {}),
        ...(restrictFeatures !== undefined ? { restrictTargetFeatures: restrictFeatures } : {}),
        ...(typeof body["issueWarningReason"] === "string"
          ? { issueWarningReason: body["issueWarningReason"] }
          : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, report: res.report });
    }

    // -----------------------------------------------------------------------
    // 8. Disciplinary Center
    // -----------------------------------------------------------------------
    if (path === "/api/admin/discipline" && request.method === "GET") {
      const check = assertCallerPermission(caller, "discipline.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const targetUid = url.searchParams.get("targetUid") ?? undefined;
      const records = await listDisciplinaryRecords(targetUid);
      return jsonResponse({ ok: true, records });
    }

    if (path === "/api/admin/discipline" && request.method === "POST") {
      if (
        !hasAdminPermission(caller.permissions, "discipline.issue") &&
        !hasAdminPermission(caller.permissions, "members.discipline")
      ) {
        return jsonResponse(
          { error: "Permission denied: discipline.issue or members.discipline required." },
          403,
        );
      }
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const actionType = typeof body["actionType"] === "string" ? body["actionType"].trim() : "";
      if (!VALID_DISCIPLINARY_ACTIONS.has(actionType as DisciplinaryActionType)) {
        return jsonResponse({ error: "Invalid disciplinary actionType." }, 400);
      }
      const durationRaw = body["durationHours"];
      const durationHours =
        typeof durationRaw === "number" && Number.isFinite(durationRaw) ? durationRaw : null;

      const res = await issueDisciplinaryAction({
        caller,
        targetUid: typeof body["targetUid"] === "string" ? body["targetUid"] : "",
        actionType: actionType as DisciplinaryActionType,
        reason: typeof body["reason"] === "string" ? body["reason"] : "",
        evidenceOrNotes: typeof body["evidenceOrNotes"] === "string" ? body["evidenceOrNotes"] : "",
        durationHours,
        ...(typeof body["customPenaltyLabel"] === "string"
          ? { customPenaltyLabel: body["customPenaltyLabel"] }
          : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, record: res.record }, 201);
    }

    const disciplinePatchMatch = path.match(/^\/api\/admin\/discipline\/([a-zA-Z0-9_-]{1,128})$/);
    if (disciplinePatchMatch && request.method === "PATCH") {
      const check = assertCallerPermission(caller, "discipline.amend_revoke");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const nextStatus =
        body["nextStatus"] === "amended" || body["nextStatus"] === "revoked"
          ? body["nextStatus"]
          : null;
      if (!nextStatus) {
        return jsonResponse({ error: "nextStatus must be 'amended' or 'revoked'." }, 400);
      }
      const res = await amendOrRevokeDisciplinaryRecord({
        caller,
        recordId: disciplinePatchMatch[1]!,
        nextStatus,
        amendmentReason: typeof body["amendmentReason"] === "string" ? body["amendmentReason"] : "",
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, record: res.record });
    }

    // -----------------------------------------------------------------------
    // 9. Payments, Receipts & Paystack Refunds (Strictly Role-Gated)
    // -----------------------------------------------------------------------
    if (path === "/api/admin/payments" && request.method === "GET") {
      const check = assertCallerPermission(caller, "payments.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const limitRaw = Number(url.searchParams.get("limit") ?? "200");
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, limitRaw), 250) : 200;
      const data = await listAllAdminPaymentTransactions(limit);
      return jsonResponse({ ok: true, ...data });
    }

    const adminReceiptPdfMatch = path.match(
      /^\/api\/admin\/payments\/receipts\/([a-zA-Z0-9_-]{6,100})\/pdf$/,
    );
    if (adminReceiptPdfMatch && request.method === "GET") {
      if (
        !hasAdminPermission(caller.permissions, "payments.view") &&
        !hasAdminPermission(caller.permissions, "topups.view")
      ) {
        return jsonResponse(
          { error: "Permission denied: payments.view or topups.view required." },
          403,
        );
      }
      const found = await getReceiptForMemberOrAdmin({
        reference: adminReceiptPdfMatch[1]!,
        userId: caller.uid,
        isAdmin: true,
      });
      if (!found.ok) return jsonResponse({ error: found.message }, found.status);
      const pdfBuffer = generateReceiptPdfBuffer(found.receipt);
      const safeFileRef = found.receipt.paymentReference.replace(/[^a-zA-Z0-9_-]/g, "");
      return new Response(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="FreeCity-Receipt-${safeFileRef}.pdf"`,
          "cache-control": "no-store",
        },
      });
    }

    const adminReceiptMatch = path.match(
      /^\/api\/admin\/payments\/receipts\/([a-zA-Z0-9_-]{6,100})$/,
    );
    if (adminReceiptMatch && request.method === "GET") {
      if (
        !hasAdminPermission(caller.permissions, "payments.view") &&
        !hasAdminPermission(caller.permissions, "topups.view")
      ) {
        return jsonResponse(
          { error: "Permission denied: payments.view or topups.view required." },
          403,
        );
      }
      const found = await getReceiptForMemberOrAdmin({
        reference: adminReceiptMatch[1]!,
        userId: caller.uid,
        isAdmin: true,
      });
      if (!found.ok) return jsonResponse({ error: found.message }, found.status);
      return jsonResponse({ ok: true, receipt: found.receipt });
    }

    const refundMatch = path.match(/^\/api\/admin\/payments\/([a-zA-Z0-9_-]{6,100})\/refund$/);
    if (refundMatch && request.method === "POST") {
      const check = assertCallerPermission(caller, "payments.refund");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const amountMinor =
        typeof body["amountMinor"] === "number" && Number.isFinite(body["amountMinor"])
          ? body["amountMinor"]
          : undefined;
      const reason = typeof body["reason"] === "string" ? body["reason"] : "";
      const result = await initiatePaystackRefund({
        paymentReference: refundMatch[1]!,
        ...(amountMinor !== undefined ? { amountMinor } : {}),
        reason,
        adminUid: caller.uid,
        adminEmail: caller.email,
      });
      if (!result.ok) {
        await appendAdminAuditLog({
          action: "payment_refund_failed",
          actorUid: caller.uid,
          actorEmail: caller.email,
          actorRole: caller.role,
          referenceId: refundMatch[1]!,
          result: "failed",
          summary: `Paystack refund failed for ${refundMatch[1]!}: ${result.message}`,
        });
        return jsonResponse({ error: result.message }, result.status);
      }
      await appendAdminAuditLog({
        action: "payment_refund_initiated",
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorRole: caller.role,
        targetUid: result.transaction.userId,
        targetLabel: result.transaction.email,
        referenceId: result.transaction.reference,
        previousState: "successful",
        newState: "refunded",
        summary: `Initiated Paystack refund for ${result.transaction.reference} (${reason.trim().slice(0, 120)}).`,
      });
      return jsonResponse({
        ok: true,
        transaction: result.transaction,
        providerMessage: result.providerMessage,
      });
    }

    // -----------------------------------------------------------------------
    // 10. Top-Up 24h Delivery Queue (Granular Permission-Gated)
    // -----------------------------------------------------------------------
    if (path === "/api/admin/topups" && request.method === "GET") {
      if (
        !hasAdminPermission(caller.permissions, "topups.view") &&
        !hasAdminPermission(caller.permissions, "topups.manage")
      ) {
        return jsonResponse({ error: "Permission denied: topups.view required." }, 403);
      }
      const data = await listAdminDeliveryOrders({
        search: url.searchParams.get("search") ?? "",
        status: url.searchParams.get("status") ?? "",
        overdueOnly: url.searchParams.get("overdueOnly") === "1",
      });
      return jsonResponse({ ok: true, ...data });
    }

    const topUpAssignMatch = path.match(/^\/api\/admin\/topups\/([a-zA-Z0-9_-]{6,120})\/assign$/);
    if (topUpAssignMatch && request.method === "POST") {
      const check = assertCallerPermission(caller, "topups.manage");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      const res = await assignAdminDeliveryOrder({
        orderId: topUpAssignMatch[1]!,
        adminUid: caller.uid,
        adminEmail: caller.email,
        ...(typeof body?.["assigneeUid"] === "string" ? { assigneeUid: body["assigneeUid"] } : {}),
        ...(typeof body?.["assigneeEmail"] === "string"
          ? { assigneeEmail: body["assigneeEmail"] }
          : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, order: res.order });
    }

    const topUpStatusMatch = path.match(/^\/api\/admin\/topups\/([a-zA-Z0-9_-]{6,120})\/status$/);
    if (topUpStatusMatch && request.method === "POST") {
      const check = assertCallerPermission(caller, "topups.manage");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      const nextStatus =
        typeof body?.["deliveryStatus"] === "string" ? body["deliveryStatus"].trim() : "";
      if (!ALLOWED_DELIVERY_STATUSES.has(nextStatus as OrderDeliveryStatus)) {
        return jsonResponse({ error: "Invalid deliveryStatus value." }, 400);
      }
      const res = await updateAdminOrderStatus({
        orderId: topUpStatusMatch[1]!,
        nextStatus: nextStatus as OrderDeliveryStatus,
        adminUid: caller.uid,
        adminEmail: caller.email,
        ...(typeof body?.["deliveryEvidence"] === "string"
          ? { deliveryEvidence: body["deliveryEvidence"] }
          : {}),
        ...(typeof body?.["adminNotes"] === "string" ? { adminNotes: body["adminNotes"] } : {}),
        ...(typeof body?.["reason"] === "string" ? { reason: body["reason"] } : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({
        ok: true,
        order: res.order,
        ...(res.receipt ? { receipt: res.receipt } : {}),
        ...(res.deliveryDmStatus ? { deliveryDmStatus: res.deliveryDmStatus } : {}),
      });
    }

    const topUpResendMatch = path.match(
      /^\/api\/admin\/topups\/([a-zA-Z0-9_-]{6,120})\/resend-receipt$/,
    );
    if (topUpResendMatch && request.method === "POST") {
      const check = assertCallerPermission(caller, "topups.manage");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      const channelRaw = typeof body?.["channel"] === "string" ? body["channel"].trim() : "both";
      const channel: "email" | "discord_dm" | "both" =
        channelRaw === "email" || channelRaw === "discord_dm" ? channelRaw : "both";
      const res = await resendReceiptForOrder({
        orderId: topUpResendMatch[1]!,
        channel,
        adminUid: caller.uid,
        adminEmail: caller.email,
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, receipt: res.receipt });
    }

    // -----------------------------------------------------------------------
    // 11. Requests & Appeals Queue (No-Self-Approval Enforced)
    // -----------------------------------------------------------------------
    if (path === "/api/admin/requests" && request.method === "GET") {
      const check = assertCallerPermission(caller, "requests.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const category = url.searchParams.get("category") ?? "all";
      const items = await listAdminRequests(category);
      return jsonResponse({ ok: true, items });
    }

    if (path === "/api/admin/requests" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const rawCategory =
        typeof body["category"] === "string" ? body["category"].trim() : "admin_request";
      if (!VALID_REQUEST_CATEGORIES.has(rawCategory as AdminRequestCategory)) {
        return jsonResponse({ error: "Invalid request category." }, 400);
      }
      const requestedPerm = body["requestedPermission"];
      if (requestedPerm !== undefined && !isValidAdminPermissionKey(requestedPerm)) {
        return jsonResponse({ error: "Invalid requestedPermission key." }, 400);
      }
      const attachmentNames = Array.isArray(body["attachmentNames"])
        ? body["attachmentNames"].filter((n): n is string => typeof n === "string")
        : undefined;
      const res = await createAdminRequest({
        category: rawCategory as AdminRequestCategory,
        title: typeof body["title"] === "string" ? body["title"] : "",
        details: typeof body["details"] === "string" ? body["details"] : "",
        requesterUid: caller.uid,
        requesterEmail: caller.email,
        requesterName: caller.username,
        ...(typeof body["targetUid"] === "string" ? { targetUid: body["targetUid"] } : {}),
        ...(typeof body["relatedReference"] === "string"
          ? { relatedReference: body["relatedReference"] }
          : {}),
        ...(requestedPerm !== undefined ? { requestedPermission: requestedPerm } : {}),
        ...(attachmentNames !== undefined ? { attachmentNames } : {}),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, item: res.item }, 201);
    }

    const requestPatchMatch = path.match(/^\/api\/admin\/requests\/([a-zA-Z0-9_-]{1,128})$/);
    if (requestPatchMatch && request.method === "PATCH") {
      const check = assertCallerPermission(caller, "requests.resolve");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const status = typeof body["status"] === "string" ? body["status"].trim() : "";
      if (status !== "under_review" && status !== "approved" && status !== "rejected") {
        return jsonResponse({ error: "status must be under_review, approved, or rejected." }, 400);
      }
      const res = await resolveAdminRequest({
        caller,
        requestId: requestPatchMatch[1]!,
        status: status as Extract<AdminRequestStatus, "under_review" | "approved" | "rejected">,
        decisionNote: typeof body["decisionNote"] === "string" ? body["decisionNote"] : "",
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      return jsonResponse({ ok: true, item: res.item });
    }

    // -----------------------------------------------------------------------
    // 12. Official Communications Hub & Write-Only Email Credentials
    // -----------------------------------------------------------------------
    if (path === "/api/admin/communications" && request.method === "GET") {
      if (
        !hasAdminPermission(caller.permissions, "communications.view") &&
        !hasAdminPermission(caller.permissions, "communications.send") &&
        !hasAdminPermission(caller.permissions, "communications.credentials")
      ) {
        return jsonResponse({ error: "Permission denied: communications.view required." }, 403);
      }
      const hub = await getCommunicationsHub();
      return jsonResponse({ ok: true, ...hub });
    }

    if (path === "/api/admin/communications/config" && request.method === "POST") {
      if (!caller.isDesignatedOwner) {
        return jsonResponse(
          { error: "Email service configuration is restricted to the technical operator." },
          403,
        );
      }
      const check = assertCallerPermission(caller, "communications.credentials");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const status = await updateEmailTransportConfig({
        caller,
        ...(typeof body["gmailFromEmail"] === "string"
          ? { gmailFromEmail: body["gmailFromEmail"] }
          : {}),
        ...(typeof body["gmailClientId"] === "string"
          ? { gmailClientId: body["gmailClientId"] }
          : {}),
        ...(typeof body["gmailClientSecret"] === "string"
          ? { gmailClientSecret: body["gmailClientSecret"] }
          : {}),
        ...(typeof body["gmailRefreshToken"] === "string"
          ? { gmailRefreshToken: body["gmailRefreshToken"] }
          : {}),
        ...(typeof body["resendApiKey"] === "string" ? { resendApiKey: body["resendApiKey"] } : {}),
        ...(typeof body["webhookUrl"] === "string" ? { webhookUrl: body["webhookUrl"] } : {}),
        ...(body["clearGmailSecrets"] === true ? { clearGmailSecrets: true } : {}),
      });
      return jsonResponse({ ok: true, transport: status });
    }

    if (path === "/api/admin/communications/templates" && request.method === "POST") {
      const check = assertCallerPermission(caller, "communications.send");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const rawCat =
        typeof body["category"] === "string" ? body["category"].trim() : "announcement";
      const category = VALID_TEMPLATE_CATEGORIES.has(rawCat as CommunicationTemplate["category"])
        ? (rawCat as CommunicationTemplate["category"])
        : "announcement";
      const name = typeof body["name"] === "string" ? body["name"].trim() : "";
      const subject = typeof body["subject"] === "string" ? body["subject"].trim() : "";
      const bodyText = typeof body["bodyText"] === "string" ? body["bodyText"].trim() : "";
      if (!name || !subject || !bodyText) {
        return jsonResponse({ error: "Template name, subject, and bodyText are required." }, 400);
      }
      const template = await upsertCommunicationTemplate({
        caller,
        ...(typeof body["templateId"] === "string" ? { templateId: body["templateId"] } : {}),
        name,
        category,
        subject,
        bodyText,
      });
      return jsonResponse({ ok: true, template });
    }

    if (path === "/api/admin/communications/send" && request.method === "POST") {
      const check = assertCallerPermission(caller, "communications.send");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
      const toEmail = typeof body["toEmail"] === "string" ? body["toEmail"].trim() : "";
      const subject = typeof body["subject"] === "string" ? body["subject"].trim() : "";
      const bodyText = typeof body["bodyText"] === "string" ? body["bodyText"].trim() : "";
      if (!toEmail.includes("@") || !subject || !bodyText) {
        return jsonResponse(
          { error: "Valid recipient email, subject, and message body are required." },
          400,
        );
      }
      const res = await sendAdminOfficialEmail({
        caller,
        toEmail,
        ...(typeof body["recipientUid"] === "string" && body["recipientUid"].trim()
          ? { recipientUid: body["recipientUid"].trim() }
          : {}),
        subject,
        bodyText,
        category:
          typeof body["category"] === "string" && body["category"].trim()
            ? body["category"].trim()
            : "announcement",
      });
      return jsonResponse(
        {
          ok: res.ok,
          log: res.log,
          message: res.message,
          ...(res.ok ? {} : { error: res.message }),
        },
        res.ok ? 200 : 502,
      );
    }

    // -----------------------------------------------------------------------
    // 13. Reports & Analytics (CSV Export Gated)
    // -----------------------------------------------------------------------
    if (path === "/api/admin/reports" && request.method === "GET") {
      if (
        !hasAdminPermission(caller.permissions, "reports.view") &&
        !hasAdminPermission(caller.permissions, "reports.financial")
      ) {
        return jsonResponse({ error: "Permission denied: reports.view required." }, 403);
      }
      const format = (url.searchParams.get("format") ?? "json").toLowerCase();
      if (format === "csv" && !hasAdminPermission(caller.permissions, "reports.export")) {
        return jsonResponse(
          { error: "Permission denied: exporting reports requires reports.export." },
          403,
        );
      }
      const snapshot = await computeAdminReports({
        caller,
        from: url.searchParams.get("from"),
        to: url.searchParams.get("to"),
      });
      if (format === "csv") {
        const csv = serializeReportToCsv(snapshot);
        return new Response(csv, {
          status: 200,
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": `attachment; filename="freecity-admin-report-${new Date().toISOString().slice(0, 10)}.csv"`,
            "cache-control": "no-store",
          },
        });
      }
      return jsonResponse({
        ok: true,
        report: snapshot,
        financialIncluded: hasAdminPermission(caller.permissions, "reports.financial"),
      });
    }

    // -----------------------------------------------------------------------
    // 14. Immutable Unified Activity Logs (Read-Only Strictly Enforced)
    // -----------------------------------------------------------------------
    if (path === "/api/admin/audit-logs") {
      if (request.method !== "GET") {
        return jsonResponse(
          { error: "Administration audit logs are strictly immutable and read-only." },
          405,
        );
      }
      const check = assertCallerPermission(caller, "audit_logs.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const limitRaw = Number(url.searchParams.get("limit") ?? "150");
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, limitRaw), 250) : 150;
      const logs = await listUnifiedAuditLogs(limit);
      return jsonResponse({ ok: true, logs });
    }

    // -----------------------------------------------------------------------
    // 15. Infrastructure Configuration (Strictly Designated Technical Operator)
    // -----------------------------------------------------------------------
    if (
      path === "/api/admin/paystack/settings" ||
      path === "/api/admin/paystack/test" ||
      path === "/api/admin/ai/settings" ||
      path === "/api/admin/integration/status"
    ) {
      if (!caller.isDesignatedOwner) {
        return jsonResponse(
          { error: "Infrastructure configuration is restricted to the technical operator." },
          403,
        );
      }

      if (path === "/api/admin/paystack/settings") {
        if (request.method === "GET") {
          const settings = await getAdminPaystackSettings(requestOrigin);
          return jsonResponse(settings);
        }
        if (request.method === "POST" || request.method === "PUT") {
          const check = assertCallerPermission(caller, "settings.security");
          if (!check.ok) return jsonResponse({ error: check.message }, check.status);
          const body = await readJsonBody(request);
          if (!body) return jsonResponse({ error: "Invalid JSON Paystack settings payload." }, 400);
          const updated = await updateAdminPaystackSettings(body, caller.uid, requestOrigin);
          if (!updated.ok) return jsonResponse({ error: updated.message }, updated.status);
          await appendAdminAuditLog({
            action: "paystack_settings_updated",
            actorUid: caller.uid,
            actorEmail: caller.email,
            actorRole: caller.role,
            summary: `Updated Paystack settings (currency=${updated.settings.currency}).`,
          });
          return jsonResponse(updated.settings);
        }
      }

      if (path === "/api/admin/paystack/test" && request.method === "POST") {
        const probe = await testAdminPaystackConnection();
        return jsonResponse(probe, probe.ok ? 200 : probe.status);
      }

      if (path === "/api/admin/ai/settings") {
        if (request.method === "GET") {
          const view = await getAdminAiSettingsView();
          return jsonResponse(view);
        }
        if (request.method === "PUT") {
          const check = assertCallerPermission(caller, "settings.security");
          if (!check.ok) return jsonResponse({ error: check.message }, check.status);
          const body = await readJsonBody(request);
          if (!body) return jsonResponse({ error: "Invalid JSON AI settings payload." }, 400);
          const updated = await updateAdminAiSettings({ adminUid: caller.uid, input: body });
          await appendAdminAuditLog({
            action: "ai_settings_updated",
            actorUid: caller.uid,
            actorEmail: caller.email,
            actorRole: caller.role,
            summary: `Updated FREE CITY AI controls (model=${updated.settings.model}, enabled=${updated.settings.enabled}).`,
          });
          return jsonResponse(updated);
        }
      }

      if (path === "/api/admin/integration/status" && request.method === "GET") {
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
                ? "Community sync service is configured."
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
    }

    // Community Governance: Factions Management
    if (path === "/api/admin/factions" && request.method === "GET") {
      const check = assertCallerPermission(caller, "citizens.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const factions = await listFactions(userIdToken);
      return jsonResponse({ ok: true, factions });
    }

    if (path === "/api/admin/factions" && request.method === "POST") {
      const check = assertCallerPermission(caller, "citizens.manage");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body || typeof body["name"] !== "string" || typeof body["code"] !== "string") {
        return jsonResponse({ error: "Faction name and code are required." }, 400);
      }
      const faction = await upsertFaction({
        actor: user,
        ...(typeof body["factionId"] === "string" ? { factionId: body["factionId"] } : {}),
        name: body["name"],
        code: body["code"],
        type: (body["type"] as never) || "civilian",
        leaderName: String(body["leaderName"] || "Unassigned"),
        recruiting: body["recruiting"] !== false,
        status: (body["status"] as "active" | "frozen" | "archived") || "active",
        description: String(body["description"] || ""),
        memberCount: Number(body["memberCount"] ?? 0),
        userToken: userIdToken,
      });
      await appendAdminAuditLog({
        action: "faction_upserted",
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorRole: caller.role,
        referenceId: faction.factionId,
        summary: `Updated faction "${faction.name}" (${faction.code})`,
      });
      return jsonResponse({ ok: true, faction });
    }

    const adminFactionDeleteMatch = path.match(/^\/api\/admin\/factions\/([^/]+)$/);
    if (adminFactionDeleteMatch && request.method === "DELETE") {
      const check = assertCallerPermission(caller, "citizens.manage");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const factionId = decodeURIComponent(adminFactionDeleteMatch[1]!);
      await deleteFaction({ factionId, userToken: userIdToken });
      await appendAdminAuditLog({
        action: "faction_deleted",
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorRole: caller.role,
        referenceId: factionId,
        summary: `Deleted faction ${factionId}`,
      });
      return jsonResponse({ ok: true });
    }

    // Community Announcements Management
    if (path === "/api/admin/announcements" && request.method === "GET") {
      const check = assertCallerPermission(caller, "communications.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const state = await getWebsiteManagementState(userIdToken);
      return jsonResponse({ ok: true, announcements: state.announcements });
    }

    if (path === "/api/admin/announcements" && request.method === "POST") {
      const check = assertCallerPermission(caller, "communications.send");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body || typeof body["title"] !== "string" || typeof body["content"] !== "string") {
        return jsonResponse({ error: "Announcement title and content are required." }, 400);
      }
      const announcement = await upsertWebsiteAnnouncement({
        actor: user,
        ...(typeof body["announcementId"] === "string"
          ? { announcementId: body["announcementId"] }
          : {}),
        tag: String(body["tag"] || "Announcement"),
        title: body["title"],
        content: body["content"],
        ...(typeof body["ctaLabel"] === "string" ? { ctaLabel: body["ctaLabel"] } : {}),
        ...(typeof body["ctaHref"] === "string" ? { ctaHref: body["ctaHref"] } : {}),
        published: body["published"] !== false,
        pinned: Boolean(body["pinned"]),
        audience: (body["audience"] as "public" | "citizens" | "all") || "all",
        userToken: userIdToken,
      });
      await appendAdminAuditLog({
        action: "community_announcement_saved",
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorRole: caller.role,
        referenceId: announcement.announcementId,
        summary: `Published community announcement "${announcement.title}"`,
      });
      return jsonResponse({ ok: true, announcement });
    }

    const adminAnnDeleteMatch = path.match(/^\/api\/admin\/announcements\/([^/]+)$/);
    if (adminAnnDeleteMatch && request.method === "DELETE") {
      const check = assertCallerPermission(caller, "communications.send");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const announcementId = decodeURIComponent(adminAnnDeleteMatch[1]!);
      await deleteWebsiteAnnouncement({ announcementId, userToken: userIdToken });
      return jsonResponse({ ok: true });
    }

    // Community Events Management
    if (path === "/api/admin/events" && request.method === "GET") {
      const check = assertCallerPermission(caller, "communications.view");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const events = await listAllEventsForGovernance(userIdToken);
      return jsonResponse({ ok: true, events });
    }

    if (path === "/api/admin/events" && request.method === "POST") {
      const check = assertCallerPermission(caller, "communications.send");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const body = await readJsonBody(request);
      if (!body || typeof body["title"] !== "string" || typeof body["startsAt"] !== "string") {
        return jsonResponse({ error: "Event title and startsAt are required." }, 400);
      }
      const event = await upsertCommunityEvent({
        actor: user,
        ...(typeof body["eventId"] === "string" ? { eventId: body["eventId"] } : {}),
        title: body["title"],
        startsAt: body["startsAt"],
        location: typeof body["location"] === "string" ? body["location"] : "",
        description: String(body["description"] || ""),
        published: body["published"] !== false,
        userToken: userIdToken,
      });
      await appendAdminAuditLog({
        action: "community_event_saved",
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorRole: caller.role,
        referenceId: String(event.id),
        summary: `Saved community event "${event.title}"`,
      });
      return jsonResponse({ ok: true, event });
    }

    const adminEventDeleteMatch = path.match(/^\/api\/admin\/events\/([^/]+)$/);
    if (adminEventDeleteMatch && request.method === "DELETE") {
      const check = assertCallerPermission(caller, "communications.send");
      if (!check.ok) return jsonResponse({ error: check.message }, check.status);
      const eventId = decodeURIComponent(adminEventDeleteMatch[1]!);
      await deleteCommunityEvent({ eventId, userToken: userIdToken });
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: "Admin endpoint not found." }, 404);
  } catch (err) {
    console.error("Admin API error:", err);
    return jsonResponse({ error: "Administration request could not be completed right now." }, 500);
  }
}
