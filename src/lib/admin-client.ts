// Client-side typed API helpers for Free City Administration Control Center (/api/admin/*).
// Attaches Firebase ID tokens automatically; all permissions are enforced on the server.
import type { User } from "firebase/auth";
import type {
  AdminAuditLogRecord,
  AdminAccountStatus,
  AdminCallerContext,
  AdminPermissionKey,
  AdminPresenceStatus,
  AdminReportSnapshot,
  AdminRequestCategory,
  AdminRequestItem,
  AdminRequestStatus,
  AdminRoleKey,
  AdminRosterRecord,
  CitizenStatus,
  CommunicationLog,
  CommunicationTemplate,
  DisciplinaryActionType,
  DisciplinaryRecord,
  EmailTransportStatus,
  EnrichedMemberSummary,
  MemberAccountStatus,
  MemberAdminNote,
  MemberCategory,
  MemberFullDossier,
  MemberGovernanceRecord,
  MemberNotification,
  ModerationQueueStatus,
  ModerationReport,
  ModerationTargetType,
} from "./admin";
import type { MemberApplicationDoc } from "./firebase";
import type { IntegrationStatusResponse } from "./discord-client";
import type { PaymentTransactionSummary } from "./payments";
import type {
  DeliveryOrderRecord,
  OrderDeliveryStatus,
  PaymentReceiptRecord,
} from "./topup-system";

async function adminAuthedRequest<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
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
    const errMsg =
      typeof data["error"] === "string"
        ? data["error"]
        : typeof data["message"] === "string"
          ? data["message"]
          : `Request failed (${res.status}).`;
    throw new Error(errMsg);
  }
  return data as T;
}

export type AdminMeResponse = {
  ok: true;
  isAuthorizedAdmin: boolean;
  caller: AdminCallerContext | null;
};

export async function fetchAdminMe(user: User): Promise<AdminMeResponse> {
  return adminAuthedRequest<AdminMeResponse>(user, "/api/admin/me", { method: "GET" });
}

export async function updateAdminPresenceClient(
  user: User,
  presenceStatus: AdminPresenceStatus,
): Promise<AdminCallerContext> {
  const res = await adminAuthedRequest<{ ok: true; caller: AdminCallerContext }>(
    user,
    "/api/admin/presence",
    {
      method: "POST",
      body: JSON.stringify({ presenceStatus }),
    },
  );
  return res.caller;
}

export type AdminOverviewResponse = {
  ok: true;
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
};

export async function fetchAdminOverview(user: User): Promise<AdminOverviewResponse> {
  return adminAuthedRequest<AdminOverviewResponse>(user, "/api/admin/overview", { method: "GET" });
}

export async function fetchAdminMembers(
  user: User,
  params: {
    search?: string;
    memberCategory?: string;
    citizenStatus?: string;
    accountStatus?: string;
    disciplinaryStatus?: string;
    sortBy?: string;
    sortDir?: "asc" | "desc";
    page?: number;
    pageSize?: number;
  },
): Promise<{
  members: EnrichedMemberSummary[];
  total: number;
  page: number;
  pageSize: number;
  firestoreAdminConfigured?: boolean;
  firestoreCredentialSource?: string;
}> {
  const qs = new URLSearchParams();
  if (params.search) qs.set("search", params.search);
  if (params.memberCategory) qs.set("memberCategory", params.memberCategory);
  if (params.citizenStatus) qs.set("citizenStatus", params.citizenStatus);
  if (params.accountStatus) qs.set("accountStatus", params.accountStatus);
  if (params.disciplinaryStatus) qs.set("disciplinaryStatus", params.disciplinaryStatus);
  if (params.sortBy) qs.set("sortBy", params.sortBy);
  if (params.sortDir) qs.set("sortDir", params.sortDir);
  if (params.page) qs.set("page", String(params.page));
  if (params.pageSize) qs.set("pageSize", String(params.pageSize));
  return adminAuthedRequest(user, `/api/admin/members?${qs.toString()}`, { method: "GET" });
}

