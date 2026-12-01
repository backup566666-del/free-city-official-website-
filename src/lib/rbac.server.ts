// Server-side Central RBAC resolution, multi-project website registry, custom role/permission management, and audit engine.
// Bridges seamlessly with adminRoster so assigning/revoking roles takes immediate effect across both
// Project Team (/api/project-team/*) and Administrator (/api/admin/*) environments.

import { createHash } from "node:crypto";
import type { AdminRoleKey } from "./admin";
import {
  firestoreDeleteDoc,
  firestoreDeleteDocWithUserToken,
  firestoreGetDoc,
  firestoreGetDocWithUserToken,
  firestoreListDocs,
  firestoreListDocsWithUserToken,
  firestoreSetDoc,
  firestoreSetDocWithUserToken,
  getDesignatedOwnerConfig,
  isFirestoreAdminConfigured,
  isServerDesignatedOwner,
  type VerifiedFirebaseUser,
} from "./firebase-admin.server";
import {
  DEFAULT_PROJECT_DOMAIN,
  DEFAULT_PROJECT_ID,
  DEFAULT_PROJECT_NAME,
  buildScopedDocId,
  matchesProjectScope,
  sanitizeProjectId,
  slugifyProjectName,
  type AccessibleProjectSummary,
  type ProjectWebsiteRecord,
  type ProjectWebsiteStatus,
} from "./projects";
import {
  ADMINISTRATOR_MODULES,
  DEFAULT_RBAC_ROLES,
  PROJECT_TEAM_MODULES,
  emptyAdministratorMatrix,
  emptyProjectTeamMatrix,
  isValidAdministratorModuleId,
  isValidProjectTeamModuleId,
  mapAdministratorModulesToAdminPermissions,
  mergeCrud,
  sanitizeRoleSlug,
  type CallerRbacContext,
  type DashboardEnvironment,
  type ModuleCrudPermissions,
  type ProjectTeamModuleId,
  type AdministratorModuleId,
  type RbacAuditActionType,
  type RbacAuditLogRecord,
  type RbacCustomPermissionDefinition,
  type RbacRoleDefinition,
  type RbacUserAssignment,
} from "./rbac";

const COL_PROJECTS = "projectWebsites";
const COL_RBAC_ROLES = "rbacRoles";
const COL_RBAC_CUSTOM_PERMS = "rbacCustomPermissions";
const COL_RBAC_ASSIGNMENTS = "rbacAssignments";
const COL_RBAC_AUDIT = "rbacAuditLogs";
const COL_ADMIN_ROSTER = "adminRoster";

type ScopedRbacRole = RbacRoleDefinition & { projectId?: string };
type ScopedCustomPerm = RbacCustomPermissionDefinition & { projectId?: string };
type ScopedRbacAssignment = RbacUserAssignment & { projectId?: string };
type ScopedRbacAudit = RbacAuditLogRecord & { projectId?: string };

// Runtime persistence fallback when Admin SDK credentials are not present in local preview / tests
const memProjects = new Map<string, ProjectWebsiteRecord>();
const memRoles = new Map<string, ScopedRbacRole>();
const memCustomPerms = new Map<string, ScopedCustomPerm>();
const memAssignments = new Map<string, ScopedRbacAssignment>();
const memAuditLogs = new Map<string, ScopedRbacAudit>();
const memSyncedRoster = new Map<string, Record<string, unknown>>();

export function resetRbacRuntimeMemoryForTests(): void {
  memProjects.clear();
  memRoles.clear();
  memCustomPerms.clear();
  memAssignments.clear();
  memAuditLogs.clear();
  memSyncedRoster.clear();
}

export function seedRbacRoleForTests(
  role: RbacRoleDefinition,
  projectId: string = DEFAULT_PROJECT_ID,
): void {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  memRoles.set(buildScopedDocId(cleanProjectId, role.roleId), {
    ...structuredClone(role),
    projectId: cleanProjectId,
  });
}

export function seedRbacAssignmentForTests(
  assignment: RbacUserAssignment,
  projectId: string = DEFAULT_PROJECT_ID,
): void {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  memAssignments.set(buildScopedDocId(cleanProjectId, assignment.uid), {
    ...structuredClone(assignment),
    projectId: cleanProjectId,
  });
}

export function syncAdminRosterDocInMemory(
  uid: string,
  doc: Record<string, unknown> | null,
  projectId: string = DEFAULT_PROJECT_ID,
): void {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const scopedKey = buildScopedDocId(cleanProjectId, uid);
  if (!doc) {
    memSyncedRoster.delete(scopedKey);
    return;
  }
  memSyncedRoster.set(scopedKey, {
    ...structuredClone(doc),
    projectId: cleanProjectId,
  });
}

export async function getSyncedAdminRosterDoc(
  uid: string,
  projectId: string = DEFAULT_PROJECT_ID,
  userToken?: string | null,
): Promise<Record<string, unknown> | null> {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const scopedKey = buildScopedDocId(cleanProjectId, uid);
  return readRbacDoc<Record<string, unknown>>(
    COL_ADMIN_ROSTER,
    scopedKey,
    memSyncedRoster,
    userToken,
  );
}

function makeRbacId(prefix: string, seed: string): string {
  const hash = createHash("sha256")
    .update(`${prefix}:${seed}:${Date.now()}:${Math.random()}`)
    .digest("hex")
    .slice(0, 10);
  return `${prefix}_${Date.now()}_${hash}`;
}

async function readRbacDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  memMap: Map<string, T>,
  userToken?: string | null,
): Promise<T | null> {
  if (await isFirestoreAdminConfigured()) {
    const doc = await firestoreGetDoc<T>(collection, docId).catch(() => null);
    if (doc) return doc;
  } else if (userToken) {
    const doc = await firestoreGetDocWithUserToken<T>(collection, docId, userToken).catch(
      () => null,
    );
    if (doc) return doc;
  }
  const mem = memMap.get(docId);
  return mem ? structuredClone(mem) : null;
}

