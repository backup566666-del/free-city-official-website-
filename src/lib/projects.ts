export const DEFAULT_PROJECT_ID = "free-city-official";
export const DEFAULT_PROJECT_NAME = "Free City Official";
export const DEFAULT_PROJECT_DOMAIN = "freecity.gg";

export type ProjectWebsiteStatus = "active" | "maintenance" | "archived";

export interface ProjectWebsiteRecord {
  projectId: string;
  name: string;
  slug: string;
  domain: string;
  description: string;
  status: ProjectWebsiteStatus;
  ownerUid: string | null;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
  createdByEmail: string;
}

export interface AccessibleProjectSummary {
  projectId: string;
  name: string;
  slug: string;
  domain: string;
  description: string;
  status: ProjectWebsiteStatus;
  ownerEmail: string;
  isProjectOwner: boolean;
  hasProjectTeamAccess: boolean;
  hasAdminAccess: boolean;
  roleNames: string[];
  updatedAt: string;
}

const PROJECT_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

export function sanitizeProjectId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || !PROJECT_ID_RE.test(normalized)) return null;
  return normalized;
}

export function slugifyProjectName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  if (cleaned.length >= 2 && PROJECT_ID_RE.test(cleaned)) {
    return cleaned;
  }
  return `project-${Date.now().toString(36)}`;
}

export function buildScopedDocId(projectId: string, docId: string): string {
  const cleanProjectId = sanitizeProjectId(projectId) ?? DEFAULT_PROJECT_ID;
  if (cleanProjectId === DEFAULT_PROJECT_ID) {
    return docId;
  }
  return `${cleanProjectId}__${docId}`;
}

export function matchesProjectScope(
  recordProjectId: unknown,
  targetProjectId: string,
): boolean {
  const normalizedTarget =
    sanitizeProjectId(targetProjectId) ?? DEFAULT_PROJECT_ID;
  const normalizedRecord =
    typeof recordProjectId === "string" && recordProjectId.trim()
      ? (sanitizeProjectId(recordProjectId) ?? DEFAULT_PROJECT_ID)
      : DEFAULT_PROJECT_ID;
  return normalizedRecord === normalizedTarget;
}
