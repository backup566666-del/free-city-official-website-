// Free City Administration Control Center — Shared RBAC, Types, and Navigation Schema.
// Used cleanly across server API enforcement and Administration Control Center UI.
import type { AccessibleProjectSummary } from "./projects";

export type AdminSectionId =
  | "overview"
  | "members"
  | "citizens"
  | "admins"
  | "moderation"
  | "discipline"
  | "payments"
  | "topups"
  | "requests"
  | "communications"
  | "reports"
  | "audit_logs"
  | "settings";

export type AdminRoleKey =
  "founder" | "head_administrator" | "finance_administrator" | "website_moderator";

export type AdminPermissionKey =
  | "overview.view"
  | "members.view"
  | "members.discipline"
  | "members.suspend"
  | "members.notes"
  | "members.restrict"
  | "citizens.view"
  | "citizens.manage"
  | "admins.view"
  | "admins.manage"
  | "admins.customize_permissions"
  | "moderation.view"
  | "moderation.act"
  | "moderation.manage_rules"
  | "discipline.view"
  | "discipline.issue"
  | "discipline.amend_revoke"
  | "payments.view"
  | "payments.refund"
  | "topups.view"
  | "topups.manage"
  | "requests.view"
  | "requests.resolve"
  | "communications.view"
  | "communications.send"
  | "communications.credentials"
  | "reports.view"
  | "reports.financial"
  | "reports.export"
  | "audit_logs.view"
  | "settings.view"
  | "settings.security";

export const ALL_ADMIN_PERMISSION_KEYS: readonly AdminPermissionKey[] = [
  "overview.view",
  "members.view",
  "members.discipline",
  "members.suspend",
  "members.notes",
  "members.restrict",
  "citizens.view",
  "citizens.manage",
  "admins.view",
  "admins.manage",
  "admins.customize_permissions",
  "moderation.view",
  "moderation.act",
  "moderation.manage_rules",
  "discipline.view",
  "discipline.issue",
  "discipline.amend_revoke",
  "payments.view",
  "payments.refund",
  "topups.view",
  "topups.manage",
  "requests.view",
  "requests.resolve",
  "communications.view",
  "communications.send",
  "communications.credentials",
  "reports.view",
  "reports.financial",
  "reports.export",
  "audit_logs.view",
  "settings.view",
  "settings.security",
] as const;

export const ADMIN_PERMISSION_META: Record<
  AdminPermissionKey,
  { label: string; group: string; sensitive?: boolean }
> = {
  "overview.view": { label: "View Administration Overview", group: "Workspace" },
  "members.view": { label: "View All Members Directory & Dossier", group: "Members" },
  "members.discipline": { label: "Manage Member Categories & Warnings", group: "Members" },
  "members.suspend": { label: "Suspend / Reinstate Accounts", group: "Members", sensitive: true },
  "members.notes": { label: "Add Internal Administrative Notes", group: "Members" },
  "members.restrict": { label: "Restrict Selected Website Features", group: "Members" },
  "citizens.view": { label: "View Verified Citizens Directory", group: "Citizens" },
  "citizens.manage": {
    label: "Verify / Revoke Citizens & Review Applications",
    group: "Citizens",
  },
  "admins.view": { label: "View Administrator Roster", group: "Administration" },
  "admins.manage": {
    label: "Appoint, Suspend & Revoke Administrators",
    group: "Administration",
    sensitive: true,
  },
  "admins.customize_permissions": {
    label: "Customize Granular Admin & Moderator Permissions",
    group: "Administration",
    sensitive: true,
  },
  "moderation.view": { label: "View Website Moderation Queues", group: "Moderation" },
  "moderation.act": { label: "Remove Violating Content & Action Reports", group: "Moderation" },
  "moderation.manage_rules": { label: "Configure Website Moderation Rules", group: "Moderation" },
  "discipline.view": { label: "View Disciplinary Center & History", group: "Discipline" },
  "discipline.issue": { label: "Issue Warnings, Strikes & Penalties", group: "Discipline" },
  "discipline.amend_revoke": {
    label: "Amend or Revoke Disciplinary Records",
    group: "Discipline",
    sensitive: true,
  },
  "payments.view": {
    label: "View Payments & Transaction Ledger",
    group: "Finance",
    sensitive: true,
  },
  "payments.refund": {
    label: "Initiate & Approve Paystack Refunds",
    group: "Finance",
    sensitive: true,
  },
  "topups.view": { label: "View 24h Top-Up Delivery Queue", group: "Top-Ups" },
  "topups.manage": { label: "Fulfill & Assign Top-Up Orders", group: "Top-Ups" },
  "requests.view": { label: "View Requests & Appeals Queue", group: "Requests" },
  "requests.resolve": { label: "Review & Resolve Requests / Appeals", group: "Requests" },
  "communications.view": { label: "View Official Email Logs & Templates", group: "Communications" },
  "communications.send": { label: "Send Official Transactional Emails", group: "Communications" },
  "communications.credentials": {
    label: "Configure Official Email / Gmail Credentials",
    group: "Communications",
    sensitive: true,
  },
  "reports.view": { label: "View Operational Reports & Analytics", group: "Analytics" },
  "reports.financial": {
    label: "View Financial Revenue & Refund Analytics",
    group: "Analytics",
    sensitive: true,
  },
  "reports.export": { label: "Export CSV / JSON Reports", group: "Analytics" },
  "audit_logs.view": { label: "View Immutable Administration Activity Logs", group: "Audit" },
  "settings.view": { label: "View Administration Settings", group: "Settings" },
  "settings.security": {
    label: "Manage Security & Credential Configuration",
    group: "Settings",
    sensitive: true,
  },
};

