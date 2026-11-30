// Shared types and validation schemas for Free City Project Team Dashboard (Modules A–K)
// and Community Governance extensions (Factions, Announcements, Events).

export type PlatformAccountSettingsDoc = {
  siteName: string;
  tagline: string;
  registrationOpen: boolean;
  requireEmailVerification: boolean;
  allowPasswordAuth: boolean;
  allowGoogleAuth: boolean;
  discordLinkingEnabled: boolean;
  discordInviteUrl: string;
  defaultMemberRole: string;
  emailNotificationsEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  securitySessionTimeoutHours: number;
  maxLoginWarnings: number;
  updatedAt: string;
  updatedBy: string;
};

export type PlatformSecretStatus = {
  paystackSecretConfigured: boolean;
  paystackPublicConfigured: boolean;
  discordBotTokenConfigured: boolean;
  gmailOAuthConfigured: boolean;
  geminiApiKeyConfigured: boolean;
  firebaseAdminConfigured: boolean;
  updatedAt: string | null;
};

export type ProjectTeamAccountRecord = {
  uid: string;
  email: string;
  fullName: string;
  username: string;
  emailVerified: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  accountStatus: "active" | "restricted" | "suspended" | "banned";
  restrictedFeatures: string[];
  citizenStatus: string;
  memberCategory: string;
  freeCityPlayerId: string | null;
  googleLinked: boolean;
  discordLinked: boolean;
  discordUserId: string | null;
  discordUsername: string | null;
  rbacRoleIds: string[];
  rbacRoleNames: string[];
  dashboards: string[];
  vipTierName: string | null;
};

export type BankWithdrawalRequest = {
  withdrawalId: string;
  requestedByUid: string;
  requestedByEmail: string;
  amountMinor: number;
  currency: string;
  destinationBank: string;
  accountName: string;
  accountNumberMasked: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "paid";
  reviewedByEmail?: string | null;
  reviewedAt?: string | null;
  reference: string;
  createdAt: string;
  updatedAt: string;
};

export type BankLedgerEntry = {
  entryId: string;
  direction: "incoming" | "outgoing";
  category: "payment" | "refund" | "withdrawal" | "adjustment";
  amountMinor: number;
  currency: string;
  reference: string;
  description: string;
  status: "verified" | "pending" | "reconciled";
  actorEmail: string;
  createdAt: string;
};

export type WebsitePageRecord = {
  pageId: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  published: boolean;
  showInNav: boolean;
  updatedAt: string;
  updatedBy: string;
};

export type WebsiteNavLink = {
  linkId: string;
  label: string;
  href: string;
  location: "header" | "footer";
  order: number;
  visible: boolean;
  external: boolean;
};

export type WebsiteAnnouncement = {
  announcementId: string;
  tag: string;
  title: string;
  content: string;
  ctaLabel?: string;
  ctaHref?: string;
  published: boolean;
  pinned: boolean;
  audience: "public" | "citizens" | "all";
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
};

export type WebsiteConfigDoc = {
  heroHeadline: string;
  heroSubheadline: string;
  heroCtaLabel: string;
  accentColor: string;
  themeMode: "obsidian" | "midnight" | "charcoal";
  footerNotice: string;
  pages: WebsitePageRecord[];
  navigation: WebsiteNavLink[];
  updatedAt: string;
  updatedBy: string;
};

export type ProjectRoadmapItem = {
  itemId: string;
  title: string;
  quarter: string;
  milestone: string;
  status: "planned" | "in_progress" | "completed" | "blocked";
  progressPct: number;
  ownerEmail: string;
  updatedAt: string;
};

export type ProjectTaskItem = {
  taskId: string;
  title: string;
  description: string;
  priority: "low" | "medium" | "high" | "critical";
  status: "todo" | "in_progress" | "review" | "done";
  assigneeUid?: string;
  assigneeEmail: string;
  dueDate?: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectBugReport = {
  bugId: string;
  title: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "triaged" | "fixing" | "resolved" | "closed";
  area: string;
  reporterEmail: string;
  assigneeEmail?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectFeatureRequest = {
  featureId: string;
  title: string;
  description: string;
  status: "proposed" | "planned" | "building" | "shipped" | "declined";
  votes: number;
  requesterEmail: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectReleaseRecord = {
  releaseId: string;
  version: string;
  title: string;
  notes: string;
  status: "draft" | "scheduled" | "released";
  releasedAt: string;
  createdByEmail: string;
};

export type ProjectInternalAnnouncement = {
  announcementId: string;
  title: string;
  message: string;
  createdByEmail: string;
  createdAt: string;
};

export type ProjectDocumentRecord = {
  docId: string;
  title: string;
  category: string;
  content: string;
  authorEmail: string;
  updatedAt: string;
};

export type StoreProductRecord = {
  productId: string;
  sku: string;
  name: string;
  category: "currency_pack" | "vip_tier" | "service" | "custom";
  priceMinor: number;
  currency: string;
  description: string;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
};

export type ProductPerformanceRow = {
  productId: string;
  name: string;
  category: string;
  unitsSold: number;
  revenueMinor: number;
  currency: string;
};

export type GameServiceHealth = {
  serviceId: string;
  name: string;
  status: "operational" | "degraded" | "maintenance" | "offline";
  notes: string;
};

export type GameOpsConfigDoc = {
  serverName: string;
  serverStatus: "online" | "maintenance" | "degraded" | "offline";
  activePlayers: number;
  maxPlayers: number;
  currentVersion: string;
  maintenanceBanner: string;
  services: GameServiceHealth[];
  updatedAt: string;
  updatedBy: string;
};

export type GameUpdateRecord = {
  updateId: string;
  version: string;
  title: string;
  summary: string;
  type: "patch" | "hotfix" | "season" | "maintenance";
  published: boolean;
  createdAt: string;
  createdByEmail: string;
};

export type SecurityAlertRecord = {
  alertId: string;
  severity: "critical" | "warning" | "info";
  category: string;
  title: string;
  detail: string;
  resolved: boolean;
  resolvedByEmail?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
};

export type FactionRecord = {
  factionId: string;
  name: string;
  code: string;
  type: "government" | "law_enforcement" | "medical" | "civilian" | "enterprise" | "syndicate";
  leaderUid?: string;
  leaderName: string;
  recruiting: boolean;
  status: "active" | "frozen" | "archived";
  description: string;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};

export type ProjectTeamOverviewPayload = {
  metrics: {
    totalAccounts: number;
    activeAccounts: number;
    suspendedAccounts: number;
    verifiedCitizens: number;
    totalRevenueMinor: number;
    availableBalanceMinor: number;
    totalTransactions: number;
    pendingPaymentsCount: number;
    pendingPaymentsMinor: number;
    pendingWithdrawalsCount: number;
    projectProgressPct: number;
    tasksOpen: number;
    tasksDone: number;
    openBugs: number;
    serverStatus: GameOpsConfigDoc["serverStatus"];
    maintenanceMode: boolean;
    unresolvedSecurityAlerts: number;
  };
  recentActivities: Array<{
    id: string;
    source: "rbac" | "admin" | "bank" | "project";
    action: string;
    actorEmail: string;
    summary: string;
    timestamp: string;
  }>;
  notifications: Array<{
    id: string;
    severity: "critical" | "warning" | "info";
    title: string;
    detail: string;
    moduleId: string;
  }>;
  systemStatus: {
    firebaseAdminConfigured: boolean;
    firestoreProjectId: string;
    firestoreDatabaseId: string;
    discordConfigured: boolean;
    paystackConfigured: boolean;
    emailConfigured: boolean;
  };
};
