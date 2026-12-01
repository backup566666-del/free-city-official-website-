// Server-only Discord OAuth2, guild membership, and Firestore Admin persistence.
// Never import this file from client components.
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  DISCORD_API,
  DISCORD_STATE_TTL_MS,
  discordAvatarUrl,
  interpretMemberResponse,
  normalizeRedirectOrigin,
  type MembershipResult,
} from "./discord";
import type { BotSyncStatus } from "./firebase";
import * as firebaseAdmin from "./firebase-admin.server";
import {
  firestoreDeleteDoc,
  firestoreFindConnectionByDiscordUserId,
  firestoreGetDoc,
  firestoreQueryByField,
  firestoreSetDoc,
  isFirestoreAdminConfigured,
} from "./firebase-admin.server";
import { fetchRailwayBotMember, type RailwayMemberLookupResult } from "./freecity-bot.server";
import {
  formatFreeCityPlayerId,
  isValidFreeCityPlayerId,
  type PlayerIdentityRecord,
} from "./topup-system";

export type DiscordTokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
  token_type: string;
};

export type DiscordUser = {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
};

type StoredOAuthState = {
  stateHash: string;
  userId: string;
  redirectUri: string;
  expiresAt: string;
};

type StoredOAuthTokens = {
  userId: string;
  accessToken: string;
  refreshToken?: string;
  scope?: string;
  expiresAt: string;
  updatedAt: string;
};

type StoredDiscordConnection = {
  userId: string;
  discordUserId: string;
  freeCityPlayerId?: string;
  username: string;
  globalName?: string;
  avatarUrl?: string;
  guildStatus: "unknown" | "member" | "not_member" | "reconnect_required";
  guildPending: boolean;
  roleIds?: string[];
  roles?: string[];
  level?: number;
  xp?: number;
  messageCount?: number;
  vipStatus?: string;
  premiumActive?: boolean;
  premiumTier?: string;
  premiumExpiresAt?: string;
  aiAccessEnabled?: boolean;
  aiAccessTier?: string;
  guildJoinedAt?: string;
  guildCheckedAt?: string;
  botSyncedAt?: string;
  botSyncStatus?: BotSyncStatus;
  connectedAt: string;
  updatedAt: string;
};

const runtimeDiscordConnections = new Map<string, StoredDiscordConnection>();
const runtimeDiscordOAuthTokens = new Map<string, StoredOAuthTokens>();
const runtimePlayerIdentities = new Map<string, PlayerIdentityRecord>();

export function resetDiscordRuntimeMemoryForTests(): void {
  runtimeDiscordConnections.clear();
  runtimeDiscordOAuthTokens.clear();
  runtimePlayerIdentities.clear();
}

async function readDiscordConnectionDoc(
  userId: string,
  adminReady: boolean,
  userIdToken?: string | null,
): Promise<StoredDiscordConnection | null> {
  if (adminReady) {
    return firestoreGetDoc<StoredDiscordConnection>("discordConnections", userId);
  }
  const mem = runtimeDiscordConnections.get(userId);
  if (mem) return structuredClone(mem);
  if (userIdToken && typeof firebaseAdmin.firestoreGetDocWithUserToken === "function") {
    return firebaseAdmin
      .firestoreGetDocWithUserToken<StoredDiscordConnection>(
        "discordConnections",
        userId,
        userIdToken,
      )
      .catch(() => null);
  }
  return null;
}

async function writeDiscordConnectionDoc(
  userId: string,
  data: StoredDiscordConnection,
  adminReady: boolean,
): Promise<void> {
  runtimeDiscordConnections.set(userId, structuredClone(data));
  if (adminReady) {
    await firestoreSetDoc("discordConnections", userId, data);
  }
}

async function findDiscordConnectionOwner(
  discordUserId: string,
  adminReady: boolean,
): Promise<{ userId: string } | null> {
  if (adminReady) {
    return firestoreFindConnectionByDiscordUserId(discordUserId);
  }
  for (const conn of runtimeDiscordConnections.values()) {
    if (conn.discordUserId === discordUserId) {
      return { userId: conn.userId };
    }
  }
  return null;
}

