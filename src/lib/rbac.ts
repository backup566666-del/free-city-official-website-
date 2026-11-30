// Central Free City Role-Based Access Control (RBAC) & Environment Isolation Schema.
// Governs dashboard access across Member (/dashboard), Administrator (/admin), and Project Team (/project-team).

import type { AdminPermissionKey, AdminRoleKey } from "./admin";
import type { AccessibleProjectSummary } from "./projects";

export type DashboardEnvironment = "member" | "administrator" | "project_team";

export type ProjectTeamModuleId =
  | "overview"
  | "accounts"
  | "rbac"
  | "settings"
  | "bank"
  | "website"
  | "projects"
  | "products"
  | "game_ops"
  | "analytics"
  | "security";

export type AdministratorModuleId =
  | "overview"
  | "members"
  | "citizens"
  | "factions"
  | "events"
  | "announcements"
  | "verification"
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

export type CrudAction = "read" | "create" | "edit" | "delete";

export type ModuleCrudPermissions = {
  read: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
};

export const FULL_CRUD: ModuleCrudPermissions = {
  read: true,
  create: true,
  edit: true,
  delete: true,
};

export const READ_ONLY_CRUD: ModuleCrudPermissions = {
  read: true,
  create: false,
  edit: false,
  delete: false,
};

export const EMPTY_CRUD: ModuleCrudPermissions = {
  read: false,
  create: false,
  edit: false,
  delete: false,
};

export const PROJECT_TEAM_MODULES: ReadonlyArray<{
  id: ProjectTeamModuleId;
  order: number;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "overview",
    order: 1,
    label: "Overview",
    shortLabel: "Overview",
    description: "Platform metrics, balances, recent operations, and project progress.",
  },
  {
    id: "accounts",
    order: 2,
    label: "Account Management",
    shortLabel: "Accounts",
    description: "Registered accounts, auth/Discord links, verification, and restrictions.",
  },
  {
    id: "rbac",
    order: 3,
    label: "Roles & Permissions",
    shortLabel: "RBAC",
    description: "Roles, custom permissions, module CRUD matrix, and role assignment history.",
  },
  {
    id: "settings",
    order: 4,
    label: "Platform Account Settings",
    shortLabel: "Settings",
    description: "Registration, authentication, verification, and protected backend settings.",
  },
  {
    id: "bank",
    order: 5,
    label: "Free City Bank",
    shortLabel: "Bank",
    description: "Balances, revenue, Paystack transactions, refunds, withdrawals, and reports.",
  },
  {
    id: "website",
    order: 6,
    label: "Website Management",
    shortLabel: "Website",
    description: "Homepage content, pages, navigation, announcements, and site appearance.",
  },
  {
    id: "projects",
    order: 7,
    label: "Project Management",
    shortLabel: "Projects",
    description: "Roadmap, tasks, bug reports, feature requests, releases, and team docs.",
  },
  {
    id: "products",
    order: 8,
    label: "Products & Sales",
    shortLabel: "Products",
    description: "Store items, pricing tiers, service plans, and real purchase performance.",
  },
  {
    id: "game_ops",
    order: 9,
    label: "Game Operations",
    shortLabel: "Game Ops",
    description: "Server status, release patches, maintenance windows, and live services.",
  },
  {
    id: "analytics",
    order: 10,
    label: "Analytics & Reports",
    shortLabel: "Analytics",
    description: "Account, financial, website, and project reports derived from live records.",
  },
  {
    id: "security",
    order: 11,
    label: "Security & Audit Logs",
    shortLabel: "Security",
    description: "Login audits, role/permission change logs, admin actions, and security alerts.",
  },
] as const;

