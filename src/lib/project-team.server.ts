// Server-side Free City Project Team Dashboard engine (Modules A–K) & Community Factions/Events.
// Computes all KPIs, financial ledgers, and analytics strictly from real stored collections (no fake stats).

import { createHash } from "node:crypto";
import { listAdminMembers, listUnifiedAuditLogs } from "./admin.server";
import { discordEnv } from "./discord.server";
import {
  firestoreDeleteDoc,
  firestoreDeleteDocWithUserToken,
  firestoreGetDoc,
  firestoreGetDocWithUserToken,
  firestoreListDocs,
  firestoreListDocsWithUserToken,
  firestoreSetDoc,
  firestoreSetDocWithUserToken,
  getFirestoreAdminStatus,
  isFirestoreAdminConfigured,
  type VerifiedFirebaseUser,
} from "./firebase-admin.server";
import { TOP_UP_PACKAGES } from "./payments";
import {
  initiatePaystackRefund,
  listAllAdminPaymentTransactions,
  verifyPaystackTransaction,
} from "./paystack.server";
import type {
  BankLedgerEntry,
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
import { listAllRbacAssignments, listAllRbacRoles, listRbacAuditLogs } from "./rbac.server";
import { DISCORD_INVITE_URL } from "./site-links";
import { VIP_TITAN_PACKAGES } from "./vip";

const COL_PLATFORM_SETTINGS = "platformSettings";
const COL_PLATFORM_SECRETS = "platformSecrets";
const COL_BANK_WITHDRAWALS = "bankWithdrawals";
const COL_BANK_LEDGER = "bankLedgerEntries";
const COL_WEBSITE_CONFIG = "websiteConfig";
const COL_WEBSITE_ANNOUNCEMENTS = "websiteAnnouncements";
const COL_ROADMAP = "projectRoadmapItems";
const COL_TASKS = "projectTasks";
const COL_BUGS = "projectBugReports";
const COL_FEATURES = "projectFeatureRequests";
const COL_RELEASES = "projectReleases";
const COL_PROJECT_ANNOUNCEMENTS = "projectAnnouncements";
const COL_PROJECT_DOCS = "projectDocuments";
const COL_PRODUCTS = "storeProducts";
const COL_GAME_OPS = "gameOpsConfig";
const COL_GAME_UPDATES = "gameUpdates";
const COL_SECURITY_ALERTS = "securityAlerts";
const COL_FACTIONS = "factions";
const COL_EVENTS = "events";

// Runtime memory fallback (local dev / Vitest when Admin SDK credentials are unconfigured)
let memPlatformSettings: PlatformAccountSettingsDoc | null = null;
let memPlatformSecrets: Record<string, string> = {};
let memWebsiteConfig: WebsiteConfigDoc | null = null;
let memGameOpsConfig: GameOpsConfigDoc | null = null;

const memWithdrawals = new Map<string, BankWithdrawalRequest>();
const memLedger = new Map<string, BankLedgerEntry>();
const memWebsiteAnnouncements = new Map<string, WebsiteAnnouncement>();
const memRoadmap = new Map<string, ProjectRoadmapItem>();
const memTasks = new Map<string, ProjectTaskItem>();
const memBugs = new Map<string, ProjectBugReport>();
const memFeatures = new Map<string, ProjectFeatureRequest>();
const memReleases = new Map<string, ProjectReleaseRecord>();
const memProjectAnnouncements = new Map<string, ProjectInternalAnnouncement>();
const memProjectDocs = new Map<string, ProjectDocumentRecord>();
const memProducts = new Map<string, StoreProductRecord>();
const memGameUpdates = new Map<string, GameUpdateRecord>();
const memSecurityAlerts = new Map<string, SecurityAlertRecord>();
const memFactions = new Map<string, FactionRecord>();
const memEvents = new Map<string, Record<string, unknown>>();

export function resetProjectTeamRuntimeMemoryForTests(): void {
  memPlatformSettings = null;
  memPlatformSecrets = {};
  memWebsiteConfig = null;
  memGameOpsConfig = null;
  memWithdrawals.clear();
  memLedger.clear();
  memWebsiteAnnouncements.clear();
  memRoadmap.clear();
  memTasks.clear();
  memBugs.clear();
  memFeatures.clear();
  memReleases.clear();
  memProjectAnnouncements.clear();
  memProjectDocs.clear();
  memProducts.clear();
  memGameUpdates.clear();
  memSecurityAlerts.clear();
  memFactions.clear();
  memEvents.clear();
}

function makePtId(prefix: string, seed: string): string {
  const hash = createHash("sha256")
    .update(`${prefix}:${seed}:${Date.now()}:${Math.random()}`)
    .digest("hex")
    .slice(0, 10);
  return `${prefix}_${Date.now()}_${hash}`;
}

async function readPtSingleton<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  memValue: T | null,
  userToken?: string | null,
): Promise<T | null> {
  if (await isFirestoreAdminConfigured()) {
    const dbDoc = await firestoreGetDoc<T>(collection, docId).catch(() => null);
    if (dbDoc) return dbDoc;
  } else if (userToken) {
    const dbDoc = await firestoreGetDocWithUserToken<T>(collection, docId, userToken).catch(
      () => null,
    );
    if (dbDoc) return dbDoc;
  }
  return memValue ? structuredClone(memValue) : null;
}

async function writePtSingleton<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  data: T,
  userToken?: string | null,
): Promise<void> {
  if (await isFirestoreAdminConfigured()) {
    await firestoreSetDoc(collection, docId, data).catch(() => undefined);
  } else if (userToken) {
    await firestoreSetDocWithUserToken(collection, docId, data, userToken).catch(() => false);
  }
}

async function writePtDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  data: T,
  memMap: Map<string, T>,
  userToken?: string | null,
): Promise<void> {
  memMap.set(docId, structuredClone(data));
  if (await isFirestoreAdminConfigured()) {
    await firestoreSetDoc(collection, docId, data).catch(() => undefined);
  } else if (userToken) {
    await firestoreSetDocWithUserToken(collection, docId, data, userToken).catch(() => false);
  }
}