export const ADMIN_ROLE_LABELS: Record<AdminRoleKey, string> = {
  founder: "Founder & Super Administrator",
  head_administrator: "Head Administrator",
  finance_administrator: "Finance & Top-Up Administrator",
  website_moderator: "Website Moderator",
};

export const ADMIN_ROLE_PRESETS: Record<AdminRoleKey, readonly AdminPermissionKey[]> = {
  founder: [...ALL_ADMIN_PERMISSION_KEYS],
  head_administrator: [
    "overview.view",
    "members.view",
    "members.discipline",
    "members.suspend",
    "members.notes",
    "members.restrict",
    "citizens.view",
    "citizens.manage",
    "admins.view",
    "admins.manage",
    "moderation.view",
    "moderation.act",
    "moderation.manage_rules",
    "discipline.view",
    "discipline.issue",
    "discipline.amend_revoke",
    "payments.view",
    "topups.view",
    "topups.manage",
    "requests.view",
    "requests.resolve",
    "communications.view",
    "communications.send",
    "reports.view",
    "reports.export",
    "audit_logs.view",
    "settings.view",
  ],
  finance_administrator: [
    "overview.view",
    "members.view",
    "payments.view",
    "payments.refund",
    "topups.view",
    "topups.manage",
    "requests.view",
    "requests.resolve",
    "communications.view",
    "reports.view",
    "reports.financial",
    "reports.export",
    "audit_logs.view",
    "settings.view",
  ],
  // Website Moderators do NOT automatically receive payments, refunds, email credentials,
  // administrator appointments, security settings, or financial reports.
  website_moderator: [
    "overview.view",
    "members.view",
    "members.notes",
    "members.restrict",
    "citizens.view",
    "moderation.view",
    "moderation.act",
    "discipline.view",
    "discipline.issue",
    "requests.view",
    "requests.resolve",
  ],
};

