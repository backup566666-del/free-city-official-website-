// Shared types, model catalog, search provider definitions, and prompt suggestions
// for the official FREE CITY AI assistant.

export type AiModelId =
  "gemini-4-hydrogen" | "gemini-3.1-flash-lite" | "gemini-4-argon" | "gemini-4-carbon";

export type AiSearchProviderId =
  "none" | "tavily" | "serper" | "google_custom_search" | "gemini_google_search";

export type AiModelOption = {
  id: AiModelId;
  label: string;
  description: string;
  requiresPaidKey: boolean;
};

export const AI_MODEL_OPTIONS: readonly AiModelOption[] = [
  {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen (Recommended)",
    description: "Fast, intelligent general & Free City assistant model with tool calling support.",
    requiresPaidKey: false,
  },
  {
    id: "gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash Lite",
    description: "Ultra-low-latency model for quick rules, pricing, and navigation Q&A.",
    requiresPaidKey: false,
  },
  {
    id: "gemini-4-argon",
    label: "Gemini 4 Argon (Pro)",
    description:
      "Higher-reasoning model for complex gaming, scripting, and technical research (billing key required).",
    requiresPaidKey: true,
  },
  {
    id: "gemini-4-carbon",
    label: "Gemini 4 Carbon (Deep)",
    description:
      "Deep-reasoning tier for multi-step analysis and architecture (billing key required).",
    requiresPaidKey: true,
  },
] as const;

export type AiSearchProviderOption = {
  id: AiSearchProviderId;
  label: string;
  description: string;
  requiresApiKey: boolean;
  requiresEngineId: boolean;
};

export const AI_SEARCH_PROVIDER_OPTIONS: readonly AiSearchProviderOption[] = [
  {
    id: "none",
    label: "Disabled (Not Configured)",
    description: "Live internet search is off until an administrator configures a search provider.",
    requiresApiKey: false,
    requiresEngineId: false,
  },
  {
    id: "tavily",
    label: "Tavily Web Search API",
    description: "Dedicated AI web search returning clean snippets and verified source URLs.",
    requiresApiKey: true,
    requiresEngineId: false,
  },
  {
    id: "serper",
    label: "Serper (Google Search API)",
    description: "Fast Google web search results API with organic source links.",
    requiresApiKey: true,
    requiresEngineId: false,
  },
  {
    id: "google_custom_search",
    label: "Google Programmable Search (CSE)",
    description:
      "Official Google Custom Search JSON API using an API key and Search Engine ID (cx).",
    requiresApiKey: true,
    requiresEngineId: true,
  },
  {
    id: "gemini_google_search",
    label: "Gemini Google Search Grounding",
    description: "Built-in Google Search grounding inside Gemini using your server Gemini API key.",
    requiresApiKey: false,
    requiresEngineId: false,
  },
] as const;

export function isValidAiModelId(value: unknown): value is AiModelId {
  return (
    value === "gemini-4-hydrogen" ||
    value === "gemini-3.1-flash-lite" ||
    value === "gemini-4-argon" ||
    value === "gemini-4-carbon"
  );
}

export function isValidAiSearchProviderId(value: unknown): value is AiSearchProviderId {
  return (
    value === "none" ||
    value === "tavily" ||
    value === "serper" ||
    value === "google_custom_search" ||
    value === "gemini_google_search"
  );
}

export type AiSourceLink = {
  title: string;
  url: string;
  snippet?: string;
};

export type AiChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  sources?: AiSourceLink[];
  personalDataUsed?: boolean;
  webSearchUsed?: boolean;
  error?: boolean;
};

export type AiPublicStatus = {
  enabled: boolean;
  model: AiModelId;
  geminiConfigured: boolean;
  searchProvider: AiSearchProviderId;
  searchConfigured: boolean;
  maintenanceMessage: string;
  memberHourlyLimit: number;
  guestHourlyLimit: number;
  maxInputChars: number;
};

export type AiUsageMetricsView = {
  totalRequests: number;
  memberRequests: number;
  guestRequests: number;
  searchRequests: number;
  errorCount: number;
  lastRequestAt: string | null;
};

export type AiAdminSettingsView = {
  settings: {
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
  credentials: {
    geminiKeyConfigured: boolean;
    geminiKeySource: "env" | "admin_store" | "none";
    geminiKeyMasked: string | null;
    searchKeyConfigured: boolean;
    searchKeySource: "env" | "admin_store" | "none";
    searchKeyMasked: string | null;
    searchEngineIdConfigured: boolean;
    searchEngineIdMasked: string | null;
  };
  usage: AiUsageMetricsView;
  persistenceMode: "firestore" | "runtime_memory";
};

export type AiChatApiResponse = {
  ok: true;
  reply: string;
  sources: AiSourceLink[];
  personalDataUsed: boolean;
  webSearchUsed: boolean;
  searchConfigured: boolean;
  model: AiModelId;
  remainingQuota: number;
};

export const AI_WELCOME_MESSAGE_CONTENT =
  "Welcome to **FREE CITY AI** — your guide to the entire Free City Story Hub.\n\n" +
  "Ask me about the **30 official server rules**, exact **FC Top-Up & VIP Titans pricing**, " +
  "connecting **Discord**, submitting **character applications**, or your own signed-in account status. " +
  "When live internet search is enabled by an administrator, I can also research topics across the web with source links.";

export const CORE_SUGGESTED_QUESTIONS: readonly string[] = [
  "How do I buy FC?",
  "What is the price of 20,000 FC?",
  "How do I upgrade to Gold VIP?",
  "How do I connect my Discord?",
  "What happens if someone breaks a server rule?",
  "Where can I find my profile?",
] as const;

export function getSuggestedQuestions(params: {
  pathname: string;
  isAuthenticated: boolean;
}): string[] {
  const path = params.pathname;
  const list: string[] = [];

  if (params.isAuthenticated) {
    list.push("Check my VIP, Discord, and transaction status");
  }

  if (path.includes("/vip")) {
    list.push("How do I upgrade to Gold VIP?");
    list.push("What perks come with Private Jet VIP?");
  } else if (path.includes("/top-up") || path.includes("/cash-top-up")) {
    list.push("How do I buy FC?");
    list.push("What is the price of 20,000 FC?");
  } else if (path.includes("/rules")) {
    list.push("What happens if someone breaks a server rule?");
    list.push("What is Rule 04 No RDM punishment?");
  } else if (path.includes("/applications")) {
    list.push("How do I submit a character application?");
  } else if (path.includes("/profile")) {
    list.push("How do I connect my Discord?");
  } else if (path.includes("/game")) {
    list.push("Where do I download the Free City game client?");
  } else if (path.includes("/events")) {
    list.push("What upcoming Free City events are published?");
  }

  for (const question of CORE_SUGGESTED_QUESTIONS) {
    if (!list.includes(question)) {
      list.push(question);
    }
    if (list.length >= 6) break;
  }

  return list.slice(0, 6);
}

export function getAiChatStorageKey(uid: string | null | undefined): string {
  return uid ? `freecity_ai_chat_v1_${uid}` : "freecity_ai_chat_v1_guest";
}
