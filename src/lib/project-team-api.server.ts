// Server-side HTTP API router for:
// 1. Central RBAC status (/api/rbac/me)
// 2. Public live website config/announcements (/api/website/public)
// 3. Project Team Dashboard Modules A–K (/api/project-team/*)
// Enforces Firebase token auth + verified email + module CRUD permissions on every endpoint.

import {
  getMemberFullDossier,
  restrictOrSuspendMember,
  updateMemberGovernance,
  updateMemberRestrictionOrSuspension,
} from "./admin.server";
import { verifyFirebaseIdToken, type VerifiedFirebaseUser } from "./firebase-admin.server";
import {
  createBankWithdrawalRequest,
  createGameUpdate,
  createOrResolveSecurityAlert,
  createProjectInternalAnnouncement,
  createProjectRelease,
  deleteCommunityEvent,
  deleteFaction,
  deleteProjectEntity,
  deleteStoreProduct,
  deleteWebsiteAnnouncement,
  getFreeCityBankSummary,
  getGameOperationsState,
  getPlatformSettings,
  getProductsAndSales,
  getProjectManagementWorkspace,
  getProjectTeamAnalytics,
  getProjectTeamOverview,
  getSecurityAndAuditLogs,
  getWebsiteManagementState,
  listAllEventsForGovernance,
  listFactions,
  listProjectTeamAccounts,
  reconcilePaystackPayment,
  refundPaystackPayment,
  saveGameOpsConfig,
  saveWebsiteConfig,
  updateBankWithdrawalStatus,
  updatePlatformSettings,
  upsertCommunityEvent,
  upsertFaction,
  upsertProjectBugReport,
  upsertProjectDocument,
  upsertProjectFeatureRequest,
  upsertProjectRoadmapItem,
  upsertProjectTaskItem,
  upsertStoreProduct,
  upsertWebsiteAnnouncement,
} from "./project-team.server";
import {
  hasProjectTeamModulePermission,
  type CallerRbacContext,
  type CrudAction,
  type ProjectTeamModuleId,
} from "./rbac";
import {
  DEFAULT_PROJECT_ID,
  sanitizeProjectId,
  type ProjectWebsiteStatus,
} from "./projects";
import {
  assignUserRbacRoles,
  createCustomPermissionDefinition,
  createOrUpdateRbacRole,
  createProjectWebsite,
  deleteCustomPermissionDefinition,
  deleteRbacRole,
  getProjectWebsite,
  isUserProjectOwner,
  listAllProjectWebsites,
  listAllRbacAssignments,
  listAllRbacRoles,
  listCustomPermissions,
  listRbacAuditLogs,
  resolveServerRbacContext,
  updateProjectWebsite,
} from "./rbac.server";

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

async function authenticateBearer(request: Request): Promise<{
  user: VerifiedFirebaseUser | null;
  token: string | null;
  errorResponse?: Response;
}> {
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return {
      user: null,
      token: null,
      errorResponse: jsonResponse({ ok: false, error: "Authentication token is required." }, 401),
    };
  }
  const user = await verifyFirebaseIdToken(token);
  if (!user) {
    return {
      user: null,
      token: null,
      errorResponse: jsonResponse({ ok: false, error: "Invalid or expired Firebase token." }, 401),
    };
  }
  return { user, token };
}

function assertModuleAccess(
  rbac: CallerRbacContext,
  moduleId: ProjectTeamModuleId,
  action: CrudAction,
): Response | null {
  if (!rbac.emailVerified) {
    return jsonResponse(
      { ok: false, error: "Verified Google / email account is required for Project Team access." },
      403,
    );
  }
  if (!hasProjectTeamModulePermission(rbac, moduleId, action)) {
    return jsonResponse(
      {
        ok: false,
        error: `Permission denied: your role does not allow "${action}" access to "${moduleId}".`,
      },
      403,
    );
  }
  return null;
}

function extractRequestedProjectId(
  request: Request,
  url: URL,
): { ok: true; projectId: string } | { ok: false; errorResponse: Response } {
  const raw =
    url.searchParams.get("projectId") ?? request.headers.get("x-freecity-project-id") ?? "";
  if (!raw.trim()) {
    return { ok: true, projectId: DEFAULT_PROJECT_ID };
  }
  const clean = sanitizeProjectId(raw);
  if (!clean) {
    return {
      ok: false,
      errorResponse: jsonResponse({ ok: false, error: "Invalid projectId parameter." }, 400),
    };
  }
  return { ok: true, projectId: clean };
}

export async function handleRbacApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/rbac/me" || request.method !== "GET") {
    return null;
  }
  const auth = await authenticateBearer(request);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  const projCheck = extractRequestedProjectId(request, url);
  if (!projCheck.ok) return projCheck.errorResponse;
  const projectId = projCheck.projectId;

  if (projectId !== DEFAULT_PROJECT_ID) {
    const existing = await getProjectWebsite(projectId, auth.token);
    if (!existing) {
      return jsonResponse({ ok: false, error: "Project website not found." }, 404);
    }
  }

  const rbac = await resolveServerRbacContext(auth.user, auth.token, projectId);
  if (!rbac) {
    return jsonResponse({ ok: false, error: "Could not resolve account access." }, 403);
  }
  return jsonResponse({ ok: true, rbac });
}