async function writeRbacDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  data: T,
  memMap: Map<string, T>,
  userToken?: string | null,
): Promise<void> {
  memMap.set(docId, structuredClone(data));
  if (await isFirestoreAdminConfigured()) {
    await firestoreSetDoc(collection, docId, data).catch((err) => {
      console.error(`RBAC Firestore write failed for ${collection}/${docId}:`, err);
    });
  } else if (userToken) {
    await firestoreSetDocWithUserToken(collection, docId, data, userToken).catch(() => false);
  }
}

async function deleteRbacDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  memMap: Map<string, T>,
  userToken?: string | null,
): Promise<void> {
  memMap.delete(docId);
  if (await isFirestoreAdminConfigured()) {
    await firestoreDeleteDoc(collection, docId).catch(() => undefined);
  } else if (userToken) {
    await firestoreDeleteDocWithUserToken(collection, docId, userToken).catch(() => false);
  }
}

async function listRbacCollection<T extends Record<string, unknown>>(
  collection: string,
  memMap: Map<string, T>,
  idKey: keyof T | "id",
  userToken?: string | null,
): Promise<T[]> {
  const byId = new Map<string, T>();
  if (await isFirestoreAdminConfigured()) {
    const rows = await firestoreListDocs<T>(collection, 400).catch(() => []);
    for (const row of rows) {
      const key = String(row.id || row[idKey as string] || "");
      if (key) byId.set(key, row);
    }
  } else if (userToken) {
    const rows = await firestoreListDocsWithUserToken<T>(collection, userToken, 400).catch(
      () => [],
    );
    for (const row of rows) {
      const key = String(row.id || row[idKey as string] || "");
      if (key) byId.set(key, row);
    }
  }
  for (const [k, v] of memMap.entries()) {
    if (!byId.has(k)) byId.set(k, structuredClone(v));
  }
  return Array.from(byId.values());
}

function buildDefaultProjectRecord(): ProjectWebsiteRecord {
  const { ownerEmail, ownerUid } = getDesignatedOwnerConfig();
  return {
    projectId: DEFAULT_PROJECT_ID,
    name: DEFAULT_PROJECT_NAME,
    slug: DEFAULT_PROJECT_ID,
    domain: DEFAULT_PROJECT_DOMAIN,
    description:
      "Primary Free City Official website, community portal, banking, and live operations.",
    status: "active",
    ownerUid: ownerUid || null,
    ownerEmail: ownerEmail || "freecity354@gmail.com",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdByEmail: ownerEmail || "freecity354@gmail.com",
  };
}

