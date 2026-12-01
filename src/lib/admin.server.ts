// Server-only Free City Administration Control Center storage, RBAC, audit, and notification engine.
// Never import this file from client components.
import { createHash } from "node:crypto";
import {
  ADMIN_ROLE_LABELS,
  DISCIPLINARY_ACTION_LABELS,
  getVisibleAdminSections,
  hasAdminPermission,
  isValidAdminPermissionKey,
  isValidAdminRoleKey,
  resolveEffectivePermissions,
  type AdminAccountStatus,
  type AdminAuditLogRecord,
  type AdminCallerContext,
  type AdminPermissionKey,
  type AdminPresenceStatus,
  type AdminReportSnapshot,
  type AdminRequestCategory,
  type AdminRequestItem,
  type AdminRequestStatus,
  type AdminRoleKey,
  type AdminRosterRecord,
  type CitizenStatus,
  type CommunicationLog,
  type CommunicationTemplate,
  type DisciplinaryActionType,
  type DisciplinaryRecord,
  type DisciplinaryStanding,
  type EmailTransportStatus,
  type EnrichedMemberSummary,
  type MemberAccountStatus,
  type MemberAdminNote,
  type MemberCategory,
  type MemberFullDossier,
  type MemberGovernanceRecord,
  type MemberNotification,
  type ModerationQueueStatus,
  type ModerationReport,
  type ModerationTargetType,
} from "./admin";
import { getRoleLabel, isValidFreeCityRoleId } from "./badges";
import type { DiscordConnectionDoc, MemberApplicationDoc, UserProfileDoc } from "./firebase";
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListDocs,
  firestoreListDocsWithUserToken,
  firestoreQueryByField,
  firestoreSetDoc,
  getDesignatedOwnerConfig,
  getFirestoreAdminStatus,
  isFirestoreAdminConfigured,
  isServerDesignatedOwner,
  type VerifiedFirebaseUser,
} from "./firebase-admin.server";
import {
  listAdminDeliveryOrders,
  listAdminTopUpAuditLogs,
  listAllAdminPaymentTransactions,
} from "./paystack.server";
import {
  sendDisciplinaryDiscordDm,
  sendOfficialEmail,
  type OfficialEmailCredentials,
} from "./receipts.server";
import { resolvePaymentPlayerId, type PlayerIdentityRecord } from "./topup-system";
import type { VipSubscriptionDoc } from "./vip";
import {
  DEFAULT_PROJECT_ID,
  buildScopedDocId,
  matchesProjectScope,
  sanitizeProjectId,
} from "./projects";
import {
  getProjectWebsite,
  getSyncedAdminRosterDoc,
  isUserProjectOwner,
  listAllRbacAssignments,
  resolveServerRbacContext,
  syncAdminRosterDocInMemory,
  syncRbacAssignmentFromAdminRoster,
} from "./rbac.server";

const COLLECTION_ADMIN_ROSTER = "adminRoster";
const COLLECTION_MEMBER_GOVERNANCE = "memberGovernance";
const COLLECTION_DISCIPLINE = "disciplinaryRecords";
const COLLECTION_MODERATION = "moderationReports";
const COLLECTION_REQUESTS = "adminRequests";
const COLLECTION_NOTES = "memberAdminNotes";
const COLLECTION_NOTIFICATIONS = "memberNotifications";
const COLLECTION_COMM_TEMPLATES = "communicationTemplates";
const COLLECTION_COMM_LOGS = "communicationLogs";
const COLLECTION_EMAIL_CONFIG = "emailConfig";
const COLLECTION_EMAIL_SECRETS = "emailSecrets";
const COLLECTION_ADMIN_AUDIT = "adminAuditLogs";

type StoredEmailConfig = {
  gmailFromEmail?: string | null;
  updatedAt?: string;
  updatedBy?: string;
};

type StoredEmailSecrets = OfficialEmailCredentials & {
  updatedAt?: string;
};

// Runtime memory fallback when FIREBASE_SERVICE_ACCOUNT_JSON is absent (local dev / Vitest)
const memRoster = new Map<string, AdminRosterRecord>();
const memProfiles = new Map<string, UserProfileDoc>();
const memGovernance = new Map<string, MemberGovernanceRecord>();
const memDiscipline = new Map<string, DisciplinaryRecord>();
const memModeration = new Map<string, ModerationReport>();
const memRequests = new Map<string, AdminRequestItem>();
const memNotes = new Map<string, MemberAdminNote>();
const memNotifications = new Map<string, MemberNotification>();
const memTemplates = new Map<string, CommunicationTemplate>();
const memCommLogs = new Map<string, CommunicationLog>();
const memAdminAudit = new Map<string, AdminAuditLogRecord>();
const memApplications = new Map<string, MemberApplicationDoc>();
let memEmailConfig: StoredEmailConfig | null = null;
let memEmailSecrets: StoredEmailSecrets = {};

export function resetAdminRuntimeMemoryForTests(): void {
  memRoster.clear();
  memProfiles.clear();
  memGovernance.clear();
  memDiscipline.clear();
  memModeration.clear();
  memRequests.clear();
  memNotes.clear();
  memNotifications.clear();
  memTemplates.clear();
  memCommLogs.clear();
  memAdminAudit.clear();
  memApplications.clear();
  memEmailConfig = null;
  memEmailSecrets = {};
}

// Test & dev seeding helper (only exported for tests / internal usage)
export function seedAdminRuntimeMemberForTests(params: {
  profile: UserProfileDoc;
  governance?: Partial<MemberGovernanceRecord>;
}): void {
  memProfiles.set(params.profile.uid, structuredClone(params.profile));
  if (params.governance) {
    memGovernance.set(params.profile.uid, {
      userId: params.profile.uid,
      memberCategory: "website_member",
      citizenStatus: "none",
      accountStatus: "active",
      restrictedFeatures: [],
      disciplinaryStatus: "clear",
      updatedAt: new Date().toISOString(),
      ...params.governance,
    });
  }
}

export function seedAdminRosterEntryForTests(
  record: AdminRosterRecord,
  projectId: string = DEFAULT_PROJECT_ID,
): void {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const scopedRecord: AdminRosterRecord = {
    ...structuredClone(record),
    projectId: cleanProjectId,
  };
  memRoster.set(buildScopedDocId(cleanProjectId, record.uid), scopedRecord);
  syncAdminRosterDocInMemory(record.uid, scopedRecord as unknown as Record<string, unknown>, cleanProjectId);
}