export async function handlePublicWebsiteApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/website/public" || request.method !== "GET") {
    return null;
  }
  try {
    const projCheck = extractRequestedProjectId(request, url);
    const projectId = projCheck.ok ? projCheck.projectId : DEFAULT_PROJECT_ID;
    const [website, settings] = await Promise.all([
      getWebsiteManagementState(null, projectId),
      getPlatformSettings(null, projectId),
    ]);
    return jsonResponse({
      ok: true,
      projectId,
      config: website.config,
      announcements: website.announcements.filter((a) => a.published),
      maintenanceMode: settings.settings.maintenanceMode,
      maintenanceMessage: settings.settings.maintenanceMessage,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load site data." },
      500,
    );
  }
}

export async function handleProjectTeamApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/project-team/")) {
    return null;
  }

  const auth = await authenticateBearer(request);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;

  const user = auth.user;
  const userToken = auth.token;
  const projCheck = extractRequestedProjectId(request, url);
  if (!projCheck.ok) return projCheck.errorResponse;
  const projectId = projCheck.projectId;

  if (projectId !== DEFAULT_PROJECT_ID) {
    const existingProject = await getProjectWebsite(projectId, userToken);
    if (!existingProject) {
      return jsonResponse({ ok: false, error: "Project website not found." }, 404);
    }
  }

  const rbac = await resolveServerRbacContext(user, userToken, projectId);
  if (!rbac || rbac.assignmentStatus !== "active" || !rbac.projectTeamDashboardAllowed) {
    return jsonResponse(
      {
        ok: false,
        error: "Active Project Team authorization is required.",
      },
      403,
    );
  }

  const subPath = url.pathname.slice("/api/project-team".length);
  const method = request.method.toUpperCase();

  try {
    // 1. Caller session
    if (subPath === "/me" && method === "GET") {
      return jsonResponse({ ok: true, rbac });
    }

    // 1b. Multi-Project Website Registry (Project Owner Control Center)
    if (subPath === "/projects-registry" && method === "GET") {
      if (!rbac.emailVerified) {
        return jsonResponse({ ok: false, error: "Verified email required." }, 403);
      }
      const all = await listAllProjectWebsites(userToken);
      const projects = rbac.isDesignatedOwner
        ? all
        : all.filter((p) =>
            (rbac.accessibleProjects ?? []).some((ap) => ap.projectId === p.projectId),
          );
      return jsonResponse({ ok: true, projects });
    }

    if (subPath === "/projects-registry" && method === "POST") {
      if (!rbac.emailVerified || (!rbac.isDesignatedOwner && !rbac.isProjectOwner)) {
        return jsonResponse(
          { ok: false, error: "Only the Project Owner can register new project websites." },
          403,
        );
      }
      const body = await readJsonBody(request);
      if (!body || typeof body.name !== "string") {
        return jsonResponse({ ok: false, error: "Project website name is required." }, 400);
      }
      const created = await createProjectWebsite({
        actor: user,
        name: body.name,
        ...(typeof body.slug === "string" ? { slug: body.slug } : {}),
        ...(typeof body.domain === "string" ? { domain: body.domain } : {}),
        ...(typeof body.description === "string" ? { description: body.description } : {}),
        ...(typeof body.status === "string" ? { status: body.status as ProjectWebsiteStatus } : {}),
        ...(typeof body.ownerEmail === "string" ? { ownerEmail: body.ownerEmail } : {}),
        ...(typeof body.ownerUid === "string" ? { ownerUid: body.ownerUid } : {}),
        userToken,
      });
      return jsonResponse({ ok: true, project: created });
    }

    const regPatchMatch = subPath.match(/^\/projects-registry\/([^/]+)$/);
    if (regPatchMatch && method === "PATCH") {
      if (!rbac.emailVerified) {
        return jsonResponse({ ok: false, error: "Verified email required." }, 403);
      }
      const targetProjectId = decodeURIComponent(regPatchMatch[1]!);
      const targetProject = await getProjectWebsite(targetProjectId, userToken);
      if (!targetProject) {
        return jsonResponse({ ok: false, error: "Project website not found." }, 404);
      }
      if (!rbac.isDesignatedOwner && !isUserProjectOwner(user, targetProject)) {
        return jsonResponse(
          { ok: false, error: "Only the Project Owner can update this project website." },
          403,
        );
      }
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: "Invalid request body." }, 400);
      const updated = await updateProjectWebsite({
        actor: user,
        projectId: targetProjectId,
        ...(typeof body.name === "string" ? { name: body.name } : {}),
        ...(typeof body.domain === "string" ? { domain: body.domain } : {}),
        ...(typeof body.description === "string" ? { description: body.description } : {}),
        ...(typeof body.status === "string" ? { status: body.status as ProjectWebsiteStatus } : {}),
        ...(typeof body.ownerEmail === "string" ? { ownerEmail: body.ownerEmail } : {}),
        ...(typeof body.ownerUid === "string" || body.ownerUid === null
          ? { ownerUid: body.ownerUid as string | null }
          : {}),
        userToken,
      });
      return jsonResponse({ ok: true, project: updated });
    }

    // 2. Module A: Overview
    if (subPath === "/overview" && method === "GET") {
      const denied = assertModuleAccess(rbac, "overview", "read");
      if (denied) return denied;
      const overview = await getProjectTeamOverview(userToken, projectId, user);
      return jsonResponse({ ok: true, overview });
    }

    // 3. Module B: Accounts Management
    if (subPath === "/accounts" && method === "GET") {
      const denied = assertModuleAccess(rbac, "accounts", "read");
      if (denied) return denied;
      const search = url.searchParams.get("search") ?? undefined;
      const status = url.searchParams.get("status") ?? undefined;
      const accounts = await listProjectTeamAccounts({
        caller: user,
        search,
        status,
        userToken,
        projectId,
      });
      return jsonResponse({ ok: true, accounts });
    }

    const accountStatusMatch = subPath.match(/^\/accounts\/([^/]+)\/status$/);
    if (accountStatusMatch && method === "POST") {
      const denied = assertModuleAccess(rbac, "accounts", "edit");
      if (denied) return denied;
      const targetUid = decodeURIComponent(accountStatusMatch[1]!);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: "Invalid request body." }, 400);
      const accountStatus = String(body.accountStatus || "active") as
        "active" | "restricted" | "suspended" | "banned";
      const reason = String(body.reason || "Updated from Project Team Account Management").trim();
      const restrictedFeatures = Array.isArray(body.restrictedFeatures)
        ? body.restrictedFeatures.filter((v): v is string => typeof v === "string")
        : [];
      const result = await updateMemberRestrictionOrSuspension({
        caller: {
          uid: user.uid,
          email: user.email,
          username: rbac.displayName,
          displayName: rbac.displayName,
          avatarUrl: null,
          isDesignatedOwner: rbac.isDesignatedOwner,
          isProjectOwner: rbac.isProjectOwner,
          projectId,
          isAuthorizedAdmin: true,
          role: "founder",
          roleLabel: rbac.roleNames.join(", ") || "Project Team",
          status: "active",
          presenceStatus: "online",
          permissions: rbac.effectiveAdminPermissions,
          visibleSections: [],
          appointedAt: null,
          lastLoginAt: null,
        },
        targetUid,
        accountStatus,
        restrictedFeatures,
        suspendedUntil: typeof body.suspendedUntil === "string" ? body.suspendedUntil : null,
        reason,
      });
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.message }, result.status);
      }
      return jsonResponse({ ok: true, governance: result.governance });
    }

    const accountVerifyMatch = subPath.match(/^\/accounts\/([^/]+)\/verify-citizen$/);
    if (accountVerifyMatch && method === "POST") {
      const denied = assertModuleAccess(rbac, "accounts", "edit");
      if (denied) return denied;
      const targetUid = decodeURIComponent(accountVerifyMatch[1]!);
      const body = await readJsonBody(request);
      const citizenStatus = String(body?.citizenStatus || "verified_citizen") as
        "none" | "pending" | "verified_citizen" | "revoked";
      const gov = await updateMemberGovernance({
        caller: {
          uid: user.uid,
          email: user.email,
          username: rbac.displayName,
          displayName: rbac.displayName,
          avatarUrl: null,
          isDesignatedOwner: rbac.isDesignatedOwner,
          isProjectOwner: rbac.isProjectOwner,
          projectId,
          isAuthorizedAdmin: true,
          role: "founder",
          roleLabel: rbac.roleNames.join(", ") || "Project Team",
          status: "active",
          presenceStatus: "online",
          permissions: rbac.effectiveAdminPermissions,
          visibleSections: [],
          appointedAt: null,
          lastLoginAt: null,
        },
        targetUid,
        citizenStatus,
      });
      if (!gov.ok) {
        return jsonResponse({ ok: false, error: gov.message }, gov.status);
      }
      return jsonResponse({ ok: true, governance: gov.governance });
    }

    const accountDetailMatch = subPath.match(/^\/accounts\/([^/]+)$/);
    if (accountDetailMatch && method === "GET") {
      const denied = assertModuleAccess(rbac, "accounts", "read");
      if (denied) return denied;
      const targetUid = decodeURIComponent(accountDetailMatch[1]!);
      const dossier = await getMemberFullDossier({
        targetUid,
        includePayments: hasProjectTeamModulePermission(rbac, "bank", "read"),
        projectId,
      });
      if (!dossier) {
        return jsonResponse({ ok: false, error: "Member dossier not found." }, 404);
      }
      return jsonResponse({ ok: true, dossier });
    }

    // 4. Module C: Roles & Permissions (RBAC)
    if (subPath === "/rbac" && method === "GET") {
      const denied = assertModuleAccess(rbac, "rbac", "read");
      if (denied) return denied;
      const [roles, customPermissions, assignments, auditLogs, accounts] = await Promise.all([
        listAllRbacRoles(userToken, projectId),
        listCustomPermissions(userToken, projectId),
        listAllRbacAssignments(userToken, projectId),
        listRbacAuditLogs(120, userToken, projectId),
        listProjectTeamAccounts({ caller: user, userToken, projectId }),
      ]);
      return jsonResponse({
        ok: true,
        roles,
        customPermissions,
        assignments,
        auditLogs,
        accounts,
      });
    }

    if (subPath === "/rbac/roles" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.name !== "string") {
        return jsonResponse({ ok: false, error: "Role name is required." }, 400);
      }
      const action: CrudAction = typeof body.roleId === "string" && body.roleId ? "edit" : "create";
      const denied = assertModuleAccess(rbac, "rbac", action);
      if (denied) return denied;
      const role = await createOrUpdateRbacRole({
        actor: user,
        projectId,
        ...(typeof body.roleId === "string" ? { roleId: body.roleId } : {}),
        name: body.name,
        description: String(body.description || ""),
        environment:
          (body.environment as "project_team" | "administrator" | "member") || "project_team",
        dashboards: Array.isArray(body.dashboards)
          ? (body.dashboards as Array<"project_team" | "administrator" | "member">)
          : ["project_team"],
        projectTeamModules: (body.projectTeamModules as Record<string, never>) || {},
        administratorModules: (body.administratorModules as Record<string, never>) || {},
        customPermissions: Array.isArray(body.customPermissions)
          ? body.customPermissions.filter((x): x is string => typeof x === "string")
          : [],
        mappedAdminRole:
          typeof body.mappedAdminRole === "string" ? (body.mappedAdminRole as never) : null,
        userToken,
      });
      return jsonResponse({ ok: true, role });
    }

    const roleDeleteMatch = subPath.match(/^\/rbac\/roles\/([^/]+)$/);
    if (roleDeleteMatch && method === "DELETE") {
      const denied = assertModuleAccess(rbac, "rbac", "delete");
      if (denied) return denied;
      await deleteRbacRole({
        actor: user,
        projectId,
        roleId: decodeURIComponent(roleDeleteMatch[1]!),
        userToken,
      });
      return jsonResponse({ ok: true });
    }

    if (subPath === "/rbac/custom-permissions" && method === "POST") {
      const denied = assertModuleAccess(rbac, "rbac", "create");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body || typeof body.permissionId !== "string" || typeof body.name !== "string") {
        return jsonResponse({ ok: false, error: "permissionId and name are required." }, 400);
      }
      const perm = await createCustomPermissionDefinition({
        actor: user,
        projectId,
        permissionId: body.permissionId,
        name: body.name,
        description: String(body.description || ""),
        moduleId: String(body.moduleId || "general"),
        userToken,
      });
      return jsonResponse({ ok: true, permission: perm });
    }

    const customPermDeleteMatch = subPath.match(/^\/rbac\/custom-permissions\/([^/]+)$/);
    if (customPermDeleteMatch && method === "DELETE") {
      const denied = assertModuleAccess(rbac, "rbac", "delete");
      if (denied) return denied;
      await deleteCustomPermissionDefinition({
        actor: user,
        projectId,
        permissionId: decodeURIComponent(customPermDeleteMatch[1]!),
        userToken,
      });
      return jsonResponse({ ok: true });
    }

    if (subPath === "/rbac/assign" && method === "POST") {
      const denied = assertModuleAccess(rbac, "rbac", "edit");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body || typeof body.targetUid !== "string" || typeof body.targetEmail !== "string") {
        return jsonResponse({ ok: false, error: "targetUid and targetEmail are required." }, 400);
      }
      const assignment = await assignUserRbacRoles({
        actor: user,
        projectId,
        targetUid: body.targetUid,
        targetEmail: body.targetEmail,
        ...(typeof body.targetDisplayName === "string"
          ? { targetDisplayName: body.targetDisplayName }
          : {}),
        assignedRoleIds: Array.isArray(body.assignedRoleIds)
          ? body.assignedRoleIds.filter((x): x is string => typeof x === "string")
          : [],
        ...(body.explicitDashboardAccess && typeof body.explicitDashboardAccess === "object"
          ? {
              explicitDashboardAccess: body.explicitDashboardAccess as Record<string, boolean>,
            }
          : {}),
        ...(Array.isArray(body.customAllowPermissions)
          ? {
              customAllowPermissions: body.customAllowPermissions.filter(
                (x): x is string => typeof x === "string",
              ),
            }
          : {}),
        ...(Array.isArray(body.customDenyPermissions)
          ? {
              customDenyPermissions: body.customDenyPermissions.filter(
                (x): x is string => typeof x === "string",
              ),
            }
          : {}),
        ...(body.status === "active" || body.status === "suspended" || body.status === "revoked"
          ? { status: body.status }
          : {}),
        ...(typeof body.notes === "string" ? { notes: body.notes } : {}),
        userToken,
      });
      return jsonResponse({ ok: true, assignment });
    }

    // 5. Module D: Platform Account Settings
    if (subPath === "/settings" && method === "GET") {
      const denied = assertModuleAccess(rbac, "settings", "read");
      if (denied) return denied;
      const data = await getPlatformSettings(userToken, projectId);
      return jsonResponse({ ok: true, ...data });
    }

    if (subPath === "/settings" && method === "POST") {
      const denied = assertModuleAccess(rbac, "settings", "edit");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: "Invalid request body." }, 400);
      const data = await updatePlatformSettings({
        actor: user,
        projectId,
        patch: (body.patch as Record<string, never>) ?? (body as Record<string, never>),
        ...(body.secretUpdates && typeof body.secretUpdates === "object"
          ? { secretUpdates: body.secretUpdates as Record<string, string> }
          : {}),
        userToken,
      });
      return jsonResponse({ ok: true, ...data });
    }

    // 6. Module E: Free City Bank
    if (subPath === "/bank" && method === "GET") {
      const denied = assertModuleAccess(rbac, "bank", "read");
      if (denied) return denied;
      const bank = await getFreeCityBankSummary(userToken, projectId);
      return jsonResponse({ ok: true, bank });
    }

    if (subPath === "/bank/withdrawals" && method === "POST") {
      const denied = assertModuleAccess(rbac, "bank", "create");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: "Invalid request body." }, 400);
      const withdrawal = await createBankWithdrawalRequest({
        actor: user,
        projectId,
        amountMinor: Number(body.amountMinor || 0),
        currency: String(body.currency || "NGN"),
        destinationBank: String(body.destinationBank || ""),
        accountName: String(body.accountName || ""),
        accountNumberLast4: String(body.accountNumberLast4 || "0000"),
        reason: String(body.reason || "Operational disbursement"),
        userToken,
      });
      return jsonResponse({ ok: true, withdrawal });
    }

    const wdMatch = subPath.match(/^\/bank\/withdrawals\/([^/]+)$/);
    if (wdMatch && method === "PATCH") {
      const denied = assertModuleAccess(rbac, "bank", "edit");
      if (denied) return denied;
      const body = await readJsonBody(request);
      const status = String(body?.status || "approved") as
        "pending" | "approved" | "rejected" | "paid";
      const withdrawal = await updateBankWithdrawalStatus({
        actor: user,
        projectId,
        withdrawalId: decodeURIComponent(wdMatch[1]!),
        status,
        userToken,
      });
      return jsonResponse({ ok: true, withdrawal });
    }

    const reconcileMatch = subPath.match(/^\/bank\/reconcile\/([^/]+)$/);
    if (reconcileMatch && method === "POST") {
      const denied = assertModuleAccess(rbac, "bank", "edit");
      if (denied) return denied;
      const result = await reconcilePaystackPayment({
        reference: decodeURIComponent(reconcileMatch[1]!),
      });
      return jsonResponse({ ok: true, result });
    }

    const refundMatch = subPath.match(/^\/bank\/refund\/([^/]+)$/);
    if (refundMatch && method === "POST") {
      const denied = assertModuleAccess(rbac, "bank", "edit");
      if (denied) return denied;
      const body = await readJsonBody(request);
      const reason = String(body?.reason || "Bank refund processed").trim();
      const result = await refundPaystackPayment({
        actor: user,
        reference: decodeURIComponent(refundMatch[1]!),
        reason,
        ...(typeof body?.amountMinor === "number" ? { amountMinor: body.amountMinor } : {}),
      });
      return jsonResponse({ ok: true, ...result });
    }

    // 7. Module F: Website Management
    if (subPath === "/website" && method === "GET") {
      const denied = assertModuleAccess(rbac, "website", "read");
      if (denied) return denied;
      const state = await getWebsiteManagementState(userToken, projectId);
      return jsonResponse({ ok: true, ...state });
    }

    if (subPath === "/website/config" && method === "POST") {
      const denied = assertModuleAccess(rbac, "website", "edit");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: "Invalid request body." }, 400);
      const config = await saveWebsiteConfig({
        actor: user,
        projectId,
        patch: body as Record<string, never>,
        userToken,
      });
      return jsonResponse({ ok: true, config });
    }

    if (subPath === "/website/announcements" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string" || typeof body.content !== "string") {
        return jsonResponse({ ok: false, error: "Title and content are required." }, 400);
      }
      const action: CrudAction = body.announcementId ? "edit" : "create";
      const denied = assertModuleAccess(rbac, "website", action);
      if (denied) return denied;
      const announcement = await upsertWebsiteAnnouncement({
        actor: user,
        projectId,
        ...(typeof body.announcementId === "string" ? { announcementId: body.announcementId } : {}),
        tag: String(body.tag || "Announcement"),
        title: body.title,
        content: body.content,
        ...(typeof body.ctaLabel === "string" ? { ctaLabel: body.ctaLabel } : {}),
        ...(typeof body.ctaHref === "string" ? { ctaHref: body.ctaHref } : {}),
        published: Boolean(body.published),
        pinned: Boolean(body.pinned),
        audience: (body.audience as "public" | "citizens" | "all") || "all",
        userToken,
      });
      return jsonResponse({ ok: true, announcement });
    }

    const annDeleteMatch = subPath.match(/^\/website\/announcements\/([^/]+)$/);
    if (annDeleteMatch && method === "DELETE") {
      const denied = assertModuleAccess(rbac, "website", "delete");
      if (denied) return denied;
      await deleteWebsiteAnnouncement({
        projectId,
        announcementId: decodeURIComponent(annDeleteMatch[1]!),
        userToken,
      });
      return jsonResponse({ ok: true });
    }

    // 8. Module G: Project Management
    if (subPath === "/projects" && method === "GET") {
      const denied = assertModuleAccess(rbac, "projects", "read");
      if (denied) return denied;
      const workspace = await getProjectManagementWorkspace(userToken, projectId);
      return jsonResponse({ ok: true, ...workspace });
    }

    if (subPath === "/projects/roadmap" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string") {
        return jsonResponse({ ok: false, error: "Title is required." }, 400);
      }
      const denied = assertModuleAccess(rbac, "projects", body.itemId ? "edit" : "create");
      if (denied) return denied;
      const item = await upsertProjectRoadmapItem({
        actor: user,
        projectId,
        ...(typeof body.itemId === "string" ? { itemId: body.itemId } : {}),
        title: body.title,
        quarter: String(body.quarter || "Q4 2026"),
        milestone: String(body.milestone || ""),
        status: (body.status as "planned" | "in_progress" | "completed" | "blocked") || "planned",
        progressPct: Number(body.progressPct ?? 0),
        userToken,
      });
      return jsonResponse({ ok: true, item });
    }

    if (subPath === "/projects/tasks" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string") {
        return jsonResponse({ ok: false, error: "Task title is required." }, 400);
      }
      const denied = assertModuleAccess(rbac, "projects", body.taskId ? "edit" : "create");
      if (denied) return denied;
      const task = await upsertProjectTaskItem({
        actor: user,
        projectId,
        ...(typeof body.taskId === "string" ? { taskId: body.taskId } : {}),
        title: body.title,
        description: String(body.description || ""),
        priority: (body.priority as "low" | "medium" | "high" | "critical") || "medium",
        status: (body.status as "todo" | "in_progress" | "review" | "done") || "todo",
        ...(typeof body.assigneeEmail === "string" ? { assigneeEmail: body.assigneeEmail } : {}),
        ...(typeof body.dueDate === "string" ? { dueDate: body.dueDate } : {}),
        userToken,
      });
      return jsonResponse({ ok: true, task });
    }

    if (subPath === "/projects/bugs" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string") {
        return jsonResponse({ ok: false, error: "Bug title is required." }, 400);
      }
      const denied = assertModuleAccess(rbac, "projects", body.bugId ? "edit" : "create");
      if (denied) return denied;
      const bug = await upsertProjectBugReport({
        actor: user,
        projectId,
        ...(typeof body.bugId === "string" ? { bugId: body.bugId } : {}),
        title: body.title,
        severity: (body.severity as "low" | "medium" | "high" | "critical") || "medium",
        status: (body.status as "open" | "triaged" | "fixing" | "resolved" | "closed") || "open",
        area: String(body.area || "Platform"),
        ...(typeof body.assigneeEmail === "string" ? { assigneeEmail: body.assigneeEmail } : {}),
        notes: String(body.notes || ""),
        userToken,
      });
      return jsonResponse({ ok: true, bug });
    }

    if (subPath === "/projects/features" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string") {
        return jsonResponse({ ok: false, error: "Feature title is required." }, 400);
      }
      const denied = assertModuleAccess(rbac, "projects", body.featureId ? "edit" : "create");
      if (denied) return denied;
      const feature = await upsertProjectFeatureRequest({
        actor: user,
        projectId,
        ...(typeof body.featureId === "string" ? { featureId: body.featureId } : {}),
        title: body.title,
        description: String(body.description || ""),
        status:
          (body.status as "proposed" | "planned" | "building" | "shipped" | "declined") ||
          "proposed",
        ...(typeof body.votes === "number" ? { votes: body.votes } : {}),
        userToken,
      });
      return jsonResponse({ ok: true, feature });
    }

    if (subPath === "/projects/releases" && method === "POST") {
      const denied = assertModuleAccess(rbac, "projects", "create");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body || typeof body.version !== "string" || typeof body.title !== "string") {
        return jsonResponse({ ok: false, error: "Version and title are required." }, 400);
      }
      const release = await createProjectRelease({
        actor: user,
        projectId,
        version: body.version,
        title: body.title,
        notes: String(body.notes || ""),
        status: (body.status as "draft" | "scheduled" | "released") || "released",
        userToken,
      });
      return jsonResponse({ ok: true, release });
    }

    if (subPath === "/projects/announcements" && method === "POST") {
      const denied = assertModuleAccess(rbac, "projects", "create");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string" || typeof body.message !== "string") {
        return jsonResponse({ ok: false, error: "Title and message are required." }, 400);
      }
      const announcement = await createProjectInternalAnnouncement({
        actor: user,
        projectId,
        title: body.title,
        message: body.message,
        userToken,
      });
      return jsonResponse({ ok: true, announcement });
    }

    if (subPath === "/projects/documents" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string") {
        return jsonResponse({ ok: false, error: "Document title is required." }, 400);
      }
      const denied = assertModuleAccess(rbac, "projects", body.docId ? "edit" : "create");
      if (denied) return denied;
      const document = await upsertProjectDocument({
        actor: user,
        projectId,
        ...(typeof body.docId === "string" ? { docId: body.docId } : {}),
        title: body.title,
        category: String(body.category || "Architecture"),
        content: String(body.content || ""),
        userToken,
      });
      return jsonResponse({ ok: true, document });
    }

    const projectDelMatch = subPath.match(
      /^\/projects\/(roadmap|tasks|bugs|features|releases|announcements|documents)\/([^/]+)$/,
    );
    if (projectDelMatch && method === "DELETE") {
      const denied = assertModuleAccess(rbac, "projects", "delete");
      if (denied) return denied;
      const mapEntity: Record<
        string,
        "roadmap" | "task" | "bug" | "feature" | "release" | "announcement" | "document"
      > = {
        roadmap: "roadmap",
        tasks: "task",
        bugs: "bug",
        features: "feature",
        releases: "release",
        announcements: "announcement",
        documents: "document",
      };
      await deleteProjectEntity({
        projectId,
        entity: mapEntity[projectDelMatch[1]!]!,
        id: decodeURIComponent(projectDelMatch[2]!),
        userToken,
      });
      return jsonResponse({ ok: true });
    }

    // 9. Module H: Products & Sales
    if (subPath === "/products" && method === "GET") {
      const denied = assertModuleAccess(rbac, "products", "read");
      if (denied) return denied;
      const data = await getProductsAndSales(userToken, projectId);
      return jsonResponse({ ok: true, ...data });
    }

    if (subPath === "/products" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.name !== "string" || typeof body.sku !== "string") {
        return jsonResponse({ ok: false, error: "SKU and product name are required." }, 400);
      }
      const denied = assertModuleAccess(rbac, "products", body.productId ? "edit" : "create");
      if (denied) return denied;
      const product = await upsertStoreProduct({
        actor: user,
        projectId,
        ...(typeof body.productId === "string" ? { productId: body.productId } : {}),
        sku: body.sku,
        name: body.name,
        category:
          (body.category as "currency_pack" | "vip_tier" | "service" | "custom") || "service",
        priceMinor: Number(body.priceMinor || 0),
        currency: String(body.currency || "NGN"),
        description: String(body.description || ""),
        active: body.active !== false,
        userToken,
      });
      return jsonResponse({ ok: true, product });
    }

    const productDelMatch = subPath.match(/^\/products\/([^/]+)$/);
    if (productDelMatch && method === "DELETE") {
      const denied = assertModuleAccess(rbac, "products", "delete");
      if (denied) return denied;
      await deleteStoreProduct({
        projectId,
        productId: decodeURIComponent(productDelMatch[1]!),
        userToken,
      });
      return jsonResponse({ ok: true });
    }

    // 10. Module I: Game Operations
    if (subPath === "/game-ops" && method === "GET") {
      const denied = assertModuleAccess(rbac, "game_ops", "read");
      if (denied) return denied;
      const state = await getGameOperationsState(userToken, projectId);
      return jsonResponse({ ok: true, ...state });
    }

    if (subPath === "/game-ops/config" && method === "POST") {
      const denied = assertModuleAccess(rbac, "game_ops", "edit");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: "Invalid request body." }, 400);
      const config = await saveGameOpsConfig({
        actor: user,
        projectId,
        patch: body as Record<string, never>,
        userToken,
      });
      return jsonResponse({ ok: true, config });
    }

    if (subPath === "/game-ops/updates" && method === "POST") {
      const denied = assertModuleAccess(rbac, "game_ops", "create");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body || typeof body.version !== "string" || typeof body.title !== "string") {
        return jsonResponse({ ok: false, error: "Version and title are required." }, 400);
      }
      const update = await createGameUpdate({
        actor: user,
        projectId,
        version: body.version,
        title: body.title,
        summary: String(body.summary || ""),
        type: (body.type as "patch" | "hotfix" | "season" | "maintenance") || "patch",
        published: body.published !== false,
        userToken,
      });
      return jsonResponse({ ok: true, update });
    }

    // 11. Module J: Analytics & Reports
    if (subPath === "/analytics" && method === "GET") {
      const denied = assertModuleAccess(rbac, "analytics", "read");
      if (denied) return denied;
      const analytics = await getProjectTeamAnalytics(userToken, projectId, user);
      return jsonResponse({ ok: true, analytics });
    }

    // 12. Module K: Security & Audit Logs
    if (subPath === "/security" && method === "GET") {
      const denied = assertModuleAccess(rbac, "security", "read");
      if (denied) return denied;
      const logs = await getSecurityAndAuditLogs(userToken, projectId);
      return jsonResponse({ ok: true, ...logs });
    }

    if (subPath === "/security/alerts" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: "Invalid request body." }, 400);
      const denied = assertModuleAccess(rbac, "security", body.resolve ? "edit" : "create");
      if (denied) return denied;
      const alert = await createOrResolveSecurityAlert({
        actor: user,
        projectId,
        ...(typeof body.alertId === "string" ? { alertId: body.alertId } : {}),
        ...(typeof body.severity === "string"
          ? { severity: body.severity as "critical" | "warning" | "info" }
          : {}),
        ...(typeof body.category === "string" ? { category: body.category } : {}),
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        ...(typeof body.detail === "string" ? { detail: body.detail } : {}),
        resolve: Boolean(body.resolve),
        userToken,
      });
      return jsonResponse({ ok: true, alert });
    }

    // Community Factions & Events (optional governance view inside Project Team too)
    if (subPath === "/factions" && method === "GET") {
      const denied = assertModuleAccess(rbac, "overview", "read");
      if (denied) return denied;
      const factions = await listFactions(userToken, projectId);
      return jsonResponse({ ok: true, factions });
    }

    if (subPath === "/factions" && method === "POST") {
      const denied = assertModuleAccess(rbac, "accounts", "edit");
      if (denied) return denied;
      const body = await readJsonBody(request);
      if (!body || typeof body.name !== "string" || typeof body.code !== "string") {
        return jsonResponse({ ok: false, error: "Faction name and code are required." }, 400);
      }
      const faction = await upsertFaction({
        actor: user,
        projectId,
        ...(typeof body.factionId === "string" ? { factionId: body.factionId } : {}),
        name: body.name,
        code: body.code,
        type: (body.type as never) || "civilian",
        leaderName: String(body.leaderName || "Unassigned"),
        recruiting: body.recruiting !== false,
        status: (body.status as "active" | "frozen" | "archived") || "active",
        description: String(body.description || ""),
        memberCount: Number(body.memberCount ?? 0),
        userToken,
      });
      return jsonResponse({ ok: true, faction });
    }

    const factionDelMatch = subPath.match(/^\/factions\/([^/]+)$/);
    if (factionDelMatch && method === "DELETE") {
      const denied = assertModuleAccess(rbac, "accounts", "delete");
      if (denied) return denied;
      await deleteFaction({
        projectId,
        factionId: decodeURIComponent(factionDelMatch[1]!),
        userToken,
      });
      return jsonResponse({ ok: true });
    }

    if (subPath === "/events" && method === "GET") {
      const denied = assertModuleAccess(rbac, "website", "read");
      if (denied) return denied;
      const events = await listAllEventsForGovernance(userToken, projectId);
      return jsonResponse({ ok: true, events });
    }

    if (subPath === "/events" && method === "POST") {
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string" || typeof body.startsAt !== "string") {
        return jsonResponse({ ok: false, error: "Title and startsAt are required." }, 400);
      }
      const denied = assertModuleAccess(rbac, "website", body.eventId ? "edit" : "create");
      if (denied) return denied;
      const event = await upsertCommunityEvent({
        actor: user,
        projectId,
        ...(typeof body.eventId === "string" ? { eventId: body.eventId } : {}),
        title: body.title,
        startsAt: body.startsAt,
        location: typeof body.location === "string" ? body.location : "",
        description: String(body.description || ""),
        published: body.published !== false,
        userToken,
      });
      return jsonResponse({ ok: true, event });
    }

    const evtDelMatch = subPath.match(/^\/events\/([^/]+)$/);
    if (evtDelMatch && method === "DELETE") {
      const denied = assertModuleAccess(rbac, "website", "delete");
      if (denied) return denied;
      await deleteCommunityEvent({
        projectId,
        eventId: decodeURIComponent(evtDelMatch[1]!),
        userToken,
      });
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: false, error: "Project Team API route not found." }, 404);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Project Team request failed." },
      400,
    );
  }
}