export const ADMINISTRATOR_MODULES: ReadonlyArray<{
  id: AdministratorModuleId;
  label: string;
}> = [
  { id: "overview", label: "Administrator Overview" },
  { id: "members", label: "Member Directory" },
  { id: "citizens", label: "Citizen Management" },
  { id: "factions", label: "Faction Management" },
  { id: "events", label: "Events Management" },
  { id: "announcements", label: "Announcements" },
  { id: "verification", label: "Account Verification" },
  { id: "admins", label: "Administrator Permissions" },
  { id: "moderation", label: "Moderation Tools" },
  { id: "discipline", label: "Disciplinary Actions" },
  { id: "payments", label: "Payments & Refunds" },
  { id: "topups", label: "Top-Up Delivery" },
  { id: "requests", label: "Support & Appeals" },
  { id: "communications", label: "Official Communications" },
  { id: "reports", label: "Community Reports" },
  { id: "audit_logs", label: "Administrative Audit Logs" },
  { id: "settings", label: "Administrator Settings" },
] as const;

export type RbacRoleDefinition = {
  roleId: string;
  name: string;
  description: string;
  environment: DashboardEnvironment;
  dashboards: DashboardEnvironment[];
  projectTeamModules: Partial<Record<ProjectTeamModuleId, ModuleCrudPermissions>>;
  administratorModules: Partial<Record<AdministratorModuleId, ModuleCrudPermissions>>;
  customPermissions: string[];
  mappedAdminRole?: AdminRoleKey | null;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
};

export type RbacCustomPermissionDefinition = {
  permissionId: string;
  name: string;
  description: string;
  moduleId: string;
  createdAt: string;
  createdBy: string;
};

export type RbacUserAssignment = {
  uid: string;
  email: string;
  displayName?: string;
  assignedRoleIds: string[];
  explicitDashboardAccess?: Partial<Record<DashboardEnvironment, boolean>>;
  customAllowPermissions: string[];
  customDenyPermissions: string[];
  status: "active" | "suspended" | "revoked";
  assignedByUid: string;
  assignedByEmail: string;
  notes?: string;
  updatedAt: string;
};

export type RbacAuditActionType =
  | "role_created"
  | "role_updated"
  | "role_deleted"
  | "custom_permission_created"
  | "custom_permission_deleted"
  | "role_assigned"
  | "role_removed"
  | "permission_changed"
  | "dashboard_access_changed";

export type RbacAuditLogRecord = {
  logId: string;
  actionType: RbacAuditActionType;
  actorUid: string;
  actorEmail: string;
  targetUid?: string;
  targetEmail?: string;
  roleId?: string;
  summary: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  createdAt: string;
};

export type CallerRbacContext = {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  isDesignatedOwner: boolean;
  isProjectOwner?: boolean;
  projectId?: string;
  projectName?: string;
  accessibleProjects?: AccessibleProjectSummary[];
  assignmentStatus: "active" | "suspended" | "revoked";
  assignedRoleIds: string[];
  roleNames: string[];
  dashboards: DashboardEnvironment[];
  memberDashboardAllowed: boolean;
  adminDashboardAllowed: boolean;
  projectTeamDashboardAllowed: boolean;
  projectTeamModules: Record<ProjectTeamModuleId, ModuleCrudPermissions>;
  administratorModules: Record<AdministratorModuleId, ModuleCrudPermissions>;
  customPermissions: string[];
  effectiveAdminPermissions: AdminPermissionKey[];
  visibleProjectTeamModules: ProjectTeamModuleId[];
};

const ALL_PT_FULL: Record<ProjectTeamModuleId, ModuleCrudPermissions> = {
  overview: { ...FULL_CRUD },
  accounts: { ...FULL_CRUD },
  rbac: { ...FULL_CRUD },
  settings: { ...FULL_CRUD },
  bank: { ...FULL_CRUD },
  website: { ...FULL_CRUD },
  projects: { ...FULL_CRUD },
  products: { ...FULL_CRUD },
  game_ops: { ...FULL_CRUD },
  analytics: { ...FULL_CRUD },
  security: { ...FULL_CRUD },
};