export function discordEnv() {
  const clientId = (process.env["DISCORD_CLIENT_ID"] ?? "").trim();
  const clientSecret = (process.env["DISCORD_CLIENT_SECRET"] ?? "").trim();
  const guildId = (process.env["DISCORD_GUILD_ID"] ?? "").trim();
  return {
    clientId,
    clientSecret,
    guildId,
    oauthConfigured: Boolean(clientId && clientSecret),
    guildConfigured: Boolean(guildId),
  };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...buf))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function tokenRequest(
  body: Record<string, string>,
): Promise<{ ok: true; data: DiscordTokenResponse } | { ok: false; status: number; text: string }> {
  const res = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`Discord token request failed [${res.status}]: ${text}`);
    return { ok: false, status: res.status, text };
  }
  return { ok: true, data: (await res.json()) as DiscordTokenResponse };
}

export function exchangeCode(code: string, redirectUri: string) {
  const { clientId, clientSecret } = discordEnv();
  return tokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });
}

export function refreshAccessToken(refreshToken: string) {
  const { clientId, clientSecret } = discordEnv();
  return tokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
}

export async function revokeToken(token: string): Promise<void> {
  const { clientId, clientSecret } = discordEnv();
  if (!clientId || !clientSecret || !token) return;
  try {
    const res = await fetch(`${DISCORD_API}/oauth2/token/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        token,
      }).toString(),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) console.error(`Discord token revoke failed [${res.status}]: ${await res.text()}`);
  } catch (err) {
    console.error("Discord token revoke error:", err);
  }
}

export async function fetchDiscordUser(accessToken: string): Promise<DiscordUser | null> {
  const res = await fetch(`${DISCORD_API}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    console.error(`Discord /users/@me failed [${res.status}]: ${await res.text()}`);
    return null;
  }
  const u = (await res.json()) as DiscordUser;
  return {
    id: u.id,
    username: u.username,
    global_name: u.global_name ?? null,
    avatar: u.avatar ?? null,
  };
}

export async function fetchOwnGuildMembership(
  accessToken: string,
  guildId: string,
): Promise<MembershipResult> {
  const res = await fetch(`${DISCORD_API}/users/@me/guilds/${encodeURIComponent(guildId)}/member`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text();
  if (!res.ok && res.status !== 404)
    console.error(`Discord guild member check failed [${res.status}]: ${text}`);
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return interpretMemberResponse(res.status, body);
}

type SignedOAuthStatePayload = {
  u: string;
  r: string;
  e: number;
  n: string;
};

function signStatePayload(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

export function createSignedOAuthState(
  userId: string,
  redirectUri: string,
  clientSecret: string,
): string {
  const payload: SignedOAuthStatePayload = {
    u: userId,
    r: redirectUri,
    e: Date.now() + DISCORD_STATE_TTL_MS,
    n: randomToken(16),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = signStatePayload(payloadB64, clientSecret);
  return `fc1.${payloadB64}.${sigB64}`;
}

function verifySignedOAuthState(
  state: string,
  expectedUserId: string,
  clientSecret: string,
): StoredOAuthState | null {
  if (!state.startsWith("fc1.") || !clientSecret) return null;
  const parts = state.split(".");
  if (parts.length !== 3) return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = signStatePayload(payloadB64, clientSecret);
  const sigBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as Partial<SignedOAuthStatePayload>;
    if (
      typeof parsed.u !== "string" ||
      typeof parsed.r !== "string" ||
      typeof parsed.e !== "number" ||
      parsed.u !== expectedUserId ||
      parsed.e < Date.now()
    ) {
      return null;
    }
    const url = new URL(parsed.r);
    if (!normalizeRedirectOrigin(url.origin)) return null;
    return {
      stateHash: "",
      userId: parsed.u,
      redirectUri: parsed.r,
      expiresAt: new Date(parsed.e).toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveOAuthState(
  userId: string,
  state: string,
  redirectUri: string,
): Promise<void> {
  const stateHash = await sha256Hex(state);
  const expiresAt = new Date(Date.now() + DISCORD_STATE_TTL_MS).toISOString();
  const payload: StoredOAuthState = {
    stateHash,
    userId,
    redirectUri,
    expiresAt,
  };
  await firestoreSetDoc("discordOAuthStates", stateHash, payload);
}

export async function issueOAuthState(userId: string, redirectUri: string): Promise<string> {
  if (await isFirestoreAdminConfigured()) {
    const state = randomToken(32);
    await saveOAuthState(userId, state, redirectUri);
    return state;
  }
  const { clientSecret } = discordEnv();
  return createSignedOAuthState(userId, redirectUri, clientSecret);
}

export async function consumeOAuthState(
  state: string,
  expectedUserId: string,
): Promise<StoredOAuthState | null> {
  if (state.startsWith("fc1.")) {
    const { clientSecret } = discordEnv();
    return verifySignedOAuthState(state, expectedUserId, clientSecret);
  }
  if (!(await isFirestoreAdminConfigured())) {
    return null;
  }
  const stateHash = await sha256Hex(state);
  const record = await firestoreGetDoc<StoredOAuthState>("discordOAuthStates", stateHash);
  await firestoreDeleteDoc("discordOAuthStates", stateHash);
  if (!record) return null;
  if (record.userId !== expectedUserId) return null;
  if (Number.isNaN(Date.parse(record.expiresAt)) || Date.parse(record.expiresAt) < Date.now()) {
    return null;
  }
  return record;
}

export async function saveOAuthTokens(
  userId: string,
  tokens: DiscordTokenResponse,
  previousRefresh?: string,
): Promise<void> {
  const now = new Date().toISOString();
  const refreshToken = tokens.refresh_token ?? previousRefresh;
  const doc: StoredOAuthTokens = {
    userId,
    accessToken: tokens.access_token,
    ...(refreshToken ? { refreshToken } : {}),
    ...(tokens.scope ? { scope: tokens.scope } : {}),
    expiresAt: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
    updatedAt: now,
  };
  runtimeDiscordOAuthTokens.set(userId, structuredClone(doc));
  if (await isFirestoreAdminConfigured()) {
    await firestoreSetDoc("discordOAuthTokens", userId, doc);
  }
}

async function clearOAuthTokens(userId: string, adminReady: boolean): Promise<void> {
  runtimeDiscordOAuthTokens.delete(userId);
  if (adminReady) {
    await firestoreDeleteDoc("discordOAuthTokens", userId).catch(() => undefined);
  }
}

async function getValidAccessToken(userId: string, adminReady: boolean): Promise<string | null> {
  const row = adminReady
    ? await firestoreGetDoc<StoredOAuthTokens>("discordOAuthTokens", userId)
    : (runtimeDiscordOAuthTokens.get(userId) ?? null);
  if (!row || !row.accessToken) return null;
  if (Date.parse(row.expiresAt) - Date.now() > 60_000) {
    return row.accessToken;
  }
  if (!row.refreshToken) {
    await clearOAuthTokens(userId, adminReady);
    return null;
  }
  const refreshed = await refreshAccessToken(row.refreshToken);
  if (!refreshed.ok) {
    await clearOAuthTokens(userId, adminReady);
    return null;
  }
  await saveOAuthTokens(userId, refreshed.data, row.refreshToken);
  return refreshed.data.access_token;
}

function mergeConnectionRecord(params: {
  userId: string;
  existing: StoredDiscordConnection | null;
  discordUser?: DiscordUser;
  membership?: MembershipResult;
  railway: RailwayMemberLookupResult;
  now: string;
}): StoredDiscordConnection {
  const { userId, existing, discordUser, membership, railway, now } = params;

  const syncedUsername = railway.status === "synced" ? railway.data.username : undefined;
  const syncedGlobalName = railway.status === "synced" ? railway.data.globalName : undefined;
  const syncedAvatarUrl = railway.status === "synced" ? railway.data.avatarUrl : undefined;

  const discordUserId = discordUser?.id ?? existing?.discordUserId ?? "";
  const username = discordUser?.username ?? syncedUsername ?? existing?.username ?? "";
  const globalName = discordUser?.global_name ?? syncedGlobalName ?? existing?.globalName;
  const avatarUrl = discordUser
    ? discordAvatarUrl(discordUser.id, discordUser.avatar)
    : (existing?.avatarUrl ?? syncedAvatarUrl);

  let guildStatus: StoredDiscordConnection["guildStatus"] = existing?.guildStatus ?? "unknown";
  let guildPending = existing?.guildPending ?? false;
  let roleIds = existing?.roleIds ?? [];
  let guildJoinedAt = existing?.guildJoinedAt;
  let guildCheckedAt = existing?.guildCheckedAt;

  if (membership) {
    guildCheckedAt = now;
    if (membership.kind === "member") {
      guildStatus = "member";
      guildPending = membership.pending;
      roleIds = membership.roleIds;
      if (membership.joinedAt) guildJoinedAt = membership.joinedAt;
    } else if (membership.kind === "not_member") {
      guildStatus = "not_member";
      guildPending = false;
      roleIds = [];
      guildJoinedAt = undefined;
    } else if (membership.kind === "reconnect_required") {
      guildStatus = "reconnect_required";
    }
  } else if (
    railway.status === "synced" &&
    typeof railway.data.inGuild === "boolean" &&
    guildStatus === "unknown"
  ) {
    guildStatus = railway.data.inGuild ? "member" : "not_member";
    guildCheckedAt = now;
  }

  const botSyncStatus: BotSyncStatus = railway.status;
  const syncedData = railway.status === "synced" ? railway.data : null;

  const roles =
    syncedData && syncedData.roles.length > 0
      ? syncedData.roles
      : guildStatus === "not_member"
        ? []
        : existing?.roles;

  if (syncedData && syncedData.roleIds.length > 0 && roleIds.length === 0) {
    roleIds = syncedData.roleIds;
  }

  const level = syncedData?.level ?? existing?.level;
  const xp = syncedData?.xp ?? existing?.xp;
  const messageCount = syncedData?.messageCount ?? existing?.messageCount;
  const vipStatus = syncedData?.vipStatus ?? existing?.vipStatus;
  const premiumActive = syncedData?.premiumActive ?? existing?.premiumActive;
  const premiumTier = syncedData?.premiumTier ?? existing?.premiumTier;
  const premiumExpiresAt = syncedData?.premiumExpiresAt ?? existing?.premiumExpiresAt;
  const aiAccessEnabled = syncedData?.aiAccessEnabled ?? existing?.aiAccessEnabled;
  const aiAccessTier = syncedData?.aiAccessTier ?? existing?.aiAccessTier;
  const botSyncedAt = syncedData ? now : existing?.botSyncedAt;
  const freeCityPlayerId = formatFreeCityPlayerId(discordUserId) ?? existing?.freeCityPlayerId;

  return {
    userId,
    discordUserId,
    ...(freeCityPlayerId ? { freeCityPlayerId } : {}),
    username,
    ...(globalName ? { globalName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    guildStatus,
    guildPending,
    ...(roleIds.length > 0 ? { roleIds } : {}),
    ...(roles && roles.length > 0 ? { roles } : {}),
    ...(level !== undefined ? { level } : {}),
    ...(xp !== undefined ? { xp } : {}),
    ...(messageCount !== undefined ? { messageCount } : {}),
    ...(vipStatus ? { vipStatus } : {}),
    ...(premiumActive !== undefined ? { premiumActive } : {}),
    ...(premiumTier ? { premiumTier } : {}),
    ...(premiumExpiresAt ? { premiumExpiresAt } : {}),
    ...(aiAccessEnabled !== undefined ? { aiAccessEnabled } : {}),
    ...(aiAccessTier ? { aiAccessTier } : {}),
    ...(guildJoinedAt ? { guildJoinedAt } : {}),
    ...(guildCheckedAt ? { guildCheckedAt } : {}),
    ...(botSyncedAt ? { botSyncedAt } : {}),
    botSyncStatus,
    connectedAt: existing?.connectedAt ?? now,
    updatedAt: now,
  };
}

export async function ensurePermanentPlayerIdentity(params: {
  userId: string;
  discordUserId: string;
  discordUsername?: string;
  now?: string;
}): Promise<PlayerIdentityRecord> {
  const discordUserId = params.discordUserId.trim();
  const freeCityPlayerId = formatFreeCityPlayerId(discordUserId);
  if (!freeCityPlayerId) {
    throw new Error("A valid Discord User ID is required to issue a Free City Player ID.");
  }

  const now = params.now ?? new Date().toISOString();
  const adminReady = await isFirestoreAdminConfigured();
  if (!adminReady) {
    const existingRuntime = runtimePlayerIdentities.get(params.userId);
    if (
      existingRuntime &&
      existingRuntime.freeCityPlayerId &&
      isValidFreeCityPlayerId(existingRuntime.freeCityPlayerId)
    ) {
      const preserved: PlayerIdentityRecord = {
        ...existingRuntime,
        discordUserId: existingRuntime.discordUserId || discordUserId,
        ...(params.discordUsername ? { discordUsername: params.discordUsername } : {}),
        locked: true,
        updatedAt: now,
      };
      runtimePlayerIdentities.set(params.userId, structuredClone(preserved));
      return preserved;
    }

    for (const row of runtimePlayerIdentities.values()) {
      if (row.freeCityPlayerId === freeCityPlayerId && row.userId !== params.userId) {
        throw new Error("This Free City Player ID is already permanently bound to another member.");
      }
    }

    const runtimeRecord: PlayerIdentityRecord = {
      userId: params.userId,
      discordUserId,
      freeCityPlayerId,
      ...(params.discordUsername ? { discordUsername: params.discordUsername } : {}),
      locked: true,
      createdAt: existingRuntime?.createdAt || now,
      updatedAt: now,
    };
    runtimePlayerIdentities.set(params.userId, structuredClone(runtimeRecord));
    return runtimeRecord;
  }

  const existing = await firestoreGetDoc<PlayerIdentityRecord>("playerIdentities", params.userId);
  if (existing && existing.freeCityPlayerId && isValidFreeCityPlayerId(existing.freeCityPlayerId)) {
    // Preserve permanent Free City Player ID forever even when Discord username changes.
    const preserved: PlayerIdentityRecord = {
      userId: params.userId,
      discordUserId: existing.discordUserId || discordUserId,
      freeCityPlayerId: existing.freeCityPlayerId,
      ...(existing.provisionalPlayerId
        ? { provisionalPlayerId: existing.provisionalPlayerId }
        : {}),
      ...(params.discordUsername
        ? { discordUsername: params.discordUsername }
        : existing.discordUsername
          ? { discordUsername: existing.discordUsername }
          : {}),
      locked: true,
      createdAt: existing.createdAt || now,
      updatedAt: now,
    };
    runtimePlayerIdentities.set(params.userId, structuredClone(preserved));
    await firestoreSetDoc("playerIdentities", params.userId, preserved);
    return preserved;
  }

  const conflicting = await firestoreQueryByField<PlayerIdentityRecord>(
    "playerIdentities",
    "freeCityPlayerId",
    freeCityPlayerId,
    1,
  );
  if (conflicting[0] && conflicting[0].userId !== params.userId) {
    throw new Error("This Free City Player ID is already permanently bound to another member.");
  }

  const upgradedFromProvisional =
    existing?.freeCityPlayerId && !isValidFreeCityPlayerId(existing.freeCityPlayerId)
      ? existing.freeCityPlayerId
      : existing?.provisionalPlayerId;

  const created: PlayerIdentityRecord = {
    userId: params.userId,
    discordUserId,
    freeCityPlayerId,
    ...(upgradedFromProvisional ? { provisionalPlayerId: upgradedFromProvisional } : {}),
    ...(params.discordUsername ? { discordUsername: params.discordUsername } : {}),
    locked: true,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  runtimePlayerIdentities.set(params.userId, structuredClone(created));
  await firestoreSetDoc("playerIdentities", params.userId, created);
  return created;
}

export async function getMemberPermanentPlayerIdentity(
  userId: string,
  userIdToken?: string | null,
): Promise<PlayerIdentityRecord | null> {
  const adminReady = await isFirestoreAdminConfigured();
  if (!adminReady) {
    const runtimeIdentity = runtimePlayerIdentities.get(userId);
    if (runtimeIdentity?.freeCityPlayerId) return structuredClone(runtimeIdentity);
    const runtimeConn = await readDiscordConnectionDoc(userId, false, userIdToken);
    if (runtimeConn?.discordUserId) {
      return ensurePermanentPlayerIdentity({
        userId,
        discordUserId: runtimeConn.discordUserId,
        discordUsername: runtimeConn.username,
      });
    }
    return null;
  }
  const identity = await firestoreGetDoc<PlayerIdentityRecord>("playerIdentities", userId);
  if (identity?.freeCityPlayerId) return identity;
  const conn = await firestoreGetDoc<StoredDiscordConnection>("discordConnections", userId);
  if (conn?.discordUserId) {
    return await ensurePermanentPlayerIdentity({
      userId,
      discordUserId: conn.discordUserId,
      discordUsername: conn.username,
    });
  }
  return null;
}

export async function getMemberDiscordConnectionSummary(
  userId: string,
  userIdToken?: string | null,
): Promise<StoredDiscordConnection | null> {
  const adminReady = await isFirestoreAdminConfigured();
  return readDiscordConnectionDoc(userId, adminReady, userIdToken);
}

export async function completeMemberDiscordLink(params: {
  userId: string;
  code: string;
  state: string;
  userIdToken?: string | null;
}): Promise<
  | { ok: true; botSyncStatus: BotSyncStatus; freeCityPlayerId: string; message?: string }
  | { ok: false; status: number; message: string }
> {
  const { oauthConfigured, guildId } = discordEnv();
  if (!oauthConfigured) {
    return {
      ok: false,
      status: 503,
      message: "Discord linking is temporarily unavailable. Please try again later.",
    };
  }

  const stateRecord = await consumeOAuthState(params.state, params.userId);
  if (!stateRecord) {
    return {
      ok: false,
      status: 400,
      message:
        "This Discord authorization link expired or belongs to another member. Please try again.",
    };
  }

  const tokens = await exchangeCode(params.code, stateRecord.redirectUri);
  if (!tokens.ok) {
    return {
      ok: false,
      status: 400,
      message: "Discord rejected the authorization code. Please try connecting again.",
    };
  }

  const discordUser = await fetchDiscordUser(tokens.data.access_token);
  if (!discordUser) {
    return { ok: false, status: 502, message: "Could not load your Discord account profile." };
  }

  const adminReady = await isFirestoreAdminConfigured();
  const existingOwner = await findDiscordConnectionOwner(discordUser.id, adminReady);
  if (existingOwner && existingOwner.userId !== params.userId) {
    await revokeToken(tokens.data.access_token);
    return {
      ok: false,
      status: 409,
      message: "This Discord account is already connected to another Free City member.",
    };
  }

  const existingConnection = await readDiscordConnectionDoc(
    params.userId,
    adminReady,
    params.userIdToken,
  );
  const membership = guildId
    ? await fetchOwnGuildMembership(tokens.data.access_token, guildId)
    : undefined;
  const railway = await fetchRailwayBotMember(discordUser.id);
  const now = new Date().toISOString();

  await saveOAuthTokens(params.userId, tokens.data);

  const merged = mergeConnectionRecord({
    userId: params.userId,
    existing: existingConnection,
    discordUser,
    ...(membership ? { membership } : {}),
    railway,
    now,
  });

  await writeDiscordConnectionDoc(params.userId, merged, adminReady);
  const identity = await ensurePermanentPlayerIdentity({
    userId: params.userId,
    discordUserId: discordUser.id,
    discordUsername: discordUser.username,
    now,
  });

  return {
    ok: true,
    botSyncStatus: railway.status,
    freeCityPlayerId: identity.freeCityPlayerId,
    ...(railway.status !== "synced" ? { message: railway.message } : {}),
  };
}

export async function syncMemberDiscordAndBot(
  userId: string,
  userIdToken?: string | null,
): Promise<
  | { ok: true; botSyncStatus: BotSyncStatus; freeCityPlayerId?: string; message?: string }
  | { ok: false; status: number; message: string }
> {
  const adminReady = await isFirestoreAdminConfigured();
  const existing = await readDiscordConnectionDoc(userId, adminReady, userIdToken);
  if (!existing || !existing.discordUserId) {
    return { ok: false, status: 404, message: "Connect your Discord account first." };
  }

  const { guildId } = discordEnv();
  const accessToken = await getValidAccessToken(userId, adminReady);
  let discordUser: DiscordUser | undefined;
  let membership: MembershipResult | undefined;

  if (accessToken) {
    discordUser = (await fetchDiscordUser(accessToken)) ?? undefined;
    if (guildId) {
      membership = await fetchOwnGuildMembership(accessToken, guildId);
    }
  } else {
    membership = { kind: "reconnect_required" };
  }

  const railway = await fetchRailwayBotMember(existing.discordUserId);
  const now = new Date().toISOString();

  const merged = mergeConnectionRecord({
    userId,
    existing,
    ...(discordUser ? { discordUser } : {}),
    ...(membership ? { membership } : {}),
    railway,
    now,
  });

  await writeDiscordConnectionDoc(userId, merged, adminReady);
  const identity = await ensurePermanentPlayerIdentity({
    userId,
    discordUserId: merged.discordUserId,
    discordUsername: merged.username,
    now,
  });

  return {
    ok: true,
    botSyncStatus: railway.status,
    freeCityPlayerId: identity.freeCityPlayerId,
    ...(railway.status !== "synced" ? { message: railway.message } : {}),
  };
}

export async function disconnectMemberDiscord(userId: string): Promise<void> {
  const adminReady = await isFirestoreAdminConfigured();
  const tokenRow = adminReady
    ? await firestoreGetDoc<StoredOAuthTokens>("discordOAuthTokens", userId)
    : (runtimeDiscordOAuthTokens.get(userId) ?? null);
  if (tokenRow) {
    await revokeToken(tokenRow.refreshToken ?? tokenRow.accessToken);
  }
  runtimeDiscordOAuthTokens.delete(userId);
  runtimeDiscordConnections.delete(userId);
  if (adminReady) {
    await Promise.all([
      firestoreDeleteDoc("discordOAuthTokens", userId),
      firestoreDeleteDoc("discordConnections", userId),
    ]);
  }
}
