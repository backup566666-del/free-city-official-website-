// Server-only internet search provider integration for FREE CITY AI.
// Supports Tavily, Serper, Google Programmable Search (CSE), and Gemini Search Grounding.
// Never fabricates live search results when no provider is configured.
import type { AiSearchProviderId, AiSourceLink } from "./ai";

export type ExternalWebSearchResult =
  | {
      ok: true;
      configured: true;
      provider: AiSearchProviderId;
      query: string;
      results: AiSourceLink[];
    }
  | {
      ok: false;
      configured: boolean;
      provider: AiSearchProviderId;
      message: string;
    };

function sanitizeUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function runExternalWebSearch(params: {
  query: string;
  provider: AiSearchProviderId;
  searchApiKey: string;
  searchEngineId?: string;
  fetchImpl?: typeof fetch;
}): Promise<ExternalWebSearchResult> {
  const query = params.query.trim().slice(0, 300);
  if (!query) {
    return {
      ok: false,
      configured: params.provider !== "none",
      provider: params.provider,
      message: "Search query cannot be empty.",
    };
  }

  if (params.provider === "none") {
    return {
      ok: false,
      configured: false,
      provider: "none",
      message:
        "Live internet search is not configured yet. An administrator can enable Tavily, Serper, Google Custom Search, or Gemini Search Grounding in Settings.",
    };
  }

  if (params.provider === "gemini_google_search") {
    return {
      ok: false,
      configured: true,
      provider: "gemini_google_search",
      message: "Gemini native Google Search grounding handles this directly during generation.",
    };
  }

  const apiKey = params.searchApiKey.trim();
  if (!apiKey) {
    return {
      ok: false,
      configured: false,
      provider: params.provider,
      message: `Search provider (${params.provider}) is selected, but AI_SEARCH_API_KEY is not configured yet.`,
    };
  }

  const fetchFn = params.fetchImpl ?? fetch;

  try {
    if (params.provider === "tavily") {
      const res = await fetchFn("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: apiKey,
          query,
          search_depth: "basic",
          max_results: 5,
          include_answer: false,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return {
          ok: false,
          configured: true,
          provider: "tavily",
          message: `Tavily web search returned HTTP ${res.status}. Check your search API key.`,
        };
      }
      const data = (await res.json()) as {
        results?: Array<{ title?: unknown; url?: unknown; content?: unknown }>;
      };
      const results: AiSourceLink[] = [];
      for (const item of data.results ?? []) {
        const safeUrl = sanitizeUrl(item.url);
        if (!safeUrl) continue;
        results.push({
          title:
            typeof item.title === "string" && item.title.trim()
              ? item.title.trim().slice(0, 180)
              : safeUrl,
          url: safeUrl,
          ...(typeof item.content === "string" && item.content.trim()
            ? { snippet: item.content.trim().slice(0, 420) }
            : {}),
        });
      }
      return { ok: true, configured: true, provider: "tavily", query, results };
    }

    if (params.provider === "serper") {
      const res = await fetchFn("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-KEY": apiKey,
        },
        body: JSON.stringify({ q: query, num: 5 }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return {
          ok: false,
          configured: true,
          provider: "serper",
          message: `Serper web search returned HTTP ${res.status}. Check your search API key.`,
        };
      }
      const data = (await res.json()) as {
        organic?: Array<{ title?: unknown; link?: unknown; snippet?: unknown }>;
      };
      const results: AiSourceLink[] = [];
      for (const item of data.organic ?? []) {
        const safeUrl = sanitizeUrl(item.link);
        if (!safeUrl) continue;
        results.push({
          title:
            typeof item.title === "string" && item.title.trim()
              ? item.title.trim().slice(0, 180)
              : safeUrl,
          url: safeUrl,
          ...(typeof item.snippet === "string" && item.snippet.trim()
            ? { snippet: item.snippet.trim().slice(0, 420) }
            : {}),
        });
      }
      return { ok: true, configured: true, provider: "serper", query, results };
    }

    if (params.provider === "google_custom_search") {
      const cx = (params.searchEngineId ?? "").trim();
      if (!cx) {
        return {
          ok: false,
          configured: false,
          provider: "google_custom_search",
          message:
            "Google Custom Search requires both AI_SEARCH_API_KEY and AI_SEARCH_ENGINE_ID (cx).",
        };
      }
      const url = new URL("https://www.googleapis.com/customsearch/v1");
      url.searchParams.set("key", apiKey);
      url.searchParams.set("cx", cx);
      url.searchParams.set("q", query);
      url.searchParams.set("num", "5");

      const res = await fetchFn(url.toString(), { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) {
        return {
          ok: false,
          configured: true,
          provider: "google_custom_search",
          message: `Google Custom Search returned HTTP ${res.status}. Check your API key and Search Engine ID.`,
        };
      }
      const data = (await res.json()) as {
        items?: Array<{ title?: unknown; link?: unknown; snippet?: unknown }>;
      };
      const results: AiSourceLink[] = [];
      for (const item of data.items ?? []) {
        const safeUrl = sanitizeUrl(item.link);
        if (!safeUrl) continue;
        results.push({
          title:
            typeof item.title === "string" && item.title.trim()
              ? item.title.trim().slice(0, 180)
              : safeUrl,
          url: safeUrl,
          ...(typeof item.snippet === "string" && item.snippet.trim()
            ? { snippet: item.snippet.trim().slice(0, 420) }
            : {}),
        });
      }
      return { ok: true, configured: true, provider: "google_custom_search", query, results };
    }

    return {
      ok: false,
      configured: false,
      provider: params.provider,
      message: "Unsupported search provider.",
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      provider: params.provider,
      message:
        err instanceof Error
          ? `Web search request failed: ${err.message}`
          : "Web search request failed.",
    };
  }
}