const ALL_ADMIN_FULL: Record<AdministratorModuleId, ModuleCrudPermissions> = {
  overview: { ...FULL_CRUD },
  members: { ...FULL_CRUD },
  citizens: { ...FULL_CRUD },
  factions: { ...FULL_CRUD },
  events: { ...FULL_CRUD },
  announcements: { ...FULL_CRUD },
  verification: { ...FULL_CRUD },
  admins: { ...FULL_CRUD },
  moderation: { ...FULL_CRUD },
  discipline: { ...FULL_CRUD },
  payments: { ...FULL_CRUD },
  topups: { ...FULL_CRUD },
  requests: { ...FULL_CRUD },
  communications: { ...FULL_CRUD },
  reports: { ...FULL_CRUD },
  audit_logs: { ...FULL_CRUD },
  settings: { ...FULL_CRUD },
};

const SYSTEM_NOW = "2026-01-01T00:00:00.000Z";

export const DEFAULT_RBAC_ROLES: RbacRoleDefinition[] = [
  {
    roleId: "project_owner",
    name: "Project Owner",
    description:
      "Ultimate platform owner authority across Project Team, Administrator, and Citizen environments.",
    environment: "project_team",
    dashboards: ["project_team", "administrator", "member"],
    projectTeamModules: ALL_PT_FULL,
    administratorModules: ALL_ADMIN_FULL,
    customPermissions: ["*"],
    mappedAdminRole: "founder",
    isSystem: true,
    createdAt: SYSTEM_NOW,
    updatedAt: SYSTEM_NOW,
    updatedBy: "system",
  },
  {
    roleId: "project_team_lead",
    name: "Project Team Lead",
    description:
      "Executive Project Team operator managing operations, platform settings, website, and projects (no citizen portal access unless explicitly granted).",
    environment: "project_team",
    dashboards: ["project_team"],
    projectTeamModules: {
      overview: { ...FULL_CRUD },
      accounts: { ...FULL_CRUD },
      rbac: { ...READ_ONLY_CRUD },
      settings: { read: true, create: true, edit: true, delete: false },
      bank: { ...READ_ONLY_CRUD },
      website: { ...FULL_CRUD },
      projects: { ...FULL_CRUD },
      products: { ...FULL_CRUD },
      game_ops: { ...FULL_CRUD },
      analytics: { ...READ_ONLY_CRUD },
      security: { read: true, create: true, edit: true, delete: false },
    },
    administratorModules: {},
    customPermissions: [],
    mappedAdminRole: null,
    isSystem: true,
    createdAt: SYSTEM_NOW,
    updatedAt: SYSTEM_NOW,
    updatedBy: "system",
  },
  {
    roleId: "project_developer",
    name: "Project Developer",
    description:
      "Technical Project Team engineer for roadmap, releases, website deployment, and game operations.",
    environment: "project_team",
    dashboards: ["project_team"],
    projectTeamModules: {
      overview: { ...READ_ONLY_CRUD },
      accounts: { ...READ_ONLY_CRUD },
      rbac: { ...EMPTY_CRUD },
      settings: { read: true, create: false, edit: true, delete: false },
      bank: { ...EMPTY_CRUD },
      website: { ...FULL_CRUD },
      projects: { ...FULL_CRUD },
      products: { read: true, create: true, edit: true, delete: false },
      game_ops: { ...FULL_CRUD },
      analytics: { ...READ_ONLY_CRUD },
      security: { ...READ_ONLY_CRUD },
    },
    administratorModules: {},
    customPermissions: [],
    mappedAdminRole: null,
    isSystem: true,
    createdAt: SYSTEM_NOW,
    updatedAt: SYSTEM_NOW,
    updatedBy: "system",
  },
  {
    roleId: "project_finance",
    name: "Project Finance Officer",
    description:
      "Financial operator for Free City Bank, Paystack reconciliation, withdrawals, refunds, and product sales.",
    environment: "project_team",
    dashboards: ["project_team"],
    projectTeamModules: {
      overview: { ...READ_ONLY_CRUD },
      accounts: { ...READ_ONLY_CRUD },
      rbac: { ...EMPTY_CRUD },
      settings: { ...EMPTY_CRUD },
      bank: { ...FULL_CRUD },
      website: { ...EMPTY_CRUD },
      projects: { ...READ_ONLY_CRUD },
      products: { ...FULL_CRUD },
      game_ops: { ...EMPTY_CRUD },
      analytics: { ...READ_ONLY_CRUD },
      security: { ...READ_ONLY_CRUD },
    },
    administratorModules: {},
    customPermissions: [],
    mappedAdminRole: null,
    isSystem: true,
    createdAt: SYSTEM_NOW,
    updatedAt: SYSTEM_NOW,
    updatedBy: "system",
  },
  {
    roleId: "head_administrator",
    name: "Head Administrator",
    description:
      "Senior community administrator with access to Administrator Dashboard and standard Citizen portal.",
    environment: "administrator",
    dashboards: ["administrator", "member"],
    projectTeamModules: {},
    administratorModules: {
      ...ALL_ADMIN_FULL,
      admins: { read: true, create: true, edit: true, delete: false },
      settings: { read: true, create: false, edit: true, delete: false },
    },
    customPermissions: [],
    mappedAdminRole: "head_administrator",
    isSystem: true,
    createdAt: SYSTEM_NOW,
    updatedAt: SYSTEM_NOW,
    updatedBy: "system",
  },
  {
    roleId: "administrator",
    name: "Community Administrator",
    description:
      "Standard community administrator for citizens, factions, events, announcements, moderation, and support.",
    environment: "administrator",
    dashboards: ["administrator", "member"],
    projectTeamModules: {},
    administratorModules: {
      overview: { ...READ_ONLY_CRUD },
      members: { read: true, create: false, edit: true, delete: false },
      citizens: { ...FULL_CRUD },
      factions: { ...FULL_CRUD },
      events: { ...FULL_CRUD },
      announcements: { ...FULL_CRUD },
      verification: { read: true, create: true, edit: true, delete: false },
      admins: { ...READ_ONLY_CRUD },
      moderation: { ...FULL_CRUD },
      discipline: { read: true, create: true, edit: true, delete: false },
      payments: { ...READ_ONLY_CRUD },
      topups: { read: true, create: true, edit: true, delete: false },
      requests: { read: true, create: true, edit: true, delete: false },
      communications: { read: true, create: true, edit: true, delete: false },
      reports: { ...READ_ONLY_CRUD },
      audit_logs: { ...READ_ONLY_CRUD },
      settings: { ...READ_ONLY_CRUD },
    },
    customPermissions: [],
    mappedAdminRole: "head_administrator",
    isSystem: true,
    createdAt: SYSTEM_NOW,
    updatedAt: SYSTEM_NOW,
    updatedBy: "system",
  },
  {
    roleId: "community_moderator",
    name: "Community Moderator",
    description: "Community moderation, appeals, events, announcements, and disciplinary staff.",
    environment: "administrator",
    dashboards: ["administrator", "member"],
    projectTeamModules: {},
    administratorModules: {
      overview: { ...READ_ONLY_CRUD },
      members: { read: true, create: false, edit: true, delete: false },
      citizens: { read: true, create: false, edit: true, delete: false },
      factions: { ...READ_ONLY_CRUD },
      events: { read: true, create: true, edit: true, delete: false },
      announcements: { read: true, create: true, edit: true, delete: false },
      verification: { ...READ_ONLY_CRUD },
      admins: { ...EMPTY_CRUD },
      moderation: { read: true, create: true, edit: true, delete: false },
      discipline: { read: true, create: true, edit: false, delete: false },
      payments: { ...EMPTY_CRUD },
      topups: { ...EMPTY_CRUD },
      requests: { read: true, create: true, edit: true, delete: false },
      communications: { ...EMPTY_CRUD },
      reports: { ...EMPTY_CRUD },
      audit_logs: { ...EMPTY_CRUD },
      settings: { ...EMPTY_CRUD },
    },
    customPermissions: [],
    mappedAdminRole: "website_moderator",
    isSystem: true,
    createdAt: SYSTEM_NOW,
    updatedAt: SYSTEM_NOW,
    updatedBy: "system",
  },
  {
    roleId: "citizen",
    name: "Member / Citizen",
    description: "Standard Free City website member and citizen account.",
    environment: "member",
    dashboards: ["member"],
    projectTeamModules: {},
    administratorModules: {},
    customPermissions: [],
    mappedAdminRole: null,
    isSystem: true,
    createdAt: SYSTEM_NOW,
    updatedAt: SYSTEM_NOW,
    updatedBy: "system",
  },
];

