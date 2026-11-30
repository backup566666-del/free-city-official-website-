import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { BotMemberRecord, MemberStore } from "./types.js";

export const DEFAULT_PROJECT_ID = "gen-lang-client-0996936501";
export const DEFAULT_DATABASE_ID =
  "ai-studio-freecityofficial-22368aa9-6f38-41ed-9166-6aaa1378b2ef";

function parseServiceAccount(): ServiceAccount | null {
  const raw = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"]?.trim();
  if (!raw) return null;
  const parsed = JSON.parse(raw) as ServiceAccount & { private_key?: string };
  if (typeof parsed.private_key === "string") {
    parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  }
  return parsed;
}

export function initFirestoreAdmin(): { db: Firestore; projectId: string; databaseId: string } {
  const projectId =
    (process.env["FIRESTORE_PROJECT_ID"] ?? DEFAULT_PROJECT_ID).trim() || DEFAULT_PROJECT_ID;
  const databaseId =
    (process.env["FIRESTORE_DATABASE_ID"] ?? DEFAULT_DATABASE_ID).trim() || DEFAULT_DATABASE_ID;

  const serviceAccount = parseServiceAccount();
  const app =
    getApps()[0] ??
    initializeApp({
      credential: serviceAccount ? cert(serviceAccount) : applicationDefault(),
      projectId,
    });

  const db = getFirestore(app, databaseId);
  return { db, projectId, databaseId };
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asOptionalString(value: unknown, maxLen = 120): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().slice(0, 100))
    .slice(0, 50);
}

function normalizeDoc(discordUserId: string, data: Record<string, unknown>): BotMemberRecord {
  const roles = asStringArray(data["roles"]);
  const roleIds = asStringArray(data["roleIds"]);
  const inGuild =
    typeof data["inGuild"] === "boolean"
      ? data["inGuild"]
      : data["guildStatus"] === "member"
        ? true
        : data["guildStatus"] === "not_member"
          ? false
          : undefined;
  const username = asOptionalString(data["username"], 100);
  const globalName = asOptionalString(data["globalName"], 100);
  const avatarUrl = asOptionalString(data["avatarUrl"], 500);
  const xp = asOptionalNumber(data["xp"]);
  const level = asOptionalNumber(data["level"]);
  const messageCount = asOptionalNumber(data["messageCount"]);
  const vipStatus = asOptionalString(data["vipStatus"], 100);
  const premiumActive =
    typeof data["premiumActive"] === "boolean" ? data["premiumActive"] : undefined;
  const premiumTier = asOptionalString(data["premiumTier"], 100);
  const premiumExpiresAt = asOptionalString(data["premiumExpiresAt"], 64);
  const aiAccessEnabled =
    typeof data["aiAccessEnabled"] === "boolean" ? data["aiAccessEnabled"] : undefined;
  const aiAccessTier = asOptionalString(data["aiAccessTier"], 100);
  const updatedAt = asOptionalString(data["updatedAt"], 64);

  return {
    discordUserId,
    ...(inGuild !== undefined ? { inGuild } : {}),
    ...(username ? { username } : {}),
    ...(globalName ? { globalName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    roles,
    roleIds,
    ...(xp !== undefined ? { xp } : {}),
    ...(level !== undefined ? { level } : {}),
    ...(messageCount !== undefined ? { messageCount } : {}),
    ...(vipStatus ? { vipStatus } : {}),
    ...(premiumActive !== undefined ? { premiumActive } : {}),
    ...(premiumTier ? { premiumTier } : {}),
    ...(premiumExpiresAt ? { premiumExpiresAt } : {}),
    ...(aiAccessEnabled !== undefined ? { aiAccessEnabled } : {}),
    ...(aiAccessTier ? { aiAccessTier } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

export function createFirestoreMemberStore(
  db: Firestore,
  projectId: string,
  databaseId: string,
): MemberStore {
  return {
    projectId,
    databaseId,
    async ping() {
      await db.collection("botMembers").limit(1).get();
    },
    async getMember(discordUserId: string): Promise<BotMemberRecord | null> {
      const botSnap = await db.collection("botMembers").doc(discordUserId).get();
      if (botSnap.exists) {
        return normalizeDoc(discordUserId, (botSnap.data() ?? {}) as Record<string, unknown>);
      }

      // Fallback to linked website connection record if botMembers hasn't synced this user yet
      const linkedSnap = await db
        .collection("discordConnections")
        .where("discordUserId", "==", discordUserId)
        .limit(1)
        .get();

      const first = linkedSnap.docs[0];
      if (!first) return null;
      return normalizeDoc(discordUserId, first.data() as Record<string, unknown>);
    },
    async upsertMember(
      discordUserId: string,
      record: Partial<BotMemberRecord>,
    ): Promise<BotMemberRecord> {
      const now = new Date().toISOString();
      const docRef = db.collection("botMembers").doc(discordUserId);
      const existingSnap = await docRef.get();
      const existing = existingSnap.exists ? (existingSnap.data() as Record<string, unknown>) : {};

      const merged: Record<string, unknown> = {
        ...existing,
        ...record,
        discordUserId,
        updatedAt: now,
      };
      await docRef.set(merged, { merge: true });
      return normalizeDoc(discordUserId, merged);
    },
  };
}