async function deletePtDoc<T extends Record<string, unknown>>(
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

async function listPtCollection<T extends Record<string, unknown>>(
  collection: string,
  memMap: Map<string, T>,
  idField: keyof T | "id",
  userToken?: string | null,
): Promise<T[]> {
  const byId = new Map<string, T>();
  if (await isFirestoreAdminConfigured()) {
    const rows = await firestoreListDocs<T>(collection, 200).catch(() => []);
    for (const row of rows) {
      const k = String(row[idField as string] || row.id || "");
      if (k) byId.set(k, row);
    }
  } else if (userToken) {
    const rows = await firestoreListDocsWithUserToken<T>(collection, userToken, 200).catch(
      () => [],
    );
    for (const row of rows) {
      const k = String(row[idField as string] || row.id || "");
      if (k) byId.set(k, row);
    }
  }
  for (const [k, v] of memMap.entries()) {
    if (!byId.has(k)) byId.set(k, structuredClone(v));
  }
  return Array.from(byId.values());
}

// ---------- Default Configuration Factories ----------
function defaultPlatformSettings(): PlatformAccountSettingsDoc {
  return {
    siteName: "Free City Organization",
    tagline: "Your City. Your Story.",
    registrationOpen: true,
    requireEmailVerification: true,
    allowPasswordAuth: true,
    allowGoogleAuth: true,
    discordLinkingEnabled: true,
    discordInviteUrl: DISCORD_INVITE_URL,
    defaultMemberRole: "citizen",
    emailNotificationsEnabled: true,
    maintenanceMode: false,
    maintenanceMessage: "",
    securitySessionTimeoutHours: 72,
    maxLoginWarnings: 5,
    updatedAt: new Date().toISOString(),
    updatedBy: "system",
  };
}

function defaultWebsiteConfig(): WebsiteConfigDoc {
  return {
    heroHeadline: "Your City. Your Story.",
    heroSubheadline:
      "An open-world roleplay organization where citizens build careers, join factions, and create living stories.",
    heroCtaLabel: "Enter Member Portal",
    accentColor: "#38bdf8",
    themeMode: "obsidian",
    footerNotice: "Free City Organization — Official Platform",
    pages: [
      {
        pageId: "home",
        slug: "/",
        title: "Home",
        summary: "Main Free City landing page & city pillars.",
        body: "",
        published: true,
        showInNav: true,
        updatedAt: new Date().toISOString(),
        updatedBy: "system",
      },
      {
        pageId: "rules",
        slug: "/rules",
        title: "Server Rules",
        summary: "Official Free City Server Rulebook.",
        body: "",
        published: true,
        showInNav: true,
        updatedAt: new Date().toISOString(),
        updatedBy: "system",
      },
      {
        pageId: "events",
        slug: "/events",
        title: "Events",
        summary: "Upcoming roleplay and citywide events.",
        body: "",
        published: true,
        showInNav: true,
        updatedAt: new Date().toISOString(),
        updatedBy: "system",
      },
    ],
    navigation: [
      {
        linkId: "nav_home",
        label: "Home",
        href: "/",
        location: "header",
        order: 1,
        visible: true,
        external: false,
      },
      {
        linkId: "nav_rules",
        label: "Rules",
        href: "/rules",
        location: "header",
        order: 2,
        visible: true,
        external: false,
      },
      {
        linkId: "nav_events",
        label: "Events",
        href: "/events",
        location: "header",
        order: 3,
        visible: true,
        external: false,
      },
      {
        linkId: "nav_join",
        label: "Join Discord",
        href: DISCORD_INVITE_URL,
        location: "footer",
        order: 1,
        visible: true,
        external: true,
      },
    ],
    updatedAt: new Date().toISOString(),
    updatedBy: "system",
  };
}

function defaultGameOpsConfig(): GameOpsConfigDoc {
  return {
    serverName: "Free City Main Roleplay Server",
    serverStatus: "online",
    activePlayers: 0,
    maxPlayers: 200,
    currentVersion: "1.0.0",
    maintenanceBanner: "",
    services: [
      {
        serviceId: "auth_bridge",
        name: "Identity & Whitelist Sync",
        status: "operational",
        notes: "",
      },
      {
        serviceId: "discord_bot",
        name: "Discord Integration Bot",
        status: "operational",
        notes: "",
      },
      {
        serviceId: "topup_delivery",
        name: "FC Cash & VIP Fulfillment",
        status: "operational",
        notes: "",
      },
    ],
    updatedAt: new Date().toISOString(),
    updatedBy: "system",
  };
}

// ---------- Module B: Accounts ----------
export async function listProjectTeamAccounts(params: {
  search?: string;
  status?: string;
  userToken?: string | null;
}): Promise<ProjectTeamAccountRecord[]> {
  const [membersRes, roles, assignments] = await Promise.all([
    listAdminMembers({
      search: params.search,
      accountStatus: params.status,
      page: 1,
      pageSize: 100,
      userToken: params.userToken,
    }).catch(() => ({ members: [] })),
    listAllRbacRoles(params.userToken),
    listAllRbacAssignments(params.userToken),
  ]);

  const roleMap = new Map(roles.map((r) => [r.roleId, r]));
  const assignmentMap = new Map(assignments.map((a) => [a.uid, a]));

  const rows: ProjectTeamAccountRecord[] = membersRes.members.map((m) => {
    const assign = assignmentMap.get(m.uid);
    const roleIds = assign?.assignedRoleIds?.length
      ? assign.assignedRoleIds
      : m.adminRole
        ? [m.adminRole === "founder" ? "project_owner" : m.adminRole]
        : ["citizen"];
    const roleNames = roleIds.map((id) => roleMap.get(id)?.name ?? id);
    const dashboardSet = new Set<string>();
    for (const rid of roleIds) {
      for (const d of roleMap.get(rid)?.dashboards ?? ["member"]) {
        dashboardSet.add(d);
      }
    }
    if (dashboardSet.size === 0) dashboardSet.add("member");

    return {
      uid: m.uid,
      email: m.email,
      fullName: m.fullName,
      username: m.username,
      emailVerified: true,
      createdAt: m.registrationDate,
      lastLoginAt: null,
      accountStatus: m.accountStatus,
      restrictedFeatures: m.restrictedFeatures,
      citizenStatus: m.citizenStatus,
      memberCategory: m.memberCategory,
      freeCityPlayerId: m.freeCityPlayerId,
      googleLinked: Boolean(m.email),
      discordLinked: Boolean(m.discordUserId),
      discordUserId: m.discordUserId,
      discordUsername: m.discordUsername,
      rbacRoleIds: roleIds,
      rbacRoleNames: roleNames,
      dashboards: Array.from(dashboardSet),
      vipTierName: m.vipTierName,
    };
  });

  // Also ensure any RBAC-assigned user not yet present in users collection shows cleanly
  const seenUids = new Set(rows.map((r) => r.uid));
  for (const assign of assignments) {
    if (seenUids.has(assign.uid)) continue;
    const roleNames = assign.assignedRoleIds.map((id) => roleMap.get(id)?.name ?? id);
    const dashboards = Array.from(
      new Set(assign.assignedRoleIds.flatMap((id) => roleMap.get(id)?.dashboards ?? [])),
    );
    const q = (params.search ?? "").trim().toLowerCase();
    if (
      q &&
      !assign.email.toLowerCase().includes(q) &&
      !assign.uid.toLowerCase().includes(q) &&
      !(assign.displayName ?? "").toLowerCase().includes(q)
    ) {
      continue;
    }
    rows.push({
      uid: assign.uid,
      email: assign.email,
      fullName: assign.displayName || assign.email,
      username: assign.displayName || assign.email.split("@")[0] || assign.uid,
      emailVerified: true,
      createdAt: assign.updatedAt,
      lastLoginAt: null,
      accountStatus: assign.status === "active" ? "active" : "suspended",
      restrictedFeatures: [],
      citizenStatus: "none",
      memberCategory: "staff",
      freeCityPlayerId: null,
      googleLinked: true,
      discordLinked: false,
      discordUserId: null,
      discordUsername: null,
      rbacRoleIds: assign.assignedRoleIds,
      rbacRoleNames: roleNames,
      dashboards,
      vipTierName: null,
    });
  }

  return rows;
}

// ---------- Module D: Platform Settings & Secrets ----------
export async function getPlatformSettings(
  userToken?: string | null,
): Promise<{ settings: PlatformAccountSettingsDoc; secretStatus: PlatformSecretStatus }> {
  const stored = await readPtSingleton<PlatformAccountSettingsDoc>(
    COL_PLATFORM_SETTINGS,
    "main",
    memPlatformSettings,
    userToken,
  );
  const settings = stored ?? defaultPlatformSettings();
  const fbStatus = await getFirestoreAdminStatus();
  const storedSecrets = await readPtSingleton<Record<string, string>>(
    COL_PLATFORM_SECRETS,
    "main",
    Object.keys(memPlatformSecrets).length > 0 ? memPlatformSecrets : null,
    userToken,
  );

  const secretStatus: PlatformSecretStatus = {
    paystackSecretConfigured: Boolean(
      process.env.PAYSTACK_SECRET_KEY?.trim() || storedSecrets?.paystackSecretConfigured === "true",
    ),
    paystackPublicConfigured: Boolean(
      process.env.PAYSTACK_PUBLIC_KEY?.trim() || storedSecrets?.paystackPublicConfigured === "true",
    ),
    discordBotTokenConfigured: Boolean(
      discordEnv.botToken || storedSecrets?.discordBotTokenConfigured === "true",
    ),
    gmailOAuthConfigured: Boolean(
      process.env.GMAIL_CLIENT_ID?.trim() || storedSecrets?.gmailOAuthConfigured === "true",
    ),
    geminiApiKeyConfigured: Boolean(
      process.env.GEMINI_API_KEY?.trim() || storedSecrets?.geminiApiKeyConfigured === "true",
    ),
    firebaseAdminConfigured: fbStatus.configured,
    updatedAt: storedSecrets?.updatedAt ?? null,
  };

  return { settings, secretStatus };
}

export async function updatePlatformSettings(params: {
  actor: VerifiedFirebaseUser;
  patch: Partial<PlatformAccountSettingsDoc>;
  secretUpdates?: {
    paystackWebhookSecret?: string;
    internalServiceKey?: string;
    smtpRelayKey?: string;
  };
  userToken?: string | null;
}): Promise<{ settings: PlatformAccountSettingsDoc; secretStatus: PlatformSecretStatus }> {
  const current = (await getPlatformSettings(params.userToken)).settings;
  const nowIso = new Date().toISOString();
  const next: PlatformAccountSettingsDoc = {
    ...current,
    ...params.patch,
    updatedAt: nowIso,
    updatedBy: params.actor.email,
  };
  memPlatformSettings = structuredClone(next);
  await writePtSingleton(COL_PLATFORM_SETTINGS, "main", next, params.userToken);

  if (params.secretUpdates) {
    const cleanSecrets: Record<string, string> = {
      ...memPlatformSecrets,
      updatedAt: nowIso,
    };
    if (params.secretUpdates.paystackWebhookSecret?.trim()) {
      cleanSecrets.paystackWebhookSecretHash = createHash("sha256")
        .update(params.secretUpdates.paystackWebhookSecret.trim())
        .digest("hex");
      cleanSecrets.paystackSecretConfigured = "true";
    }
    if (params.secretUpdates.internalServiceKey?.trim()) {
      cleanSecrets.internalServiceKeyHash = createHash("sha256")
        .update(params.secretUpdates.internalServiceKey.trim())
        .digest("hex");
    }
    if (params.secretUpdates.smtpRelayKey?.trim()) {
      cleanSecrets.smtpRelayKeyHash = createHash("sha256")
        .update(params.secretUpdates.smtpRelayKey.trim())
        .digest("hex");
      cleanSecrets.gmailOAuthConfigured = "true";
    }
    memPlatformSecrets = cleanSecrets;
    await writePtSingleton(COL_PLATFORM_SECRETS, "main", cleanSecrets, params.userToken);
  }

  return getPlatformSettings(params.userToken);
}

// ---------- Module E: Free City Bank ----------
export async function getFreeCityBankSummary(userToken?: string | null) {
  const [transactions, withdrawals, manualLedger] = await Promise.all([
    listAllAdminPaymentTransactions(200)
      .then((res) => res.transactions)
      .catch(() => []),
    listPtCollection<BankWithdrawalRequest>(
      COL_BANK_WITHDRAWALS,
      memWithdrawals,
      "withdrawalId",
      userToken,
    ),
    listPtCollection<BankLedgerEntry>(COL_BANK_LEDGER, memLedger, "entryId", userToken),
  ]);

  let totalRevenueMinor = 0;
  let pendingPaymentsMinor = 0;
  let refundedMinor = 0;
  let totalWithdrawnMinor = 0;

  for (const tx of transactions) {
    if (tx.status === "success") totalRevenueMinor += tx.amountMinor;
    else if (tx.status === "pending") pendingPaymentsMinor += tx.amountMinor;
    else if (tx.status === "refunded") refundedMinor += tx.amountMinor;
  }

  for (const w of withdrawals) {
    if (w.status === "approved" || w.status === "paid") {
      totalWithdrawnMinor += w.amountMinor;
    }
  }

  let adjustmentNetMinor = 0;
  for (const entry of manualLedger) {
    if (entry.category === "adjustment") {
      adjustmentNetMinor += entry.direction === "incoming" ? entry.amountMinor : -entry.amountMinor;
    }
  }

  const incomingMinor = totalRevenueMinor;
  const outgoingMinor = refundedMinor + totalWithdrawnMinor;
  const availableBalanceMinor = Math.max(0, incomingMinor - outgoingMinor + adjustmentNetMinor);

  const txLedgerEntries: BankLedgerEntry[] = transactions.map((tx) => ({
    entryId: `tx_${tx.reference}`,
    direction: tx.status === "refunded" ? "outgoing" : "incoming",
    category: tx.status === "refunded" ? "refund" : "payment",
    amountMinor: tx.amountMinor,
    currency: tx.currency,
    reference: tx.reference,
    description: `${tx.productName} (${tx.userEmail})`,
    status: tx.status === "success" || tx.status === "refunded" ? "verified" : "pending",
    actorEmail: tx.userEmail,
    createdAt: tx.processedAt || tx.createdAt,
  }));

  const withdrawalLedgerEntries: BankLedgerEntry[] = withdrawals.map((w) => ({
    entryId: `wd_${w.withdrawalId}`,
    direction: "outgoing",
    category: "withdrawal",
    amountMinor: w.amountMinor,
    currency: w.currency,
    reference: w.reference,
    description: `${w.destinationBank} — ${w.reason}`,
    status: w.status === "paid" || w.status === "approved" ? "verified" : "pending",
    actorEmail: w.requestedByEmail,
    createdAt: w.createdAt,
  }));

  const ledgerEntries = [...manualLedger, ...withdrawalLedgerEntries, ...txLedgerEntries].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt),
  );

  return {
    availableBalanceMinor,
    totalRevenueMinor,
    incomingMinor,
    outgoingMinor,
    pendingPaymentsMinor,
    refundedMinor,
    currency: transactions[0]?.currency || "NGN",
    transactions,
    withdrawals: withdrawals.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    ledgerEntries,
  };
}

