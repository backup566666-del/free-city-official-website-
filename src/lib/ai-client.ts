// Client-side typed API helpers for FREE CITY AI assistant & Admin AI Controls.
// Never contains secret keys; attaches Firebase ID tokens only for authenticated users.
import type { User } from "firebase/auth";
import type {
  AiAdminSettingsView,
  AiChatApiResponse,
  AiModelId,
  AiPublicStatus,
  AiSearchProviderId,
} from "./ai";

async function parseJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await res.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function fetchAiPublicStatus(): Promise<AiPublicStatus> {
  const res = await fetch("/api/ai/status", {
    headers: { Accept: "application/json" },
  });
  const body = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof body?.["error"] === "string" ? body["error"] : "Could not load AI status.",
    );
  }
  return body as unknown as AiPublicStatus;
}

export async function sendAiChatMessage(params: {
  user: User | null;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  currentPath: string;
  useWebSearch: boolean;
}): Promise<AiChatApiResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (params.user) {
    const token = await params.user.getIdToken();
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch("/api/ai/chat", {
    method: "POST",
    headers,
    body: JSON.stringify({
      messages: params.messages,
      currentPath: params.currentPath,
      useWebSearch: params.useWebSearch,
    }),
  });
  const body = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof body?.["error"] === "string"
        ? body["error"]
        : "FREE CITY AI could not process that request right now.",
    );
  }
  return body as unknown as AiChatApiResponse;
}

export async function fetchAdminAiSettings(
  user: User,
  settingsUrl = "/api/ai/admin/settings",
): Promise<AiAdminSettingsView> {
  const token = await user.getIdToken();
  const res = await fetch(settingsUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  const body = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof body?.["error"] === "string" ? body["error"] : "Could not load Admin AI controls.",
    );
  }
  return body as unknown as AiAdminSettingsView;
}

export async function updateAdminAiSettingsClient(
  user: User,
  payload: {
    enabled?: boolean;
    model?: AiModelId;
    searchProvider?: AiSearchProviderId;
    memberHourlyLimit?: number;
    guestHourlyLimit?: number;
    maxInputChars?: number;
    maintenanceMessage?: string;
    geminiApiKey?: string;
    clearGeminiApiKey?: boolean;
    searchApiKey?: string;
    clearSearchApiKey?: boolean;
    searchEngineId?: string;
    clearSearchEngineId?: boolean;
  },
  settingsUrl = "/api/ai/admin/settings",
): Promise<AiAdminSettingsView> {
  const token = await user.getIdToken();
  const res = await fetch(settingsUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof body?.["error"] === "string" ? body["error"] : "Could not save Admin AI settings.",
    );
  }
  return body as unknown as AiAdminSettingsView;
}