export const ADMIN_SIDEBAR_SECTIONS: ReadonlyArray<{
  id: AdminSectionId;
  order: number;
  label: string;
  shortLabel: string;
  requiredAny: readonly AdminPermissionKey[];
}> = [
  {
    id: "overview",
    order: 1,
    label: "Overview",
    shortLabel: "Overview",
    requiredAny: ["overview.view"],
  },
  {
    id: "members",
    order: 2,
    label: "All Members",
    shortLabel: "Members",
    requiredAny: ["members.view"],
  },
  {
    id: "citizens",
    order: 3,
    label: "Citizens",
    shortLabel: "Citizens",
    requiredAny: ["citizens.view"],
  },
  {
    id: "admins",
    order: 4,
    label: "Administrator Management",
    shortLabel: "Admins",
    requiredAny: ["admins.view", "admins.manage"],
  },
  {
    id: "moderation",
    order: 5,
    label: "Website Moderation",
    shortLabel: "Moderation",
    requiredAny: ["moderation.view"],
  },
  {
    id: "discipline",
    order: 6,
    label: "Disciplinary Center",
    shortLabel: "Discipline",
    requiredAny: ["discipline.view"],
  },
  {
    id: "payments",
    order: 7,
    label: "Payments & Refunds",
    shortLabel: "Payments",
    requiredAny: ["payments.view", "payments.refund"],
  },
  {
    id: "topups",
    order: 8,
    label: "Top-Up Management",
    shortLabel: "Top-Ups",
    requiredAny: ["topups.view", "topups.manage"],
  },
  {
    id: "requests",
    order: 9,
    label: "Requests & Appeals",
    shortLabel: "Requests",
    requiredAny: ["requests.view"],
  },
  {
    id: "communications",
    order: 10,
    label: "Official Communications",
    shortLabel: "Comms",
    requiredAny: ["communications.view", "communications.send", "communications.credentials"],
  },
  {
    id: "reports",
    order: 11,
    label: "Reports & Analytics",
    shortLabel: "Reports",
    requiredAny: ["reports.view", "reports.financial"],
  },
  {
    id: "audit_logs",
    order: 12,
    label: "Activity Logs",
    shortLabel: "Activity Logs",
    requiredAny: ["audit_logs.view"],
  },
  {
    id: "settings",
    order: 13,
    label: "Administration Settings",
    shortLabel: "Settings",
    requiredAny: ["settings.view", "settings.security"],
  },
] as const;

export function isValidAdminRoleKey(value: unknown): value is AdminRoleKey {
  return (
    typeof value === "string" && Object.prototype.hasOwnProperty.call(ADMIN_ROLE_LABELS, value)
  );
}

export function isValidAdminPermissionKey(value: unknown): value is AdminPermissionKey {
  return (
    typeof value === "string" && ALL_ADMIN_PERMISSION_KEYS.includes(value as AdminPermissionKey)
  );
}

export function resolveEffectivePermissions(params: {
  role: AdminRoleKey;
  customAllow?: readonly AdminPermissionKey[] | undefined;
  customDeny?: readonly AdminPermissionKey[] | undefined;
  isDesignatedOwner?: boolean | undefined;
}): AdminPermissionKey[] {
  if (params.isDesignatedOwner || params.role === "founder") {
    return [...ALL_ADMIN_PERMISSION_KEYS];
  }
  const set = new Set<AdminPermissionKey>(ADMIN_ROLE_PRESETS[params.role] ?? []);
  for (const allowKey of params.customAllow ?? []) {
    if (isValidAdminPermissionKey(allowKey)) set.add(allowKey);
  }
  for (const denyKey of params.customDeny ?? []) {
    if (isValidAdminPermissionKey(denyKey)) set.delete(denyKey);
  }
  return ALL_ADMIN_PERMISSION_KEYS.filter((k) => set.has(k));
}

export function hasAdminPermission(
  permissions: readonly AdminPermissionKey[],
  key: AdminPermissionKey,
): boolean {
  return permissions.includes(key);
}

export function getVisibleAdminSections(
  permissions: readonly AdminPermissionKey[],
): Array<(typeof ADMIN_SIDEBAR_SECTIONS)[number]> {
  return ADMIN_SIDEBAR_SECTIONS.filter((sec) =>
    sec.requiredAny.some((perm) => permissions.includes(perm)),
  );
}

export type AdminPresenceStatus = "online" | "busy" | "offline";
export type AdminAccountStatus = "active" | "suspended" | "revoked";

export type AdminRosterRecord = {
  uid: string;
  projectId?: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  role: AdminRoleKey;
  customAllowPermissions: AdminPermissionKey[];
  customDenyPermissions: AdminPermissionKey[];
  status: AdminAccountStatus;
  presenceStatus: AdminPresenceStatus;
  appointedByUid: string;
  appointedByEmail: string;
  appointedAt: string;
  lastLoginAt?: string;
  notes?: string;
  updatedAt: string;
};

