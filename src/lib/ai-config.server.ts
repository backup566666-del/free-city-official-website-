// Server-only configuration, masked secret resolution, rate-limiting, and usage monitoring
// for FREE CITY AI. Never import this module in client components.
import { createHash } from "node:crypto";
import {
  isValidAiModelId,
  isValidAiSearchProviderId,
  type AiAdminSettingsView,
  type AiModelId,
  type AiPublicStatus,
  type AiSearchProviderId,
  type AiUsageMetricsView,
} from "./ai";
import {
  firestoreGetDoc,
  firestoreSetDoc,
  isFirestoreAdminConfigured,
} from "./firebase-admin.server";

const AI_CONFIG_COLLECTION = "aiConfig";
const AI_SETTINGS_DOC_ID = "settings";
const AI_USAGE_COLLECTION = "aiUsage";
const AI_USAGE_DOC_ID = "summary";
const AI_SECRETS_COLLECTION = "aiSecrets";
const AI_SECRETS_DOC_ID = "credentials";

const DEFAULT_MAINTENANCE_MESSAGE =
  "FREE CITY AI is temporarily paused by an administrator. Please check back shortly or visit Support.";

type StoredAiSettings = {
  enabled: boolean;
  model: AiModelId;
  searchProvider: AiSearchProviderId;
  memberHourlyLimit: number;
  guestHourlyLimit: number;
  maxInputChars: number;
  maintenanceMessage: string;
  updatedAt: string | null;
  updatedBy: string | null;
};

type StoredAiSecrets = {
  geminiApiKey?: string;
  searchApiKey?: string;
  searchEngineId?: string;
  updatedAt?: string;
};

type EffectiveAiSecrets = {
  geminiApiKey: string;
  geminiKeySource: "env" | "admin_store" | "none";
  searchApiKey: string;
  searchKeySource: "env" | "admin_store" | "none";
  searchEngineId: string;
};

let runtimeSettingsOverride: Partial<StoredAiSettings> | null = null;
let runtimeSecretsOverride: StoredAiSecrets = {};
let runtimeUsage: AiUsageMetricsView = {
  totalRequests: 0,
  memberRequests: 0,
  guestRequests: 0,
  searchRequests: 0,
  errorCount: 0,
  lastRequestAt: null,
};