export async function listAllProjectWebsites(
  userToken?: string | null,
): Promise<ProjectWebsiteRecord[]> {
  const rows = await listRbacCollection<ProjectWebsiteRecord>(
    COL_PROJECTS,
    memProjects,
    "projectId",
    userToken,
  );
  const byId = new Map<string, ProjectWebsiteRecord>();
  const defaultProject = buildDefaultProjectRecord();
  byId.set(DEFAULT_PROJECT_ID, defaultProject);
  for (const row of rows) {
    const cleanId = sanitizeProjectId(row.projectId);
    if (cleanId) {
      byId.set(cleanId, { ...row, projectId: cleanId, slug: row.slug || cleanId });
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.projectId === DEFAULT_PROJECT_ID) return -1;
    if (b.projectId === DEFAULT_PROJECT_ID) return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export async function getProjectWebsite(
  projectId: string = DEFAULT_PROJECT_ID,
  userToken?: string | null,
): Promise<ProjectWebsiteRecord | null> {
  const cleanId = sanitizeProjectId(projectId);
  if (!cleanId) return null;
  if (cleanId === DEFAULT_PROJECT_ID) {
    const stored = await readRbacDoc<ProjectWebsiteRecord>(
      COL_PROJECTS,
      DEFAULT_PROJECT_ID,
      memProjects,
      userToken,
    );
    return stored ? { ...buildDefaultProjectRecord(), ...stored } : buildDefaultProjectRecord();
  }
  return readRbacDoc<ProjectWebsiteRecord>(COL_PROJECTS, cleanId, memProjects, userToken);
}

export function isUserProjectOwner(
  user: VerifiedFirebaseUser | null | undefined,
  project: ProjectWebsiteRecord | null | undefined,
): boolean {
  if (!user || !user.uid) return false;
  if (isServerDesignatedOwner(user)) return true;
  if (!user.emailVerified || !project) return false;
  if (project.ownerUid && project.ownerUid === user.uid) return true;
  if (
    project.ownerEmail &&
    user.email &&
    project.ownerEmail.trim().toLowerCase() === user.email.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

export async function createProjectWebsite(params: {
  actor: VerifiedFirebaseUser;
  name: string;
  slug?: string;
  domain?: string;
  description?: string;
  status?: ProjectWebsiteStatus;
  ownerEmail?: string;
  ownerUid?: string | null;
  userToken?: string | null;
}): Promise<ProjectWebsiteRecord> {
  const cleanName = params.name.trim().slice(0, 80);
  if (cleanName.length < 2) {
    throw new Error("Project website name must be at least 2 characters.");
  }
  const requestedId = params.slug ? sanitizeProjectId(params.slug) : slugifyProjectName(cleanName);
  if (!requestedId) {
    throw new Error(
      "Project slug must be 2–64 lowercase alphanumeric, hyphen, or underscore characters.",
    );
  }
  const existing = await getProjectWebsite(requestedId, params.userToken);
  if (existing) {
    throw new Error(`Project website "${requestedId}" already exists.`);
  }

  const nowIso = new Date().toISOString();
  const cleanOwnerEmail = (params.ownerEmail || params.actor.email).trim().toLowerCase();
  const cleanDomain = (params.domain || `${requestedId}.freecity.gg`)
    .trim()
    .toLowerCase()
    .slice(0, 120);
  const status: ProjectWebsiteStatus =
    params.status === "maintenance" || params.status === "archived" ? params.status : "active";

  const record: ProjectWebsiteRecord = {
    projectId: requestedId,
    name: cleanName,
    slug: requestedId,
    domain: cleanDomain,
    description: (params.description || "").trim().slice(0, 400),
    status,
    ownerUid: params.ownerUid?.trim() || null,
    ownerEmail: cleanOwnerEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdByEmail: params.actor.email,
  };

  await writeRbacDoc(COL_PROJECTS, requestedId, record, memProjects, params.userToken);
  await appendRbacAuditLog(
    {
      actionType: "role_created",
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      summary: `Registered project website "${record.name}" (${record.projectId}) owned by ${record.ownerEmail}`,
      beforeState: null,
      afterState: { ...record },
    },
    params.userToken,
    requestedId,
  );
  return record;
}

export async function updateProjectWebsite(params: {
  actor: VerifiedFirebaseUser;
  projectId: string;
  name?: string;
  domain?: string;
  description?: string;
  status?: ProjectWebsiteStatus;
  ownerEmail?: string;
  ownerUid?: string | null;
  userToken?: string | null;
}): Promise<ProjectWebsiteRecord> {
  const cleanId = sanitizeProjectId(params.projectId);
  if (!cleanId) throw new Error("Invalid project identifier.");
  const existing = await getProjectWebsite(cleanId, params.userToken);
  if (!existing) throw new Error("Project website not found.");

  const nextStatus: ProjectWebsiteStatus =
    params.status === "active" || params.status === "maintenance" || params.status === "archived"
      ? params.status
      : existing.status;

  if (cleanId === DEFAULT_PROJECT_ID && nextStatus === "archived") {
    throw new Error("The primary Free City Official website cannot be archived.");
  }

  const nextRecord: ProjectWebsiteRecord = {
    ...existing,
    name:
      params.name !== undefined ? params.name.trim().slice(0, 80) || existing.name : existing.name,
    domain:
      params.domain !== undefined
        ? params.domain.trim().toLowerCase().slice(0, 120) || existing.domain
        : existing.domain,
    description:
      params.description !== undefined
        ? params.description.trim().slice(0, 400)
        : existing.description,
    status: nextStatus,
    ownerEmail:
      cleanId === DEFAULT_PROJECT_ID
        ? existing.ownerEmail
        : params.ownerEmail !== undefined && params.ownerEmail.trim()
          ? params.ownerEmail.trim().toLowerCase()
          : existing.ownerEmail,
    ownerUid:
      cleanId === DEFAULT_PROJECT_ID
        ? existing.ownerUid
        : params.ownerUid !== undefined
          ? params.ownerUid
          : existing.ownerUid,
    updatedAt: new Date().toISOString(),
  };

  await writeRbacDoc(COL_PROJECTS, cleanId, nextRecord, memProjects, params.userToken);
  await appendRbacAuditLog(
    {
      actionType: "role_updated",
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      summary: `Updated project website "${nextRecord.name}" (${nextRecord.projectId})`,
      beforeState: { ...existing },
      afterState: { ...nextRecord },
    },
    params.userToken,
    cleanId,
  );
  return nextRecord;
}

export async function listAllRbacRoles(
  userToken?: string | null,
  projectId: string = DEFAULT_PROJECT_ID,
): Promise<RbacRoleDefinition[]> {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const stored = await listRbacCollection<ScopedRbacRole>(
    COL_RBAC_ROLES,
    memRoles,
    "roleId",
    userToken,
  );
  const byId = new Map<string, RbacRoleDefinition>();
  for (const preset of DEFAULT_RBAC_ROLES) {
    byId.set(preset.roleId, structuredClone(preset));
  }
  for (const role of stored) {
    if (!matchesProjectScope(role.projectId, cleanProjectId)) continue;
    if (role.roleId) byId.set(role.roleId, role);
  }
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export async function listCustomPermissions(
  userToken?: string | null,
  projectId: string = DEFAULT_PROJECT_ID,
): Promise<RbacCustomPermissionDefinition[]> {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const list = await listRbacCollection<ScopedCustomPerm>(
    COL_RBAC_CUSTOM_PERMS,
    memCustomPerms,
    "permissionId",
    userToken,
  );
  return list
    .filter((item) => matchesProjectScope(item.projectId, cleanProjectId))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listAllRbacAssignments(
  userToken?: string | null,
  projectId: string = DEFAULT_PROJECT_ID,
): Promise<RbacUserAssignment[]> {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const list = await listRbacCollection<ScopedRbacAssignment>(
    COL_RBAC_ASSIGNMENTS,
    memAssignments,
    "uid",
    userToken,
  );
  return list
    .filter((item) => matchesProjectScope(item.projectId, cleanProjectId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listRbacAuditLogs(
  limit = 100,
  userToken?: string | null,
  projectId: string = DEFAULT_PROJECT_ID,
): Promise<RbacAuditLogRecord[]> {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const logs = await listRbacCollection<ScopedRbacAudit>(
    COL_RBAC_AUDIT,
    memAuditLogs,
    "logId",
    userToken,
  );
  return logs
    .filter((item) => matchesProjectScope(item.projectId, cleanProjectId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function appendRbacAuditLog(
  input: Omit<RbacAuditLogRecord, "logId" | "createdAt">,
  userToken?: string | null,
  projectId: string = DEFAULT_PROJECT_ID,
): Promise<RbacAuditLogRecord> {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const logId = makeRbacId("rbac_log", `${cleanProjectId}:${input.actorUid}:${input.actionType}`);
  const record: ScopedRbacAudit = {
    ...input,
    projectId: cleanProjectId,
    logId,
    createdAt: new Date().toISOString(),
  };
  await writeRbacDoc(COL_RBAC_AUDIT, logId, record, memAuditLogs, userToken);
  return record;
}

function mapLegacyAdminRoleToRbacRoleId(role: AdminRoleKey): string {
  switch (role) {
    case "founder":
      return "project_owner";
    case "head_administrator":
      return "head_administrator";
    case "finance_administrator":
      return "administrator";
    case "website_moderator":
      return "community_moderator";
    default:
      return "administrator";
  }
}

async function resolveProjectRbacContextInternal(
  user: VerifiedFirebaseUser,
  userToken: string | null | undefined,
  projectId: string,
  projectsCache: ProjectWebsiteRecord[],
): Promise<CallerRbacContext> {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const project =
    projectsCache.find((p) => p.projectId === cleanProjectId) ??
    (cleanProjectId === DEFAULT_PROJECT_ID ? buildDefaultProjectRecord() : null);
  const projectName = project?.name || cleanProjectId;

  const isDesignatedOwner = isServerDesignatedOwner(user);
  const isProjectOwner = isUserProjectOwner(user, project);

  const roles = await listAllRbacRoles(userToken, cleanProjectId);
  const roleMap = new Map(roles.map((r) => [r.roleId, r]));

  if (isDesignatedOwner || isProjectOwner) {
    const ownerRole = roleMap.get("project_owner") ?? DEFAULT_RBAC_ROLES[0]!;
    const ptMatrix = emptyProjectTeamMatrix();
    for (const mod of PROJECT_TEAM_MODULES) {
      ptMatrix[mod.id] = { read: true, create: true, edit: true, delete: true };
    }
    const adminMatrix = emptyAdministratorMatrix();
    for (const mod of ADMINISTRATOR_MODULES) {
      adminMatrix[mod.id] = { read: true, create: true, edit: true, delete: true };
    }
    return {
      uid: user.uid,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      displayName: user.name || user.email,
      isDesignatedOwner,
      isProjectOwner: true,
      projectId: cleanProjectId,
      projectName,
      assignmentStatus: "active",
      assignedRoleIds: [ownerRole.roleId],
      roleNames: [ownerRole.name],
      dashboards: ["project_team", "administrator", "member"],
      memberDashboardAllowed: true,
      adminDashboardAllowed: true,
      projectTeamDashboardAllowed: true,
      projectTeamModules: ptMatrix,
      administratorModules: adminMatrix,
      customPermissions: ["*"],
      effectiveAdminPermissions: mapAdministratorModulesToAdminPermissions(adminMatrix, true),
      visibleProjectTeamModules: PROJECT_TEAM_MODULES.map((m) => m.id),
    };
  }

  const scopedUidKey = buildScopedDocId(cleanProjectId, user.uid);
  const assignment = await readRbacDoc<ScopedRbacAssignment>(
    COL_RBAC_ASSIGNMENTS,
    scopedUidKey,
    memAssignments,
    userToken,
  );

  // Check adminRoster in Firestore AND synced runtime memory so active/revoked status matches immediately
  const roster = await readRbacDoc<{ role?: AdminRoleKey; status?: string; projectId?: string }>(
    COL_ADMIN_ROSTER,
    scopedUidKey,
    memSyncedRoster,
    userToken,
  );

  const rosterMatchesProject = roster
    ? matchesProjectScope(roster.projectId, cleanProjectId)
    : false;
  const rosterStatus = rosterMatchesProject ? roster?.status : undefined;
  const legacyAdminActive = Boolean(
    rosterMatchesProject && rosterStatus === "active" && roster?.role,
  );
  const legacyAdminRole = legacyAdminActive ? (roster?.role ?? null) : null;

  if (
    (assignment && assignment.status !== "active") ||
    (rosterMatchesProject && rosterStatus && rosterStatus !== "active" && !assignment)
  ) {
    const blockedStatus = (assignment?.status || rosterStatus || "revoked") as
      "suspended" | "revoked";
    return {
      uid: user.uid,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      displayName: assignment?.displayName || user.name || user.email,
      isDesignatedOwner: false,
      isProjectOwner: false,
      projectId: cleanProjectId,
      projectName,
      assignmentStatus: blockedStatus,
      assignedRoleIds: [],
      roleNames: [],
      dashboards: [],
      memberDashboardAllowed: false,
      adminDashboardAllowed: false,
      projectTeamDashboardAllowed: false,
      projectTeamModules: emptyProjectTeamMatrix(),
      administratorModules: emptyAdministratorMatrix(),
      customPermissions: [],
      effectiveAdminPermissions: [],
      visibleProjectTeamModules: [],
    };
  }

  const assignedRoleIds = new Set<string>(assignment?.assignedRoleIds ?? []);
  if (legacyAdminActive && legacyAdminRole && assignedRoleIds.size === 0) {
    assignedRoleIds.add(mapLegacyAdminRoleToRbacRoleId(legacyAdminRole));
  }

  // Ordinary member default (no explicit RBAC record and no admin record in this project)
  if (assignedRoleIds.size === 0 && !assignment?.explicitDashboardAccess) {
    const citizenRole = roleMap.get("citizen");
    return {
      uid: user.uid,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      displayName: user.name || user.email,
      isDesignatedOwner: false,
      isProjectOwner: false,
      projectId: cleanProjectId,
      projectName,
      assignmentStatus: "active",
      assignedRoleIds: ["citizen"],
      roleNames: [citizenRole?.name || "Member / Citizen"],
      dashboards: ["member"],
      memberDashboardAllowed: true,
      adminDashboardAllowed: false,
      projectTeamDashboardAllowed: false,
      projectTeamModules: emptyProjectTeamMatrix(),
      administratorModules: emptyAdministratorMatrix(),
      customPermissions: [],
      effectiveAdminPermissions: [],
      visibleProjectTeamModules: [],
    };
  }

  const ptMatrix = emptyProjectTeamMatrix();
  const adminMatrix = emptyAdministratorMatrix();
  const dashboardSet = new Set<DashboardEnvironment>();
  const customPermSet = new Set<string>();
  const roleNames: string[] = [];

  for (const roleId of assignedRoleIds) {
    const roleDef = roleMap.get(roleId);
    if (!roleDef) continue;
    roleNames.push(roleDef.name);
    for (const d of roleDef.dashboards) {
      dashboardSet.add(d);
    }
    if (roleDef.dashboards.includes("administrator")) {
      dashboardSet.add("member");
    }
    for (const [modKey, crud] of Object.entries(roleDef.projectTeamModules ?? {})) {
      if (isValidProjectTeamModuleId(modKey) && crud) {
        ptMatrix[modKey] = mergeCrud(ptMatrix[modKey], crud);
      }
    }
    for (const [modKey, crud] of Object.entries(roleDef.administratorModules ?? {})) {
      if (isValidAdministratorModuleId(modKey) && crud) {
        adminMatrix[modKey] = mergeCrud(adminMatrix[modKey], crud);
      }
    }
    for (const cp of roleDef.customPermissions ?? []) {
      if (cp) customPermSet.add(cp);
    }
  }

  if (assignment?.explicitDashboardAccess) {
    const exp = assignment.explicitDashboardAccess;
    if (exp.member === true) dashboardSet.add("member");
    if (exp.member === false) dashboardSet.delete("member");
    if (exp.administrator === true) dashboardSet.add("administrator");
    if (exp.administrator === false) dashboardSet.delete("administrator");
    if (exp.project_team === true) dashboardSet.add("project_team");
    if (exp.project_team === false) dashboardSet.delete("project_team");
  }

  for (const allow of assignment?.customAllowPermissions ?? []) {
    if (allow) customPermSet.add(allow);
  }
  for (const deny of assignment?.customDenyPermissions ?? []) {
    customPermSet.delete(deny);
  }

  if (!user.emailVerified) {
    dashboardSet.delete("administrator");
    dashboardSet.delete("project_team");
  }

  const projectTeamDashboardAllowed = dashboardSet.has("project_team");
  const adminDashboardAllowed = dashboardSet.has("administrator");
  const memberDashboardAllowed = dashboardSet.has("member");

  const visibleProjectTeamModules = projectTeamDashboardAllowed
    ? PROJECT_TEAM_MODULES.filter((m) => ptMatrix[m.id]?.read).map((m) => m.id)
    : [];

  return {
    uid: user.uid,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    displayName: assignment?.displayName || user.name || user.email,
    isDesignatedOwner: false,
    isProjectOwner: false,
    projectId: cleanProjectId,
    projectName,
    assignmentStatus: "active",
    assignedRoleIds: Array.from(assignedRoleIds),
    roleNames,
    dashboards: Array.from(dashboardSet),
    memberDashboardAllowed,
    adminDashboardAllowed,
    projectTeamDashboardAllowed,
    projectTeamModules: ptMatrix,
    administratorModules: adminMatrix,
    customPermissions: Array.from(customPermSet),
    effectiveAdminPermissions: adminDashboardAllowed
      ? mapAdministratorModulesToAdminPermissions(adminMatrix, false)
      : [],
    visibleProjectTeamModules,
  };
}

export async function listAccessibleProjectsForUser(
  user: VerifiedFirebaseUser | null | undefined,
  userToken?: string | null,
): Promise<AccessibleProjectSummary[]> {
  if (!user || !user.uid) return [];
  const allProjects = await listAllProjectWebsites(userToken);
  const summaries: AccessibleProjectSummary[] = [];
  for (const proj of allProjects) {
    const ctx = await resolveProjectRbacContextInternal(
      user,
      userToken,
      proj.projectId,
      allProjects,
    );
    const isProjOwner = Boolean(ctx.isProjectOwner || ctx.isDesignatedOwner);
    const hasPt = Boolean(
      ctx.assignmentStatus === "active" && (ctx.projectTeamDashboardAllowed || isProjOwner),
    );
    const hasAdmin = Boolean(
      ctx.assignmentStatus === "active" && (ctx.adminDashboardAllowed || isProjOwner),
    );
    if (isProjOwner || hasPt || hasAdmin) {
      summaries.push({
        projectId: proj.projectId,
        name: proj.name,
        slug: proj.slug,
        domain: proj.domain,
        description: proj.description,
        status: proj.status,
        ownerEmail: proj.ownerEmail,
        isProjectOwner: isProjOwner,
        hasProjectTeamAccess: hasPt,
        hasAdminAccess: hasAdmin,
        roleNames: ctx.roleNames,
        updatedAt: proj.updatedAt,
      });
    }
  }
  return summaries;
}

export async function resolveServerRbacContext(
  user: VerifiedFirebaseUser | null | undefined,
  userToken?: string | null,
  projectId: string = DEFAULT_PROJECT_ID,
): Promise<CallerRbacContext | null> {
  if (!user || !user.uid) return null;
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const allProjects = await listAllProjectWebsites(userToken);
  const currentCtx = await resolveProjectRbacContextInternal(
    user,
    userToken,
    cleanProjectId,
    allProjects,
  );
  const accessibleProjects: AccessibleProjectSummary[] = [];
  for (const proj of allProjects) {
    const ctx =
      proj.projectId === cleanProjectId
        ? currentCtx
        : await resolveProjectRbacContextInternal(user, userToken, proj.projectId, allProjects);
    const isProjOwner = Boolean(ctx.isProjectOwner || ctx.isDesignatedOwner);
    const hasPt = Boolean(
      ctx.assignmentStatus === "active" && (ctx.projectTeamDashboardAllowed || isProjOwner),
    );
    const hasAdmin = Boolean(
      ctx.assignmentStatus === "active" && (ctx.adminDashboardAllowed || isProjOwner),
    );
    if (isProjOwner || hasPt || hasAdmin) {
      accessibleProjects.push({
        projectId: proj.projectId,
        name: proj.name,
        slug: proj.slug,
        domain: proj.domain,
        description: proj.description,
        status: proj.status,
        ownerEmail: proj.ownerEmail,
        isProjectOwner: isProjOwner,
        hasProjectTeamAccess: hasPt,
        hasAdminAccess: hasAdmin,
        roleNames: ctx.roleNames,
        updatedAt: proj.updatedAt,
      });
    }
  }
  return {
    ...currentCtx,
    accessibleProjects,
  };
}

export async function createOrUpdateRbacRole(params: {
  actor: VerifiedFirebaseUser;
  projectId?: string;
  roleId?: string;
  name: string;
  description: string;
  environment: DashboardEnvironment;
  dashboards: DashboardEnvironment[];
  projectTeamModules?: Partial<Record<ProjectTeamModuleId, ModuleCrudPermissions>>;
  administratorModules?: Partial<Record<AdministratorModuleId, ModuleCrudPermissions>>;
  customPermissions?: string[];
  mappedAdminRole?: AdminRoleKey | null;
  userToken?: string | null;
}): Promise<RbacRoleDefinition> {
  const cleanProjectId = sanitizeProjectId(params.projectId) ?? DEFAULT_PROJECT_ID;
  const existingRoles = await listAllRbacRoles(params.userToken, cleanProjectId);
  const slug = sanitizeRoleSlug(params.roleId || params.name);
  if (!slug) {
    throw new Error("Role identifier must contain at least 2 alphanumeric characters.");
  }
  if (slug === "project_owner") {
    throw new Error("The Project Owner role is protected and cannot be modified.");
  }
  const existing = existingRoles.find((r) => r.roleId === slug) ?? null;
  const nowIso = new Date().toISOString();

  const cleanDashboards = Array.from(
    new Set(
      params.dashboards.filter(
        (d): d is DashboardEnvironment =>
          d === "member" || d === "administrator" || d === "project_team",
      ),
    ),
  );
  if (cleanDashboards.length === 0) {
    cleanDashboards.push(params.environment);
  }

  const ptModules: Partial<Record<ProjectTeamModuleId, ModuleCrudPermissions>> = {};
  for (const [k, v] of Object.entries(params.projectTeamModules ?? {})) {
    if (isValidProjectTeamModuleId(k) && v) {
      ptModules[k] = {
        read: Boolean(v.read),
        create: Boolean(v.create),
        edit: Boolean(v.edit),
        delete: Boolean(v.delete),
      };
    }
  }

  const adminModules: Partial<Record<AdministratorModuleId, ModuleCrudPermissions>> = {};
  for (const [k, v] of Object.entries(params.administratorModules ?? {})) {
    if (isValidAdministratorModuleId(k) && v) {
      adminModules[k] = {
        read: Boolean(v.read),
        create: Boolean(v.create),
        edit: Boolean(v.edit),
        delete: Boolean(v.delete),
      };
    }
  }

  const nextRole: ScopedRbacRole = {
    projectId: cleanProjectId,
    roleId: slug,
    name: params.name.trim().slice(0, 80),
    description: params.description.trim().slice(0, 400),
    environment: params.environment,
    dashboards: cleanDashboards,
    projectTeamModules: ptModules,
    administratorModules: adminModules,
    customPermissions: Array.from(
      new Set((params.customPermissions ?? []).map((p) => p.trim()).filter(Boolean)),
    ),
    mappedAdminRole: params.mappedAdminRole ?? existing?.mappedAdminRole ?? null,
    isSystem: existing?.isSystem ?? false,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
    updatedBy: params.actor.email,
  };

  await writeRbacDoc(
    COL_RBAC_ROLES,
    buildScopedDocId(cleanProjectId, slug),
    nextRole,
    memRoles,
    params.userToken,
  );
  await appendRbacAuditLog(
    {
      actionType: existing ? "role_updated" : "role_created",
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      roleId: slug,
      summary: `[${cleanProjectId}] ${existing ? "Updated" : "Created"} RBAC role "${nextRole.name}" (${slug})`,
      beforeState: existing ? { ...existing } : null,
      afterState: { ...nextRole },
    },
    params.userToken,
    cleanProjectId,
  );
  return nextRole;
}

export async function deleteRbacRole(params: {
  actor: VerifiedFirebaseUser;
  projectId?: string;
  roleId: string;
  userToken?: string | null;
}): Promise<void> {
  const cleanProjectId = sanitizeProjectId(params.projectId) ?? DEFAULT_PROJECT_ID;
  const existing = (await listAllRbacRoles(params.userToken, cleanProjectId)).find(
    (r) => r.roleId === params.roleId,
  );
  if (!existing) throw new Error("Role not found.");
  if (existing.isSystem) {
    throw new Error("Built-in system roles cannot be deleted.");
  }

  await deleteRbacDoc(
    COL_RBAC_ROLES,
    buildScopedDocId(cleanProjectId, params.roleId),
    memRoles,
    params.userToken,
  );

  // Strip deleted role from active assignments in this project so permissions revoke immediately
  const assignments = await listAllRbacAssignments(params.userToken, cleanProjectId);
  for (const assignment of assignments) {
    if (assignment.assignedRoleIds.includes(params.roleId)) {
      const next: ScopedRbacAssignment = {
        ...assignment,
        projectId: cleanProjectId,
        assignedRoleIds: assignment.assignedRoleIds.filter((id) => id !== params.roleId),
        updatedAt: new Date().toISOString(),
      };
      await writeRbacDoc(
        COL_RBAC_ASSIGNMENTS,
        buildScopedDocId(cleanProjectId, next.uid),
        next,
        memAssignments,
        params.userToken,
      );
    }
  }

  await appendRbacAuditLog(
    {
      actionType: "role_deleted",
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      roleId: params.roleId,
      summary: `[${cleanProjectId}] Deleted custom RBAC role "${existing.name}" (${params.roleId})`,
      beforeState: { ...existing },
      afterState: null,
    },
    params.userToken,
    cleanProjectId,
  );
}

export async function createCustomPermissionDefinition(params: {
  actor: VerifiedFirebaseUser;
  projectId?: string;
  permissionId: string;
  name: string;
  description: string;
  moduleId: string;
  userToken?: string | null;
}): Promise<RbacCustomPermissionDefinition> {
  const cleanProjectId = sanitizeProjectId(params.projectId) ?? DEFAULT_PROJECT_ID;
  const cleanId = params.permissionId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .slice(0, 80);
  if (!cleanId || cleanId.length < 3) {
    throw new Error("Custom permission key must be at least 3 characters.");
  }
  const record: ScopedCustomPerm = {
    projectId: cleanProjectId,
    permissionId: cleanId,
    name: params.name.trim().slice(0, 80),
    description: params.description.trim().slice(0, 300),
    moduleId: params.moduleId.trim().slice(0, 64) || "general",
    createdAt: new Date().toISOString(),
    createdBy: params.actor.email,
  };
  await writeRbacDoc(
    COL_RBAC_CUSTOM_PERMS,
    buildScopedDocId(cleanProjectId, cleanId),
    record,
    memCustomPerms,
    params.userToken,
  );
  await appendRbacAuditLog(
    {
      actionType: "custom_permission_created",
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      summary: `[${cleanProjectId}] Created custom permission "${record.name}" (${cleanId})`,
      beforeState: null,
      afterState: { ...record },
    },
    params.userToken,
    cleanProjectId,
  );
  return record;
}

export async function deleteCustomPermissionDefinition(params: {
  actor: VerifiedFirebaseUser;
  projectId?: string;
  permissionId: string;
  userToken?: string | null;
}): Promise<void> {
  const cleanProjectId = sanitizeProjectId(params.projectId) ?? DEFAULT_PROJECT_ID;
  const scopedId = buildScopedDocId(cleanProjectId, params.permissionId);
  const existing = await readRbacDoc<ScopedCustomPerm>(
    COL_RBAC_CUSTOM_PERMS,
    scopedId,
    memCustomPerms,
    params.userToken,
  );
  if (!existing) throw new Error("Custom permission not found.");
  await deleteRbacDoc(COL_RBAC_CUSTOM_PERMS, scopedId, memCustomPerms, params.userToken);
  await appendRbacAuditLog(
    {
      actionType: "custom_permission_deleted",
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      summary: `[${cleanProjectId}] Deleted custom permission "${existing.name}" (${params.permissionId})`,
      beforeState: { ...existing },
      afterState: null,
    },
    params.userToken,
    cleanProjectId,
  );
}

export async function assignUserRbacRoles(params: {
  actor: VerifiedFirebaseUser;
  projectId?: string;
  targetUid: string;
  targetEmail: string;
  targetDisplayName?: string;
  assignedRoleIds: string[];
  explicitDashboardAccess?: Partial<Record<DashboardEnvironment, boolean>>;
  customAllowPermissions?: string[];
  customDenyPermissions?: string[];
  status?: "active" | "suspended" | "revoked";
  notes?: string;
  userToken?: string | null;
}): Promise<RbacUserAssignment> {
  const cleanProjectId = sanitizeProjectId(params.projectId) ?? DEFAULT_PROJECT_ID;
  const cleanTargetUid = params.targetUid.trim();
  if (!cleanTargetUid || !/^[a-zA-Z0-9_-]{2,128}$/.test(cleanTargetUid)) {
    throw new Error("Invalid target user UID.");
  }
  const project = await getProjectWebsite(cleanProjectId, params.userToken);
  const targetIsOwner = isUserProjectOwner(
    { uid: cleanTargetUid, email: params.targetEmail, emailVerified: true },
    project,
  );
  const actorIsOwner = isUserProjectOwner(params.actor, project);
  if (targetIsOwner && !actorIsOwner) {
    throw new Error("The Project Owner account cannot be modified or restricted.");
  }

  const allRoles = await listAllRbacRoles(params.userToken, cleanProjectId);
  const validRoleIds = new Set(allRoles.map((r) => r.roleId));
  const cleanRoleIds = Array.from(
    new Set(params.assignedRoleIds.filter((id) => validRoleIds.has(id))),
  );

  const scopedUidKey = buildScopedDocId(cleanProjectId, cleanTargetUid);
  const existing = await readRbacDoc<ScopedRbacAssignment>(
    COL_RBAC_ASSIGNMENTS,
    scopedUidKey,
    memAssignments,
    params.userToken,
  );

  const nowIso = new Date().toISOString();
  const nextAssignment: ScopedRbacAssignment = {
    projectId: cleanProjectId,
    uid: cleanTargetUid,
    email: params.targetEmail.trim().toLowerCase(),
    ...(params.targetDisplayName ? { displayName: params.targetDisplayName.trim() } : {}),
    assignedRoleIds: cleanRoleIds,
    ...(params.explicitDashboardAccess
      ? { explicitDashboardAccess: params.explicitDashboardAccess }
      : existing?.explicitDashboardAccess
        ? { explicitDashboardAccess: existing.explicitDashboardAccess }
        : {}),
    customAllowPermissions: params.customAllowPermissions ?? existing?.customAllowPermissions ?? [],
    customDenyPermissions: params.customDenyPermissions ?? existing?.customDenyPermissions ?? [],
    status: params.status ?? "active",
    assignedByUid: params.actor.uid,
    assignedByEmail: params.actor.email,
    ...(params.notes !== undefined
      ? { notes: params.notes.trim().slice(0, 400) }
      : existing?.notes
        ? { notes: existing.notes }
        : {}),
    updatedAt: nowIso,
  };

  await writeRbacDoc(
    COL_RBAC_ASSIGNMENTS,
    scopedUidKey,
    nextAssignment,
    memAssignments,
    params.userToken,
  );

  // Synchronously bridge Administrator roles & revocations into adminRoster (both Firestore & runtime memory)
  const roleMap = new Map(allRoles.map((r) => [r.roleId, r]));
  const assignedAdminRole = cleanRoleIds
    .map((id) => roleMap.get(id))
    .find((r) => r && r.dashboards.includes("administrator") && r.mappedAdminRole);
  const explicitAdminBlocked = params.explicitDashboardAccess?.administrator === false;

  const existingRoster = await readRbacDoc<Record<string, unknown>>(
    COL_ADMIN_ROSTER,
    scopedUidKey,
    memSyncedRoster,
    params.userToken,
  );

  if (assignedAdminRole && nextAssignment.status === "active" && !explicitAdminBlocked) {
    const syncedRosterDoc: Record<string, unknown> = {
      uid: cleanTargetUid,
      projectId: cleanProjectId,
      email: nextAssignment.email,
      username: nextAssignment.displayName || nextAssignment.email.split("@")[0] || "Admin",
      displayName: nextAssignment.displayName || nextAssignment.email,
      role: assignedAdminRole.mappedAdminRole,
      status: "active",
      presenceStatus: (existingRoster?.presenceStatus as string) || "online",
      customAllowPermissions: (existingRoster?.customAllowPermissions as string[]) || [],
      customDenyPermissions: (existingRoster?.customDenyPermissions as string[]) || [],
      appointedByUid: params.actor.uid,
      appointedByEmail: params.actor.email,
      appointedAt: (existingRoster?.appointedAt as string) || nowIso,
      updatedAt: nowIso,
      notes: nextAssignment.notes || "Synced via Central RBAC",
    };
    await writeRbacDoc(
      COL_ADMIN_ROSTER,
      scopedUidKey,
      syncedRosterDoc,
      memSyncedRoster,
      params.userToken,
    );
  } else if (existingRoster && !targetIsOwner) {
    const revokedStatus = nextAssignment.status === "suspended" ? "suspended" : "revoked";
    await writeRbacDoc(
      COL_ADMIN_ROSTER,
      scopedUidKey,
      {
        ...existingRoster,
        projectId: cleanProjectId,
        status: revokedStatus,
        updatedAt: nowIso,
      },
      memSyncedRoster,
      params.userToken,
    );
  }

  let actionType: RbacAuditActionType = "role_assigned";
  if (cleanRoleIds.length === 0 || nextAssignment.status !== "active") {
    actionType = "role_removed";
  } else if (params.explicitDashboardAccess) {
    actionType = "dashboard_access_changed";
  } else if (
    (params.customAllowPermissions && params.customAllowPermissions.length > 0) ||
    (params.customDenyPermissions && params.customDenyPermissions.length > 0)
  ) {
    actionType = "permission_changed";
  }

  await appendRbacAuditLog(
    {
      actionType,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      targetUid: cleanTargetUid,
      targetEmail: nextAssignment.email,
      summary: `[${cleanProjectId}] Updated RBAC assignment for ${nextAssignment.email}: roles [${cleanRoleIds.join(", ") || "none"}], status=${nextAssignment.status}`,
      beforeState: existing ? { ...existing } : null,
      afterState: { ...nextAssignment },
    },
    params.userToken,
    cleanProjectId,
  );

  return nextAssignment;
}

export async function syncRbacAssignmentFromAdminRoster(params: {
  actor: Pick<VerifiedFirebaseUser, "uid" | "email">;
  projectId?: string;
  targetUid: string;
  targetEmail: string;
  targetDisplayName?: string;
  adminRole: AdminRoleKey;
  status: "active" | "suspended" | "revoked";
  notes?: string;
  userToken?: string | null;
}): Promise<void> {
  const cleanProjectId = sanitizeProjectId(params.projectId) ?? DEFAULT_PROJECT_ID;
  const cleanTargetUid = params.targetUid.trim();
  if (!cleanTargetUid) return;

  const project = await getProjectWebsite(cleanProjectId, params.userToken);
  if (
    isUserProjectOwner(
      { uid: cleanTargetUid, email: params.targetEmail, emailVerified: true },
      project,
    )
  ) {
    return;
  }

  const scopedUidKey = buildScopedDocId(cleanProjectId, cleanTargetUid);
  const existing = await readRbacDoc<ScopedRbacAssignment>(
    COL_RBAC_ASSIGNMENTS,
    scopedUidKey,
    memAssignments,
    params.userToken,
  );

  const legacyAdminRoleIds = new Set([
    "head_administrator",
    "administrator",
    "community_moderator",
  ]);
  const existingNonAdminRoles = (existing?.assignedRoleIds ?? []).filter(
    (id) => !legacyAdminRoleIds.has(id),
  );
  const mappedRoleId = mapLegacyAdminRoleToRbacRoleId(params.adminRole);

  let nextRoles: string[];
  let nextStatus: "active" | "suspended" | "revoked" = params.status;
  let nextExplicit = existing?.explicitDashboardAccess ? { ...existing.explicitDashboardAccess } : undefined;

  if (params.status === "active") {
    nextRoles = Array.from(new Set([...existingNonAdminRoles, mappedRoleId]));
    if (nextExplicit) {
      nextExplicit.administrator = true;
    }
  } else if (existingNonAdminRoles.length > 0) {
    // User holds Project Team roles as well: strip admin role & explicitly block administrator portal
    nextRoles = existingNonAdminRoles;
    nextStatus = "active";
    nextExplicit = { ...(nextExplicit ?? {}), administrator: false };
  } else {
    nextRoles = existing?.assignedRoleIds ?? [mappedRoleId];
    nextStatus = params.status;
    nextExplicit = { ...(nextExplicit ?? {}), administrator: false };
  }

  const nowIso = new Date().toISOString();
  const nextAssignment: ScopedRbacAssignment = {
    projectId: cleanProjectId,
    uid: cleanTargetUid,
    email: params.targetEmail.trim().toLowerCase(),
    ...(params.targetDisplayName
      ? { displayName: params.targetDisplayName.trim() }
      : existing?.displayName
        ? { displayName: existing.displayName }
        : {}),
    assignedRoleIds: nextRoles,
    ...(nextExplicit ? { explicitDashboardAccess: nextExplicit } : {}),
    customAllowPermissions: existing?.customAllowPermissions ?? [],
    customDenyPermissions: existing?.customDenyPermissions ?? [],
    status: nextStatus,
    assignedByUid: params.actor.uid,
    assignedByEmail: params.actor.email,
    ...(params.notes !== undefined
      ? { notes: params.notes.trim().slice(0, 400) }
      : existing?.notes
        ? { notes: existing.notes }
        : {}),
    updatedAt: nowIso,
  };

  await writeRbacDoc(
    COL_RBAC_ASSIGNMENTS,
    scopedUidKey,
    nextAssignment,
    memAssignments,
    params.userToken,
  );
}