function makeDeterministicId(prefix: string, seed: string): string {
  const digest = createHash("sha256")
    .update(`${prefix}:${seed}:${Date.now()}:${Math.random()}`)
    .digest("hex")
    .slice(0, 10);
  return `${prefix}_${Date.now()}_${digest}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sanitizeId(raw: string): string | null {
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) ? trimmed : null;
}

async function readDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  memMap: Map<string, T>,
): Promise<T | null> {
  const adminReady = await isFirestoreAdminConfigured();
  if (adminReady) {
    const dbDoc = await firestoreGetDoc<T>(collection, docId).catch(() => null);
    if (dbDoc) return dbDoc;
  }
  const mem = memMap.get(docId);
  return mem ? structuredClone(mem) : null;
}

async function writeDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  data: T,
  memMap: Map<string, T>,
): Promise<void> {
  memMap.set(docId, structuredClone(data));
  const adminReady = await isFirestoreAdminConfigured();
  if (adminReady) {
    await firestoreSetDoc(collection, docId, data);
  }
}

async function listCollection<T extends Record<string, unknown>>(
  collection: string,
  memMap: Map<string, T>,
  idField: keyof T | "id",
  limit = 200,
  ownerUserToken?: string | null,
): Promise<T[]> {
  const adminReady = await isFirestoreAdminConfigured();
  let dbRows: Array<T & { id: string }> = [];
  if (adminReady) {
    dbRows = await firestoreListDocs<T>(collection, limit).catch(() => []);
  } else if (ownerUserToken && typeof firestoreListDocsWithUserToken === "function") {
    dbRows = await firestoreListDocsWithUserToken<T>(collection, ownerUserToken, limit).catch(
      () => [],
    );
  }
  const byId = new Map<string, T>();
  for (const row of dbRows) {
    const rawKey = idField === "id" ? row.id : (row[idField] as string | undefined) || row.id;
    if (rawKey) {
      byId.set(String(rawKey), row);
    }
  }
  for (const [k, v] of memMap.entries()) {
    byId.set(k, structuredClone(v));
  }
  return Array.from(byId.values());
}

export async function appendAdminAuditLog(params: {
  projectId?: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  targetUid?: string | undefined;
  targetLabel?: string | undefined;
  referenceId?: string | undefined;
  previousState?: string | undefined;
  newState?: string | undefined;
  result?: "success" | "denied" | "failed" | undefined;
  summary: string;
}): Promise<AdminAuditLogRecord> {
  const cleanProjectId = sanitizeProjectId(params.projectId) ?? DEFAULT_PROJECT_ID;
  const performedAt = new Date().toISOString();
  const logId = makeDeterministicId("admaudit", `${cleanProjectId}:${params.action}:${params.actorUid}`);
  const entry: AdminAuditLogRecord = {
    logId,
    projectId: cleanProjectId,
    source: "admin_control",
    action: params.action,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    ...(params.targetUid ? { targetUid: params.targetUid } : {}),
    ...(params.targetLabel ? { targetLabel: params.targetLabel } : {}),
    ...(params.referenceId ? { referenceId: params.referenceId } : {}),
    ...(params.previousState ? { previousState: params.previousState.slice(0, 400) } : {}),
    ...(params.newState ? { newState: params.newState.slice(0, 400) } : {}),
    result: params.result ?? "success",
    summary: params.summary.slice(0, 300),
    performedAt,
  };
  await writeDoc(COLLECTION_ADMIN_AUDIT, logId, entry, memAdminAudit).catch((err) => {
    console.error("Failed writing adminAuditLogs:", err);
  });
  return entry;
}

export async function createMemberNotification(params: {
  projectId?: string;
  userId: string;
  kind: MemberNotification["kind"];
  title: string;
  message: string;
  relatedId?: string | undefined;
}): Promise<MemberNotification> {
  const cleanProjectId = sanitizeProjectId(params.projectId) ?? DEFAULT_PROJECT_ID;
  const nowIso = new Date().toISOString();
  const notificationId = makeDeterministicId("notif", params.userId);
  const record: MemberNotification = {
    notificationId,
    projectId: cleanProjectId,
    userId: params.userId,
    kind: params.kind,
    title: params.title.slice(0, 140),
    message: params.message.slice(0, 600),
    ...(params.relatedId ? { relatedId: params.relatedId } : {}),
    read: false,
    createdAt: nowIso,
  };
  await writeDoc(COLLECTION_NOTIFICATIONS, notificationId, record, memNotifications);
  return record;
}

export async function resolveServerAdminContext(
  user: VerifiedFirebaseUser | null | undefined,
  projectId: string = DEFAULT_PROJECT_ID,
  userToken?: string | null,
): Promise<AdminCallerContext | null> {
  if (!user || !user.emailVerified) return null;
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  const project = await getProjectWebsite(cleanProjectId, userToken);
  if (cleanProjectId !== DEFAULT_PROJECT_ID && !project) {
    return null;
  }
  const projectName = project?.name || cleanProjectId;

  const adminReady = await isFirestoreAdminConfigured();
  const isDesignatedOwner = isServerDesignatedOwner(user);
  const isProjectOwner = isUserProjectOwner(user, project);
  const scopedUid = buildScopedDocId(cleanProjectId, user.uid);

  const [profileDoc, rosterDocRaw, syncedRosterRaw, legacyAdminDoc, rbacCtx] = await Promise.all([
    readDoc<UserProfileDoc>("users", user.uid, memProfiles),
    readDoc<AdminRosterRecord>(COLLECTION_ADMIN_ROSTER, scopedUid, memRoster),
    getSyncedAdminRosterDoc(user.uid, cleanProjectId, userToken).catch(() => null),
    adminReady && cleanProjectId === DEFAULT_PROJECT_ID
      ? firestoreGetDoc<{ email?: unknown }>("admins", user.uid).catch(() => null)
      : Promise.resolve(null),
    resolveServerRbacContext(user, userToken, cleanProjectId).catch(() => null),
  ]);

  const rosterDoc: AdminRosterRecord | null = (() => {
    const base = rosterDocRaw && matchesProjectScope(rosterDocRaw.projectId, cleanProjectId)
      ? rosterDocRaw
      : null;
    const synced =
      syncedRosterRaw && matchesProjectScope(syncedRosterRaw.projectId, cleanProjectId)
        ? (syncedRosterRaw as unknown as AdminRosterRecord)
        : null;
    if (base && synced) {
      const baseTs = Date.parse(base.updatedAt || "") || 0;
      const syncedTs = Date.parse(synced.updatedAt || "") || 0;
      return syncedTs >= baseTs ? synced : base;
    }
    return synced ?? base;
  })();

  const username = (profileDoc?.fullName || user.email.split("@")[0] || user.uid)
    .trim()
    .slice(0, 64);
  const displayName = (profileDoc?.fullName || user.email || user.uid).trim();
  const avatarUrl = profileDoc?.avatarUrl?.trim() || null;

  if (isDesignatedOwner || isProjectOwner) {
    const permissions = resolveEffectivePermissions({
      role: "founder",
      isDesignatedOwner: true,
    });
    const nowIso = new Date().toISOString();
    const presenceStatus: AdminPresenceStatus = rosterDoc?.presenceStatus ?? "online";
    if (!rosterDoc) {
      const bootstrapOwner: AdminRosterRecord = {
        uid: user.uid,
        projectId: cleanProjectId,
        email: user.email.toLowerCase(),
        username,
        displayName,
        ...(avatarUrl ? { avatarUrl } : {}),
        role: "founder",
        customAllowPermissions: [],
        customDenyPermissions: [],
        status: "active",
        presenceStatus: "online",
        appointedByUid: user.uid,
        appointedByEmail: user.email,
        appointedAt: typeof profileDoc?.createdAt === "string" ? profileDoc.createdAt : nowIso,
        lastLoginAt: nowIso,
        updatedAt: nowIso,
      };
      memRoster.set(scopedUid, bootstrapOwner);
    }
    return {
      uid: user.uid,
      email: user.email,
      username: rosterDoc?.username || username,
      displayName: rosterDoc?.displayName || displayName,
      avatarUrl: rosterDoc?.avatarUrl || avatarUrl,
      isDesignatedOwner,
      isProjectOwner: true,
      projectId: cleanProjectId,
      projectName,
      accessibleProjects: rbacCtx?.accessibleProjects ?? [],
      isAuthorizedAdmin: true,
      role: "founder",
      roleLabel: ADMIN_ROLE_LABELS.founder,
      status: "active",
      presenceStatus,
      permissions,
      visibleSections: getVisibleAdminSections(permissions).map((s) => s.id),
      appointedAt:
        rosterDoc?.appointedAt ||
        (typeof profileDoc?.createdAt === "string" ? profileDoc.createdAt : null),
      lastLoginAt: rosterDoc?.lastLoginAt ?? nowIso,
    };
  }

  // Immediate revocation / suspension enforcement from Central RBAC
  if (rbacCtx && rbacCtx.assignmentStatus !== "active") {
    return {
      uid: user.uid,
      email: user.email,
      username: rosterDoc?.username || username,
      displayName: rosterDoc?.displayName || displayName,
      avatarUrl: rosterDoc?.avatarUrl || avatarUrl,
      isDesignatedOwner: false,
      isProjectOwner: false,
      projectId: cleanProjectId,
      projectName,
      accessibleProjects: rbacCtx.accessibleProjects ?? [],
      isAuthorizedAdmin: false,
      role: rosterDoc?.role ?? "head_administrator",
      roleLabel: ADMIN_ROLE_LABELS[rosterDoc?.role ?? "head_administrator"] ?? "Administrator",
      status: rbacCtx.assignmentStatus,
      presenceStatus: "offline",
      permissions: [],
      visibleSections: [],
      appointedAt: rosterDoc?.appointedAt ?? null,
      lastLoginAt: rosterDoc?.lastLoginAt ?? null,
    };
  }

  // If Central RBAC exists and explicitly strips administrator dashboard access, honor immediately
  const hasExplicitNonDefaultRbac = Boolean(
    rbacCtx &&
      (rbacCtx.assignedRoleIds.some((id) => id !== "citizen") ||
        !rbacCtx.memberDashboardAllowed ||
        rbacCtx.dashboards.length === 0),
  );
  if (hasExplicitNonDefaultRbac && rbacCtx && !rbacCtx.adminDashboardAllowed) {
    return {
      uid: user.uid,
      email: user.email,
      username: rosterDoc?.username || username,
      displayName: rosterDoc?.displayName || displayName,
      avatarUrl: rosterDoc?.avatarUrl || avatarUrl,
      isDesignatedOwner: false,
      isProjectOwner: false,
      projectId: cleanProjectId,
      projectName,
      accessibleProjects: rbacCtx.accessibleProjects ?? [],
      isAuthorizedAdmin: false,
      role: rosterDoc?.role ?? "head_administrator",
      roleLabel: ADMIN_ROLE_LABELS[rosterDoc?.role ?? "head_administrator"] ?? "Administrator",
      status: "revoked",
      presenceStatus: "offline",
      permissions: [],
      visibleSections: [],
      appointedAt: rosterDoc?.appointedAt ?? null,
      lastLoginAt: rosterDoc?.lastLoginAt ?? null,
    };
  }

  if (rosterDoc) {
    if (rosterDoc.status !== "active") {
      return {
        uid: user.uid,
        email: user.email,
        username: rosterDoc.username || username,
        displayName: rosterDoc.displayName || displayName,
        avatarUrl: rosterDoc.avatarUrl || avatarUrl,
        isDesignatedOwner: false,
        isProjectOwner: false,
        projectId: cleanProjectId,
        projectName,
        accessibleProjects: rbacCtx?.accessibleProjects ?? [],
        isAuthorizedAdmin: false,
        role: rosterDoc.role,
        roleLabel: ADMIN_ROLE_LABELS[rosterDoc.role] ?? "Administrator",
        status: rosterDoc.status,
        presenceStatus: "offline",
        permissions: [],
        visibleSections: [],
        appointedAt: rosterDoc.appointedAt,
        lastLoginAt: rosterDoc.lastLoginAt ?? null,
      };
    }

    const effectiveRole: AdminRoleKey =
      rosterDoc.role === "founder" ? "head_administrator" : rosterDoc.role;
    const permissions = resolveEffectivePermissions({
      role: effectiveRole,
      customAllow: rosterDoc.customAllowPermissions,
      customDeny: rosterDoc.customDenyPermissions,
      isDesignatedOwner: false,
    });
    return {
      uid: user.uid,
      email: user.email,
      username: rosterDoc.username || username,
      displayName: rosterDoc.displayName || displayName,
      avatarUrl: rosterDoc.avatarUrl || avatarUrl,
      isDesignatedOwner: false,
      isProjectOwner: false,
      projectId: cleanProjectId,
      projectName,
      accessibleProjects: rbacCtx?.accessibleProjects ?? [],
      isAuthorizedAdmin: true,
      role: effectiveRole,
      roleLabel: ADMIN_ROLE_LABELS[effectiveRole],
      status: rosterDoc.status,
      presenceStatus: rosterDoc.presenceStatus ?? "online",
      permissions,
      visibleSections: getVisibleAdminSections(permissions).map((s) => s.id),
      appointedAt: rosterDoc.appointedAt,
      lastLoginAt: rosterDoc.lastLoginAt ?? null,
    };
  }

  if (
    cleanProjectId === DEFAULT_PROJECT_ID &&
    (legacyAdminDoc || profileDoc?.role === "administrator")
  ) {
    const permissions = resolveEffectivePermissions({
      role: "head_administrator",
      isDesignatedOwner: false,
    });
    return {
      uid: user.uid,
      email: user.email,
      username,
      displayName,
      avatarUrl,
      isDesignatedOwner: false,
      isProjectOwner: false,
      projectId: cleanProjectId,
      projectName,
      accessibleProjects: rbacCtx?.accessibleProjects ?? [],
      isAuthorizedAdmin: true,
      role: "head_administrator",
      roleLabel: ADMIN_ROLE_LABELS.head_administrator,
      status: "active",
      presenceStatus: "online",
      permissions,
      visibleSections: getVisibleAdminSections(permissions).map((s) => s.id),
      appointedAt: typeof profileDoc?.createdAt === "string" ? profileDoc.createdAt : null,
      lastLoginAt: null,
    };
  }

  // Fallback & bridge to Central RBAC role assignments (e.g. custom Administrator roles)
  if (rbacCtx && rbacCtx.assignmentStatus === "active" && rbacCtx.adminDashboardAllowed) {
    const permissions = rbacCtx.effectiveAdminPermissions;
    if (permissions.length > 0) {
      return {
        uid: user.uid,
        email: user.email,
        username,
        displayName,
        avatarUrl,
        isDesignatedOwner: false,
        isProjectOwner: false,
        projectId: cleanProjectId,
        projectName,
        accessibleProjects: rbacCtx.accessibleProjects ?? [],
        isAuthorizedAdmin: true,
        role: "head_administrator",
        roleLabel: rbacCtx.roleNames.join(", ") || ADMIN_ROLE_LABELS.head_administrator,
        status: "active",
        presenceStatus: "online",
        permissions,
        visibleSections: getVisibleAdminSections(permissions).map((s) => s.id),
        appointedAt: typeof profileDoc?.createdAt === "string" ? profileDoc.createdAt : null,
        lastLoginAt: null,
      };
    }
  }

  return null;
}

export function assertCallerPermission(
  caller: AdminCallerContext | null,
  permission: AdminPermissionKey,
): { ok: true; caller: AdminCallerContext } | { ok: false; status: number; message: string } {
  if (!caller || !caller.isAuthorizedAdmin || caller.status !== "active") {
    return {
      ok: false,
      status: 403,
      message: "Active Free City administrator authorization is required.",
    };
  }
  if (!hasAdminPermission(caller.permissions, permission)) {
    return {
      ok: false,
      status: 403,
      message: `Permission denied: your role (${caller.roleLabel}) does not grant "${permission}".`,
    };
  }
  return { ok: true, caller };
}

export async function updateAdminPresence(
  caller: AdminCallerContext,
  presenceStatus: AdminPresenceStatus,
): Promise<AdminCallerContext> {
  const cleanProjectId = sanitizeProjectId(caller.projectId) ?? DEFAULT_PROJECT_ID;
  const scopedUid = buildScopedDocId(cleanProjectId, caller.uid);
  const existing = await readDoc<AdminRosterRecord>(COLLECTION_ADMIN_ROSTER, scopedUid, memRoster);
  const nowIso = new Date().toISOString();
  const next: AdminRosterRecord = existing
    ? {
        ...existing,
        projectId: cleanProjectId,
        presenceStatus,
        lastLoginAt: nowIso,
        updatedAt: nowIso,
      }
    : {
        uid: caller.uid,
        projectId: cleanProjectId,
        email: caller.email,
        username: caller.username,
        displayName: caller.displayName,
        ...(caller.avatarUrl ? { avatarUrl: caller.avatarUrl } : {}),
        role: caller.role,
        customAllowPermissions: [],
        customDenyPermissions: [],
        status: "active",
        presenceStatus,
        appointedByUid: caller.uid,
        appointedByEmail: caller.email,
        appointedAt: caller.appointedAt ?? nowIso,
        lastLoginAt: nowIso,
        updatedAt: nowIso,
      };
  await writeDoc(COLLECTION_ADMIN_ROSTER, scopedUid, next, memRoster);
  syncAdminRosterDocInMemory(caller.uid, next as unknown as Record<string, unknown>, cleanProjectId);
  return { ...caller, presenceStatus, lastLoginAt: nowIso };
}

async function resolveEmailCredentialsAndStatus(): Promise<{
  credentials: OfficialEmailCredentials;
  status: EmailTransportStatus;
}> {
  const adminReady = await isFirestoreAdminConfigured();
  let storedConfig: StoredEmailConfig | null = memEmailConfig;
  let storedSecrets: StoredEmailSecrets | null = memEmailSecrets;
  let persistenceMode: "firestore" | "runtime_memory" = "runtime_memory";

  if (adminReady) {
    try {
      const [dbCfg, dbSec] = await Promise.all([
        firestoreGetDoc<StoredEmailConfig>(COLLECTION_EMAIL_CONFIG, "settings"),
        firestoreGetDoc<StoredEmailSecrets>(COLLECTION_EMAIL_SECRETS, "credentials"),
      ]);
      if (dbCfg) storedConfig = dbCfg;
      if (dbSec) storedSecrets = dbSec;
      persistenceMode = "firestore";
    } catch {
      // fallback cleanly
    }
  }

  const credentials: OfficialEmailCredentials = {
    gmailClientId: (storedSecrets?.gmailClientId ?? process.env["GMAIL_CLIENT_ID"] ?? "").trim(),
    gmailClientSecret: (
      storedSecrets?.gmailClientSecret ??
      process.env["GMAIL_CLIENT_SECRET"] ??
      ""
    ).trim(),
    gmailRefreshToken: (
      storedSecrets?.gmailRefreshToken ??
      process.env["GMAIL_REFRESH_TOKEN"] ??
      ""
    ).trim(),
    gmailFromEmail: (
      storedSecrets?.gmailFromEmail ??
      storedConfig?.gmailFromEmail ??
      process.env["GMAIL_FROM_EMAIL"] ??
      process.env["EMAIL_FROM"] ??
      ""
    ).trim(),
    resendApiKey: (storedSecrets?.resendApiKey ?? process.env["RESEND_API_KEY"] ?? "").trim(),
    webhookUrl: (storedSecrets?.webhookUrl ?? process.env["EMAIL_WEBHOOK_URL"] ?? "").trim(),
    webhookSecret: (
      storedSecrets?.webhookSecret ??
      process.env["EMAIL_WEBHOOK_SECRET"] ??
      ""
    ).trim(),
  };

  const gmailClientConfigured = Boolean(credentials.gmailClientId && credentials.gmailClientSecret);
  const gmailRefreshTokenConfigured = Boolean(credentials.gmailRefreshToken);
  const gmailConfigured = gmailClientConfigured && gmailRefreshTokenConfigured;
  const resendConfigured = Boolean(credentials.resendApiKey);
  const webhookConfigured = Boolean(credentials.webhookUrl);
  const activeProvider: EmailTransportStatus["activeProvider"] = gmailConfigured
    ? "gmail_api"
    : resendConfigured
      ? "resend"
      : webhookConfigured
        ? "webhook"
        : "none";

  return {
    credentials,
    status: {
      gmailConfigured,
      gmailFromEmail: credentials.gmailFromEmail || null,
      gmailClientConfigured,
      gmailRefreshTokenConfigured,
      resendConfigured,
      webhookConfigured,
      activeProvider,
      persistenceMode,
      updatedAt: storedConfig?.updatedAt ?? storedSecrets?.updatedAt ?? null,
      updatedBy: storedConfig?.updatedBy ?? null,
    },
  };
}

function normalizeIsoString(value: unknown): string {
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  return new Date(0).toISOString();
}

function buildDefaultGovernance(uid: string): MemberGovernanceRecord {
  return {
    userId: uid,
    memberCategory: "website_member",
    citizenStatus: "none",
    accountStatus: "active",
    restrictedFeatures: [],
    disciplinaryStatus: "clear",
    updatedAt: new Date(0).toISOString(),
  };
}

function buildMemberSummary(params: {
  profile: UserProfileDoc;
  gov: MemberGovernanceRecord;
  discord: DiscordConnectionDoc | null;
  identity: PlayerIdentityRecord | null;
  vip: VipSubscriptionDoc | null;
  roster: AdminRosterRecord | null;
  totalSpentMinor: number;
  warningsAndStrikesCount: number;
  ownerConfig: { ownerUid: string; ownerEmail: string };
}): EnrichedMemberSummary {
  const { profile, gov, discord, identity, vip, roster, ownerConfig } = params;
  const isOwner =
    profile.uid === ownerConfig.ownerUid &&
    (profile.email ?? "").trim().toLowerCase() === ownerConfig.ownerEmail;
  const roleId = isOwner
    ? "founder"
    : isValidFreeCityRoleId(profile.role)
      ? profile.role
      : "citizen";

  const username =
    gov.username?.trim() ||
    discord?.username?.trim() ||
    profile.fullName?.trim() ||
    profile.email.split("@")[0] ||
    profile.uid;

  const resolvedPlayer = resolvePaymentPlayerId({
    freeCityPlayerId: identity?.freeCityPlayerId || discord?.freeCityPlayerId,
    discordUserId: identity?.discordUserId || discord?.discordUserId,
    userId: profile.uid,
  });

  // Important: NEVER auto-classify every website account as an in-game citizen.
  // citizenStatus stays "none" unless verified/pending via Citizen Verification or approved character application.
  const memberCategory: MemberCategory =
    roster && roster.status === "active"
      ? "staff"
      : gov.citizenStatus === "verified_citizen"
        ? "verified_citizen"
        : vip?.status === "active"
          ? "vip_supporter"
          : gov.memberCategory;

  return {
    uid: profile.uid,
    email: profile.email ?? "",
    fullName: profile.fullName || profile.email || profile.uid,
    username,
    avatarUrl: discord?.avatarUrl || profile.avatarUrl || null,
    freeCityPlayerId: resolvedPlayer.id,
    discordUserId: discord?.discordUserId || identity?.discordUserId || null,
    discordUsername: discord?.username || identity?.discordUsername || null,
    inGameId: gov.inGameId?.trim() || null,
    memberCategory,
    citizenStatus: gov.citizenStatus,
    factionOrDepartment: gov.factionOrDepartment?.trim() || null,
    roleId,
    roleLabel: getRoleLabel(roleId),
    adminRole: roster && roster.status === "active" ? roster.role : isOwner ? "founder" : null,
    registrationDate: normalizeIsoString(profile.createdAt),
    accountStatus: gov.accountStatus,
    restrictedFeatures: Array.isArray(gov.restrictedFeatures) ? gov.restrictedFeatures : [],
    disciplinaryStatus: gov.disciplinaryStatus,
    guildStatus: discord?.guildStatus ?? "not_linked",
    vipTierName: vip?.status === "active" ? vip.tierName : null,
    totalSpentMinor: params.totalSpentMinor,
    warningsAndStrikesCount: params.warningsAndStrikesCount,
  };
}

async function loadAllEnrichedMembers(
  caller?: VerifiedFirebaseUser | null,
  userIdToken?: string | null,
): Promise<EnrichedMemberSummary[]> {
  const ownerConfig = getDesignatedOwnerConfig();
  const ownerToken = caller && isServerDesignatedOwner(caller) ? (userIdToken ?? null) : null;
  const [profiles, govRows, discords, identities, vips, rosterRows, txBundle, discRows] =
    await Promise.all([
      listCollection<UserProfileDoc>("users", memProfiles, "uid", 250, ownerToken),
      listCollection<MemberGovernanceRecord>(
        COLLECTION_MEMBER_GOVERNANCE,
        memGovernance,
        "userId",
        250,
      ),
      listCollection<DiscordConnectionDoc>(
        "discordConnections",
        new Map(),
        "userId",
        250,
        ownerToken,
      ),
      listCollection<PlayerIdentityRecord>(
        "playerIdentities",
        new Map(),
        "userId",
        250,
        ownerToken,
      ),
      listCollection<VipSubscriptionDoc>("vipSubscriptions", new Map(), "userId", 250, ownerToken),
      listCollection<AdminRosterRecord>(COLLECTION_ADMIN_ROSTER, memRoster, "uid", 100),
      listAllAdminPaymentTransactions(250),
      listCollection<DisciplinaryRecord>(COLLECTION_DISCIPLINE, memDiscipline, "recordId", 250),
    ]);

  // Ensure caller exists in member directory during local dev without service account
  if (caller && !profiles.some((p) => p.uid === caller.uid)) {
    const nowIso = new Date().toISOString();
    profiles.push({
      uid: caller.uid,
      email: caller.email,
      fullName: caller.email.split("@")[0] || "Member",
      role: isServerDesignatedOwner(caller) ? "founder" : "citizen",
      awardedBadges: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const govByUid = new Map(govRows.map((g) => [g.userId, g]));
  const discordByUid = new Map(discords.map((d) => [d.userId, d]));
  const identityByUid = new Map(identities.map((i) => [i.userId, i]));
  const vipByUid = new Map(vips.map((v) => [v.userId, v]));
  const rosterByUid = new Map(rosterRows.map((r) => [r.uid, r]));

  const spendByUid = new Map<string, number>();
  for (const tx of txBundle.transactions) {
    if (tx.status === "successful") {
      spendByUid.set(tx.userId, (spendByUid.get(tx.userId) ?? 0) + (tx.amountMinor || 0));
    }
  }

  const discCountByUid = new Map<string, number>();
  for (const rec of discRows) {
    if (rec.status === "active") {
      discCountByUid.set(rec.targetUid, (discCountByUid.get(rec.targetUid) ?? 0) + 1);
    }
  }

  return profiles.map((profile) => {
    const uid = profile.uid;
    return buildMemberSummary({
      profile,
      gov: govByUid.get(uid) ?? buildDefaultGovernance(uid),
      discord: discordByUid.get(uid) ?? null,
      identity: identityByUid.get(uid) ?? null,
      vip: vipByUid.get(uid) ?? null,
      roster: rosterByUid.get(uid) ?? null,
      totalSpentMinor: spendByUid.get(uid) ?? 0,
      warningsAndStrikesCount: discCountByUid.get(uid) ?? 0,
      ownerConfig,
    });
  });
}

export async function listAdminMembers(params: {
  caller: VerifiedFirebaseUser;
  userIdToken?: string | null;
  search?: string;
  memberCategory?: string;
  citizenStatus?: string;
  accountStatus?: string;
  disciplinaryStatus?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}): Promise<{
  members: EnrichedMemberSummary[];
  total: number;
  page: number;
  pageSize: number;
  firestoreAdminConfigured: boolean;
  firestoreCredentialSource: string;
}> {
  const [rowsRaw, adminStatus] = await Promise.all([
    loadAllEnrichedMembers(params.caller, params.userIdToken),
    typeof getFirestoreAdminStatus === "function"
      ? getFirestoreAdminStatus()
      : isFirestoreAdminConfigured().then((configured) => ({
          configured,
          credentialSource: configured ? "service_account_json" : "none",
        })),
  ]);
  let rows = rowsRaw;

  const q = (params.search ?? "").trim().toLowerCase();
  if (q) {
    rows = rows.filter((m) =>
      [
        m.username,
        m.fullName,
        m.discordUserId ?? "",
        m.discordUsername ?? "",
        m.freeCityPlayerId ?? "",
        m.inGameId ?? "",
        m.email,
        m.uid,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }

  if (params.memberCategory && params.memberCategory !== "all") {
    rows = rows.filter((m) => m.memberCategory === params.memberCategory);
  }
  if (params.citizenStatus && params.citizenStatus !== "all") {
    rows = rows.filter((m) => m.citizenStatus === params.citizenStatus);
  }
  if (params.accountStatus && params.accountStatus !== "all") {
    rows = rows.filter((m) => m.accountStatus === params.accountStatus);
  }
  if (params.disciplinaryStatus && params.disciplinaryStatus !== "all") {
    rows = rows.filter((m) => m.disciplinaryStatus === params.disciplinaryStatus);
  }

  const dir = params.sortDir === "asc" ? 1 : -1;
  const sortBy = params.sortBy || "registrationDate";
  rows.sort((a, b) => {
    if (sortBy === "username") return a.username.localeCompare(b.username) * dir;
    if (sortBy === "accountStatus") return a.accountStatus.localeCompare(b.accountStatus) * dir;
    if (sortBy === "citizenStatus") return a.citizenStatus.localeCompare(b.citizenStatus) * dir;
    return (Date.parse(a.registrationDate) - Date.parse(b.registrationDate)) * dir;
  });

  const pageSize = Math.min(Math.max(1, params.pageSize ?? 20), 100);
  const page = Math.max(1, params.page ?? 1);
  const start = (page - 1) * pageSize;
  return {
    members: rows.slice(start, start + pageSize),
    total: rows.length,
    page,
    pageSize,
    firestoreAdminConfigured: adminStatus.configured,
    firestoreCredentialSource: adminStatus.credentialSource,
  };
}

export async function getMemberFullDossier(params: {
  targetUid: string;
  includePayments: boolean;
}): Promise<MemberFullDossier | null> {
  const cleanUid = sanitizeId(params.targetUid);
  if (!cleanUid) return null;

  const ownerConfig = getDesignatedOwnerConfig();
  const adminReady = await isFirestoreAdminConfigured();

  const [
    profile,
    govDoc,
    discord,
    identity,
    vip,
    roster,
    txBundle,
    allDisc,
    allNotes,
    allApps,
    allReqs,
    allMods,
    allLogs,
  ] = await Promise.all([
    readDoc<UserProfileDoc>("users", cleanUid, memProfiles),
    readDoc<MemberGovernanceRecord>(COLLECTION_MEMBER_GOVERNANCE, cleanUid, memGovernance),
    adminReady
      ? firestoreGetDoc<DiscordConnectionDoc>("discordConnections", cleanUid).catch(() => null)
      : Promise.resolve(null),
    adminReady
      ? firestoreGetDoc<PlayerIdentityRecord>("playerIdentities", cleanUid).catch(() => null)
      : Promise.resolve(null),
    adminReady
      ? firestoreGetDoc<VipSubscriptionDoc>("vipSubscriptions", cleanUid).catch(() => null)
      : Promise.resolve(null),
    readDoc<AdminRosterRecord>(COLLECTION_ADMIN_ROSTER, cleanUid, memRoster),
    listAllAdminPaymentTransactions(200),
    listCollection<DisciplinaryRecord>(COLLECTION_DISCIPLINE, memDiscipline, "recordId", 200),
    listCollection<MemberAdminNote>(COLLECTION_NOTES, memNotes, "noteId", 200),
    listCollection<MemberApplicationDoc>("applications", memApplications, "id", 200),
    listCollection<AdminRequestItem>(COLLECTION_REQUESTS, memRequests, "requestId", 200),
    listCollection<ModerationReport>(COLLECTION_MODERATION, memModeration, "reportId", 200),
    listUnifiedAuditLogs(200),
  ]);

  if (!profile) return null;

  const gov = govDoc ?? buildDefaultGovernance(cleanUid);
  const memberTxs = txBundle.transactions.filter((t) => t.userId === cleanUid);
  const totalSpentMinor = memberTxs
    .filter((t) => t.status === "successful")
    .reduce((acc, t) => acc + (t.amountMinor || 0), 0);

  const memberDisc = allDisc
    .filter((d) => d.targetUid === cleanUid)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const summary = buildMemberSummary({
    profile,
    gov,
    discord,
    identity,
    vip,
    roster,
    totalSpentMinor,
    warningsAndStrikesCount: memberDisc.filter((d) => d.status === "active").length,
    ownerConfig,
  });

  const memberNotes = allNotes
    .filter((n) => n.targetUid === cleanUid)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const memberApps = allApps
    .filter((a) => a.userId === cleanUid)
    .map((a) => ({
      id: a.id,
      characterName: a.characterName,
      discordHandle: a.discordHandle,
      status: a.status,
      createdAt: normalizeIsoString(a.createdAt),
    }));

  const memberReqs = allReqs.filter((r) => r.requesterUid === cleanUid || r.targetUid === cleanUid);
  const memberMods = allMods.filter((m) => m.targetUid === cleanUid || m.reporterUid === cleanUid);
  const accountActivity = allLogs.filter(
    (l) => l.targetUid === cleanUid || l.actorUid === cleanUid,
  );

  return {
    summary,
    accountInfo: {
      uid: profile.uid,
      email: profile.email,
      aboutMe: profile.aboutMe ?? "",
      bannerTheme: profile.bannerTheme ?? "coastal_skyline",
      createdAt: normalizeIsoString(profile.createdAt),
      updatedAt: normalizeIsoString(profile.updatedAt),
      lastActiveAt: gov.lastActiveAt ?? null,
      accountStatus: gov.accountStatus,
      restrictedFeatures: gov.restrictedFeatures ?? [],
      suspendedUntil: gov.suspendedUntil ?? null,
    },
    discordInfo: {
      linked: Boolean(discord),
      discordUserId: discord?.discordUserId ?? null,
      freeCityPlayerId:
        discord?.freeCityPlayerId ?? identity?.freeCityPlayerId ?? summary.freeCityPlayerId,
      username: discord?.username ?? null,
      globalName: discord?.globalName ?? null,
      guildStatus: discord?.guildStatus ?? "not_linked",
      guildPending: Boolean(discord?.guildPending),
      roles: discord?.roles ?? [],
      level: typeof discord?.level === "number" ? discord.level : null,
      xp: typeof discord?.xp === "number" ? discord.xp : null,
      messageCount: typeof discord?.messageCount === "number" ? discord.messageCount : null,
      botSyncStatus: discord?.botSyncStatus ?? null,
      botSyncedAt: discord?.botSyncedAt ? normalizeIsoString(discord.botSyncedAt) : null,
    },
    rolesAndMembership: {
      roleId: summary.roleId,
      roleLabel: summary.roleLabel,
      memberCategory: summary.memberCategory,
      citizenStatus: gov.citizenStatus,
      citizenVerifiedAt: gov.citizenVerifiedAt ?? null,
      factionOrDepartment: gov.factionOrDepartment ?? null,
      vipTierName: vip?.status === "active" ? vip.tierName : null,
      vipStatus: vip?.status ?? null,
      vipExpiresAt: vip?.expiresAt ? normalizeIsoString(vip.expiresAt) : null,
      awardedBadges: Array.isArray(profile.awardedBadges) ? profile.awardedBadges : [],
    },
    disciplinaryHistory: memberDisc,
    paymentHistory: params.includePayments
      ? {
          transactions: memberTxs.map((t) => ({
            reference: t.reference,
            ...(t.orderId ? { orderId: t.orderId } : {}),
            ...(t.packageName ? { packageName: t.packageName } : {}),
            amountMinor: t.amountMinor,
            currency: t.currency,
            status: t.status,
            ...(t.orderDeliveryStatus ? { orderDeliveryStatus: t.orderDeliveryStatus } : {}),
            createdAt: t.createdAt,
            ...(t.verifiedAt ? { verifiedAt: t.verifiedAt } : {}),
            ...(t.refundedAt ? { refundedAt: t.refundedAt } : {}),
          })),
          totalSpentMinor,
        }
      : { transactions: [], totalSpentMinor: 0 },
    supportHistory: {
      applications: memberApps,
      requests: memberReqs,
      moderationReports: memberMods,
    },
    adminNotes: memberNotes,
    accountActivity,
  };
}

function isTargetOwnerAccount(targetUid: string, targetEmail?: string | null): boolean {
  const { ownerUid, ownerEmail } = getDesignatedOwnerConfig();
  if (targetUid === ownerUid) return true;
  if (targetEmail && targetEmail.trim().toLowerCase() === ownerEmail) return true;
  return false;
}

export async function updateMemberGovernance(params: {
  caller: AdminCallerContext;
  targetUid: string;
  username?: string;
  inGameId?: string;
  factionOrDepartment?: string;
  citizenStatus?: CitizenStatus;
  memberCategory?: MemberCategory;
}): Promise<
  { ok: true; governance: MemberGovernanceRecord } | { ok: false; status: number; message: string }
> {
  const cleanUid = sanitizeId(params.targetUid);
  if (!cleanUid) return { ok: false, status: 400, message: "Invalid target user ID." };

  const profile = await readDoc<UserProfileDoc>("users", cleanUid, memProfiles);
  if (!profile) return { ok: false, status: 404, message: "Member profile not found." };

  const existing =
    (await readDoc<MemberGovernanceRecord>(
      COLLECTION_MEMBER_GOVERNANCE,
      cleanUid,
      memGovernance,
    )) ?? buildDefaultGovernance(cleanUid);
  const nowIso = new Date().toISOString();

  const nextCitizenStatus = params.citizenStatus ?? existing.citizenStatus;
  const next: MemberGovernanceRecord = {
    ...existing,
    userId: cleanUid,
    ...(params.username !== undefined ? { username: params.username.trim().slice(0, 64) } : {}),
    ...(params.inGameId !== undefined ? { inGameId: params.inGameId.trim().slice(0, 64) } : {}),
    ...(params.factionOrDepartment !== undefined
      ? { factionOrDepartment: params.factionOrDepartment.trim().slice(0, 80) }
      : {}),
    citizenStatus: nextCitizenStatus,
    ...(nextCitizenStatus === "verified_citizen" && existing.citizenStatus !== "verified_citizen"
      ? { citizenVerifiedAt: nowIso, citizenVerifiedBy: params.caller.uid }
      : {}),
    memberCategory:
      params.memberCategory ??
      (nextCitizenStatus === "verified_citizen" ? "verified_citizen" : existing.memberCategory),
    updatedAt: nowIso,
    updatedBy: params.caller.uid,
  };

  await writeDoc(COLLECTION_MEMBER_GOVERNANCE, cleanUid, next, memGovernance);
  if (params.citizenStatus && params.citizenStatus !== existing.citizenStatus) {
    const statusLabel = params.citizenStatus.replace(/_/g, " ").toUpperCase();
    await createMemberNotification({
      userId: cleanUid,
      kind: "citizen",
      title: `Citizen Standing Updated: ${params.citizenStatus.replace("_", " ").toUpperCase()}`,
      message: `An administrator updated your Free City citizen status to "${params.citizenStatus}".`,
      relatedId: cleanUid,
    });
    if (profile.email) {
      try {
        const { credentials } = await resolveEmailCredentialsAndStatus();
        const subject = `Free City Citizen Standing Updated — ${statusLabel}`;
        const text = [
          `Hello ${profile.fullName || "Citizen"},`,
          "",
          `An administrator updated your Free City citizen standing to: ${statusLabel}.`,
          ...(next.factionOrDepartment
            ? [`Faction / Department: ${next.factionOrDepartment}`]
            : []),
          ...(next.inGameId ? [`In-Game ID: ${next.inGameId}`] : []),
          "",
          "Visit your Free City Member Dashboard for full details.",
        ].join("\n");
        const html = `<div style="font-family:Arial,sans-serif;padding:24px;background:#07080f;color:#f4f5ff;"><div style="max-width:560px;margin:0 auto;background:#101322;border:1px solid #2b3252;border-radius:14px;padding:24px;"><p style="margin:0 0 8px;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#38bdf8;font-weight:700;">Free City Administration</p><h2 style="margin:0 0 12px;color:#ffffff;">Citizen Standing: ${escapeHtml(statusLabel)}</h2><p style="color:#cbd5e1;line-height:1.6;">An administrator updated your Free City citizen standing to <strong>${escapeHtml(statusLabel)}</strong>.</p>${next.factionOrDepartment ? `<p style="color:#cbd5e1;">Faction / Department: <strong>${escapeHtml(next.factionOrDepartment)}</strong></p>` : ""}</div></div>`;
        await sendOfficialEmail({
          to: profile.email,
          subject,
          html,
          text,
          credentials,
        });
      } catch (emailErr) {
        console.warn("Citizen status notification email skipped:", emailErr);
      }
    }
  }
  await appendAdminAuditLog({
    action: "member_governance_updated",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: cleanUid,
    targetLabel: profile.email,
    previousState: JSON.stringify({
      citizenStatus: existing.citizenStatus,
      inGameId: existing.inGameId ?? null,
      factionOrDepartment: existing.factionOrDepartment ?? null,
    }),
    newState: JSON.stringify({
      citizenStatus: next.citizenStatus,
      inGameId: next.inGameId ?? null,
      factionOrDepartment: next.factionOrDepartment ?? null,
    }),
    summary: `Updated member governance for ${profile.fullName || profile.email} (citizenStatus=${next.citizenStatus}).`,
  });
  return { ok: true, governance: next };
}

export async function updateMemberRestrictionOrSuspension(params: {
  caller: AdminCallerContext;
  targetUid: string;
  accountStatus: MemberAccountStatus;
  restrictedFeatures?: string[];
  suspendedUntil?: string | null;
  reason: string;
}): Promise<
  { ok: true; governance: MemberGovernanceRecord } | { ok: false; status: number; message: string }
> {
  const cleanUid = sanitizeId(params.targetUid);
  if (!cleanUid) return { ok: false, status: 400, message: "Invalid target UID." };
  if (params.reason.trim().length < 4) {
    return {
      ok: false,
      status: 400,
      message: "Provide a reason for modifying account restrictions.",
    };
  }

  const profile = await readDoc<UserProfileDoc>("users", cleanUid, memProfiles);
  if (!profile) return { ok: false, status: 404, message: "Member not found." };

  if (isTargetOwnerAccount(cleanUid, profile.email)) {
    return {
      ok: false,
      status: 403,
      message: "Designated Founder account cannot be suspended, banned, or restricted.",
    };
  }

  const existing =
    (await readDoc<MemberGovernanceRecord>(
      COLLECTION_MEMBER_GOVERNANCE,
      cleanUid,
      memGovernance,
    )) ?? buildDefaultGovernance(cleanUid);
  const nowIso = new Date().toISOString();

  const next: MemberGovernanceRecord = {
    ...existing,
    userId: cleanUid,
    accountStatus: params.accountStatus,
    restrictedFeatures:
      params.accountStatus === "active"
        ? []
        : Array.isArray(params.restrictedFeatures)
          ? params.restrictedFeatures.slice(0, 10)
          : existing.restrictedFeatures,
    suspendedUntil: params.accountStatus === "suspended" ? (params.suspendedUntil ?? null) : null,
    ...(params.accountStatus === "active" &&
    (existing.disciplinaryStatus === "suspended" || existing.disciplinaryStatus === "banned")
      ? { disciplinaryStatus: "clear" as const }
      : {}),
    updatedAt: nowIso,
    updatedBy: params.caller.uid,
  };

  await writeDoc(COLLECTION_MEMBER_GOVERNANCE, cleanUid, next, memGovernance);
  const notificationTitle =
    params.accountStatus === "active"
      ? "Free City Account Reinstated"
      : `Account Status Changed: ${params.accountStatus.toUpperCase()}`;
  await createMemberNotification({
    userId: cleanUid,
    kind: "disciplinary",
    title: notificationTitle,
    message: params.reason.trim(),
    relatedId: cleanUid,
  });
  if (profile.email) {
    try {
      const { credentials } = await resolveEmailCredentialsAndStatus();
      const statusLabel = params.accountStatus.toUpperCase();
      const text = [
        `Hello ${profile.fullName || "Member"},`,
        "",
        notificationTitle,
        `Account Status: ${statusLabel}`,
        `Reason: ${params.reason.trim()}`,
        ...(next.suspendedUntil ? [`Suspended Until: ${next.suspendedUntil}`] : []),
        "",
        "If you believe this decision needs review, you may contact Free City Administration or submit an appeal in the portal.",
      ].join("\n");
      const html = `<div style="font-family:Arial,sans-serif;padding:24px;background:#07080f;color:#f4f5ff;"><div style="max-width:560px;margin:0 auto;background:#101322;border:1px solid #2b3252;border-radius:14px;padding:24px;"><p style="margin:0 0 8px;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#f59e0b;font-weight:700;">Free City Account Notice</p><h2 style="margin:0 0 12px;color:#ffffff;">${escapeHtml(notificationTitle)}</h2><p style="color:#cbd5e1;line-height:1.6;"><strong>Status:</strong> ${escapeHtml(statusLabel)}</p><p style="color:#cbd5e1;line-height:1.6;"><strong>Reason:</strong> ${escapeHtml(params.reason.trim())}</p>${next.suspendedUntil ? `<p style="color:#fbbf24;"><strong>Suspended Until:</strong> ${escapeHtml(next.suspendedUntil)}</p>` : ""}</div></div>`;
      await sendOfficialEmail({
        to: profile.email,
        subject: `Free City Notice — ${notificationTitle}`,
        html,
        text,
        credentials,
      });
    } catch (emailErr) {
      console.warn("Account status notification email skipped:", emailErr);
    }
  }
  await appendAdminAuditLog({
    action:
      params.accountStatus === "active"
        ? "member_reinstated"
        : `member_status_${params.accountStatus}`,
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: cleanUid,
    targetLabel: profile.email,
    previousState: existing.accountStatus,
    newState: next.accountStatus,
    summary: `Set ${profile.email} accountStatus=${next.accountStatus}: ${params.reason.trim().slice(0, 140)}`,
  });

  return { ok: true, governance: next };
}

export async function addMemberAdminNote(params: {
  caller: AdminCallerContext;
  targetUid: string;
  category: MemberAdminNote["category"];
  content: string;
}): Promise<{ ok: true; note: MemberAdminNote } | { ok: false; status: number; message: string }> {
  const cleanUid = sanitizeId(params.targetUid);
  if (!cleanUid) return { ok: false, status: 400, message: "Invalid target UID." };
  const cleanContent = params.content.trim().slice(0, 1000);
  if (cleanContent.length < 3) {
    return {
      ok: false,
      status: 400,
      message: "Administrative note must be at least 3 characters.",
    };
  }
  const nowIso = new Date().toISOString();
  const noteId = makeDeterministicId("note", cleanUid);
  const note: MemberAdminNote = {
    noteId,
    targetUid: cleanUid,
    authorUid: params.caller.uid,
    authorEmail: params.caller.email,
    authorRole: params.caller.roleLabel,
    category: params.category,
    content: cleanContent,
    createdAt: nowIso,
  };
  await writeDoc(COLLECTION_NOTES, noteId, note, memNotes);
  await appendAdminAuditLog({
    action: "member_note_added",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: cleanUid,
    referenceId: noteId,
    summary: `Added ${params.category} administrative note for member ${cleanUid}.`,
  });
  return { ok: true, note };
}

export async function listCitizensAndApplications(
  caller: VerifiedFirebaseUser,
  userIdToken?: string | null,
): Promise<{
  citizens: EnrichedMemberSummary[];
  applications: MemberApplicationDoc[];
}> {
  const ownerToken = isServerDesignatedOwner(caller) ? (userIdToken ?? null) : null;
  const [members, applications] = await Promise.all([
    loadAllEnrichedMembers(caller, ownerToken),
    listCollection<MemberApplicationDoc>("applications", memApplications, "id", 200, ownerToken),
  ]);
  const citizens = members.filter(
    (m) => m.citizenStatus === "verified_citizen" || m.citizenStatus === "pending",
  );
  applications.sort(
    (a, b) =>
      Date.parse(normalizeIsoString(b.createdAt)) - Date.parse(normalizeIsoString(a.createdAt)),
  );
  return { citizens, applications };
}

export async function reviewCitizenApplication(params: {
  caller: AdminCallerContext;
  applicationId: string;
  decision: "approved" | "rejected";
  factionOrDepartment?: string;
  inGameId?: string;
  verifyAsCitizen?: boolean;
}): Promise<
  { ok: true; application: MemberApplicationDoc } | { ok: false; status: number; message: string }
> {
  const cleanId = sanitizeId(params.applicationId);
  if (!cleanId) return { ok: false, status: 400, message: "Invalid application ID." };

  const existing = await readDoc<MemberApplicationDoc>("applications", cleanId, memApplications);
  if (!existing) {
    return { ok: false, status: 404, message: "Citizen application was not found." };
  }

  const nowIso = new Date().toISOString();
  const updated: MemberApplicationDoc = {
    ...existing,
    id: cleanId,
    status: params.decision,
    updatedAt: nowIso,
  };
  await writeDoc("applications", cleanId, updated, memApplications);

  if (params.decision === "approved" && params.verifyAsCitizen !== false) {
    await updateMemberGovernance({
      caller: params.caller,
      targetUid: existing.userId,
      citizenStatus: "verified_citizen",
      memberCategory: "verified_citizen",
      ...(params.factionOrDepartment ? { factionOrDepartment: params.factionOrDepartment } : {}),
      ...(params.inGameId ? { inGameId: params.inGameId } : {}),
    });
  } else {
    await createMemberNotification({
      userId: existing.userId,
      kind: "citizen",
      title: `Character Application ${params.decision.toUpperCase()}`,
      message: `Your character application for "${existing.characterName}" was marked ${params.decision}.`,
      relatedId: cleanId,
    });
    const targetProfile = await readDoc<UserProfileDoc>(
      "users",
      existing.userId,
      memProfiles,
    ).catch(() => null);
    if (targetProfile?.email) {
      try {
        const { credentials } = await resolveEmailCredentialsAndStatus();
        const decisionUpper = params.decision.toUpperCase();
        const subject = `Free City Character Application ${decisionUpper} — ${existing.characterName}`;
        const text = `Hello ${targetProfile.fullName || "Citizen"},\n\nYour Free City character application for "${existing.characterName}" was marked ${decisionUpper}.\n`;
        const html = `<div style="font-family:Arial,sans-serif;padding:24px;background:#07080f;color:#f4f5ff;"><div style="max-width:560px;margin:0 auto;background:#101322;border:1px solid #2b3252;border-radius:14px;padding:24px;"><p style="margin:0 0 8px;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#38bdf8;font-weight:700;">Free City Character Review</p><h2 style="margin:0 0 12px;color:#ffffff;">Application ${escapeHtml(decisionUpper)}</h2><p style="color:#cbd5e1;line-height:1.6;">Your character application for <strong>${escapeHtml(existing.characterName)}</strong> was marked <strong>${escapeHtml(decisionUpper)}</strong>.</p></div></div>`;
        await sendOfficialEmail({
          to: targetProfile.email,
          subject,
          html,
          text,
          credentials,
        });
      } catch (emailErr) {
        console.warn("Application decision email skipped:", emailErr);
      }
    }
  }

  await appendAdminAuditLog({
    action: `citizen_application_${params.decision}`,
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: existing.userId,
    referenceId: cleanId,
    previousState: existing.status,
    newState: params.decision,
    summary: `${params.decision.toUpperCase()} citizen application "${existing.characterName}" (${cleanId}).`,
  });

  return { ok: true, application: updated };
}

export async function listAdminRoster(caller: AdminCallerContext): Promise<{
  roster: Array<
    AdminRosterRecord & {
      effectivePermissions: AdminPermissionKey[];
      recentActions: AdminAuditLogRecord[];
    }
  >;
}> {
  const [rosterRows, allLogs] = await Promise.all([
    listCollection<AdminRosterRecord>(COLLECTION_ADMIN_ROSTER, memRoster, "uid", 100),
    listUnifiedAuditLogs(250),
  ]);

  const ownerCfg = getDesignatedOwnerConfig();
  if (!rosterRows.some((r) => r.uid === ownerCfg.ownerUid) && caller.isDesignatedOwner) {
    rosterRows.unshift({
      uid: caller.uid,
      email: caller.email,
      username: caller.username,
      displayName: caller.displayName,
      ...(caller.avatarUrl ? { avatarUrl: caller.avatarUrl } : {}),
      role: "founder",
      customAllowPermissions: [],
      customDenyPermissions: [],
      status: "active",
      presenceStatus: caller.presenceStatus,
      appointedByUid: caller.uid,
      appointedByEmail: caller.email,
      appointedAt: caller.appointedAt ?? new Date().toISOString(),
      ...(caller.lastLoginAt ? { lastLoginAt: caller.lastLoginAt } : {}),
      updatedAt: new Date().toISOString(),
    });
  }

  const roster = rosterRows.map((entry) => {
    const isOwner = entry.uid === ownerCfg.ownerUid;
    return {
      ...entry,
      effectivePermissions: resolveEffectivePermissions({
        role: entry.role,
        customAllow: entry.customAllowPermissions,
        customDeny: entry.customDenyPermissions,
        isDesignatedOwner: isOwner,
      }),
      recentActions: allLogs.filter((l) => l.actorUid === entry.uid).slice(0, 5),
    };
  });

  return { roster };
}

export async function appointAdminMember(params: {
  caller: AdminCallerContext;
  targetIdentifier: string; // UID or verified email of existing registered member
  role: AdminRoleKey;
  notes?: string;
}): Promise<
  { ok: true; record: AdminRosterRecord } | { ok: false; status: number; message: string }
> {
  if (!isValidAdminRoleKey(params.role) || params.role === "founder") {
    return {
      ok: false,
      status: 403,
      message: "Founder role cannot be appointed through administrator rosters.",
    };
  }
  const cleanIdent = params.targetIdentifier.trim();
  if (!cleanIdent) {
    return { ok: false, status: 400, message: "Provide an existing member UID or email address." };
  }

  const allProfiles = await listCollection<UserProfileDoc>("users", memProfiles, "uid", 250);
  const found =
    allProfiles.find((p) => p.uid === cleanIdent) ??
    allProfiles.find((p) => (p.email ?? "").trim().toLowerCase() === cleanIdent.toLowerCase());

  if (!found) {
    return {
      ok: false,
      status: 404,
      message:
        "No registered Free City member matched that UID or email. Public admin signup is disabled; members must register first.",
    };
  }
  if (found.uid === params.caller.uid) {
    return {
      ok: false,
      status: 403,
      message: "Self-appointment or self-elevation is strictly blocked.",
    };
  }
  if (isTargetOwnerAccount(found.uid, found.email)) {
    return {
      ok: false,
      status: 403,
      message: "Designated Founder cannot be reassigned via admin roster appointments.",
    };
  }

  const nowIso = new Date().toISOString();
  const record: AdminRosterRecord = {
    uid: found.uid,
    email: found.email,
    username: (found.fullName || found.email.split("@")[0] || found.uid).slice(0, 64),
    displayName: found.fullName || found.email,
    ...(found.avatarUrl ? { avatarUrl: found.avatarUrl } : {}),
    role: params.role,
    customAllowPermissions: [],
    customDenyPermissions: [],
    status: "active",
    presenceStatus: "offline",
    appointedByUid: params.caller.uid,
    appointedByEmail: params.caller.email,
    appointedAt: nowIso,
    ...(params.notes?.trim() ? { notes: params.notes.trim().slice(0, 300) } : {}),
    updatedAt: nowIso,
  };

  await writeDoc(COLLECTION_ADMIN_ROSTER, found.uid, record, memRoster);
  const adminReady = await isFirestoreAdminConfigured();
  if (adminReady) {
    await firestoreSetDoc("admins", found.uid, {
      email: found.email,
      grantedAt: nowIso,
    }).catch(() => {});
    const nextProfileRole = params.role === "website_moderator" ? "moderator" : "administrator";
    await firestoreSetDoc("users", found.uid, {
      ...found,
      role: nextProfileRole,
      updatedAt: nowIso,
    }).catch(() => {});
  }

  await createMemberNotification({
    userId: found.uid,
    kind: "admin_notice",
    title: `Appointed to Free City Administration (${ADMIN_ROLE_LABELS[params.role]})`,
    message: `You have been appointed as ${ADMIN_ROLE_LABELS[params.role]} by ${params.caller.email}. Access the Administration Control Center from your Member Dashboard.`,
    relatedId: found.uid,
  });

  await appendAdminAuditLog({
    action: "admin_appointed",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: found.uid,
    targetLabel: found.email,
    newState: `${params.role} (active)`,
    summary: `Appointed ${found.email} as ${ADMIN_ROLE_LABELS[params.role]}.`,
  });

  return { ok: true, record };
}

export async function updateAdminRosterMember(params: {
  caller: AdminCallerContext;
  targetUid: string;
  role?: AdminRoleKey;
  status?: AdminAccountStatus;
  customAllowPermissions?: AdminPermissionKey[];
  customDenyPermissions?: AdminPermissionKey[];
  notes?: string;
}): Promise<
  { ok: true; record: AdminRosterRecord } | { ok: false; status: number; message: string }
> {
  const cleanUid = sanitizeId(params.targetUid);
  if (!cleanUid) return { ok: false, status: 400, message: "Invalid administrator UID." };

  if (cleanUid === params.caller.uid) {
    return {
      ok: false,
      status: 403,
      message: "Self-modification, self-elevation, or self-permission changes are blocked.",
    };
  }
  const existing = await readDoc<AdminRosterRecord>(COLLECTION_ADMIN_ROSTER, cleanUid, memRoster);
  if (!existing) {
    return { ok: false, status: 404, message: "Administrator roster entry not found." };
  }
  if (isTargetOwnerAccount(cleanUid, existing.email)) {
    return {
      ok: false,
      status: 403,
      message: "The Designated Founder account cannot be modified, suspended, or revoked.",
    };
  }
  if (params.role === "founder") {
    return { ok: false, status: 403, message: "Founder role cannot be assigned." };
  }
  if (
    (params.customAllowPermissions !== undefined || params.customDenyPermissions !== undefined) &&
    !hasAdminPermission(params.caller.permissions, "admins.customize_permissions")
  ) {
    return {
      ok: false,
      status: 403,
      message:
        "Only the Founder or permission-authorized leadership can customize granular permissions.",
    };
  }

  const nextRole: AdminRoleKey =
    params.role && isValidAdminRoleKey(params.role) ? params.role : existing.role;
  const nextStatus: AdminAccountStatus = params.status ?? existing.status;
  const nextAllow =
    params.customAllowPermissions?.filter((k) => isValidAdminPermissionKey(k)) ??
    existing.customAllowPermissions;
  const nextDeny =
    params.customDenyPermissions?.filter((k) => isValidAdminPermissionKey(k)) ??
    existing.customDenyPermissions;

  const nowIso = new Date().toISOString();
  const next: AdminRosterRecord = {
    ...existing,
    role: nextRole,
    status: nextStatus,
    customAllowPermissions: nextAllow,
    customDenyPermissions: nextDeny,
    ...(params.notes !== undefined ? { notes: params.notes.trim().slice(0, 300) } : {}),
    updatedAt: nowIso,
  };

  await writeDoc(COLLECTION_ADMIN_ROSTER, cleanUid, next, memRoster);

  const adminReady = await isFirestoreAdminConfigured();
  if (adminReady) {
    if (nextStatus !== "active") {
      await firestoreDeleteDoc("admins", cleanUid).catch(() => {});
    } else {
      await firestoreSetDoc("admins", cleanUid, {
        email: existing.email,
        grantedAt: existing.appointedAt,
      }).catch(() => {});
    }
  }

  await appendAdminAuditLog({
    action: "admin_roster_updated",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: cleanUid,
    targetLabel: existing.email,
    previousState: `${existing.role}/${existing.status}`,
    newState: `${next.role}/${next.status}`,
    summary: `Updated admin roster record for ${existing.email} -> role=${next.role}, status=${next.status}.`,
  });

  return { ok: true, record: next };
}

export async function listModerationReports(queueFilter?: string): Promise<ModerationReport[]> {
  let rows = await listCollection<ModerationReport>(
    COLLECTION_MODERATION,
    memModeration,
    "reportId",
    200,
  );
  if (queueFilter && queueFilter !== "all") {
    rows = rows.filter((r) => r.queueStatus === queueFilter);
  }
  return rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export async function createModerationReport(params: {
  targetType: ModerationTargetType;
  targetId: string;
  targetUid?: string;
  targetAuthorName: string;
  contentSnippet: string;
  category: string;
  reason: string;
  reporterUid: string;
  reporterName: string;
}): Promise<ModerationReport> {
  const nowIso = new Date().toISOString();
  const reportId = makeDeterministicId("mod", params.targetId);
  const report: ModerationReport = {
    reportId,
    targetType: params.targetType,
    targetId: params.targetId.trim().slice(0, 128),
    ...(params.targetUid ? { targetUid: params.targetUid.trim() } : {}),
    targetAuthorName: params.targetAuthorName.trim().slice(0, 100),
    contentSnippet: params.contentSnippet.trim().slice(0, 400),
    category: params.category.trim().slice(0, 64) || "rule_violation",
    reason: params.reason.trim().slice(0, 400),
    reporterUid: params.reporterUid,
    reporterName: params.reporterName.trim().slice(0, 100),
    queueStatus: "new",
    contentRemoved: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await writeDoc(COLLECTION_MODERATION, reportId, report, memModeration);
  return report;
}

export async function actOnModerationReport(params: {
  caller: AdminCallerContext;
  reportId: string;
  queueStatus: ModerationQueueStatus;
  contentRemoved?: boolean;
  actionSummary?: string;
  responseToReporter?: string;
  restrictTargetFeatures?: string[];
  issueWarningReason?: string;
}): Promise<
  { ok: true; report: ModerationReport } | { ok: false; status: number; message: string }
> {
  const cleanId = sanitizeId(params.reportId);
  if (!cleanId) return { ok: false, status: 400, message: "Invalid report ID." };

  const existing = await readDoc<ModerationReport>(COLLECTION_MODERATION, cleanId, memModeration);
  if (!existing) return { ok: false, status: 404, message: "Moderation report not found." };

  const nowIso = new Date().toISOString();
  const updated: ModerationReport = {
    ...existing,
    queueStatus: params.queueStatus,
    assignedModeratorUid: params.caller.uid,
    assignedModeratorEmail: params.caller.email,
    contentRemoved: params.contentRemoved ?? existing.contentRemoved,
    ...(params.actionSummary ? { actionSummary: params.actionSummary.trim().slice(0, 400) } : {}),
    ...(params.responseToReporter
      ? { responseToReporter: params.responseToReporter.trim().slice(0, 400) }
      : {}),
    ...(params.queueStatus === "resolved" ? { resolvedAt: nowIso } : {}),
    updatedAt: nowIso,
  };

  await writeDoc(COLLECTION_MODERATION, cleanId, updated, memModeration);

  if (
    existing.targetUid &&
    params.restrictTargetFeatures &&
    params.restrictTargetFeatures.length > 0
  ) {
    if (hasAdminPermission(params.caller.permissions, "members.restrict")) {
      await updateMemberRestrictionOrSuspension({
        caller: params.caller,
        targetUid: existing.targetUid,
        accountStatus: "restricted",
        restrictedFeatures: params.restrictTargetFeatures,
        reason: params.actionSummary || `Website moderation case ${cleanId}`,
      });
    }
  }

  if (existing.targetUid && params.issueWarningReason?.trim()) {
    if (hasAdminPermission(params.caller.permissions, "discipline.issue")) {
      await issueDisciplinaryAction({
        caller: params.caller,
        targetUid: existing.targetUid,
        actionType: "written_warning",
        reason: params.issueWarningReason.trim(),
        evidenceOrNotes: `Linked Website Moderation Case ${cleanId}`,
      });
    }
  }

  await appendAdminAuditLog({
    action: `moderation_${params.queueStatus}`,
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    ...(existing.targetUid ? { targetUid: existing.targetUid } : {}),
    referenceId: cleanId,
    previousState: existing.queueStatus,
    newState: updated.queueStatus,
    summary: `Moderation report ${cleanId} updated to "${updated.queueStatus}"${updated.contentRemoved ? " (content removed)" : ""}.`,
  });

  return { ok: true, report: updated };
}

function mapActionToStanding(actionType: DisciplinaryActionType): DisciplinaryStanding {
  switch (actionType) {
    case "verbal_warning":
    case "written_warning":
    case "custom_penalty":
      return "warned";
    case "strike_1":
      return "strike_1";
    case "strike_2":
      return "strike_2";
    case "strike_3":
      return "strike_3";
    case "temp_suspension":
      return "suspended";
    case "permanent_ban":
      return "banned";
  }
}

export async function listDisciplinaryRecords(targetUid?: string): Promise<DisciplinaryRecord[]> {
  let rows = await listCollection<DisciplinaryRecord>(
    COLLECTION_DISCIPLINE,
    memDiscipline,
    "recordId",
    250,
  );
  if (targetUid) {
    rows = rows.filter((r) => r.targetUid === targetUid);
  }
  return rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function issueDisciplinaryAction(params: {
  caller: AdminCallerContext;
  targetUid: string;
  actionType: DisciplinaryActionType;
  reason: string;
  evidenceOrNotes: string;
  durationHours?: number | null;
  customPenaltyLabel?: string;
  fetchImpl?: typeof fetch;
}): Promise<
  { ok: true; record: DisciplinaryRecord } | { ok: false; status: number; message: string }
> {
  const cleanUid = sanitizeId(params.targetUid);
  if (!cleanUid) return { ok: false, status: 400, message: "Invalid target member UID." };
  const cleanReason = params.reason.trim().slice(0, 500);
  const cleanEvidence = params.evidenceOrNotes.trim().slice(0, 1000);
  if (cleanReason.length < 4) {
    return { ok: false, status: 400, message: "Disciplinary reason is required (min 4 chars)." };
  }
  if (cleanEvidence.length < 3) {
    return {
      ok: false,
      status: 400,
      message: "Evidence or supporting notes are required for every disciplinary action.",
    };
  }

  if (
    (params.actionType === "temp_suspension" || params.actionType === "permanent_ban") &&
    !hasAdminPermission(params.caller.permissions, "members.suspend") &&
    !hasAdminPermission(params.caller.permissions, "discipline.amend_revoke")
  ) {
    return {
      ok: false,
      status: 403,
      message: "Your role does not permit issuing account suspensions or permanent bans.",
    };
  }

  const profile = await readDoc<UserProfileDoc>("users", cleanUid, memProfiles);
  if (!profile) {
    return { ok: false, status: 404, message: "Target member profile was not found." };
  }
  if (isTargetOwnerAccount(cleanUid, profile.email)) {
    return {
      ok: false,
      status: 403,
      message: "Designated Founder cannot receive disciplinary actions.",
    };
  }

  const adminReady = await isFirestoreAdminConfigured();
  const discord = adminReady
    ? await firestoreGetDoc<DiscordConnectionDoc>("discordConnections", cleanUid).catch(() => null)
    : null;

  const nowIso = new Date().toISOString();
  const recordId = makeDeterministicId("disc", cleanUid);
  const durationHours =
    typeof params.durationHours === "number" && params.durationHours > 0
      ? Math.min(8760, Math.round(params.durationHours))
      : null;
  const expiresAt = durationHours
    ? new Date(Date.now() + durationHours * 3600 * 1000).toISOString()
    : null;

  const actionLabel =
    params.actionType === "custom_penalty" && params.customPenaltyLabel?.trim()
      ? params.customPenaltyLabel.trim().slice(0, 80)
      : DISCIPLINARY_ACTION_LABELS[params.actionType];

  // Auto-notify affected member across all 3 channels (Website Notification, Discord DM, Official Email)
  const { credentials } = await resolveEmailCredentialsAndStatus();
  const [notifRes, dmRes, emailRes] = await Promise.all([
    createMemberNotification({
      userId: cleanUid,
      kind: "disciplinary",
      title: `Disciplinary Notice: ${actionLabel}`,
      message: `Reason: ${cleanReason}${durationHours ? ` (Duration: ${durationHours}h)` : ""}. Issued by ${params.caller.email}.`,
      relatedId: recordId,
    })
      .then(() => true)
      .catch(() => false),
    sendDisciplinaryDiscordDm({
      discordUserId: discord?.discordUserId ?? null,
      actionLabel,
      reason: cleanReason,
      issuingAdminEmail: params.caller.email,
      durationHours,
      recordId,
      ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
    }),
    sendOfficialEmail({
      to: profile.email,
      subject: `Free City Administration Notice — ${actionLabel} (${recordId})`,
      text: [
        `FREE CITY ORGANIZATION — OFFICIAL DISCIPLINARY NOTICE`,
        ``,
        `Record ID: ${recordId}`,
        `Action: ${actionLabel}`,
        `Reason: ${cleanReason}`,
        `Duration: ${durationHours ? `${durationHours} hours` : "Standard / Permanent"}`,
        `Issued By: ${params.caller.email} (${params.caller.roleLabel})`,
        `Timestamp: ${nowIso}`,
        ``,
        `If you believe this notice was issued in error, you may submit a formal appeal inside the Free City Member Portal.`,
      ].join("\n"),
      html: `<p><strong>Free City Organization — ${escapeHtml(actionLabel)}</strong></p><p><strong>Record:</strong> ${escapeHtml(recordId)}</p><p><strong>Reason:</strong> ${escapeHtml(cleanReason)}</p><p><strong>Issued By:</strong> ${escapeHtml(params.caller.email)}</p>`,
      credentials,
      ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
    }),
  ]);

  const record: DisciplinaryRecord = {
    recordId,
    targetUid: cleanUid,
    targetDisplayName: profile.fullName || profile.email,
    targetEmail: profile.email,
    ...(discord?.freeCityPlayerId ? { targetFreeCityPlayerId: discord.freeCityPlayerId } : {}),
    actionType: params.actionType,
    reason: cleanReason,
    evidenceOrNotes: cleanEvidence,
    durationHours,
    expiresAt,
    ...(params.customPenaltyLabel?.trim()
      ? { customPenaltyLabel: params.customPenaltyLabel.trim().slice(0, 80) }
      : {}),
    issuingAdminUid: params.caller.uid,
    issuingAdminEmail: params.caller.email,
    issuingAdminRole: params.caller.roleLabel,
    status: "active",
    appealStatus: "none",
    notificationDispatch: {
      websiteNotified: notifRes,
      discordDmStatus: dmRes.status,
      emailStatus: emailRes.status,
      dispatchedAt: nowIso,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await writeDoc(COLLECTION_DISCIPLINE, recordId, record, memDiscipline);

  // Sync memberGovernance standing
  const existingGov =
    (await readDoc<MemberGovernanceRecord>(
      COLLECTION_MEMBER_GOVERNANCE,
      cleanUid,
      memGovernance,
    )) ?? buildDefaultGovernance(cleanUid);

  const nextAccountStatus: MemberAccountStatus =
    params.actionType === "permanent_ban"
      ? "banned"
      : params.actionType === "temp_suspension"
        ? "suspended"
        : existingGov.accountStatus;

  const nextGov: MemberGovernanceRecord = {
    ...existingGov,
    userId: cleanUid,
    disciplinaryStatus: mapActionToStanding(params.actionType),
    accountStatus: nextAccountStatus,
    ...(params.actionType === "temp_suspension" ? { suspendedUntil: expiresAt } : {}),
    updatedAt: nowIso,
    updatedBy: params.caller.uid,
  };
  await writeDoc(COLLECTION_MEMBER_GOVERNANCE, cleanUid, nextGov, memGovernance);

  await appendAdminAuditLog({
    action: `discipline_${params.actionType}`,
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: cleanUid,
    targetLabel: profile.email,
    referenceId: recordId,
    newState: `${params.actionType}: ${cleanReason.slice(0, 100)}`,
    summary: `Issued ${actionLabel} (${recordId}) to ${profile.email}. Website=${notifRes}, DiscordDM=${dmRes.status}, Email=${emailRes.status}.`,
  });

  return { ok: true, record };
}

export async function amendOrRevokeDisciplinaryRecord(params: {
  caller: AdminCallerContext;
  recordId: string;
  nextStatus: "amended" | "revoked";
  amendmentReason: string;
}): Promise<
  { ok: true; record: DisciplinaryRecord } | { ok: false; status: number; message: string }
> {
  const cleanId = sanitizeId(params.recordId);
  if (!cleanId) return { ok: false, status: 400, message: "Invalid disciplinary record ID." };
  const cleanReason = params.amendmentReason.trim().slice(0, 400);
  if (cleanReason.length < 4) {
    return { ok: false, status: 400, message: "Provide a clear reason to amend or revoke." };
  }

  const existing = await readDoc<DisciplinaryRecord>(COLLECTION_DISCIPLINE, cleanId, memDiscipline);
  if (!existing) {
    return { ok: false, status: 404, message: "Disciplinary record not found." };
  }

  const nowIso = new Date().toISOString();
  const updated: DisciplinaryRecord = {
    ...existing,
    status: params.nextStatus,
    amendmentReason: cleanReason,
    amendedByUid: params.caller.uid,
    amendedAt: nowIso,
    updatedAt: nowIso,
  };
  await writeDoc(COLLECTION_DISCIPLINE, cleanId, updated, memDiscipline);

  // Recompute target member's active standing from remaining active records
  const allTargetRecords = (await listDisciplinaryRecords(existing.targetUid)).filter(
    (r) => r.recordId !== cleanId && r.status === "active",
  );
  const existingGov =
    (await readDoc<MemberGovernanceRecord>(
      COLLECTION_MEMBER_GOVERNANCE,
      existing.targetUid,
      memGovernance,
    )) ?? buildDefaultGovernance(existing.targetUid);
  const topActive = allTargetRecords[0];
  const nextStanding: DisciplinaryStanding = topActive
    ? mapActionToStanding(topActive.actionType)
    : "clear";
  const nextAccountStatus: MemberAccountStatus =
    nextStanding === "banned"
      ? "banned"
      : nextStanding === "suspended"
        ? "suspended"
        : existingGov.restrictedFeatures.length > 0
          ? "restricted"
          : "active";

  await writeDoc(
    COLLECTION_MEMBER_GOVERNANCE,
    existing.targetUid,
    {
      ...existingGov,
      disciplinaryStatus: nextStanding,
      accountStatus: nextAccountStatus,
      updatedAt: nowIso,
      updatedBy: params.caller.uid,
    },
    memGovernance,
  );

  await createMemberNotification({
    userId: existing.targetUid,
    kind: "disciplinary",
    title: `Disciplinary Record ${params.nextStatus.toUpperCase()}`,
    message: `Record ${cleanId} was marked ${params.nextStatus}: ${cleanReason}`,
    relatedId: cleanId,
  });

  await appendAdminAuditLog({
    action: `discipline_${params.nextStatus}`,
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: existing.targetUid,
    referenceId: cleanId,
    previousState: existing.status,
    newState: params.nextStatus,
    summary: `${params.nextStatus.toUpperCase()} disciplinary record ${cleanId}: ${cleanReason}`,
  });

  return { ok: true, record: updated };
}

export async function listAdminRequests(categoryFilter?: string): Promise<AdminRequestItem[]> {
  let rows = await listCollection<AdminRequestItem>(
    COLLECTION_REQUESTS,
    memRequests,
    "requestId",
    250,
  );
  if (categoryFilter && categoryFilter !== "all") {
    rows = rows.filter((r) => r.category === categoryFilter);
  }
  return rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function createAdminRequest(params: {
  category: AdminRequestCategory;
  title: string;
  details: string;
  requesterUid: string;
  requesterEmail: string;
  requesterName: string;
  targetUid?: string;
  relatedReference?: string;
  requestedPermission?: AdminPermissionKey;
  attachmentNames?: string[];
}): Promise<{ ok: true; item: AdminRequestItem } | { ok: false; status: number; message: string }> {
  const cleanTitle = params.title.trim().slice(0, 140);
  const cleanDetails = params.details.trim().slice(0, 2000);
  if (cleanTitle.length < 4 || cleanDetails.length < 10) {
    return {
      ok: false,
      status: 400,
      message: "Request title (min 4 chars) and detailed explanation (min 10 chars) are required.",
    };
  }
  const nowIso = new Date().toISOString();
  const requestId = makeDeterministicId("req", params.requesterUid);
  const item: AdminRequestItem = {
    requestId,
    category: params.category,
    title: cleanTitle,
    details: cleanDetails,
    ...(Array.isArray(params.attachmentNames) && params.attachmentNames.length > 0
      ? { attachmentNames: params.attachmentNames.slice(0, 5) }
      : {}),
    requesterUid: params.requesterUid,
    requesterEmail: params.requesterEmail,
    requesterName: params.requesterName.slice(0, 100),
    ...(params.targetUid ? { targetUid: params.targetUid.trim() } : {}),
    ...(params.relatedReference
      ? { relatedReference: params.relatedReference.trim().slice(0, 120) }
      : {}),
    ...(params.requestedPermission ? { requestedPermission: params.requestedPermission } : {}),
    status: "pending",
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await writeDoc(COLLECTION_REQUESTS, requestId, item, memRequests);

  // If member appeal references a disciplinary record, mark appealStatus submitted
  if (params.category === "member_appeal" && params.relatedReference) {
    const disc = await readDoc<DisciplinaryRecord>(
      COLLECTION_DISCIPLINE,
      params.relatedReference.trim(),
      memDiscipline,
    );
    if (disc && disc.targetUid === params.requesterUid) {
      await writeDoc(
        COLLECTION_DISCIPLINE,
        disc.recordId,
        { ...disc, appealStatus: "submitted", updatedAt: nowIso },
        memDiscipline,
      );
    }
  }
  if (params.category === "moderation_appeal" && params.relatedReference) {
    const mod = await readDoc<ModerationReport>(
      COLLECTION_MODERATION,
      params.relatedReference.trim(),
      memModeration,
    );
    if (mod) {
      await writeDoc(
        COLLECTION_MODERATION,
        mod.reportId,
        {
          ...mod,
          queueStatus: "appealed",
          appealNote: cleanDetails.slice(0, 300),
          updatedAt: nowIso,
        },
        memModeration,
      );
    }
  }

  return { ok: true, item };
}

export async function resolveAdminRequest(params: {
  caller: AdminCallerContext;
  requestId: string;
  status: Extract<AdminRequestStatus, "under_review" | "approved" | "rejected">;
  decisionNote: string;
}): Promise<{ ok: true; item: AdminRequestItem } | { ok: false; status: number; message: string }> {
  const cleanId = sanitizeId(params.requestId);
  if (!cleanId) return { ok: false, status: 400, message: "Invalid request ID." };

  const existing = await readDoc<AdminRequestItem>(COLLECTION_REQUESTS, cleanId, memRequests);
  if (!existing) return { ok: false, status: 404, message: "Request or appeal not found." };

  // Strict server-side anti-self-approval rule
  if (
    existing.requesterUid === params.caller.uid &&
    (params.status === "approved" || params.status === "rejected")
  ) {
    await appendAdminAuditLog({
      action: "request_self_approval_blocked",
      actorUid: params.caller.uid,
      actorEmail: params.caller.email,
      actorRole: params.caller.role,
      referenceId: cleanId,
      result: "denied",
      summary: `Blocked self-decision attempt by ${params.caller.email} on request ${cleanId}.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Self-approval is strictly prohibited. Another authorized administrator must review this request.",
    };
  }

  // Permission escalation guard on permission_request & refund_request
  if (
    existing.category === "permission_request" &&
    params.status === "approved" &&
    !hasAdminPermission(params.caller.permissions, "admins.customize_permissions")
  ) {
    return {
      ok: false,
      status: 403,
      message:
        "Only leadership with permission-customization authority can approve permission requests.",
    };
  }
  if (
    existing.category === "refund_request" &&
    params.status === "approved" &&
    !hasAdminPermission(params.caller.permissions, "payments.refund")
  ) {
    return {
      ok: false,
      status: 403,
      message: "Refund approval requires the payments.refund permission.",
    };
  }

  const nowIso = new Date().toISOString();
  const updated: AdminRequestItem = {
    ...existing,
    status: params.status,
    reviewerUid: params.caller.uid,
    reviewerEmail: params.caller.email,
    decisionNote: params.decisionNote.trim().slice(0, 500),
    reviewedAt: nowIso,
    updatedAt: nowIso,
  };
  await writeDoc(COLLECTION_REQUESTS, cleanId, updated, memRequests);

  // Cascade decision updates on linked disciplinary appeals or restoration requests
  if (existing.relatedReference && existing.category === "member_appeal") {
    const disc = await readDoc<DisciplinaryRecord>(
      COLLECTION_DISCIPLINE,
      existing.relatedReference,
      memDiscipline,
    );
    if (disc) {
      await writeDoc(
        COLLECTION_DISCIPLINE,
        disc.recordId,
        {
          ...disc,
          appealStatus:
            params.status === "approved"
              ? "approved"
              : params.status === "rejected"
                ? "rejected"
                : "under_review",
          updatedAt: nowIso,
        },
        memDiscipline,
      );
      if (
        params.status === "approved" &&
        hasAdminPermission(params.caller.permissions, "discipline.amend_revoke")
      ) {
        await amendOrRevokeDisciplinaryRecord({
          caller: params.caller,
          recordId: disc.recordId,
          nextStatus: "revoked",
          amendmentReason: `Appeal approved (${cleanId}): ${updated.decisionNote}`,
        });
      }
    }
  }

  await createMemberNotification({
    userId: existing.requesterUid,
    kind: "appeal",
    title: `Request Update: ${existing.title}`,
    message: `Status changed to ${params.status.toUpperCase()} by ${params.caller.email}.${updated.decisionNote ? ` Note: ${updated.decisionNote}` : ""}`,
    relatedId: cleanId,
  });

  await appendAdminAuditLog({
    action: `request_${params.status}`,
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    targetUid: existing.requesterUid,
    referenceId: cleanId,
    previousState: existing.status,
    newState: params.status,
    summary: `Resolved ${existing.category} "${existing.title}" (${cleanId}) -> ${params.status}.`,
  });

  return { ok: true, item: updated };
}