const rateLimitBuckets = new Map<string, number[]>();
const ONE_HOUR_MS = 60 * 60 * 1000;

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number): number {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function maskSecret(secret: string): string | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

function readEnvSettings(): StoredAiSettings {
  const rawModel = process.env["AI_MODEL"]?.trim();
  const model: AiModelId = isValidAiModelId(rawModel) ? rawModel : "gemini-4-hydrogen";

  const rawProvider = process.env["AI_SEARCH_PROVIDER"]?.trim().toLowerCase();
  const searchProvider: AiSearchProviderId = isValidAiSearchProviderId(rawProvider)
    ? rawProvider
    : "none";

  const rawEnabled = process.env["AI_ENABLED"]?.trim().toLowerCase();
  const enabled = rawEnabled === "false" || rawEnabled === "0" ? false : true;

  return {
    enabled,
    model,
    searchProvider,
    memberHourlyLimit: parseBoundedInt(process.env["AI_MEMBER_HOURLY_LIMIT"], 40, 1, 500),
    guestHourlyLimit: parseBoundedInt(process.env["AI_GUEST_HOURLY_LIMIT"], 12, 0, 100),
    maxInputChars: parseBoundedInt(process.env["AI_MAX_INPUT_CHARS"], 1500, 100, 4000),
    maintenanceMessage: DEFAULT_MAINTENANCE_MESSAGE,
    updatedAt: null,
    updatedBy: null,
  };
}

function mergeSettings(
  base: StoredAiSettings,
  overlay?: Partial<StoredAiSettings> | null,
): StoredAiSettings {
  if (!overlay) return base;
  return {
    enabled: typeof overlay.enabled === "boolean" ? overlay.enabled : base.enabled,
    model: isValidAiModelId(overlay.model) ? overlay.model : base.model,
    searchProvider: isValidAiSearchProviderId(overlay.searchProvider)
      ? overlay.searchProvider
      : base.searchProvider,
    memberHourlyLimit: parseBoundedInt(overlay.memberHourlyLimit, base.memberHourlyLimit, 1, 500),
    guestHourlyLimit: parseBoundedInt(overlay.guestHourlyLimit, base.guestHourlyLimit, 0, 100),
    maxInputChars: parseBoundedInt(overlay.maxInputChars, base.maxInputChars, 100, 4000),
    maintenanceMessage:
      typeof overlay.maintenanceMessage === "string" && overlay.maintenanceMessage.trim()
        ? overlay.maintenanceMessage.trim().slice(0, 300)
        : base.maintenanceMessage,
    updatedAt: typeof overlay.updatedAt === "string" ? overlay.updatedAt : base.updatedAt,
    updatedBy: typeof overlay.updatedBy === "string" ? overlay.updatedBy : base.updatedBy,
  };
}

export async function getEffectiveAiRuntime(): Promise<{
  settings: StoredAiSettings;
  secrets: EffectiveAiSecrets;
  usage: AiUsageMetricsView;
  persistenceMode: "firestore" | "runtime_memory";
}> {
  const envDefaults = readEnvSettings();
  const adminConfigured = await isFirestoreAdminConfigured();

  let dbSettings: Partial<StoredAiSettings> | null = null;
  let dbSecrets: StoredAiSecrets | null = null;
  let dbUsage: Partial<AiUsageMetricsView> | null = null;
  let persistenceMode: "firestore" | "runtime_memory" = "runtime_memory";

  if (adminConfigured) {
    try {
      const [sDoc, secDoc, uDoc] = await Promise.all([
        firestoreGetDoc<Partial<StoredAiSettings>>(AI_CONFIG_COLLECTION, AI_SETTINGS_DOC_ID),
        firestoreGetDoc<StoredAiSecrets>(AI_SECRETS_COLLECTION, AI_SECRETS_DOC_ID),
        firestoreGetDoc<Partial<AiUsageMetricsView>>(AI_USAGE_COLLECTION, AI_USAGE_DOC_ID),
      ]);
      dbSettings = sDoc;
      dbSecrets = secDoc;
      dbUsage = uDoc;
      persistenceMode = "firestore";
    } catch (err) {
      console.error("Failed reading Firestore AI config, using env/runtime defaults:", err);
    }
  }

  const settings = mergeSettings(
    envDefaults,
    persistenceMode === "firestore" ? dbSettings : runtimeSettingsOverride,
  );

  const storeGeminiKey =
    (persistenceMode === "firestore"
      ? dbSecrets?.geminiApiKey
      : runtimeSecretsOverride.geminiApiKey
    )?.trim() ?? "";
  const envGeminiKey = process.env["GEMINI_API_KEY"]?.trim() ?? "";
  const geminiApiKey = storeGeminiKey || envGeminiKey;
  const geminiKeySource: EffectiveAiSecrets["geminiKeySource"] = storeGeminiKey
    ? "admin_store"
    : envGeminiKey
      ? "env"
      : "none";

  const storeSearchKey =
    (persistenceMode === "firestore"
      ? dbSecrets?.searchApiKey
      : runtimeSecretsOverride.searchApiKey
    )?.trim() ?? "";
  const envSearchKey = process.env["AI_SEARCH_API_KEY"]?.trim() ?? "";
  const searchApiKey = storeSearchKey || envSearchKey;
  const searchKeySource: EffectiveAiSecrets["searchKeySource"] = storeSearchKey
    ? "admin_store"
    : envSearchKey
      ? "env"
      : "none";

  const storeEngineId =
    (persistenceMode === "firestore"
      ? dbSecrets?.searchEngineId
      : runtimeSecretsOverride.searchEngineId
    )?.trim() ?? "";
  const envEngineId = process.env["AI_SEARCH_ENGINE_ID"]?.trim() ?? "";
  const searchEngineId = storeEngineId || envEngineId;

  const usage: AiUsageMetricsView =
    persistenceMode === "firestore" && dbUsage
      ? {
          totalRequests: parseBoundedInt(dbUsage.totalRequests, 0, 0, 1_000_000_000),
          memberRequests: parseBoundedInt(dbUsage.memberRequests, 0, 0, 1_000_000_000),
          guestRequests: parseBoundedInt(dbUsage.guestRequests, 0, 0, 1_000_000_000),
          searchRequests: parseBoundedInt(dbUsage.searchRequests, 0, 0, 1_000_000_000),
          errorCount: parseBoundedInt(dbUsage.errorCount, 0, 0, 1_000_000_000),
          lastRequestAt: typeof dbUsage.lastRequestAt === "string" ? dbUsage.lastRequestAt : null,
        }
      : { ...runtimeUsage };

  return {
    settings,
    secrets: {
      geminiApiKey,
      geminiKeySource,
      searchApiKey,
      searchKeySource,
      searchEngineId,
    },
    usage,
    persistenceMode,
  };
}

export function isSearchConfigured(
  provider: AiSearchProviderId,
  secrets: EffectiveAiSecrets,
): boolean {
  if (provider === "none") return false;
  if (provider === "gemini_google_search") {
    return Boolean(secrets.geminiApiKey);
  }
  if (provider === "google_custom_search") {
    return Boolean(secrets.searchApiKey && secrets.searchEngineId);
  }
  return Boolean(secrets.searchApiKey);
}

export async function getPublicAiStatus(): Promise<AiPublicStatus> {
  const { settings, secrets } = await getEffectiveAiRuntime();
  return {
    enabled: settings.enabled,
    model: settings.model,
    geminiConfigured: Boolean(secrets.geminiApiKey),
    searchProvider: settings.searchProvider,
    searchConfigured: isSearchConfigured(settings.searchProvider, secrets),
    maintenanceMessage: settings.maintenanceMessage,
    memberHourlyLimit: settings.memberHourlyLimit,
    guestHourlyLimit: settings.guestHourlyLimit,
    maxInputChars: settings.maxInputChars,
  };
}

export async function getAdminAiSettingsView(): Promise<AiAdminSettingsView> {
  const { settings, secrets, usage, persistenceMode } = await getEffectiveAiRuntime();
  return {
    settings: { ...settings },
    credentials: {
      geminiKeyConfigured: Boolean(secrets.geminiApiKey),
      geminiKeySource: secrets.geminiKeySource,
      geminiKeyMasked: maskSecret(secrets.geminiApiKey),
      searchKeyConfigured: Boolean(secrets.searchApiKey),
      searchKeySource: secrets.searchKeySource,
      searchKeyMasked: maskSecret(secrets.searchApiKey),
      searchEngineIdConfigured: Boolean(secrets.searchEngineId),
      searchEngineIdMasked: maskSecret(secrets.searchEngineId),
    },
    usage,
    persistenceMode,
  };
}

export type UpdateAdminAiSettingsInput = {
  enabled?: unknown;
  model?: unknown;
  searchProvider?: unknown;
  memberHourlyLimit?: unknown;
  guestHourlyLimit?: unknown;
  maxInputChars?: unknown;
  maintenanceMessage?: unknown;
  geminiApiKey?: unknown;
  clearGeminiApiKey?: unknown;
  searchApiKey?: unknown;
  clearSearchApiKey?: unknown;
  searchEngineId?: unknown;
  clearSearchEngineId?: unknown;
};

export async function updateAdminAiSettings(params: {
  adminUid: string;
  input: UpdateAdminAiSettingsInput;
}): Promise<AiAdminSettingsView> {
  const current = await getEffectiveAiRuntime();
  const nextSettings: StoredAiSettings = {
    enabled:
      typeof params.input.enabled === "boolean" ? params.input.enabled : current.settings.enabled,
    model: isValidAiModelId(params.input.model) ? params.input.model : current.settings.model,
    searchProvider: isValidAiSearchProviderId(params.input.searchProvider)
      ? params.input.searchProvider
      : current.settings.searchProvider,
    memberHourlyLimit: parseBoundedInt(
      params.input.memberHourlyLimit,
      current.settings.memberHourlyLimit,
      1,
      500,
    ),
    guestHourlyLimit: parseBoundedInt(
      params.input.guestHourlyLimit,
      current.settings.guestHourlyLimit,
      0,
      100,
    ),
    maxInputChars: parseBoundedInt(
      params.input.maxInputChars,
      current.settings.maxInputChars,
      100,
      4000,
    ),
    maintenanceMessage:
      typeof params.input.maintenanceMessage === "string" && params.input.maintenanceMessage.trim()
        ? params.input.maintenanceMessage.trim().slice(0, 300)
        : current.settings.maintenanceMessage,
    updatedAt: new Date().toISOString(),
    updatedBy: params.adminUid,
  };

  let existingStoreSecrets: StoredAiSecrets = {};
  if (current.persistenceMode === "firestore") {
    try {
      existingStoreSecrets =
        (await firestoreGetDoc<StoredAiSecrets>(AI_SECRETS_COLLECTION, AI_SECRETS_DOC_ID)) ?? {};
    } catch {
      existingStoreSecrets = {};
    }
  } else {
    existingStoreSecrets = { ...runtimeSecretsOverride };
  }

  const nextSecrets: StoredAiSecrets = { ...existingStoreSecrets };
  if (params.input.clearGeminiApiKey === true) {
    delete nextSecrets.geminiApiKey;
  } else if (typeof params.input.geminiApiKey === "string" && params.input.geminiApiKey.trim()) {
    nextSecrets.geminiApiKey = params.input.geminiApiKey.trim().slice(0, 512);
  }

  if (params.input.clearSearchApiKey === true) {
    delete nextSecrets.searchApiKey;
  } else if (typeof params.input.searchApiKey === "string" && params.input.searchApiKey.trim()) {
    nextSecrets.searchApiKey = params.input.searchApiKey.trim().slice(0, 512);
  }

  if (params.input.clearSearchEngineId === true) {
    delete nextSecrets.searchEngineId;
  } else if (
    typeof params.input.searchEngineId === "string" &&
    params.input.searchEngineId.trim()
  ) {
    nextSecrets.searchEngineId = params.input.searchEngineId.trim().slice(0, 256);
  }
  nextSecrets.updatedAt = new Date().toISOString();

  if (current.persistenceMode === "firestore") {
    await firestoreSetDoc(AI_CONFIG_COLLECTION, AI_SETTINGS_DOC_ID, nextSettings);
    await firestoreSetDoc(AI_SECRETS_COLLECTION, AI_SECRETS_DOC_ID, nextSecrets);
  } else {
    runtimeSettingsOverride = nextSettings;
    runtimeSecretsOverride = nextSecrets;
  }

  return await getAdminAiSettingsView();
}

export function buildRateLimitKey(params: { uid: string | null; clientIp: string }): string {
  if (params.uid) {
    return `member:${params.uid}`;
  }
  const hashed = createHash("sha256")
    .update(params.clientIp || "anonymous")
    .digest("hex")
    .slice(0, 24);
  return `guest:${hashed}`;
}

export function checkAndConsumeAiRateLimit(params: {
  key: string;
  limit: number;
  nowMs?: number;
}): { allowed: boolean; remaining: number } {
  const nowMs = params.nowMs ?? Date.now();
  if (params.limit <= 0) {
    return { allowed: false, remaining: 0 };
  }
  const existing = rateLimitBuckets.get(params.key) ?? [];
  const active = existing.filter((ts) => nowMs - ts < ONE_HOUR_MS);
  if (active.length >= params.limit) {
    rateLimitBuckets.set(params.key, active);
    return { allowed: false, remaining: 0 };
  }
  active.push(nowMs);
  rateLimitBuckets.set(params.key, active);
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - active.length),
  };
}

