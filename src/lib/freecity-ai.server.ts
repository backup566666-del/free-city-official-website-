// Server-only FREE CITY AI runtime powered by @google/genai.
// Never import this module from browser/client files.
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Tool,
} from "@google/genai";
import type { AiModelId, AiSourceLink } from "./ai";
import {
  buildRateLimitKey,
  checkAndConsumeAiRateLimit,
  getEffectiveAiRuntime,
  isSearchConfigured,
  recordAiUsage,
} from "./ai-config.server";
import type { VerifiedFirebaseUser } from "./firebase-admin.server";
import {
  buildFreeCityKnowledgePrompt,
  fetchAuthorizedMemberSummary,
  fetchLivePublishedEvents,
} from "./freecity-ai-knowledge.server";
import { runExternalWebSearch } from "./web-search.server";

export type IncomingChatTurn = {
  role: "user" | "assistant";
  content: string;
};

export type GenerateFreeCityAiResult =
  | {
      ok: true;
      reply: string;
      sources: AiSourceLink[];
      personalDataUsed: boolean;
      webSearchUsed: boolean;
      searchConfigured: boolean;
      model: AiModelId;
      remainingQuota: number;
    }
  | {
      ok: false;
      status: number;
      message: string;
    };

const getMemberAccountSummaryTool: FunctionDeclaration = {
  name: "get_member_account_summary",
  description:
    "Retrieves the currently signed-in member's own verified Free City profile, Discord link, VIP subscription, character applications, and payment transactions.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      focus: {
        type: Type.STRING,
        description:
          "Optional focus area such as all, vip, discord, applications, transactions, or profile.",
      },
    },
  },
};

const getPublishedEventsTool: FunctionDeclaration = {
  name: "get_published_events",
  description: "Retrieves currently published Free City Story Hub community events.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      limit: {
        type: Type.NUMBER,
        description: "Optional max number of events to inspect (up to 8).",
      },
    },
  },
};

const webSearchTool: FunctionDeclaration = {
  name: "web_search",
  description:
    "Searches the live internet for external gaming guides, tutorials, general knowledge, or current information beyond Free City, returning titles, snippets, and source URLs.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: "Concise web search query.",
      },
    },
    required: ["query"],
  },
};

function dedupeSources(list: AiSourceLink[]): AiSourceLink[] {
  const seen = new Set<string>();
  const out: AiSourceLink[] = [];
  for (const item of list) {
    if (!item.url || seen.has(item.url)) continue;
    seen.add(item.url);
    out.push(item);
    if (out.length >= 8) break;
  }
  return out;
}

function extractGroundingSources(response: GenerateContentResponse): AiSourceLink[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const out: AiSourceLink[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (typeof uri === "string" && (uri.startsWith("https://") || uri.startsWith("http://"))) {
      out.push({
        title: typeof title === "string" && title.trim() ? title.trim() : uri,
        url: uri,
      });
    }
  }
  return out;
}

function mapGeminiApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? "AI request failed.");
  const lower = raw.toLowerCase();
  if (
    lower.includes("api_key_invalid") ||
    lower.includes("permission_denied") ||
    lower.includes("403")
  ) {
    return {
      status: 502,
      message: "FREE CITY AI is currently unavailable. Please check back shortly.",
    };
  }
  if (lower.includes("resource_exhausted") || lower.includes("429")) {
    return {
      status: 429,
      message: "FREE CITY AI is temporarily busy right now. Please wait a moment and try again.",
    };
  }
  if (lower.includes("not_found") || lower.includes("404")) {
    return {
      status: 502,
      message: "FREE CITY AI is temporarily unavailable. Please try again shortly.",
    };
  }
  return {
    status: 502,
    message: "FREE CITY AI could not process your request right now. Please try again in a moment.",
  };
}