export function emptyProjectTeamMatrix(): Record<ProjectTeamModuleId, ModuleCrudPermissions> {
  return {
    overview: { ...EMPTY_CRUD },
    accounts: { ...EMPTY_CRUD },
    rbac: { ...EMPTY_CRUD },
    settings: { ...EMPTY_CRUD },
    bank: { ...EMPTY_CRUD },
    website: { ...EMPTY_CRUD },
    projects: { ...EMPTY_CRUD },
    products: { ...EMPTY_CRUD },
    game_ops: { ...EMPTY_CRUD },
    analytics: { ...EMPTY_CRUD },
    security: { ...EMPTY_CRUD },
  };
}

export function emptyAdministratorMatrix(): Record<AdministratorModuleId, ModuleCrudPermissions> {
  return {
    overview: { ...EMPTY_CRUD },
    members: { ...EMPTY_CRUD },
    citizens: { ...EMPTY_CRUD },
    factions: { ...EMPTY_CRUD },
    events: { ...EMPTY_CRUD },
    announcements: { ...EMPTY_CRUD },
    verification: { ...EMPTY_CRUD },
    admins: { ...EMPTY_CRUD },
    moderation: { ...EMPTY_CRUD },
    discipline: { ...EMPTY_CRUD },
    payments: { ...EMPTY_CRUD },
    topups: { ...EMPTY_CRUD },
    requests: { ...EMPTY_CRUD },
    communications: { ...EMPTY_CRUD },
    reports: { ...EMPTY_CRUD },
    audit_logs: { ...EMPTY_CRUD },
    settings: { ...EMPTY_CRUD },
  };
}

