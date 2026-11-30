// Typed client API helpers for Free City Project Team Dashboard (/api/project-team/*).
import type { User } from "firebase/auth";
import type { AdminAuditLogRecord, MemberFullDossier } from "./admin";
import type { PaymentTransactionSummary } from "./payments";
import type {
  BankWithdrawalRequest,
  FactionRecord,
  GameOpsConfigDoc,
  GameUpdateRecord,
  PlatformAccountSettingsDoc,
  PlatformSecretStatus,
  ProductPerformanceRow,
  ProjectBugReport,
  ProjectDocumentRecord,
  ProjectFeatureRequest,
  ProjectInternalAnnouncement,
  ProjectReleaseRecord,
  ProjectRoadmapItem,
  ProjectTaskItem,
  ProjectTeamAccountRecord,
  ProjectTeamOverviewPayload,
  SecurityAlertRecord,
  StoreProductRecord,
  WebsiteAnnouncement,
  WebsiteConfigDoc,
} from "./project-team";
import type {
  AdministratorModuleId,
  CallerRbacContext,
  DashboardEnvironment,
  ModuleCrudPermissions,
  ProjectTeamModuleId,
  RbacAuditLogRecord,
  RbacCustomPermissionDefinition,
  RbacRoleDefinition,
  RbacUserAssignment,
} from "./rbac";

async function ptAuthedRequest<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(path, { ...init, headers });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok) {
    throw new Error(
      typeof data.error === "string" ? data.error : `Project Team request failed (${res.status}).`,
    );
  }
  return data as T;
}

export async function fetchProjectTeamMe(user: User): Promise<CallerRbacContext> {
  const res = await ptAuthedRequest<{ ok: true; rbac: CallerRbacContext }>(
    user,
    "/api/project-team/me",
  );
  return res.rbac;
}

export async function fetchProjectTeamOverview(user: User): Promise<ProjectTeamOverviewPayload> {
  const res = await ptAuthedRequest<{ ok: true; overview: ProjectTeamOverviewPayload }>(
    user,
    "/api/project-team/overview",
  );
  return res.overview;
}

export async function fetchProjectTeamAccounts(
  user: User,
  params?: { search?: string; status?: string },
): Promise<ProjectTeamAccountRecord[]> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set("search", params.search);
  if (params?.status) qs.set("status", params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await ptAuthedRequest<{ ok: true; accounts: ProjectTeamAccountRecord[] }>(
    user,
    `/api/project-team/accounts${suffix}`,
  );
  return res.accounts;
}

export async function fetchPtAccountDossier(user: User, uid: string): Promise<MemberFullDossier> {
  const res = await ptAuthedRequest<{ ok: true; dossier: MemberFullDossier }>(
    user,
    `/api/project-team/accounts/${encodeURIComponent(uid)}`,
  );
  return res.dossier;
}