export async function generateFreeCityAiReply(params: {
  messages: IncomingChatTurn[];
  currentPath: string;
  useWebSearch: boolean;
  user: VerifiedFirebaseUser | null;
  userIdToken: string | null;
  clientIp: string;
  aiClientOverride?: GoogleGenAI;
  fetchImpl?: typeof fetch;
}): Promise<GenerateFreeCityAiResult> {
  const { settings, secrets } = await getEffectiveAiRuntime();

  if (!settings.enabled) {
    return {
      ok: false,
      status: 503,
      message: settings.maintenanceMessage,
    };
  }

  const normalizedMessages = params.messages
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, settings.maxInputChars),
    }))
    .filter((m) => m.content.length > 0)
    .slice(-14);

  const lastMessage = normalizedMessages[normalizedMessages.length - 1];
  if (!lastMessage || lastMessage.role !== "user") {
    return {
      ok: false,
      status: 400,
      message: "Please enter a question for FREE CITY AI.",
    };
  }

  if (!secrets.geminiApiKey && !params.aiClientOverride) {
    return {
      ok: false,
      status: 503,
      message: "FREE CITY AI is currently unavailable. Please check back shortly.",
    };
  }

  const limit = params.user ? settings.memberHourlyLimit : settings.guestHourlyLimit;
  const rateKey = buildRateLimitKey({
    uid: params.user?.uid ?? null,
    clientIp: params.clientIp,
  });
  const quota = checkAndConsumeAiRateLimit({ key: rateKey, limit });
  if (!quota.allowed) {
    return {
      ok: false,
      status: 429,
      message: params.user
        ? `Hourly usage limit reached (${limit} messages/hour). Please try again shortly.`
        : limit === 0
          ? "Guest AI access is disabled by the administrator. Sign in with Google to use FREE CITY AI."
          : `Guest hourly limit reached (${limit} messages/hour). Sign in with Google for higher member limits.`,
    };
  }

  const searchConfigured = isSearchConfigured(settings.searchProvider, secrets);
  const enableGeminiGoogleSearch =
    settings.searchProvider === "gemini_google_search" && searchConfigured;
  const enableExternalWebSearchTool =
    settings.searchProvider !== "none" && settings.searchProvider !== "gemini_google_search";

  const systemInstruction = buildFreeCityKnowledgePrompt({
    currentPath: params.currentPath,
    isAuthenticated: Boolean(params.user),
    memberEmail: params.user?.email ?? null,
    searchConfigured,
    webSearchRequested: params.useWebSearch,
  });

  const functionDeclarations: FunctionDeclaration[] = [getPublishedEventsTool];
  if (params.user) {
    functionDeclarations.push(getMemberAccountSummaryTool);
  }
  if (enableExternalWebSearchTool || params.useWebSearch) {
    functionDeclarations.push(webSearchTool);
  }

  const tools: Tool[] = [];
  if (enableGeminiGoogleSearch) {
    tools.push({ googleSearch: {} });
  }
  if (functionDeclarations.length > 0) {
    tools.push({ functionDeclarations });
  }

  const contents: Content[] = normalizedMessages.map((msg) => ({
    role: msg.role === "assistant" ? "model" : "user",
    parts: [{ text: msg.content }],
  }));

  const ai =
    params.aiClientOverride ??
    new GoogleGenAI({
      apiKey: secrets.geminiApiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

  let personalDataUsed = false;
  let webSearchUsed = false;
  const collectedSources: AiSourceLink[] = [];

  try {
    let finalResponse: GenerateContentResponse | null = null;
    const conversation: Content[] = [...contents];

    for (let step = 0; step < 4; step++) {
      const response = await ai.models.generateContent({
        model: settings.model,
        contents: conversation,
        config: {
          systemInstruction,
          ...(settings.model === "gemini-4-hydrogen"
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          ...(tools.length > 0 ? { tools } : {}),
          ...(enableGeminiGoogleSearch
            ? { toolConfig: { includeServerSideToolInvocations: true } }
            : {}),
        },
      });

      finalResponse = response;
      const groundingSources = extractGroundingSources(response);
      if (groundingSources.length > 0) {
        collectedSources.push(...groundingSources);
        webSearchUsed = true;
      }

      const calls = response.functionCalls;
      if (!calls || calls.length === 0) {
        break;
      }

      const previousContent = response.candidates?.[0]?.content;
      if (!previousContent) {
        break;
      }
      conversation.push(previousContent);

      const responseParts: Array<{
        functionResponse: { id?: string; name: string; response: Record<string, unknown> };
      }> = [];

      for (const call of calls) {
        const callName = call.name ?? "";
        if (callName === "get_member_account_summary") {
          if (!params.user) {
            responseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: callName,
                response: { error: "Authentication required to access personal account records." },
              },
            });
          } else {
            personalDataUsed = true;
            const summary = await fetchAuthorizedMemberSummary({
              user: params.user,
              userIdToken: params.userIdToken,
            });
            responseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: callName,
                response: summary,
              },
            });
          }
        } else if (callName === "get_published_events") {
          const events = await fetchLivePublishedEvents(params.userIdToken);
          responseParts.push({
            functionResponse: {
              ...(call.id ? { id: call.id } : {}),
              name: callName,
              response: { events },
            },
          });
        } else if (callName === "web_search") {
          const rawQuery =
            call.args && typeof call.args["query"] === "string"
              ? call.args["query"]
              : lastMessage.content;
          const searchResult = await runExternalWebSearch({
            query: rawQuery,
            provider: settings.searchProvider,
            searchApiKey: secrets.searchApiKey,
            searchEngineId: secrets.searchEngineId,
            ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
          });
          if (searchResult.ok) {
            webSearchUsed = true;
            collectedSources.push(...searchResult.results);
            responseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: callName,
                response: {
                  configured: true,
                  provider: searchResult.provider,
                  results: searchResult.results,
                },
              },
            });
          } else {
            responseParts.push({
              functionResponse: {
                ...(call.id ? { id: call.id } : {}),
                name: callName,
                response: {
                  configured: searchResult.configured,
                  error: searchResult.message,
                },
              },
            });
          }
        } else {
          responseParts.push({
            functionResponse: {
              ...(call.id ? { id: call.id } : {}),
              name: callName,
              response: { error: "Unsupported tool call." },
            },
          });
        }
      }

      conversation.push({
        role: "user",
        parts: responseParts,
      });
    }

    const replyText = finalResponse?.text?.trim();
    if (!replyText) {
      await recordAiUsage({
        isMember: Boolean(params.user),
        usedSearch: webSearchUsed,
        isError: true,
      });
      return {
        ok: false,
        status: 502,
        message: "FREE CITY AI received an empty response from the model. Please try again.",
      };
    }

    await recordAiUsage({
      isMember: Boolean(params.user),
      usedSearch: webSearchUsed,
      isError: false,
    });

    return {
      ok: true,
      reply: replyText,
      sources: dedupeSources(collectedSources),
      personalDataUsed,
      webSearchUsed,
      searchConfigured,
      model: settings.model,
      remainingQuota: quota.remaining,
    };
  } catch (err) {
    console.error("FREE CITY AI generation error:", err);
    await recordAiUsage({
      isMember: Boolean(params.user),
      usedSearch: webSearchUsed,
      isError: true,
    });
    const mapped = mapGeminiApiError(err);
    return {
      ok: false,
      status: mapped.status,
      message: mapped.message,
    };
  }
}