export async function recordAiUsage(params: {
  isMember: boolean;
  usedSearch: boolean;
  isError: boolean;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  runtimeUsage = {
    totalRequests: runtimeUsage.totalRequests + 1,
    memberRequests: runtimeUsage.memberRequests + (params.isMember ? 1 : 0),
    guestRequests: runtimeUsage.guestRequests + (params.isMember ? 0 : 1),
    searchRequests: runtimeUsage.searchRequests + (params.usedSearch ? 1 : 0),
    errorCount: runtimeUsage.errorCount + (params.isError ? 1 : 0),
    lastRequestAt: nowIso,
  };

  if (!(await isFirestoreAdminConfigured())) {
    return;
  }

  try {
    const current =
      (await firestoreGetDoc<Partial<AiUsageMetricsView>>(AI_USAGE_COLLECTION, AI_USAGE_DOC_ID)) ??
      {};
    const next: AiUsageMetricsView & { updatedAt: string } = {
      totalRequests: parseBoundedInt(current.totalRequests, 0, 0, 1_000_000_000) + 1,
      memberRequests:
        parseBoundedInt(current.memberRequests, 0, 0, 1_000_000_000) + (params.isMember ? 1 : 0),
      guestRequests:
        parseBoundedInt(current.guestRequests, 0, 0, 1_000_000_000) + (params.isMember ? 0 : 1),
      searchRequests:
        parseBoundedInt(current.searchRequests, 0, 0, 1_000_000_000) + (params.usedSearch ? 1 : 0),
      errorCount:
        parseBoundedInt(current.errorCount, 0, 0, 1_000_000_000) + (params.isError ? 1 : 0),
      lastRequestAt: nowIso,
      updatedAt: nowIso,
    };
    await firestoreSetDoc(AI_USAGE_COLLECTION, AI_USAGE_DOC_ID, next);
  } catch (err) {
    console.error("Failed persisting AI usage metrics to Firestore:", err);
  }
}

export function resetAiRuntimeMemoryForTests(): void {
  runtimeSettingsOverride = null;
  runtimeSecretsOverride = {};
  runtimeUsage = {
    totalRequests: 0,
    memberRequests: 0,
    guestRequests: 0,
    searchRequests: 0,
    errorCount: 0,
    lastRequestAt: null,
  };
  rateLimitBuckets.clear();
}