export function mergeCrud(
  target: ModuleCrudPermissions,
  incoming?: Partial<ModuleCrudPermissions>,
): ModuleCrudPermissions {
  return {
    read: Boolean(target.read || incoming?.read),
    create: Boolean(target.create || incoming?.create),
    edit: Boolean(target.edit || incoming?.edit),
    delete: Boolean(target.delete || incoming?.delete),
  };
}

export function hasProjectTeamModulePermission(
  ctx: Pick<
    CallerRbacContext,
    | "isDesignatedOwner"
    | "isProjectOwner"
    | "assignmentStatus"
    | "projectTeamModules"
    | "projectTeamDashboardAllowed"
  >,
  moduleId: ProjectTeamModuleId,
  action: CrudAction = "read",
): boolean {
  if (ctx.isDesignatedOwner || ctx.isProjectOwner) return true;
  if (ctx.assignmentStatus !== "active" || !ctx.projectTeamDashboardAllowed) return false;
  return Boolean(ctx.projectTeamModules[moduleId]?.[action]);
}

export function resolvePostLoginRoute(
  rbac:
    | Pick<
        CallerRbacContext,
        | "isDesignatedOwner"
        | "isProjectOwner"
        | "assignmentStatus"
        | "projectTeamDashboardAllowed"
        | "adminDashboardAllowed"
      >
    | null
    | undefined,
): "/project-team" | "/admin" | "/dashboard" {
  if (!rbac) return "/dashboard";
  if (rbac.isDesignatedOwner) return "/project-team";
  if (rbac.assignmentStatus !== "active") return "/dashboard";
  if (rbac.isProjectOwner || rbac.projectTeamDashboardAllowed) return "/project-team";
  if (rbac.adminDashboardAllowed) return "/admin";
  return "/dashboard";
}