export async function getCommunicationsHub(): Promise<{
  transport: EmailTransportStatus;
  templates: CommunicationTemplate[];
  logs: CommunicationLog[];
}> {
  const [{ status }, templates, logs] = await Promise.all([
    resolveEmailCredentialsAndStatus(),
    listCollection<CommunicationTemplate>(
      COLLECTION_COMM_TEMPLATES,
      memTemplates,
      "templateId",
      100,
    ),
    listCollection<CommunicationLog>(COLLECTION_COMM_LOGS, memCommLogs, "commId", 150),
  ]);

  if (templates.length === 0) {
    const nowIso = new Date().toISOString();
    templates.push(
      {
        templateId: "tpl_disciplinary_notice",
        name: "Disciplinary Action Notice",
        category: "disciplinary",
        subject: "Free City Administration — Official Account Notice",
        bodyText:
          "Hello Citizen,\n\nAn administrative action has been logged on your Free City account. Sign in to the Member Portal to review details or submit an appeal.",
        updatedBy: "system",
        updatedAt: nowIso,
      },
      {
        templateId: "tpl_citizen_welcome",
        name: "Verified Citizen Welcome",
        category: "citizen",
        subject: "Welcome to Free City — Citizen Verification Approved",
        bodyText:
          "Congratulations! Your Free City character and citizen verification has been approved by Administration.",
        updatedBy: "system",
        updatedAt: nowIso,
      },
    );
  }

  return {
    transport: status,
    templates: templates.sort((a, b) => a.name.localeCompare(b.name)),
    logs: logs.sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt)),
  };
}