export type AdminCallerContext = {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isDesignatedOwner: boolean;
  isProjectOwner?: boolean;
  projectId?: string;
  projectName?: string;
  accessibleProjects?: AccessibleProjectSummary[];
  isAuthorizedAdmin: boolean;
  role: AdminRoleKey;
  roleLabel: string;
  status: AdminAccountStatus;
  presenceStatus: AdminPresenceStatus;
  permissions: AdminPermissionKey[];
  visibleSections: AdminSectionId[];
  appointedAt: string | null;
  lastLoginAt: string | null;
};

export type MemberCategory = "website_member" | "verified_citizen" | "vip_supporter" | "staff";
export type CitizenStatus = "none" | "pending" | "verified_citizen" | "revoked";
export type MemberAccountStatus = "active" | "restricted" | "suspended" | "banned";
export type DisciplinaryStanding =
  "clear" | "warned" | "strike_1" | "strike_2" | "strike_3" | "suspended" | "banned";

export const RESTRICTED_FEATURE_OPTIONS = [
  { id: "character_applications", label: "Character Applications" },
  { id: "community_posting", label: "Community Posts & Comments" },
  { id: "topup_checkout", label: "Top-Up & Store Checkout" },
  { id: "ai_assistant", label: "FREE CITY AI Assistant" },
  { id: "support_submissions", label: "New Support Requests" },
] as const;

export type MemberGovernanceRecord = {
  userId: string;
  projectId?: string;
  username?: string;
  inGameId?: string;
  memberCategory: MemberCategory;
  citizenStatus: CitizenStatus;
  citizenVerifiedAt?: string;
  citizenVerifiedBy?: string;
  factionOrDepartment?: string;
  accountStatus: MemberAccountStatus;
  restrictedFeatures: string[];
  disciplinaryStatus: DisciplinaryStanding;
  suspendedUntil?: string | null;
  lastActiveAt?: string;
  updatedAt: string;
  updatedBy?: string;
};

export type EnrichedMemberSummary = {
  uid: string;
  email: string;
  fullName: string;
  username: string;
  avatarUrl: string | null;
  freeCityPlayerId: string | null;
  discordUserId: string | null;
  discordUsername: string | null;
  inGameId: string | null;
  memberCategory: MemberCategory;
  citizenStatus: CitizenStatus;
  factionOrDepartment: string | null;
  roleId: string;
  roleLabel: string;
  adminRole: AdminRoleKey | null;
  registrationDate: string;
  accountStatus: MemberAccountStatus;
  restrictedFeatures: string[];
  disciplinaryStatus: DisciplinaryStanding;
  guildStatus: string;
  vipTierName: string | null;
  totalSpentMinor: number;
  warningsAndStrikesCount: number;
};

export type DisciplinaryActionType =
  | "verbal_warning"
  | "written_warning"
  | "strike_1"
  | "strike_2"
  | "strike_3"
  | "temp_suspension"
  | "permanent_ban"
  | "custom_penalty";

export const DISCIPLINARY_ACTION_LABELS: Record<DisciplinaryActionType, string> = {
  verbal_warning: "Verbal Warning",
  written_warning: "Written Warning",
  strike_1: "First Strike",
  strike_2: "Second Strike",
  strike_3: "Third Strike",
  temp_suspension: "Temporary Suspension",
  permanent_ban: "Permanent Ban",
  custom_penalty: "Custom Penalty",
};

export type DisciplinaryStatus = "active" | "amended" | "revoked" | "expired";
export type AppealStatus = "none" | "submitted" | "under_review" | "approved" | "rejected";

export type DisciplinaryNotificationDispatch = {
  websiteNotified: boolean;
  discordDmStatus: string;
  emailStatus: string;
  dispatchedAt: string;
};

export type DisciplinaryRecord = {
  recordId: string;
  projectId?: string;
  targetUid: string;
  targetDisplayName: string;
  targetEmail: string;
  targetFreeCityPlayerId?: string;
  actionType: DisciplinaryActionType;
  reason: string;
  evidenceOrNotes: string;
  durationHours?: number | null;
  expiresAt?: string | null;
  customPenaltyLabel?: string;
  issuingAdminUid: string;
  issuingAdminEmail: string;
  issuingAdminRole: string;
  status: DisciplinaryStatus;
  appealStatus: AppealStatus;
  amendmentReason?: string;
  amendedByUid?: string;
  amendedAt?: string;
  notificationDispatch?: DisciplinaryNotificationDispatch;
  createdAt: string;
  updatedAt: string;
};