export function mapAdministratorModulesToAdminPermissions(
  adminModules: Record<AdministratorModuleId, ModuleCrudPermissions>,
  isDesignatedOwner: boolean,
): AdminPermissionKey[] {
  const perms = new Set<AdminPermissionKey>();
  if (isDesignatedOwner) {
    return [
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
    ];
  }
  if (adminModules.overview.read) perms.add("overview.view");
  if (adminModules.members.read) perms.add("members.view");
  if (adminModules.members.edit) {
    perms.add("members.discipline");
    perms.add("members.notes");
    perms.add("members.restrict");
  }
  if (adminModules.members.delete) perms.add("members.suspend");

  if (adminModules.citizens.read || adminModules.factions.read || adminModules.verification.read) {
    perms.add("citizens.view");
  }
  if (
    adminModules.citizens.create ||
    adminModules.citizens.edit ||
    adminModules.factions.create ||
    adminModules.factions.edit ||
    adminModules.verification.edit
  ) {
    perms.add("citizens.manage");
  }
  if (adminModules.admins.read) perms.add("admins.view");
  if (adminModules.admins.create || adminModules.admins.edit) perms.add("admins.manage");
  if (adminModules.admins.delete) perms.add("admins.customize_permissions");

  if (adminModules.moderation.read) perms.add("moderation.view");
  if (adminModules.moderation.create || adminModules.moderation.edit) perms.add("moderation.act");
  if (adminModules.moderation.delete) perms.add("moderation.manage_rules");

  if (adminModules.discipline.read) perms.add("discipline.view");
  if (adminModules.discipline.create || adminModules.discipline.edit) perms.add("discipline.issue");
  if (adminModules.discipline.delete) perms.add("discipline.amend_revoke");

  if (adminModules.payments.read) perms.add("payments.view");
  if (adminModules.payments.edit || adminModules.payments.delete) perms.add("payments.refund");

  if (adminModules.topups.read) perms.add("topups.view");
  if (adminModules.topups.create || adminModules.topups.edit) perms.add("topups.manage");

  if (adminModules.requests.read) perms.add("requests.view");
  if (adminModules.requests.create || adminModules.requests.edit) perms.add("requests.resolve");

  if (
    adminModules.communications.read ||
    adminModules.events.read ||
    adminModules.announcements.read
  ) {
    perms.add("communications.view");
  }
  if (
    adminModules.communications.create ||
    adminModules.communications.edit ||
    adminModules.events.create ||
    adminModules.events.edit ||
    adminModules.announcements.create ||
    adminModules.announcements.edit
  ) {
    perms.add("communications.send");
  }

  if (adminModules.reports.read) {
    perms.add("reports.view");
    perms.add("reports.export");
  }
  if (adminModules.reports.edit) perms.add("reports.financial");
  if (adminModules.audit_logs.read) perms.add("audit_logs.view");
  if (adminModules.settings.read) perms.add("settings.view");
  if (adminModules.settings.edit) perms.add("settings.security");

  return Array.from(perms);
}

export function isValidProjectTeamModuleId(value: unknown): value is ProjectTeamModuleId {
  return typeof value === "string" && PROJECT_TEAM_MODULES.some((mod) => mod.id === value);
}

export function isValidAdministratorModuleId(value: unknown): value is AdministratorModuleId {
  return typeof value === "string" && ADMINISTRATOR_MODULES.some((mod) => mod.id === value);
}

export function sanitizeRoleSlug(raw: string): string | null {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return /^[a-z0-9][a-z0-9_-]{1,63}$/.test(slug) ? slug : null;
}