export async function updateEmailTransportConfig(params: {
  caller: AdminCallerContext;
  gmailFromEmail?: string;
  gmailClientId?: string;
  gmailClientSecret?: string;
  gmailRefreshToken?: string;
  resendApiKey?: string;
  webhookUrl?: string;
  clearGmailSecrets?: boolean;
}): Promise<EmailTransportStatus> {
  const adminReady = await isFirestoreAdminConfigured();
  const nowIso = new Date().toISOString();

  let currentSecrets: StoredEmailSecrets = memEmailSecrets;
  if (adminReady) {
    currentSecrets =
      (await firestoreGetDoc<StoredEmailSecrets>(COLLECTION_EMAIL_SECRETS, "credentials").catch(
        () => ({}),
      )) ?? {};
  }

  const nextSecrets: StoredEmailSecrets = params.clearGmailSecrets
    ? { updatedAt: nowIso }
    : { ...currentSecrets, updatedAt: nowIso };

  if (params.gmailFromEmail !== undefined) {
    const v = params.gmailFromEmail.trim();
    if (v) nextSecrets.gmailFromEmail = v;
    else delete nextSecrets.gmailFromEmail;
  }
  if (params.gmailClientId?.trim()) nextSecrets.gmailClientId = params.gmailClientId.trim();
  if (params.gmailClientSecret?.trim())
    nextSecrets.gmailClientSecret = params.gmailClientSecret.trim();
  if (params.gmailRefreshToken?.trim())
    nextSecrets.gmailRefreshToken = params.gmailRefreshToken.trim();
  if (params.resendApiKey?.trim()) nextSecrets.resendApiKey = params.resendApiKey.trim();
  if (params.webhookUrl !== undefined) {
    const v = params.webhookUrl.trim();
    if (v) nextSecrets.webhookUrl = v;
    else delete nextSecrets.webhookUrl;
  }

  const nextConfig: StoredEmailConfig = {
    gmailFromEmail: nextSecrets.gmailFromEmail ?? null,
    updatedAt: nowIso,
    updatedBy: params.caller.email,
  };

  memEmailConfig = nextConfig;
  memEmailSecrets = nextSecrets;
  if (adminReady) {
    await Promise.all([
      firestoreSetDoc(COLLECTION_EMAIL_CONFIG, "settings", nextConfig),
      firestoreSetDoc(COLLECTION_EMAIL_SECRETS, "credentials", nextSecrets),
    ]);
  }

  await appendAdminAuditLog({
    action: "email_transport_updated",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    summary: `Updated official Free City email transport configuration (${nextConfig.gmailFromEmail || "env/default"}).`,
  });

  const { status } = await resolveEmailCredentialsAndStatus();
  return status;
}