export async function fetchMemberFullDossier(user: User, uid: string): Promise<MemberFullDossier> {
  const res = await adminAuthedRequest<{ ok: true; dossier: MemberFullDossier }>(
    user,
    `/api/admin/members/${encodeURIComponent(uid)}`,
    { method: "GET" },
  );
  return res.dossier;
}

export async function updateMemberGovernanceClient(
  user: User,
  uid: string,
  payload: {
    username?: string;
    inGameId?: string;
    factionOrDepartment?: string;
    citizenStatus?: CitizenStatus;
    memberCategory?: MemberCategory;
  },
): Promise<MemberGovernanceRecord> {
  const res = await adminAuthedRequest<{ ok: true; governance: MemberGovernanceRecord }>(
    user,
    `/api/admin/members/${encodeURIComponent(uid)}/governance`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.governance;
}

export async function restrictOrSuspendMemberClient(
  user: User,
  uid: string,
  payload: {
    accountStatus: MemberAccountStatus;
    restrictedFeatures?: string[];
    suspendedUntil?: string | null;
    reason: string;
  },
): Promise<MemberGovernanceRecord> {
  const res = await adminAuthedRequest<{ ok: true; governance: MemberGovernanceRecord }>(
    user,
    `/api/admin/members/${encodeURIComponent(uid)}/restrict`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.governance;
}

export async function addMemberAdminNoteClient(
  user: User,
  uid: string,
  payload: { category: MemberAdminNote["category"]; content: string },
): Promise<MemberAdminNote> {
  const res = await adminAuthedRequest<{ ok: true; note: MemberAdminNote }>(
    user,
    `/api/admin/members/${encodeURIComponent(uid)}/notes`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.note;
}

export async function fetchCitizensAndApplications(user: User): Promise<{
  citizens: EnrichedMemberSummary[];
  applications: MemberApplicationDoc[];
}> {
  return adminAuthedRequest(user, "/api/admin/citizens", { method: "GET" });
}

export async function reviewCitizenApplicationClient(
  user: User,
  applicationId: string,
  payload: {
    decision: "approved" | "rejected";
    factionOrDepartment?: string;
    inGameId?: string;
    verifyAsCitizen?: boolean;
  },
): Promise<MemberApplicationDoc> {
  const res = await adminAuthedRequest<{ ok: true; application: MemberApplicationDoc }>(
    user,
    `/api/admin/citizens/applications/${encodeURIComponent(applicationId)}/review`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.application;
}

export type EnrichedAdminRosterEntry = AdminRosterRecord & {
  effectivePermissions: AdminPermissionKey[];
  recentActions: AdminAuditLogRecord[];
};

export async function fetchAdminRoster(user: User): Promise<{
  roster: EnrichedAdminRosterEntry[];
}> {
  return adminAuthedRequest(user, "/api/admin/roster", { method: "GET" });
}

export async function appointAdminMemberClient(
  user: User,
  payload: { targetIdentifier: string; role: AdminRoleKey; notes?: string },
): Promise<AdminRosterRecord> {
  const res = await adminAuthedRequest<{ ok: true; record: AdminRosterRecord }>(
    user,
    "/api/admin/roster/appoint",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.record;
}

export async function updateAdminRosterMemberClient(
  user: User,
  uid: string,
  payload: {
    role?: AdminRoleKey;
    status?: AdminAccountStatus;
    customAllowPermissions?: AdminPermissionKey[];
    customDenyPermissions?: AdminPermissionKey[];
    notes?: string;
  },
): Promise<AdminRosterRecord> {
  const res = await adminAuthedRequest<{ ok: true; record: AdminRosterRecord }>(
    user,
    `/api/admin/roster/${encodeURIComponent(uid)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  return res.record;
}

export async function fetchModerationReports(
  user: User,
  queue = "all",
): Promise<ModerationReport[]> {
  const res = await adminAuthedRequest<{ ok: true; reports: ModerationReport[] }>(
    user,
    `/api/admin/moderation?queue=${encodeURIComponent(queue)}`,
    { method: "GET" },
  );
  return res.reports;
}

export async function createModerationReportClient(
  user: User,
  payload: {
    targetType: ModerationTargetType;
    targetId: string;
    targetUid?: string;
    targetAuthorName: string;
    contentSnippet: string;
    category: string;
    reason: string;
  },
): Promise<ModerationReport> {
  const res = await adminAuthedRequest<{ ok: true; report: ModerationReport }>(
    user,
    "/api/admin/moderation",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.report;
}

export async function actOnModerationReportClient(
  user: User,
  reportId: string,
  payload: {
    queueStatus: ModerationQueueStatus;
    contentRemoved?: boolean;
    actionSummary?: string;
    responseToReporter?: string;
    restrictTargetFeatures?: string[];
    issueWarningReason?: string;
  },
): Promise<ModerationReport> {
  const res = await adminAuthedRequest<{ ok: true; report: ModerationReport }>(
    user,
    `/api/admin/moderation/${encodeURIComponent(reportId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  return res.report;
}

export async function fetchDisciplinaryRecords(
  user: User,
  targetUid?: string,
): Promise<DisciplinaryRecord[]> {
  const suffix = targetUid ? `?targetUid=${encodeURIComponent(targetUid)}` : "";
  const res = await adminAuthedRequest<{ ok: true; records: DisciplinaryRecord[] }>(
    user,
    `/api/admin/discipline${suffix}`,
    { method: "GET" },
  );
  return res.records;
}

export async function issueDisciplinaryActionClient(
  user: User,
  payload: {
    targetUid: string;
    actionType: DisciplinaryActionType;
    reason: string;
    evidenceOrNotes: string;
    durationHours?: number | null;
    customPenaltyLabel?: string;
  },
): Promise<DisciplinaryRecord> {
  const res = await adminAuthedRequest<{ ok: true; record: DisciplinaryRecord }>(
    user,
    "/api/admin/discipline",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.record;
}

export async function amendOrRevokeDisciplinaryRecordClient(
  user: User,
  recordId: string,
  payload: { nextStatus: "amended" | "revoked"; amendmentReason: string },
): Promise<DisciplinaryRecord> {
  const res = await adminAuthedRequest<{ ok: true; record: DisciplinaryRecord }>(
    user,
    `/api/admin/discipline/${encodeURIComponent(recordId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  return res.record;
}

export async function fetchAdminPaymentsLedger(user: User): Promise<{
  transactions: PaymentTransactionSummary[];
  receiptsByRef: Record<string, PaymentReceiptRecord>;
}> {
  return adminAuthedRequest(user, "/api/admin/payments", { method: "GET" });
}

export async function initiatePaystackRefundClient(
  user: User,
  reference: string,
  payload: { reason: string; amountMinor?: number },
): Promise<{ transaction: PaymentTransactionSummary; providerMessage: string }> {
  return adminAuthedRequest(user, `/api/admin/payments/${encodeURIComponent(reference)}/refund`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminTopUpOrdersClient(
  user: User,
  filters?: { search?: string; status?: string; overdueOnly?: boolean },
): Promise<{
  orders: DeliveryOrderRecord[];
  receiptsByRef: Record<string, PaymentReceiptRecord>;
  stats: {
    total: number;
    awaitingDelivery: number;
    processing: number;
    delivered: number;
    overdue: number;
  };
}> {
  const qs = new URLSearchParams();
  if (filters?.search) qs.set("search", filters.search);
  if (filters?.status) qs.set("status", filters.status);
  if (filters?.overdueOnly) qs.set("overdueOnly", "1");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return adminAuthedRequest(user, `/api/admin/topups${suffix}`, { method: "GET" });
}

export async function assignTopUpOrderAdminClient(
  user: User,
  orderId: string,
): Promise<DeliveryOrderRecord> {
  const res = await adminAuthedRequest<{ ok: true; order: DeliveryOrderRecord }>(
    user,
    `/api/admin/topups/${encodeURIComponent(orderId)}/assign`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return res.order;
}

export async function updateTopUpOrderStatusAdminClient(
  user: User,
  orderId: string,
  payload: {
    deliveryStatus: OrderDeliveryStatus;
    deliveryEvidence?: string;
    adminNotes?: string;
    reason?: string;
  },
): Promise<{ order: DeliveryOrderRecord; deliveryDmStatus?: string }> {
  return adminAuthedRequest(user, `/api/admin/topups/${encodeURIComponent(orderId)}/status`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function resendTopUpReceiptAdminClient(
  user: User,
  orderId: string,
  channel: "email" | "discord_dm" | "both",
): Promise<PaymentReceiptRecord> {
  const res = await adminAuthedRequest<{ ok: true; receipt: PaymentReceiptRecord }>(
    user,
    `/api/admin/topups/${encodeURIComponent(orderId)}/resend-receipt`,
    { method: "POST", body: JSON.stringify({ channel }) },
  );
  return res.receipt;
}

export async function fetchAdminRequests(
  user: User,
  category = "all",
): Promise<AdminRequestItem[]> {
  const res = await adminAuthedRequest<{ ok: true; items: AdminRequestItem[] }>(
    user,
    `/api/admin/requests?category=${encodeURIComponent(category)}`,
    { method: "GET" },
  );
  return res.items;
}

export async function createAdminRequestClient(
  user: User,
  payload: {
    category: AdminRequestCategory;
    title: string;
    details: string;
    targetUid?: string;
    relatedReference?: string;
    requestedPermission?: AdminPermissionKey;
    attachmentNames?: string[];
  },
): Promise<AdminRequestItem> {
  const res = await adminAuthedRequest<{ ok: true; item: AdminRequestItem }>(
    user,
    "/api/admin/requests",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.item;
}

export async function resolveAdminRequestClient(
  user: User,
  requestId: string,
  payload: {
    status: Extract<AdminRequestStatus, "under_review" | "approved" | "rejected">;
    decisionNote: string;
  },
): Promise<AdminRequestItem> {
  const res = await adminAuthedRequest<{ ok: true; item: AdminRequestItem }>(
    user,
    `/api/admin/requests/${encodeURIComponent(requestId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  return res.item;
}

export async function fetchCommunicationsHub(user: User): Promise<{
  transport: EmailTransportStatus;
  templates: CommunicationTemplate[];
  logs: CommunicationLog[];
}> {
  return adminAuthedRequest(user, "/api/admin/communications", { method: "GET" });
}

export async function updateEmailTransportConfigClient(
  user: User,
  payload: {
    gmailFromEmail?: string;
    gmailClientId?: string;
    gmailClientSecret?: string;
    gmailRefreshToken?: string;
    resendApiKey?: string;
    webhookUrl?: string;
    clearGmailSecrets?: boolean;
  },
): Promise<EmailTransportStatus> {
  const res = await adminAuthedRequest<{ ok: true; transport: EmailTransportStatus }>(
    user,
    "/api/admin/communications/config",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.transport;
}

export async function upsertCommunicationTemplateClient(
  user: User,
  payload: {
    templateId?: string;
    name: string;
    category: CommunicationTemplate["category"];
    subject: string;
    bodyText: string;
  },
): Promise<CommunicationTemplate> {
  const res = await adminAuthedRequest<{ ok: true; template: CommunicationTemplate }>(
    user,
    "/api/admin/communications/templates",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return res.template;
}

export async function sendAdminOfficialEmailClient(
  user: User,
  payload: {
    toEmail: string;
    recipientUid?: string;
    subject: string;
    bodyText: string;
    category: string;
  },
): Promise<{ ok: boolean; log: CommunicationLog; message: string }> {
  return adminAuthedRequest(user, "/api/admin/communications/send", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminReportsClient(
  user: User,
  params?: { from?: string; to?: string },
): Promise<{ report: AdminReportSnapshot; financialIncluded: boolean }> {
  const qs = new URLSearchParams();
  if (params?.from) qs.set("from", params.from);
  if (params?.to) qs.set("to", params.to);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return adminAuthedRequest(user, `/api/admin/reports${suffix}`, { method: "GET" });
}

export async function downloadAdminReportCsvClient(
  user: User,
  params?: { from?: string; to?: string },
): Promise<void> {
  const token = await user.getIdToken();
  const qs = new URLSearchParams({ format: "csv" });
  if (params?.from) qs.set("from", params.from);
  if (params?.to) qs.set("to", params.to);
  const res = await fetch(`/api/admin/reports?${qs.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Could not export CSV report (${res.status}).`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = `freecity-admin-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function fetchUnifiedAuditLogsClient(
  user: User,
  limit = 150,
): Promise<AdminAuditLogRecord[]> {
  const res = await adminAuthedRequest<{ ok: true; logs: AdminAuditLogRecord[] }>(
    user,
    `/api/admin/audit-logs?limit=${limit}`,
    { method: "GET" },
  );
  return res.logs;
}

export async function fetchAdminIntegrationStatusClient(
  user: User,
  probe = false,
): Promise<IntegrationStatusResponse> {
  return adminAuthedRequest<IntegrationStatusResponse>(
    user,
    `/api/admin/integration/status${probe ? "?probe=1" : ""}`,
    { method: "GET" },
  );
}

export async function fetchAdminFactionsClient(user: User) {
  const res = await adminAuthedRequest<{
    ok: true;
    factions: Array<import("./project-team").FactionRecord>;
  }>(user, "/api/admin/factions", { method: "GET" });
  return res.factions;
}

export async function saveAdminFactionClient(
  user: User,
  payload: {
    factionId?: string;
    name: string;
    code: string;
    type: import("./project-team").FactionRecord["type"];
    leaderName: string;
    recruiting: boolean;
    status: "active" | "frozen" | "archived";
    description: string;
    memberCount?: number;
  },
) {
  const res = await adminAuthedRequest<{
    ok: true;
    faction: import("./project-team").FactionRecord;
  }>(user, "/api/admin/factions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.faction;
}

export async function deleteAdminFactionClient(user: User, factionId: string) {
  return adminAuthedRequest(user, `/api/admin/factions/${encodeURIComponent(factionId)}`, {
    method: "DELETE",
  });
}

export async function fetchAdminAnnouncementsClient(user: User) {
  const res = await adminAuthedRequest<{
    ok: true;
    announcements: Array<import("./project-team").WebsiteAnnouncement>;
  }>(user, "/api/admin/announcements", { method: "GET" });
  return res.announcements;
}

export async function saveAdminAnnouncementClient(
  user: User,
  payload: {
    announcementId?: string;
    tag: string;
    title: string;
    content: string;
    published: boolean;
    pinned: boolean;
    audience?: "public" | "citizens" | "all";
  },
) {
  const res = await adminAuthedRequest<{
    ok: true;
    announcement: import("./project-team").WebsiteAnnouncement;
  }>(user, "/api/admin/announcements", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.announcement;
}

export async function deleteAdminAnnouncementClient(user: User, announcementId: string) {
  return adminAuthedRequest(
    user,
    `/api/admin/announcements/${encodeURIComponent(announcementId)}`,
    { method: "DELETE" },
  );
}

export async function fetchAdminEventsClient(user: User) {
  const res = await adminAuthedRequest<{
    ok: true;
    events: Array<{
      id: string;
      title: string;
      startsAt: string;
      location?: string;
      description: string;
      published: boolean;
      createdAt: string;
    }>;
  }>(user, "/api/admin/events", { method: "GET" });
  return res.events;
}

export async function saveAdminEventClient(
  user: User,
  payload: {
    eventId?: string;
    title: string;
    startsAt: string;
    location?: string;
    description: string;
    published: boolean;
  },
) {
  return adminAuthedRequest(user, "/api/admin/events", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminEventClient(user: User, eventId: string) {
  return adminAuthedRequest(user, `/api/admin/events/${encodeURIComponent(eventId)}`, {
    method: "DELETE",
  });
}