export async function updatePtAccountStatus(
  user: User,
  uid: string,
  payload: {
    accountStatus: "active" | "restricted" | "suspended" | "banned";
    reason: string;
    restrictedFeatures?: string[];
  },
) {
  return ptAuthedRequest(user, `/api/project-team/accounts/${encodeURIComponent(uid)}/status`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updatePtAccountCitizenStatus(
  user: User,
  uid: string,
  citizenStatus: "none" | "pending" | "verified_citizen" | "revoked",
) {
  return ptAuthedRequest(
    user,
    `/api/project-team/accounts/${encodeURIComponent(uid)}/verify-citizen`,
    {
      method: "POST",
      body: JSON.stringify({ citizenStatus }),
    },
  );
}

// RBAC
export async function fetchPtRbacWorkspace(user: User): Promise<{
  roles: RbacRoleDefinition[];
  customPermissions: RbacCustomPermissionDefinition[];
  assignments: RbacUserAssignment[];
  auditLogs: RbacAuditLogRecord[];
  accounts: ProjectTeamAccountRecord[];
}> {
  return ptAuthedRequest(user, "/api/project-team/rbac");
}

export async function savePtRbacRole(
  user: User,
  payload: {
    roleId?: string;
    name: string;
    description: string;
    environment: DashboardEnvironment;
    dashboards: DashboardEnvironment[];
    projectTeamModules: Partial<Record<ProjectTeamModuleId, ModuleCrudPermissions>>;
    administratorModules: Partial<Record<AdministratorModuleId, ModuleCrudPermissions>>;
    customPermissions: string[];
    mappedAdminRole?: string | null;
  },
): Promise<RbacRoleDefinition> {
  const res = await ptAuthedRequest<{ ok: true; role: RbacRoleDefinition }>(
    user,
    "/api/project-team/rbac/roles",
    { method: "POST", body: JSON.stringify(payload) },
  );
  return res.role;
}

export async function deletePtRbacRole(user: User, roleId: string): Promise<void> {
  await ptAuthedRequest(user, `/api/project-team/rbac/roles/${encodeURIComponent(roleId)}`, {
    method: "DELETE",
  });
}

export async function createPtCustomPermission(
  user: User,
  payload: { permissionId: string; name: string; description: string; moduleId: string },
): Promise<RbacCustomPermissionDefinition> {
  const res = await ptAuthedRequest<{ ok: true; permission: RbacCustomPermissionDefinition }>(
    user,
    "/api/project-team/rbac/custom-permissions",
    { method: "POST", body: JSON.stringify(payload) },
  );
  return res.permission;
}

export async function deletePtCustomPermission(user: User, permissionId: string): Promise<void> {
  await ptAuthedRequest(
    user,
    `/api/project-team/rbac/custom-permissions/${encodeURIComponent(permissionId)}`,
    { method: "DELETE" },
  );
}

export async function assignPtUserRoles(
  user: User,
  payload: {
    targetUid: string;
    targetEmail: string;
    targetDisplayName?: string;
    assignedRoleIds: string[];
    explicitDashboardAccess?: Partial<Record<DashboardEnvironment, boolean>>;
    customAllowPermissions?: string[];
    customDenyPermissions?: string[];
    status?: "active" | "suspended" | "revoked";
    notes?: string;
  },
): Promise<RbacUserAssignment> {
  const res = await ptAuthedRequest<{ ok: true; assignment: RbacUserAssignment }>(
    user,
    "/api/project-team/rbac/assign",
    { method: "POST", body: JSON.stringify(payload) },
  );
  return res.assignment;
}

// Settings
export async function fetchPtPlatformSettings(user: User): Promise<{
  settings: PlatformAccountSettingsDoc;
  secretStatus: PlatformSecretStatus;
}> {
  return ptAuthedRequest(user, "/api/project-team/settings");
}

export async function savePtPlatformSettings(
  user: User,
  payload: {
    patch: Partial<PlatformAccountSettingsDoc>;
    secretUpdates?: {
      paystackWebhookSecret?: string;
      internalServiceKey?: string;
      smtpRelayKey?: string;
    };
  },
): Promise<{
  settings: PlatformAccountSettingsDoc;
  secretStatus: PlatformSecretStatus;
}> {
  return ptAuthedRequest(user, "/api/project-team/settings", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Bank
export async function fetchPtBankSummary(user: User): Promise<{
  bank: {
    availableBalanceMinor: number;
    totalRevenueMinor: number;
    incomingMinor: number;
    outgoingMinor: number;
    pendingPaymentsMinor: number;
    refundedMinor: number;
    currency: string;
    transactions: PaymentTransactionSummary[];
    withdrawals: BankWithdrawalRequest[];
    ledgerEntries: Array<{
      entryId: string;
      direction: "incoming" | "outgoing";
      category: string;
      amountMinor: number;
      currency: string;
      reference: string;
      description: string;
      status: string;
      actorEmail: string;
      createdAt: string;
    }>;
  };
}> {
  return ptAuthedRequest(user, "/api/project-team/bank");
}

export async function createPtWithdrawal(
  user: User,
  payload: {
    amountMinor: number;
    currency: string;
    destinationBank: string;
    accountName: string;
    accountNumberLast4: string;
    reason: string;
  },
): Promise<BankWithdrawalRequest> {
  const res = await ptAuthedRequest<{ ok: true; withdrawal: BankWithdrawalRequest }>(
    user,
    "/api/project-team/bank/withdrawals",
    { method: "POST", body: JSON.stringify(payload) },
  );
  return res.withdrawal;
}

export async function updatePtWithdrawalStatus(
  user: User,
  withdrawalId: string,
  status: BankWithdrawalRequest["status"],
): Promise<BankWithdrawalRequest> {
  const res = await ptAuthedRequest<{ ok: true; withdrawal: BankWithdrawalRequest }>(
    user,
    `/api/project-team/bank/withdrawals/${encodeURIComponent(withdrawalId)}`,
    { method: "PATCH", body: JSON.stringify({ status }) },
  );
  return res.withdrawal;
}

export async function reconcilePtPayment(user: User, reference: string) {
  return ptAuthedRequest(
    user,
    `/api/project-team/bank/reconcile/${encodeURIComponent(reference)}`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function refundPtPayment(
  user: User,
  reference: string,
  payload: { reason: string; amountMinor?: number },
) {
  return ptAuthedRequest(user, `/api/project-team/bank/refund/${encodeURIComponent(reference)}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Website Management
export async function fetchPtWebsiteState(user: User): Promise<{
  config: WebsiteConfigDoc;
  announcements: WebsiteAnnouncement[];
}> {
  return ptAuthedRequest(user, "/api/project-team/website");
}

export async function savePtWebsiteConfig(
  user: User,
  patch: Partial<WebsiteConfigDoc>,
): Promise<WebsiteConfigDoc> {
  const res = await ptAuthedRequest<{ ok: true; config: WebsiteConfigDoc }>(
    user,
    "/api/project-team/website/config",
    { method: "POST", body: JSON.stringify(patch) },
  );
  return res.config;
}

export async function savePtWebsiteAnnouncement(
  user: User,
  payload: {
    announcementId?: string;
    tag: string;
    title: string;
    content: string;
    ctaLabel?: string;
    ctaHref?: string;
    published: boolean;
    pinned: boolean;
    audience?: "public" | "citizens" | "all";
  },
): Promise<WebsiteAnnouncement> {
  const res = await ptAuthedRequest<{ ok: true; announcement: WebsiteAnnouncement }>(
    user,
    "/api/project-team/website/announcements",
    { method: "POST", body: JSON.stringify(payload) },
  );
  return res.announcement;
}

export async function deletePtWebsiteAnnouncement(
  user: User,
  announcementId: string,
): Promise<void> {
  await ptAuthedRequest(
    user,
    `/api/project-team/website/announcements/${encodeURIComponent(announcementId)}`,
    { method: "DELETE" },
  );
}

// Project Management
export async function fetchPtProjectsWorkspace(user: User): Promise<{
  roadmap: ProjectRoadmapItem[];
  tasks: ProjectTaskItem[];
  bugs: ProjectBugReport[];
  features: ProjectFeatureRequest[];
  releases: ProjectReleaseRecord[];
  announcements: ProjectInternalAnnouncement[];
  documents: ProjectDocumentRecord[];
}> {
  return ptAuthedRequest(user, "/api/project-team/projects");
}

export async function savePtRoadmapItem(
  user: User,
  payload: Partial<ProjectRoadmapItem> & { title: string },
) {
  return ptAuthedRequest(user, "/api/project-team/projects/roadmap", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function savePtTaskItem(
  user: User,
  payload: Partial<ProjectTaskItem> & { title: string },
) {
  return ptAuthedRequest(user, "/api/project-team/projects/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function savePtBugReport(
  user: User,
  payload: Partial<ProjectBugReport> & { title: string },
) {
  return ptAuthedRequest(user, "/api/project-team/projects/bugs", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function savePtFeatureRequest(
  user: User,
  payload: Partial<ProjectFeatureRequest> & { title: string },
) {
  return ptAuthedRequest(user, "/api/project-team/projects/features", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createPtRelease(
  user: User,
  payload: {
    version: string;
    title: string;
    notes: string;
    status: ProjectReleaseRecord["status"];
  },
) {
  return ptAuthedRequest(user, "/api/project-team/projects/releases", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createPtProjectAnnouncement(
  user: User,
  payload: { title: string; message: string },
) {
  return ptAuthedRequest(user, "/api/project-team/projects/announcements", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function savePtDocument(
  user: User,
  payload: { docId?: string; title: string; category: string; content: string },
) {
  return ptAuthedRequest(user, "/api/project-team/projects/documents", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deletePtProjectEntity(
  user: User,
  entity: "roadmap" | "tasks" | "bugs" | "features" | "releases" | "announcements" | "documents",
  id: string,
) {
  return ptAuthedRequest(user, `/api/project-team/projects/${entity}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// Products & Sales
export async function fetchPtProductsAndSales(user: User): Promise<{
  products: StoreProductRecord[];
  performance: ProductPerformanceRow[];
  recentSales: PaymentTransactionSummary[];
}> {
  return ptAuthedRequest(user, "/api/project-team/products");
}

export async function savePtProduct(
  user: User,
  payload: {
    productId?: string;
    sku: string;
    name: string;
    category: StoreProductRecord["category"];
    priceMinor: number;
    currency: string;
    description: string;
    active: boolean;
  },
): Promise<StoreProductRecord> {
  const res = await ptAuthedRequest<{ ok: true; product: StoreProductRecord }>(
    user,
    "/api/project-team/products",
    { method: "POST", body: JSON.stringify(payload) },
  );
  return res.product;
}

export async function deletePtProduct(user: User, productId: string): Promise<void> {
  await ptAuthedRequest(user, `/api/project-team/products/${encodeURIComponent(productId)}`, {
    method: "DELETE",
  });
}

// Game Operations
export async function fetchPtGameOps(user: User): Promise<{
  config: GameOpsConfigDoc;
  updates: GameUpdateRecord[];
}> {
  return ptAuthedRequest(user, "/api/project-team/game-ops");
}

export async function savePtGameOpsConfig(
  user: User,
  patch: Partial<GameOpsConfigDoc>,
): Promise<GameOpsConfigDoc> {
  const res = await ptAuthedRequest<{ ok: true; config: GameOpsConfigDoc }>(
    user,
    "/api/project-team/game-ops/config",
    { method: "POST", body: JSON.stringify(patch) },
  );
  return res.config;
}

export async function createPtGameUpdate(
  user: User,
  payload: {
    version: string;
    title: string;
    summary: string;
    type: GameUpdateRecord["type"];
    published: boolean;
  },
): Promise<GameUpdateRecord> {
  const res = await ptAuthedRequest<{ ok: true; update: GameUpdateRecord }>(
    user,
    "/api/project-team/game-ops/updates",
    { method: "POST", body: JSON.stringify(payload) },
  );
  return res.update;
}

// Analytics
export async function fetchPtAnalytics(user: User): Promise<{
  analytics: {
    revenueSeries: Array<{ date: string; revenueNgn: number; transactions: number }>;
    registrationSeries: Array<{ date: string; registrations: number }>;
    accountBreakdown: Array<{ name: string; value: number }>;
    taskBreakdown: Array<{ name: string; value: number }>;
    totals: {
      accounts: number;
      discordLinkedAccounts: number;
      totalTransactions: number;
      successfulRevenueMinor: number;
      rbacAuditEvents: number;
      adminAuditEvents: number;
    };
  };
}> {
  return ptAuthedRequest(user, "/api/project-team/analytics");
}

// Security & Audit Logs
export async function fetchPtSecurityAndAuditLogs(user: User): Promise<{
  rbacLogs: RbacAuditLogRecord[];
  adminLogs: AdminAuditLogRecord[];
  alerts: SecurityAlertRecord[];
}> {
  return ptAuthedRequest(user, "/api/project-team/security");
}

export async function createOrResolvePtSecurityAlert(
  user: User,
  payload: {
    alertId?: string;
    severity?: "critical" | "warning" | "info";
    category?: string;
    title?: string;
    detail?: string;
    resolve?: boolean;
  },
) {
  return ptAuthedRequest(user, "/api/project-team/security/alerts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchPtFactions(user: User): Promise<FactionRecord[]> {
  const res = await ptAuthedRequest<{ ok: true; factions: FactionRecord[] }>(
    user,
    "/api/project-team/factions",
  );
  return res.factions;
}