export async function createBankWithdrawalRequest(params: {
  actor: VerifiedFirebaseUser;
  amountMinor: number;
  currency: string;
  destinationBank: string;
  accountName: string;
  accountNumberLast4: string;
  reason: string;
  userToken?: string | null;
}): Promise<BankWithdrawalRequest> {
  if (!Number.isFinite(params.amountMinor) || params.amountMinor <= 0) {
    throw new Error("Withdrawal amount must be greater than zero.");
  }
  const nowIso = new Date().toISOString();
  const withdrawalId = makePtId("wd", params.actor.uid);
  const record: BankWithdrawalRequest = {
    withdrawalId,
    requestedByUid: params.actor.uid,
    requestedByEmail: params.actor.email,
    amountMinor: Math.round(params.amountMinor),
    currency: params.currency.trim().toUpperCase().slice(0, 6) || "NGN",
    destinationBank: params.destinationBank.trim().slice(0, 120),
    accountName: params.accountName.trim().slice(0, 120),
    accountNumberMasked: `****${params.accountNumberLast4.replace(/\D/g, "").slice(-4) || "0000"}`,
    reason: params.reason.trim().slice(0, 300),
    status: "pending",
    reviewedByEmail: null,
    reviewedAt: null,
    reference: `FC-WD-${Date.now()}`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await writePtDoc(COL_BANK_WITHDRAWALS, withdrawalId, record, memWithdrawals, params.userToken);
  return record;
}

export async function updateBankWithdrawalStatus(params: {
  actor: VerifiedFirebaseUser;
  withdrawalId: string;
  status: BankWithdrawalRequest["status"];
  userToken?: string | null;
}): Promise<BankWithdrawalRequest> {
  const existing = (
    await listPtCollection<BankWithdrawalRequest>(
      COL_BANK_WITHDRAWALS,
      memWithdrawals,
      "withdrawalId",
      params.userToken,
    )
  ).find((w) => w.withdrawalId === params.withdrawalId);
  if (!existing) throw new Error("Withdrawal request not found.");
  const nowIso = new Date().toISOString();
  const next: BankWithdrawalRequest = {
    ...existing,
    status: params.status,
    reviewedByEmail: params.actor.email,
    reviewedAt: nowIso,
    updatedAt: nowIso,
  };
  await writePtDoc(
    COL_BANK_WITHDRAWALS,
    params.withdrawalId,
    next,
    memWithdrawals,
    params.userToken,
  );
  return next;
}

export async function reconcilePaystackPayment(params: { reference: string }): Promise<unknown> {
  return verifyPaystackTransaction({ reference: params.reference });
}

export async function refundPaystackPayment(params: {
  actor: VerifiedFirebaseUser;
  reference: string;
  reason: string;
  amountMinor?: number;
}) {
  return initiatePaystackRefund({
    paymentReference: params.reference,
    adminUid: params.actor.uid,
    adminEmail: params.actor.email,
    reason: params.reason,
    ...(params.amountMinor ? { amountMinor: params.amountMinor } : {}),
  });
}

// ---------- Module F: Website Management & Announcements ----------
export async function getWebsiteManagementState(userToken?: string | null): Promise<{
  config: WebsiteConfigDoc;
  announcements: WebsiteAnnouncement[];
}> {
  const [storedConfig, announcements] = await Promise.all([
    readPtSingleton<WebsiteConfigDoc>(COL_WEBSITE_CONFIG, "main", memWebsiteConfig, userToken),
    listPtCollection<WebsiteAnnouncement>(
      COL_WEBSITE_ANNOUNCEMENTS,
      memWebsiteAnnouncements,
      "announcementId",
      userToken,
    ),
  ]);
  return {
    config: storedConfig ?? defaultWebsiteConfig(),
    announcements: announcements.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  };
}

export async function saveWebsiteConfig(params: {
  actor: VerifiedFirebaseUser;
  patch: Partial<WebsiteConfigDoc>;
  userToken?: string | null;
}): Promise<WebsiteConfigDoc> {
  const current = (await getWebsiteManagementState(params.userToken)).config;
  const next: WebsiteConfigDoc = {
    ...current,
    ...params.patch,
    updatedAt: new Date().toISOString(),
    updatedBy: params.actor.email,
  };
  memWebsiteConfig = structuredClone(next);
  await writePtSingleton(COL_WEBSITE_CONFIG, "main", next, params.userToken);
  return next;
}

export async function upsertWebsiteAnnouncement(params: {
  actor: VerifiedFirebaseUser;
  announcementId?: string;
  tag: string;
  title: string;
  content: string;
  ctaLabel?: string;
  ctaHref?: string;
  published: boolean;
  pinned: boolean;
  audience?: "public" | "citizens" | "all";
  userToken?: string | null;
}): Promise<WebsiteAnnouncement> {
  const existingList = await listPtCollection<WebsiteAnnouncement>(
    COL_WEBSITE_ANNOUNCEMENTS,
    memWebsiteAnnouncements,
    "announcementId",
    params.userToken,
  );
  const existing = params.announcementId
    ? existingList.find((a) => a.announcementId === params.announcementId)
    : undefined;
  const nowIso = new Date().toISOString();
  const announcementId = existing?.announcementId ?? makePtId("ann", params.title);
  const record: WebsiteAnnouncement = {
    announcementId,
    tag: params.tag.trim().slice(0, 40) || "Announcement",
    title: params.title.trim().slice(0, 140),
    content: params.content.trim().slice(0, 2000),
    ...(params.ctaLabel ? { ctaLabel: params.ctaLabel.trim().slice(0, 60) } : {}),
    ...(params.ctaHref ? { ctaHref: params.ctaHref.trim().slice(0, 200) } : {}),
    published: Boolean(params.published),
    pinned: Boolean(params.pinned),
    audience: params.audience ?? "all",
    createdByEmail: existing?.createdByEmail ?? params.actor.email,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await writePtDoc(
    COL_WEBSITE_ANNOUNCEMENTS,
    announcementId,
    record,
    memWebsiteAnnouncements,
    params.userToken,
  );
  return record;
}

export async function deleteWebsiteAnnouncement(params: {
  announcementId: string;
  userToken?: string | null;
}): Promise<void> {
  await deletePtDoc(
    COL_WEBSITE_ANNOUNCEMENTS,
    params.announcementId,
    memWebsiteAnnouncements,
    params.userToken,
  );
}

// ---------- Module G: Project Management ----------
export async function getProjectManagementWorkspace(userToken?: string | null) {
  const [roadmap, tasks, bugs, features, releases, announcements, documents] = await Promise.all([
    listPtCollection<ProjectRoadmapItem>(COL_ROADMAP, memRoadmap, "itemId", userToken),
    listPtCollection<ProjectTaskItem>(COL_TASKS, memTasks, "taskId", userToken),
    listPtCollection<ProjectBugReport>(COL_BUGS, memBugs, "bugId", userToken),
    listPtCollection<ProjectFeatureRequest>(COL_FEATURES, memFeatures, "featureId", userToken),
    listPtCollection<ProjectReleaseRecord>(COL_RELEASES, memReleases, "releaseId", userToken),
    listPtCollection<ProjectInternalAnnouncement>(
      COL_PROJECT_ANNOUNCEMENTS,
      memProjectAnnouncements,
      "announcementId",
      userToken,
    ),
    listPtCollection<ProjectDocumentRecord>(COL_PROJECT_DOCS, memProjectDocs, "docId", userToken),
  ]);
  return {
    roadmap: roadmap.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    tasks: tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    bugs: bugs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    features: features.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    releases: releases.sort((a, b) => b.releasedAt.localeCompare(a.releasedAt)),
    announcements: announcements.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    documents: documents.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  };
}

export async function upsertProjectRoadmapItem(params: {
  actor: VerifiedFirebaseUser;
  itemId?: string;
  title: string;
  quarter: string;
  milestone: string;
  status: ProjectRoadmapItem["status"];
  progressPct: number;
  userToken?: string | null;
}): Promise<ProjectRoadmapItem> {
  const itemId = params.itemId?.trim() || makePtId("road", params.title);
  const record: ProjectRoadmapItem = {
    itemId,
    title: params.title.trim().slice(0, 140),
    quarter: params.quarter.trim().slice(0, 32),
    milestone: params.milestone.trim().slice(0, 160),
    status: params.status,
    progressPct: Math.min(100, Math.max(0, Math.round(params.progressPct))),
    ownerEmail: params.actor.email,
    updatedAt: new Date().toISOString(),
  };
  await writePtDoc(COL_ROADMAP, itemId, record, memRoadmap, params.userToken);
  return record;
}

export async function upsertProjectTaskItem(params: {
  actor: VerifiedFirebaseUser;
  taskId?: string;
  title: string;
  description: string;
  priority: ProjectTaskItem["priority"];
  status: ProjectTaskItem["status"];
  assigneeEmail?: string;
  dueDate?: string;
  userToken?: string | null;
}): Promise<ProjectTaskItem> {
  const existing = params.taskId
    ? (
        await listPtCollection<ProjectTaskItem>(COL_TASKS, memTasks, "taskId", params.userToken)
      ).find((t) => t.taskId === params.taskId)
    : undefined;
  const nowIso = new Date().toISOString();
  const taskId = existing?.taskId ?? makePtId("task", params.title);
  const record: ProjectTaskItem = {
    taskId,
    title: params.title.trim().slice(0, 160),
    description: params.description.trim().slice(0, 1200),
    priority: params.priority,
    status: params.status,
    assigneeEmail: (params.assigneeEmail || params.actor.email).trim(),
    ...(params.dueDate ? { dueDate: params.dueDate } : {}),
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await writePtDoc(COL_TASKS, taskId, record, memTasks, params.userToken);
  return record;
}

export async function deleteProjectEntity(params: {
  entity: "roadmap" | "task" | "bug" | "feature" | "release" | "announcement" | "document";
  id: string;
  userToken?: string | null;
}): Promise<void> {
  switch (params.entity) {
    case "roadmap":
      await deletePtDoc(COL_ROADMAP, params.id, memRoadmap, params.userToken);
      break;
    case "task":
      await deletePtDoc(COL_TASKS, params.id, memTasks, params.userToken);
      break;
    case "bug":
      await deletePtDoc(COL_BUGS, params.id, memBugs, params.userToken);
      break;
    case "feature":
      await deletePtDoc(COL_FEATURES, params.id, memFeatures, params.userToken);
      break;
    case "release":
      await deletePtDoc(COL_RELEASES, params.id, memReleases, params.userToken);
      break;
    case "announcement":
      await deletePtDoc(
        COL_PROJECT_ANNOUNCEMENTS,
        params.id,
        memProjectAnnouncements,
        params.userToken,
      );
      break;
    case "document":
      await deletePtDoc(COL_PROJECT_DOCS, params.id, memProjectDocs, params.userToken);
      break;
  }
}

export async function upsertProjectBugReport(params: {
  actor: VerifiedFirebaseUser;
  bugId?: string;
  title: string;
  severity: ProjectBugReport["severity"];
  status: ProjectBugReport["status"];
  area: string;
  assigneeEmail?: string;
  notes: string;
  userToken?: string | null;
}): Promise<ProjectBugReport> {
  const existing = params.bugId
    ? (await listPtCollection<ProjectBugReport>(COL_BUGS, memBugs, "bugId", params.userToken)).find(
        (b) => b.bugId === params.bugId,
      )
    : undefined;
  const nowIso = new Date().toISOString();
  const bugId = existing?.bugId ?? makePtId("bug", params.title);
  const record: ProjectBugReport = {
    bugId,
    title: params.title.trim().slice(0, 160),
    severity: params.severity,
    status: params.status,
    area: params.area.trim().slice(0, 80) || "Platform",
    reporterEmail: existing?.reporterEmail ?? params.actor.email,
    ...(params.assigneeEmail ? { assigneeEmail: params.assigneeEmail.trim() } : {}),
    notes: params.notes.trim().slice(0, 1200),
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await writePtDoc(COL_BUGS, bugId, record, memBugs, params.userToken);
  return record;
}

export async function upsertProjectFeatureRequest(params: {
  actor: VerifiedFirebaseUser;
  featureId?: string;
  title: string;
  description: string;
  status: ProjectFeatureRequest["status"];
  votes?: number;
  userToken?: string | null;
}): Promise<ProjectFeatureRequest> {
  const existing = params.featureId
    ? (
        await listPtCollection<ProjectFeatureRequest>(
          COL_FEATURES,
          memFeatures,
          "featureId",
          params.userToken,
        )
      ).find((f) => f.featureId === params.featureId)
    : undefined;
  const nowIso = new Date().toISOString();
  const featureId = existing?.featureId ?? makePtId("feat", params.title);
  const record: ProjectFeatureRequest = {
    featureId,
    title: params.title.trim().slice(0, 160),
    description: params.description.trim().slice(0, 1200),
    status: params.status,
    votes: params.votes ?? existing?.votes ?? 1,
    requesterEmail: existing?.requesterEmail ?? params.actor.email,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await writePtDoc(COL_FEATURES, featureId, record, memFeatures, params.userToken);
  return record;
}

export async function createProjectRelease(params: {
  actor: VerifiedFirebaseUser;
  version: string;
  title: string;
  notes: string;
  status: ProjectReleaseRecord["status"];
  userToken?: string | null;
}): Promise<ProjectReleaseRecord> {
  const releaseId = makePtId("rel", params.version);
  const record: ProjectReleaseRecord = {
    releaseId,
    version: params.version.trim().slice(0, 40),
    title: params.title.trim().slice(0, 140),
    notes: params.notes.trim().slice(0, 2000),
    status: params.status,
    releasedAt: new Date().toISOString(),
    createdByEmail: params.actor.email,
  };
  await writePtDoc(COL_RELEASES, releaseId, record, memReleases, params.userToken);
  return record;
}

export async function createProjectInternalAnnouncement(params: {
  actor: VerifiedFirebaseUser;
  title: string;
  message: string;
  userToken?: string | null;
}): Promise<ProjectInternalAnnouncement> {
  const announcementId = makePtId("ptann", params.title);
  const record: ProjectInternalAnnouncement = {
    announcementId,
    title: params.title.trim().slice(0, 140),
    message: params.message.trim().slice(0, 1500),
    createdByEmail: params.actor.email,
    createdAt: new Date().toISOString(),
  };
  await writePtDoc(
    COL_PROJECT_ANNOUNCEMENTS,
    announcementId,
    record,
    memProjectAnnouncements,
    params.userToken,
  );
  return record;
}

export async function upsertProjectDocument(params: {
  actor: VerifiedFirebaseUser;
  docId?: string;
  title: string;
  category: string;
  content: string;
  userToken?: string | null;
}): Promise<ProjectDocumentRecord> {
  const docId = params.docId?.trim() || makePtId("doc", params.title);
  const record: ProjectDocumentRecord = {
    docId,
    title: params.title.trim().slice(0, 160),
    category: params.category.trim().slice(0, 60) || "Architecture",
    content: params.content.trim().slice(0, 8000),
    authorEmail: params.actor.email,
    updatedAt: new Date().toISOString(),
  };
  await writePtDoc(COL_PROJECT_DOCS, docId, record, memProjectDocs, params.userToken);
  return record;
}

// ---------- Module H: Products & Sales ----------
function buildCatalogDefaults(): StoreProductRecord[] {
  const nowIso = "2026-01-01T00:00:00.000Z";
  const packs: StoreProductRecord[] = TOP_UP_PACKAGES.map((p) => ({
    productId: p.id,
    sku: p.id.toUpperCase(),
    name: p.label,
    category: "currency_pack",
    priceMinor: p.priceNgn * 100,
    currency: "NGN",
    description: `${p.fcAmount.toLocaleString()} Free City Cash + ${p.bonusFc.toLocaleString()} bonus`,
    active: true,
    updatedAt: nowIso,
    updatedBy: "catalog",
  }));
  const vips: StoreProductRecord[] = VIP_TITAN_PACKAGES.map((v) => ({
    productId: v.id,
    sku: v.id.toUpperCase(),
    name: v.name,
    category: "vip_tier",
    priceMinor: v.priceNgn * 100,
    currency: "NGN",
    description: `${v.tagline} (${v.durationDays} days)`,
    active: true,
    updatedAt: nowIso,
    updatedBy: "catalog",
  }));
  return [...packs, ...vips];
}

export async function getProductsAndSales(userToken?: string | null) {
  const [stored, transactions] = await Promise.all([
    listPtCollection<StoreProductRecord>(COL_PRODUCTS, memProducts, "productId", userToken),
    listAllAdminPaymentTransactions(200)
      .then((res) => res.transactions)
      .catch(() => []),
  ]);

  const byId = new Map<string, StoreProductRecord>();
  for (const def of buildCatalogDefaults()) {
    byId.set(def.productId, def);
  }
  for (const p of stored) {
    byId.set(p.productId, p);
  }
  const products = Array.from(byId.values());

  const perfMap = new Map<string, ProductPerformanceRow>();
  for (const prod of products) {
    perfMap.set(prod.productId, {
      productId: prod.productId,
      name: prod.name,
      category: prod.category,
      unitsSold: 0,
      revenueMinor: 0,
      currency: prod.currency,
    });
  }

  for (const tx of transactions) {
    if (tx.status !== "success") continue;
    const key = tx.productId || tx.productName;
    const existing = perfMap.get(key) ?? {
      productId: key,
      name: tx.productName,
      category: tx.productType,
      unitsSold: 0,
      revenueMinor: 0,
      currency: tx.currency,
    };
    existing.unitsSold += 1;
    existing.revenueMinor += tx.amountMinor;
    perfMap.set(key, existing);
  }

  return {
    products,
    performance: Array.from(perfMap.values()).sort((a, b) => b.revenueMinor - a.revenueMinor),
    recentSales: transactions.slice(0, 50),
  };
}

export async function upsertStoreProduct(params: {
  actor: VerifiedFirebaseUser;
  productId?: string;
  sku: string;
  name: string;
  category: StoreProductRecord["category"];
  priceMinor: number;
  currency: string;
  description: string;
  active: boolean;
  userToken?: string | null;
}): Promise<StoreProductRecord> {
  const productId = params.productId?.trim() || makePtId("prod", params.sku || params.name);
  const record: StoreProductRecord = {
    productId,
    sku: params.sku.trim().toUpperCase().slice(0, 48),
    name: params.name.trim().slice(0, 120),
    category: params.category,
    priceMinor: Math.max(0, Math.round(params.priceMinor)),
    currency: params.currency.trim().toUpperCase().slice(0, 6) || "NGN",
    description: params.description.trim().slice(0, 500),
    active: Boolean(params.active),
    updatedAt: new Date().toISOString(),
    updatedBy: params.actor.email,
  };
  await writePtDoc(COL_PRODUCTS, productId, record, memProducts, params.userToken);
  return record;
}

export async function deleteStoreProduct(params: {
  productId: string;
  userToken?: string | null;
}): Promise<void> {
  await deletePtDoc(COL_PRODUCTS, params.productId, memProducts, params.userToken);
}

// ---------- Module I: Game Operations ----------
export async function getGameOperationsState(userToken?: string | null): Promise<{
  config: GameOpsConfigDoc;
  updates: GameUpdateRecord[];
}> {
  const [stored, updates] = await Promise.all([
    readPtSingleton<GameOpsConfigDoc>(COL_GAME_OPS, "server", memGameOpsConfig, userToken),
    listPtCollection<GameUpdateRecord>(COL_GAME_UPDATES, memGameUpdates, "updateId", userToken),
  ]);
  return {
    config: stored ?? defaultGameOpsConfig(),
    updates: updates.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export async function saveGameOpsConfig(params: {
  actor: VerifiedFirebaseUser;
  patch: Partial<GameOpsConfigDoc>;
  userToken?: string | null;
}): Promise<GameOpsConfigDoc> {
  const current = (await getGameOperationsState(params.userToken)).config;
  const next: GameOpsConfigDoc = {
    ...current,
    ...params.patch,
    updatedAt: new Date().toISOString(),
    updatedBy: params.actor.email,
  };
  memGameOpsConfig = structuredClone(next);
  await writePtSingleton(COL_GAME_OPS, "server", next, params.userToken);
  return next;
}

export async function createGameUpdate(params: {
  actor: VerifiedFirebaseUser;
  version: string;
  title: string;
  summary: string;
  type: GameUpdateRecord["type"];
  published: boolean;
  userToken?: string | null;
}): Promise<GameUpdateRecord> {
  const updateId = makePtId("gupd", params.version);
  const record: GameUpdateRecord = {
    updateId,
    version: params.version.trim().slice(0, 40),
    title: params.title.trim().slice(0, 140),
    summary: params.summary.trim().slice(0, 2000),
    type: params.type,
    published: Boolean(params.published),
    createdAt: new Date().toISOString(),
    createdByEmail: params.actor.email,
  };
  await writePtDoc(COL_GAME_UPDATES, updateId, record, memGameUpdates, params.userToken);
  return record;
}

// ---------- Module K: Security & Audit Logs ----------
export async function getSecurityAndAuditLogs(userToken?: string | null) {
  const [rbacLogs, adminLogs, alerts] = await Promise.all([
    listRbacAuditLogs(100, userToken),
    listUnifiedAuditLogs(100, userToken).catch(() => []),
    listPtCollection<SecurityAlertRecord>(
      COL_SECURITY_ALERTS,
      memSecurityAlerts,
      "alertId",
      userToken,
    ),
  ]);
  return {
    rbacLogs,
    adminLogs,
    alerts: alerts.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export async function createOrResolveSecurityAlert(params: {
  actor: VerifiedFirebaseUser;
  alertId?: string;
  severity?: SecurityAlertRecord["severity"];
  category?: string;
  title?: string;
  detail?: string;
  resolve?: boolean;
  userToken?: string | null;
}): Promise<SecurityAlertRecord> {
  const nowIso = new Date().toISOString();
  if (params.alertId && params.resolve) {
    const existing = (
      await listPtCollection<SecurityAlertRecord>(
        COL_SECURITY_ALERTS,
        memSecurityAlerts,
        "alertId",
        params.userToken,
      )
    ).find((a) => a.alertId === params.alertId);
    if (!existing) throw new Error("Security alert not found.");
    const next: SecurityAlertRecord = {
      ...existing,
      resolved: true,
      resolvedByEmail: params.actor.email,
      resolvedAt: nowIso,
    };
    await writePtDoc(
      COL_SECURITY_ALERTS,
      existing.alertId,
      next,
      memSecurityAlerts,
      params.userToken,
    );
    return next;
  }

  const alertId = makePtId("secalert", params.title || "alert");
  const record: SecurityAlertRecord = {
    alertId,
    severity: params.severity ?? "warning",
    category: params.category?.trim() || "security",
    title: params.title?.trim() || "Security Event",
    detail: params.detail?.trim() || "",
    resolved: false,
    resolvedByEmail: null,
    resolvedAt: null,
    createdAt: nowIso,
  };
  await writePtDoc(COL_SECURITY_ALERTS, alertId, record, memSecurityAlerts, params.userToken);
  return record;
}

// ---------- Community Factions & Events (Admin + Project Team) ----------
export async function listFactions(userToken?: string | null): Promise<FactionRecord[]> {
  const list = await listPtCollection<FactionRecord>(
    COL_FACTIONS,
    memFactions,
    "factionId",
    userToken,
  );
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export async function upsertFaction(params: {
  actor: VerifiedFirebaseUser;
  factionId?: string;
  name: string;
  code: string;
  type: FactionRecord["type"];
  leaderName: string;
  recruiting: boolean;
  status: FactionRecord["status"];
  description: string;
  memberCount?: number;
  userToken?: string | null;
}): Promise<FactionRecord> {
  const existing = params.factionId
    ? (await listFactions(params.userToken)).find((f) => f.factionId === params.factionId)
    : undefined;
  const nowIso = new Date().toISOString();
  const factionId = existing?.factionId ?? makePtId("fac", params.code || params.name);
  const record: FactionRecord = {
    factionId,
    name: params.name.trim().slice(0, 100),
    code: params.code.trim().toUpperCase().slice(0, 16),
    type: params.type,
    leaderName: params.leaderName.trim().slice(0, 100),
    recruiting: Boolean(params.recruiting),
    status: params.status,
    description: params.description.trim().slice(0, 800),
    memberCount: Math.max(0, Math.round(params.memberCount ?? existing?.memberCount ?? 0)),
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
    updatedBy: params.actor.email,
  };
  await writePtDoc(COL_FACTIONS, factionId, record, memFactions, params.userToken);
  return record;
}

export async function deleteFaction(params: {
  factionId: string;
  userToken?: string | null;
}): Promise<void> {
  await deletePtDoc(COL_FACTIONS, params.factionId, memFactions, params.userToken);
}

export async function listAllEventsForGovernance(userToken?: string | null) {
  const events = await listPtCollection<Record<string, unknown>>(
    COL_EVENTS,
    memEvents,
    "id",
    userToken,
  );
  return events.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
}

export async function upsertCommunityEvent(params: {
  actor: VerifiedFirebaseUser;
  eventId?: string;
  title: string;
  startsAt: string;
  location?: string;
  description: string;
  published: boolean;
  userToken?: string | null;
}) {
  const nowIso = new Date().toISOString();
  const eventId = params.eventId?.trim() || makePtId("evt", params.title);
  const record = {
    id: eventId,
    title: params.title.trim().slice(0, 140),
    startsAt: params.startsAt.trim().slice(0, 64),
    location: (params.location ?? "").trim().slice(0, 160),
    description: params.description.trim().slice(0, 2000),
    published: Boolean(params.published),
    createdBy: params.actor.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await writePtDoc(COL_EVENTS, eventId, record, memEvents, params.userToken);
  return record;
}

export async function deleteCommunityEvent(params: {
  eventId: string;
  userToken?: string | null;
}): Promise<void> {
  await deletePtDoc(COL_EVENTS, params.eventId, memEvents, params.userToken);
}

// ---------- Module A & Module J: Overview & Real Analytics ----------
export async function getProjectTeamOverview(
  userToken?: string | null,
): Promise<ProjectTeamOverviewPayload> {
  const [accounts, bank, projects, gameOps, settingsRes, secLogs, fbStatus] = await Promise.all([
    listProjectTeamAccounts({ userToken }),
    getFreeCityBankSummary(userToken),
    getProjectManagementWorkspace(userToken),
    getGameOperationsState(userToken),
    getPlatformSettings(userToken),
    getSecurityAndAuditLogs(userToken),
    getFirestoreAdminStatus(),
  ]);

  const activeAccounts = accounts.filter((a) => a.accountStatus === "active").length;
  const suspendedAccounts = accounts.filter(
    (a) => a.accountStatus === "suspended" || a.accountStatus === "banned",
  ).length;
  const verifiedCitizens = accounts.filter((a) => a.citizenStatus === "verified_citizen").length;

  const tasksDone = projects.tasks.filter((t) => t.status === "done").length;
  const tasksOpen = projects.tasks.length - tasksDone;
  const openBugs = projects.bugs.filter(
    (b) => b.status !== "resolved" && b.status !== "closed",
  ).length;

  const roadmapCount = projects.roadmap.length;
  const projectProgressPct =
    roadmapCount > 0
      ? Math.round(projects.roadmap.reduce((acc, item) => acc + item.progressPct, 0) / roadmapCount)
      : projects.tasks.length > 0
        ? Math.round((tasksDone / projects.tasks.length) * 100)
        : 0;

  const pendingPayments = bank.transactions.filter((t) => t.status === "pending");
  const pendingWithdrawalsCount = bank.withdrawals.filter((w) => w.status === "pending").length;
  const unresolvedSecurityAlerts = secLogs.alerts.filter((a) => !a.resolved).length;

  const recentActivities = [
    ...secLogs.rbacLogs.slice(0, 8).map((r) => ({
      id: r.logId,
      source: "rbac" as const,
      action: r.actionType,
      actorEmail: r.actorEmail,
      summary: r.summary,
      timestamp: r.createdAt,
    })),
    ...secLogs.adminLogs.slice(0, 8).map((a) => ({
      id: a.logId,
      source: "admin" as const,
      action: a.action,
      actorEmail: a.actorEmail,
      summary: a.summary,
      timestamp: a.performedAt,
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 12);

  const notifications: ProjectTeamOverviewPayload["notifications"] = [];
  if (pendingWithdrawalsCount > 0) {
    notifications.push({
      id: "notif_withdrawals",
      severity: "warning",
      title: `${pendingWithdrawalsCount} pending withdrawal request${pendingWithdrawalsCount > 1 ? "s" : ""}`,
      detail: "Review withdrawal queue inside Free City Bank.",
      moduleId: "bank",
    });
  }
  if (openBugs > 0) {
    notifications.push({
      id: "notif_bugs",
      severity: openBugs >= 5 ? "critical" : "warning",
      title: `${openBugs} open bug report${openBugs > 1 ? "s" : ""}`,
      detail: "Inspect open severity issues in Project Management.",
      moduleId: "projects",
    });
  }
  if (unresolvedSecurityAlerts > 0) {
    notifications.push({
      id: "notif_sec_alerts",
      severity: "critical",
      title: `${unresolvedSecurityAlerts} unresolved security alert${unresolvedSecurityAlerts > 1 ? "s" : ""}`,
      detail: "Review security logs & alerts immediately.",
      moduleId: "security",
    });
  }
  if (settingsRes.settings.maintenanceMode) {
    notifications.push({
      id: "notif_maint",
      severity: "info",
      title: "Platform maintenance mode active",
      detail: settingsRes.settings.maintenanceMessage || "Maintenance notice enabled in Settings.",
      moduleId: "settings",
    });
  }

  return {
    metrics: {
      totalAccounts: accounts.length,
      activeAccounts,
      suspendedAccounts,
      verifiedCitizens,
      totalRevenueMinor: bank.totalRevenueMinor,
      availableBalanceMinor: bank.availableBalanceMinor,
      totalTransactions: bank.transactions.length,
      pendingPaymentsCount: pendingPayments.length,
      pendingPaymentsMinor: bank.pendingPaymentsMinor,
      pendingWithdrawalsCount,
      projectProgressPct,
      tasksOpen,
      tasksDone,
      openBugs,
      serverStatus: gameOps.config.serverStatus,
      maintenanceMode: settingsRes.settings.maintenanceMode,
      unresolvedSecurityAlerts,
    },
    recentActivities,
    notifications,
    systemStatus: {
      firebaseAdminConfigured: fbStatus.configured,
      firestoreProjectId: fbStatus.projectId,
      firestoreDatabaseId: fbStatus.databaseId,
      discordConfigured: Boolean(discordEnv.clientId && discordEnv.botToken),
      paystackConfigured: settingsRes.secretStatus.paystackSecretConfigured,
      emailConfigured: settingsRes.secretStatus.gmailOAuthConfigured,
    },
  };
}

export async function getProjectTeamAnalytics(userToken?: string | null) {
  const [accounts, bank, projects, secLogs] = await Promise.all([
    listProjectTeamAccounts({ userToken }),
    getFreeCityBankSummary(userToken),
    getProjectManagementWorkspace(userToken),
    getSecurityAndAuditLogs(userToken),
  ]);

  // Real revenue grouped by YYYY-MM-DD from paymentTransactions
  const revenueByDate = new Map<
    string,
    { date: string; revenueNgn: number; transactions: number }
  >();
  for (const tx of bank.transactions) {
    const day = (tx.processedAt || tx.createdAt || "").slice(0, 10) || "unknown";
    const row = revenueByDate.get(day) ?? { date: day, revenueNgn: 0, transactions: 0 };
    row.transactions += 1;
    if (tx.status === "success") {
      row.revenueNgn += Math.round(tx.amountMinor / 100);
    }
    revenueByDate.set(day, row);
  }
  const revenueSeries = Array.from(revenueByDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  // Real registration breakdown by YYYY-MM-DD
  const regByDate = new Map<string, { date: string; registrations: number }>();
  for (const acc of accounts) {
    const day = (acc.createdAt || "").slice(0, 10) || "unknown";
    const row = regByDate.get(day) ?? { date: day, registrations: 0 };
    row.registrations += 1;
    regByDate.set(day, row);
  }
  const registrationSeries = Array.from(regByDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  const accountBreakdown = [
    { name: "Active", value: accounts.filter((a) => a.accountStatus === "active").length },
    { name: "Restricted", value: accounts.filter((a) => a.accountStatus === "restricted").length },
    {
      name: "Suspended/Banned",
      value: accounts.filter((a) => a.accountStatus === "suspended" || a.accountStatus === "banned")
        .length,
    },
  ];

  const taskBreakdown = [
    { name: "To Do", value: projects.tasks.filter((t) => t.status === "todo").length },
    { name: "In Progress", value: projects.tasks.filter((t) => t.status === "in_progress").length },
    { name: "Review", value: projects.tasks.filter((t) => t.status === "review").length },
    { name: "Done", value: projects.tasks.filter((t) => t.status === "done").length },
  ];

  return {
    revenueSeries,
    registrationSeries,
    accountBreakdown,
    taskBreakdown,
    totals: {
      accounts: accounts.length,
      discordLinkedAccounts: accounts.filter((a) => a.discordLinked).length,
      totalTransactions: bank.transactions.length,
      successfulRevenueMinor: bank.totalRevenueMinor,
      rbacAuditEvents: secLogs.rbacLogs.length,
      adminAuditEvents: secLogs.adminLogs.length,
    },
  };
}