export async function upsertCommunicationTemplate(params: {
  caller: AdminCallerContext;
  templateId?: string;
  name: string;
  category: CommunicationTemplate["category"];
  subject: string;
  bodyText: string;
}): Promise<CommunicationTemplate> {
  const nowIso = new Date().toISOString();
  const templateId = params.templateId?.trim() || makeDeterministicId("tpl", params.name);
  const template: CommunicationTemplate = {
    templateId,
    name: params.name.trim().slice(0, 80),
    category: params.category,
    subject: params.subject.trim().slice(0, 140),
    bodyText: params.bodyText.trim().slice(0, 4000),
    updatedBy: params.caller.email,
    updatedAt: nowIso,
  };
  await writeDoc(COLLECTION_COMM_TEMPLATES, templateId, template, memTemplates);
  await appendAdminAuditLog({
    action: "communication_template_saved",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    referenceId: templateId,
    summary: `Saved official email template "${template.name}".`,
  });
  return template;
}

export async function sendAdminOfficialEmail(params: {
  caller: AdminCallerContext;
  toEmail: string;
  recipientUid?: string;
  subject: string;
  bodyText: string;
  category: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; log: CommunicationLog; message: string }> {
  const nowIso = new Date().toISOString();
  const { credentials } = await resolveEmailCredentialsAndStatus();
  const cleanSubject = params.subject.trim().slice(0, 140);
  const cleanBody = params.bodyText.trim().slice(0, 4000);
  const res = await sendOfficialEmail({
    to: params.toEmail.trim(),
    subject: cleanSubject,
    text: cleanBody,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#111827;"><p style="white-space:pre-line;">${escapeHtml(cleanBody)}</p><hr/><p style="font-size:12px;color:#6b7280;">Free City Official Administration</p></div>`,
    credentials,
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  });

  const commId = makeDeterministicId("comm", params.toEmail);
  const log: CommunicationLog = {
    commId,
    recipientEmail: params.toEmail.trim(),
    ...(params.recipientUid ? { recipientUid: params.recipientUid } : {}),
    subject: cleanSubject,
    category: params.category || "announcement",
    transport: res.transport,
    status: res.status === "sent" || res.status === "failed" ? res.status : "pending_config",
    ...(res.error ? { error: res.error } : {}),
    sentByUid: params.caller.uid,
    sentByEmail: params.caller.email,
    sentAt: nowIso,
  };
  await writeDoc(COLLECTION_COMM_LOGS, commId, log, memCommLogs);

  if (params.recipientUid) {
    await createMemberNotification({
      userId: params.recipientUid,
      kind: "admin_notice",
      title: cleanSubject,
      message: cleanBody.slice(0, 300),
      relatedId: commId,
    });
  }

  await appendAdminAuditLog({
    action: "official_email_dispatched",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.role,
    ...(params.recipientUid ? { targetUid: params.recipientUid } : {}),
    targetLabel: params.toEmail.trim(),
    referenceId: commId,
    result: res.ok ? "success" : "failed",
    summary: `Dispatched official email "${cleanSubject}" to ${params.toEmail.trim()} via ${res.transport} (${res.status}).`,
  });

  return {
    ok: res.ok,
    log,
    message: res.ok
      ? `Official email sent via ${res.transport}.`
      : res.error || "Email dispatch could not be completed.",
  };
}

export async function listUnifiedAuditLogs(limit = 150): Promise<AdminAuditLogRecord[]> {
  const [adminLogs, topUpLogs] = await Promise.all([
    listCollection<AdminAuditLogRecord>(COLLECTION_ADMIN_AUDIT, memAdminAudit, "logId", limit),
    listAdminTopUpAuditLogs(limit),
  ]);

  const mappedTopUp: AdminAuditLogRecord[] = topUpLogs.map((t) => ({
    logId: t.logId,
    source: "topup_ledger",
    action: t.action,
    actorUid: t.actorUid,
    actorEmail: t.actorEmail,
    actorRole: t.actorRole,
    referenceId: t.orderId || t.paymentReference,
    ...(t.freeCityPlayerId ? { targetLabel: t.freeCityPlayerId } : {}),
    result: t.action.endsWith("_failed") ? "failed" : "success",
    summary: t.summary,
    performedAt: t.performedAt,
  }));

  return [...adminLogs, ...mappedTopUp]
    .sort((a, b) => Date.parse(b.performedAt) - Date.parse(a.performedAt))
    .slice(0, limit);
}

export async function computeAdminReports(params: {
  caller: AdminCallerContext;
  from?: string | null;
  to?: string | null;
}): Promise<AdminReportSnapshot> {
  const includeFinancial = hasAdminPermission(params.caller.permissions, "reports.financial");
  const fromMs =
    params.from && !Number.isNaN(Date.parse(params.from)) ? Date.parse(params.from) : null;
  const toMs = params.to && !Number.isNaN(Date.parse(params.to)) ? Date.parse(params.to) : null;
  const inRange = (iso?: string | null) => {
    if (!fromMs && !toMs) return true;
    const ms = iso ? Date.parse(iso) : NaN;
    if (Number.isNaN(ms)) return false;
    if (fromMs && ms < fromMs) return false;
    if (toMs && ms > toMs) return false;
    return true;
  };

  const [members, roster, discRows, modRows, appRows, txBundle, orderBundle] = await Promise.all([
    loadAllEnrichedMembers(null),
    listCollection<AdminRosterRecord>(COLLECTION_ADMIN_ROSTER, memRoster, "uid", 100),
    listCollection<DisciplinaryRecord>(COLLECTION_DISCIPLINE, memDiscipline, "recordId", 250),
    listCollection<ModerationReport>(COLLECTION_MODERATION, memModeration, "reportId", 250),
    listCollection<MemberApplicationDoc>("applications", memApplications, "id", 250),
    includeFinancial
      ? listAllAdminPaymentTransactions(250)
      : Promise.resolve({ transactions: [], receiptsByRef: {} }),
    listAdminDeliveryOrders({}),
  ]);

  const rangedDisc = discRows.filter((d) => inRange(d.createdAt));
  const rangedMod = modRows.filter((m) => inRange(m.createdAt));
  const rangedTx = txBundle.transactions.filter((t) => inRange(t.createdAt));
  const rangedOrders = orderBundle.orders.filter((o) => inRange(o.createdAt));

  const revenueByCurrency: Record<string, number> = {};
  if (includeFinancial) {
    for (const tx of rangedTx) {
      if (tx.status === "successful") {
        revenueByCurrency[tx.currency] =
          (revenueByCurrency[tx.currency] ?? 0) + (tx.amountMinor || 0);
      }
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    from: params.from ?? null,
    to: params.to ?? null,
    metrics: {
      totalMembers: members.length,
      verifiedCitizens: members.filter((m) => m.citizenStatus === "verified_citizen").length,
      pendingCitizenApplications: appRows.filter((a) => a.status === "pending").length,
      activeAdministrators: roster.filter(
        (r) => r.status === "active" && r.role !== "website_moderator",
      ).length,
      activeModerators: roster.filter(
        (r) => r.status === "active" && r.role === "website_moderator",
      ).length,
      suspendedOrBannedAccounts: members.filter(
        (m) => m.accountStatus === "suspended" || m.accountStatus === "banned",
      ).length,
      disciplinaryActionsTotal: rangedDisc.length,
      activeWarningsAndStrikes: rangedDisc.filter((d) => d.status === "active").length,
      moderationReportsReceived: rangedMod.length,
      moderationReportsResolved: rangedMod.filter((m) => m.queueStatus === "resolved").length,
      paymentsSuccessfulCount: includeFinancial
        ? rangedTx.filter((t) => t.status === "successful").length
        : 0,
      totalRevenueMinorByCurrency: revenueByCurrency,
      refundsProcessedCount: includeFinancial
        ? rangedTx.filter((t) => t.status === "refunded").length
        : 0,
      pendingTopUpsCount: rangedOrders.filter(
        (o) => o.deliveryStatus === "Awaiting Delivery" || o.deliveryStatus === "Processing",
      ).length,
      completedTopUpsCount: rangedOrders.filter((o) => o.deliveryStatus === "Delivered").length,
    },
  };
}

export async function getAdminOverviewDashboard(caller: AdminCallerContext): Promise<{
  stats: AdminReportSnapshot["metrics"];
  recentActivities: AdminAuditLogRecord[];
  pendingRequests: AdminRequestItem[];
  systemAlerts: Array<{
    id: string;
    severity: "critical" | "warning" | "info";
    title: string;
    detail: string;
    section: string;
  }>;
  unreadNotificationsCount: number;
  adminNotifications: MemberNotification[];
}> {
  const [report, logs, requests, modReports, emailRes, adminReady, notifs] = await Promise.all([
    computeAdminReports({ caller }),
    listUnifiedAuditLogs(25),
    listAdminRequests(),
    listModerationReports(),
    resolveEmailCredentialsAndStatus(),
    isFirestoreAdminConfigured(),
    listCollection<MemberNotification>(
      COLLECTION_NOTIFICATIONS,
      memNotifications,
      "notificationId",
      100,
    ),
  ]);

  const pendingRequests = requests.filter(
    (r) => r.status === "pending" || r.status === "under_review",
  );
  const myNotifs = notifs
    .filter((n) => n.userId === caller.uid)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const systemAlerts: Array<{
    id: string;
    severity: "critical" | "warning" | "info";
    title: string;
    detail: string;
    section: string;
  }> = [];

  if (caller.isDesignatedOwner && !adminReady) {
    systemAlerts.push({
      id: "alert-firestore-admin",
      severity: "warning",
      title: "Platform Data Sync Running in Fallback Mode",
      detail:
        "Directory sync is operating with temporary session memory. Verify platform service configuration for full persistence.",
      section: "settings",
    });
  }
  if (caller.isDesignatedOwner && emailRes.status.activeProvider === "none") {
    systemAlerts.push({
      id: "alert-email-transport",
      severity: "warning",
      title: "Official Email Dispatch Pending Setup",
      detail:
        "Complete mail delivery setup in Official Communications to send automated receipt and governance notices.",
      section: "communications",
    });
  }
  const openReportsCount = modReports.filter(
    (r) => r.queueStatus === "new" || r.queueStatus === "appealed",
  ).length;
  if (openReportsCount > 0) {
    systemAlerts.push({
      id: "alert-open-mod",
      severity: "info",
      title: `${openReportsCount} Moderation Report${openReportsCount === 1 ? "" : "s"} Awaiting Action`,
      detail: "Review New Reports and Appealed cases in Website Moderation.",
      section: "moderation",
    });
  }
  if (report.metrics.pendingTopUpsCount > 0) {
    systemAlerts.push({
      id: "alert-pending-topups",
      severity: "warning",
      title: `${report.metrics.pendingTopUpsCount} Paid Top-Up Order${report.metrics.pendingTopUpsCount === 1 ? "" : "s"} Awaiting Fulfillment`,
      detail: "Verify in-game delivery within the 24-hour SLA window.",
      section: "topups",
    });
  }

  return {
    stats: report.metrics,
    recentActivities: logs.slice(0, 12),
    pendingRequests: pendingRequests.slice(0, 10),
    systemAlerts,
    unreadNotificationsCount: myNotifs.filter((n) => !n.read).length + pendingRequests.length,
    adminNotifications: myNotifs.slice(0, 15),
  };
}

export async function listMemberGovernanceStatusForSelf(uid: string): Promise<{
  governance: MemberGovernanceRecord;
  disciplinaryRecords: DisciplinaryRecord[];
  notifications: MemberNotification[];
}> {
  const [gov, records, allNotifs] = await Promise.all([
    readDoc<MemberGovernanceRecord>(COLLECTION_MEMBER_GOVERNANCE, uid, memGovernance),
    listDisciplinaryRecords(uid),
    listCollection<MemberNotification>(
      COLLECTION_NOTIFICATIONS,
      memNotifications,
      "notificationId",
      100,
    ),
  ]);

  return {
    governance: gov ?? buildDefaultGovernance(uid),
    disciplinaryRecords: records,
    notifications: allNotifs
      .filter((n) => n.userId === uid)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
  };
}