export type ModerationQueueStatus =
  "new" | "under_review" | "action_taken" | "resolved" | "appealed";

export type ModerationTargetType = "post" | "comment" | "account";

export type ModerationReport = {
  reportId: string;
  projectId?: string;
  targetType: ModerationTargetType;
  targetId: string;
  targetUid?: string;
  targetAuthorName: string;
  contentSnippet: string;
  category: string;
  reason: string;
  reporterUid: string;
  reporterName: string;
  queueStatus: ModerationQueueStatus;
  assignedModeratorUid?: string;
  assignedModeratorEmail?: string;
  contentRemoved: boolean;
  actionSummary?: string;
  responseToReporter?: string;
  appealNote?: string;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type AdminRequestCategory =
  | "admin_request"
  | "permission_request"
  | "refund_request"
  | "member_appeal"
  | "moderation_appeal"
  | "account_restoration"
  | "technical_request"
  | "website_improvement";

export type AdminRequestStatus = "pending" | "under_review" | "approved" | "rejected";

export type AdminRequestItem = {
  requestId: string;
  projectId?: string;
  category: AdminRequestCategory;
  title: string;
  details: string;
  attachmentNames?: string[];
  requesterUid: string;
  requesterEmail: string;
  requesterName: string;
  targetUid?: string;
  relatedReference?: string;
  requestedPermission?: AdminPermissionKey;
  status: AdminRequestStatus;
  reviewerUid?: string;
  reviewerEmail?: string;
  decisionNote?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type MemberAdminNote = {
  noteId: string;
  projectId?: string;
  targetUid: string;
  authorUid: string;
  authorEmail: string;
  authorRole: string;
  category: "general" | "moderation" | "finance" | "citizenship";
  content: string;
  createdAt: string;
};

export type MemberNotification = {
  notificationId: string;
  projectId?: string;
  userId: string;
  kind: "disciplinary" | "appeal" | "citizen" | "refund" | "admin_notice" | "system";
  title: string;
  message: string;
  relatedId?: string;
  read: boolean;
  createdAt: string;
};

export type CommunicationTemplate = {
  templateId: string;
  projectId?: string;
  name: string;
  category: "disciplinary" | "receipt" | "appeal" | "citizen" | "announcement";
  subject: string;
  bodyText: string;
  updatedBy: string;
  updatedAt: string;
};

export type CommunicationLog = {
  commId: string;
  projectId?: string;
  recipientEmail: string;
  recipientUid?: string;
  subject: string;
  category: string;
  transport: "gmail_api" | "resend" | "webhook" | "unconfigured";
  status: "sent" | "failed" | "pending_config";
  error?: string;
  sentByUid: string;
  sentByEmail: string;
  sentAt: string;
};

export type EmailTransportStatus = {
  gmailConfigured: boolean;
  gmailFromEmail: string | null;
  gmailClientConfigured: boolean;
  gmailRefreshTokenConfigured: boolean;
  resendConfigured: boolean;
  webhookConfigured: boolean;
  activeProvider: "gmail_api" | "resend" | "webhook" | "none";
  persistenceMode: "firestore" | "runtime_memory";
  updatedAt: string | null;
  updatedBy: string | null;
};

export type AdminAuditLogRecord = {
  logId: string;
  projectId?: string;
  source: "admin_control" | "topup_ledger";
  action: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  targetUid?: string;
  targetLabel?: string;
  referenceId?: string;
  previousState?: string;
  newState?: string;
  result: "success" | "denied" | "failed";
  summary: string;
  performedAt: string;
};

export type MemberFullDossier = {
  summary: EnrichedMemberSummary;
  accountInfo: {
    uid: string;
    email: string;
    aboutMe: string;
    bannerTheme: string;
    createdAt: string;
    updatedAt: string;
    lastActiveAt: string | null;
    accountStatus: MemberAccountStatus;
    restrictedFeatures: string[];
    suspendedUntil: string | null;
  };
  discordInfo: {
    linked: boolean;
    discordUserId: string | null;
    freeCityPlayerId: string | null;
    username: string | null;
    globalName: string | null;
    guildStatus: string;
    guildPending: boolean;
    roles: string[];
    level: number | null;
    xp: number | null;
    messageCount: number | null;
    botSyncStatus: string | null;
    botSyncedAt: string | null;
  };
  rolesAndMembership: {
    roleId: string;
    roleLabel: string;
    memberCategory: MemberCategory;
    citizenStatus: CitizenStatus;
    citizenVerifiedAt: string | null;
    factionOrDepartment: string | null;
    vipTierName: string | null;
    vipStatus: string | null;
    vipExpiresAt: string | null;
    awardedBadges: Array<{ badgeId: string; awardedAt: string; reason?: string }>;
  };
  disciplinaryHistory: DisciplinaryRecord[];
  paymentHistory: {
    transactions: Array<{
      reference: string;
      orderId?: string;
      packageName?: string;
      amountMinor: number;
      currency: string;
      status: string;
      orderDeliveryStatus?: string;
      createdAt: string;
      verifiedAt?: string;
      refundedAt?: string;
    }>;
    totalSpentMinor: number;
  };
  supportHistory: {
    applications: Array<{
      id: string;
      characterName: string;
      discordHandle: string;
      status: string;
      createdAt: string;
    }>;
    requests: AdminRequestItem[];
    moderationReports: ModerationReport[];
  };
  adminNotes: MemberAdminNote[];
  accountActivity: AdminAuditLogRecord[];
};

export type AdminReportSnapshot = {
  generatedAt: string;
  from: string | null;
  to: string | null;
  metrics: {
    totalMembers: number;
    verifiedCitizens: number;
    pendingCitizenApplications: number;
    activeAdministrators: number;
    activeModerators: number;
    suspendedOrBannedAccounts: number;
    disciplinaryActionsTotal: number;
    activeWarningsAndStrikes: number;
    moderationReportsReceived: number;
    moderationReportsResolved: number;
    paymentsSuccessfulCount: number;
    totalRevenueMinorByCurrency: Record<string, number>;
    refundsProcessedCount: number;
    pendingTopUpsCount: number;
    completedTopUpsCount: number;
  };
};

export function serializeReportToCsv(report: AdminReportSnapshot): string {
  const rows: Array<[string, string | number]> = [
    ["Generated At", report.generatedAt],
    ["Window Start", report.from ?? "All Time"],
    ["Window End", report.to ?? "Now"],
    ["Total Registered Members", report.metrics.totalMembers],
    ["Verified In-Game Citizens", report.metrics.verifiedCitizens],
    ["Pending Citizen Applications", report.metrics.pendingCitizenApplications],
    ["Active Administrators", report.metrics.activeAdministrators],
    ["Active Website Moderators", report.metrics.activeModerators],
    ["Suspended or Banned Accounts", report.metrics.suspendedOrBannedAccounts],
    ["Total Disciplinary Actions", report.metrics.disciplinaryActionsTotal],
    ["Active Warnings & Strikes", report.metrics.activeWarningsAndStrikes],
    ["Moderation Reports Received", report.metrics.moderationReportsReceived],
    ["Moderation Reports Resolved", report.metrics.moderationReportsResolved],
    ["Successful Payments Count", report.metrics.paymentsSuccessfulCount],
    ["Refunds Processed Count", report.metrics.refundsProcessedCount],
    ["Pending Top-Up Orders", report.metrics.pendingTopUpsCount],
    ["Completed Top-Up Orders", report.metrics.completedTopUpsCount],
  ];
  for (const [currency, totalMinor] of Object.entries(report.metrics.totalRevenueMinorByCurrency)) {
    rows.push([`Revenue (${currency} major)`, (totalMinor / 100).toFixed(2)]);
  }
  const escapeCsv = (val: string | number) => {
    const str = String(val);
    return /[",\n]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
  };
  return ["Metric,Value", ...rows.map(([k, v]) => `${escapeCsv(k)},${escapeCsv(v)}`)].join("\n");
}
