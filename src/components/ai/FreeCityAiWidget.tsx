import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  AlertTriangle,
  Bot,
  ExternalLink,
  Globe,
  Maximize2,
  Minimize2,
  Minus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import aiOrbImage from "@/assets/images/freecity_ai_orb_1794925825060.jpg";
import { useSessionUser } from "@/hooks/use-session-user";
import {
  AI_WELCOME_MESSAGE_CONTENT,
  getAiChatStorageKey,
  getSuggestedQuestions,
  type AiChatMessage,
} from "@/lib/ai";
import { fetchAiPublicStatus, sendAiChatMessage } from "@/lib/ai-client";
import { cn } from "@/lib/utils";

type ChatWindowMode = "closed" | "open" | "minimized" | "maximized";

const WELCOME_MESSAGE_CREATED_AT = "2026-01-01T00:00:00.000Z";

function createWelcomeMessage(): AiChatMessage {
  return {
    id: "welcome",
    role: "assistant",
    content: AI_WELCOME_MESSAGE_CONTENT,
    createdAt: WELCOME_MESSAGE_CREATED_AT,
  };
}

function loadPersistedMessages(storageKey: string): AiChatMessage[] {
  if (typeof window === "undefined") return [createWelcomeMessage()];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [createWelcomeMessage()];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [createWelcomeMessage()];
    const valid = parsed.filter((item): item is AiChatMessage =>
      Boolean(
        item &&
        typeof item === "object" &&
        (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string" &&
        typeof item.id === "string",
      ),
    );
    return valid.length > 0 ? valid.slice(-30) : [createWelcomeMessage()];
  } catch {
    return [createWelcomeMessage()];
  }
}

function savePersistedMessages(storageKey: string, messages: AiChatMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(messages.slice(-30)));
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

function AiOrbEmblem({
  size = "md",
  spinning = true,
}: {
  size?: "sm" | "md" | "lg";
  spinning?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const dim = size === "lg" ? "h-12 w-12" : size === "sm" ? "h-8 w-8" : "h-10 w-10";

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-electric/60 bg-background/90 shadow-[0_0_22px_rgba(147,51,234,0.65),0_0_14px_rgba(56,189,248,0.45)]",
        dim,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,rgba(168,85,247,0.75),rgba(56,189,248,0.85),transparent_60%,rgba(168,85,247,0.75))] opacity-75",
          spinning && "animate-ai-orb-spin",
        )}
      />
      <span className="relative z-10 flex h-[86%] w-[86%] items-center justify-center overflow-hidden rounded-full bg-[#090612]">
        {!imgFailed ? (
          <img
            src={aiOrbImage}
            alt="FREE CITY AI orb"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <Bot className="h-5 w-5 text-electric" />
        )}
      </span>
    </div>
  );
}

function renderInlineSegments(text: string, onNavigate?: () => void): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex =
    /(\*\*[^*]+\*\*|https?:\/\/[^\s)]+|\/dashboard(?:\/[a-z0-9-]+)?|\/(?:about|community|rules|events|login)\b)/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${keyCounter++}`} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("http://") || token.startsWith("https://")) {
      const cleanedUrl = token.replace(/[.,;!?]+$/, "");
      const trailing = token.slice(cleanedUrl.length);
      nodes.push(
        <a
          key={`u-${keyCounter++}`}
          href={cleanedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 font-medium text-electric underline underline-offset-2 hover:text-foreground"
        >
          {cleanedUrl}
        </a>,
      );
      if (trailing) nodes.push(trailing);
    } else if (token.startsWith("/")) {
      nodes.push(
        <Link
          key={`r-${keyCounter++}`}
          to={token as never}
          onClick={onNavigate}
          className="font-semibold text-electric underline underline-offset-2 hover:text-foreground"
        >
          {token}
        </Link>,
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function FormattedAiText({ content, onNavigate }: { content: string; onNavigate?: () => void }) {
  const blocks = content.split(/\n{2,}/);
  return (
    <div className="space-y-2 text-sm leading-relaxed text-foreground/95">
      {blocks.map((block, blockIdx) => {
        const lines = block.split("\n").map((l) => l.trimEnd());
        const isList = lines.every(
          (line) => /^([-*•]|\d+\.)\s+/.test(line.trim()) || line.trim() === "",
        );
        if (isList) {
          return (
            <ul key={blockIdx} className="space-y-1 pl-4 text-sm">
              {lines
                .filter((line) => line.trim().length > 0)
                .map((line, lineIdx) => {
                  const clean = line.trim().replace(/^([-*•]|\d+\.)\s+/, "");
                  return (
                    <li key={lineIdx} className="list-disc text-foreground/90">
                      {renderInlineSegments(clean, onNavigate)}
                    </li>
                  );
                })}
            </ul>
          );
        }
        return (
          <p key={blockIdx} className="whitespace-pre-line break-words">
            {renderInlineSegments(block, onNavigate)}
          </p>
        );
      })}
    </div>
  );
}

export function FreeCityAiWidget() {
  const { user } = useSessionUser();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const storageKey = useMemo(() => getAiChatStorageKey(user?.uid), [user?.uid]);
  const [windowMode, setWindowMode] = useState<ChatWindowMode>("closed");
  const [messages, setMessages] = useState<AiChatMessage[]>(() => [createWelcomeMessage()]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const loadedStorageKeyRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const statusQuery = useQuery({
    queryKey: ["freecity-ai-status"],
    queryFn: fetchAiPublicStatus,
    staleTime: 60_000,
  });

  // Hydrate persisted messages on client mount and when the signed-in account changes.
  useEffect(() => {
    loadedStorageKeyRef.current = storageKey;
    setMessages(loadPersistedMessages(storageKey));
    setLastError(null);
    setLastFailedPrompt(null);
  }, [storageKey]);

  useEffect(() => {
    if (loadedStorageKeyRef.current !== storageKey) return;
    savePersistedMessages(storageKey, messages);
  }, [storageKey, messages]);

  useEffect(() => {
    if (windowMode === "open" || windowMode === "maximized") {
      const el = scrollRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [messages, sending, windowMode]);

  useEffect(() => {
    if (windowMode === "open" || windowMode === "maximized") {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [windowMode]);

  const status = statusQuery.data;
  const searchConfigured = Boolean(status?.searchConfigured);
  const geminiConfigured = status ? status.geminiConfigured : true;
  const aiEnabled = status ? status.enabled : true;
  const maxInputChars = status?.maxInputChars ?? 1500;

  const suggestedQuestions = useMemo(
    () =>
      getSuggestedQuestions({
        pathname,
        isAuthenticated: Boolean(user),
      }),
    [pathname, user],
  );

  async function handleSubmitQuestion(rawText: string) {
    const trimmed = rawText.trim().slice(0, maxInputChars);
    if (!trimmed || sending) return;

    const userMsg: AiChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setLastError(null);
    setLastFailedPrompt(null);
    setSending(true);

    try {
      const historyForApi = nextHistory
        .filter((m) => m.id !== "welcome" && !m.error)
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await sendAiChatMessage({
        user,
        messages: historyForApi,
        currentPath: pathname,
        useWebSearch: useWebSearch && searchConfigured,
      });

      const assistantMsg: AiChatMessage = {
        id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: "assistant",
        content: res.reply,
        createdAt: new Date().toISOString(),
        sources: res.sources,
        personalDataUsed: res.personalDataUsed,
        webSearchUsed: res.webSearchUsed,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "FREE CITY AI could not complete your request right now.";
      setLastError(message);
      setLastFailedPrompt(trimmed);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: message,
          createdAt: new Date().toISOString(),
          error: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleSubmitQuestion(input);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSubmitQuestion(input);
    }
  }

  function handleClearConversation() {
    setMessages([createWelcomeMessage()]);
    setLastError(null);
    setLastFailedPrompt(null);
  }

  if (windowMode === "closed") {
    return (
      <div className="fixed bottom-4 left-4 z-40 sm:bottom-6 sm:left-6">
        <button
          type="button"
          onClick={() => setWindowMode("open")}
          aria-label="Open FREE CITY AI Assistant"
          className="group relative flex h-13 items-center gap-2.5 rounded-full border border-electric/50 bg-[#0d081c]/90 p-1.5 pr-4 text-left shadow-[0_0_28px_rgba(147,51,234,0.48),0_0_16px_rgba(56,189,248,0.3)] backdrop-blur-xl transition-transform duration-200 hover:-translate-y-0.5 hover:border-neon-pink/70 hover:shadow-[0_0_34px_rgba(147,51,234,0.68),0_0_22px_rgba(56,189,248,0.48)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric sm:h-14"
        >
          <AiOrbEmblem size="md" spinning />
          <span className="min-w-0 pr-0.5">
            <span className="block font-display text-sm font-black uppercase tracking-[0.18em] text-foreground whitespace-nowrap">
              FREE CITY AI
            </span>
            <span className="hidden text-[10px] font-semibold tracking-wider text-electric sm:block whitespace-nowrap">
              {aiEnabled ? "Ask Assistant" : "Paused"}
            </span>
          </span>
        </button>
      </div>
    );
  }

  if (windowMode === "minimized") {
    return (
      <div className="fixed bottom-4 left-4 z-40 w-[min(calc(100vw-2rem),320px)] sm:bottom-6 sm:left-6">
        <div className="glass-strong flex items-center justify-between gap-2 rounded-2xl border border-electric/50 px-3 py-2 shadow-[0_0_24px_rgba(147,51,234,0.4),0_0_16px_rgba(56,189,248,0.28)]">
          <button
            type="button"
            onClick={() => setWindowMode("open")}
            className="flex min-h-[40px] min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
          >
            <AiOrbEmblem size="sm" spinning={sending} />
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-black uppercase tracking-[0.18em] text-foreground">
                FREE CITY AI
              </p>
              <p className="truncate text-[11px] text-electric">
                {sending ? "Thinking…" : "Minimized · Click to restore"}
              </p>
            </div>
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setWindowMode("maximized")}
              aria-label="Maximize FREE CITY AI"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setWindowMode("closed")}
              aria-label="Close FREE CITY AI"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isMaximized = windowMode === "maximized";

  return (
    <>
      {isMaximized && (
        <div
          aria-hidden="true"
          onClick={() => setWindowMode("open")}
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm"
        />
      )}

      <section
        role="dialog"
        aria-modal={isMaximized}
        aria-label="FREE CITY AI Assistant"
        className={cn(
          "fixed z-40 flex flex-col overflow-hidden rounded-3xl border border-electric/45 bg-[#0c071b]/95 text-foreground shadow-[0_0_48px_rgba(147,51,234,0.45),0_0_24px_rgba(56,189,248,0.28)] backdrop-blur-2xl",
          isMaximized
            ? "inset-3 sm:inset-6 md:inset-10 mx-auto max-w-4xl"
            : "bottom-4 left-4 h-[min(78svh,610px)] w-[calc(100vw-2rem)] sm:bottom-6 sm:left-6 sm:w-[420px]",
        )}
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-glass-border bg-gradient-to-r from-neon/20 via-background/80 to-electric/20 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <AiOrbEmblem size="sm" spinning={sending} />
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-black uppercase tracking-[0.18em] text-foreground">
                FREE CITY AI
              </h2>
              <p className="truncate text-[11px] font-medium text-muted-foreground">
                {user ? "Member Mode" : "Visitor Mode"}
                <span aria-hidden="true"> · </span>
                {!aiEnabled
                  ? "Paused"
                  : !geminiConfigured
                    ? "Temporarily Unavailable"
                    : searchConfigured
                      ? "Web Search Ready"
                      : "Site & Member Guide"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleClearConversation}
              aria-label="Clear conversation"
              title="Clear conversation"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setWindowMode("minimized")}
              aria-label="Minimize FREE CITY AI"
              title="Minimize"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setWindowMode(isMaximized ? "open" : "maximized")}
              aria-label={isMaximized ? "Restore chat size" : "Maximize FREE CITY AI"}
              title={isMaximized ? "Restore size" : "Maximize"}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
            >
              {isMaximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setWindowMode("closed")}
              aria-label="Close FREE CITY AI"
              title="Close"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Honest Capability Notices */}
        {(!aiEnabled || !geminiConfigured) && (
          <div className="flex items-start gap-2.5 border-b border-amber-400/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <p className="leading-relaxed">
              {!aiEnabled
                ? status?.maintenanceMessage ||
                  "FREE CITY AI is currently paused by an administrator."
                : "FREE CITY AI is temporarily unavailable. Please check back shortly."}
            </p>
          </div>
        )}

        {/* Messages Feed */}
        <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={cn("flex flex-col gap-1.5", isUser ? "items-end" : "items-start")}
              >
                <div
                  className={cn(
                    "max-w-[88%] rounded-2xl px-4 py-3",
                    isUser
                      ? "bg-gradient-to-br from-neon/35 to-electric/30 border border-electric/45 text-foreground"
                      : msg.error
                        ? "border border-destructive/50 bg-destructive/15 text-foreground"
                        : "border border-glass-border bg-white/[0.04] text-foreground",
                  )}
                >
                  {isUser ? (
                    <p className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground">
                      {msg.content}
                    </p>
                  ) : (
                    <FormattedAiText
                      content={msg.content}
                      onNavigate={() => {
                        if (isMaximized) setWindowMode("open");
                      }}
                    />
                  )}

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-3 border-t border-glass-border pt-2.5">
                      <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-electric">
                        Web Sources
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        {msg.sources.map((src) => (
                          <li key={src.url} className="truncate text-xs">
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-electric hover:underline"
                            >
                              <ExternalLink className="h-3 w-3 shrink-0" />
                              <span className="truncate">{src.title}</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {!isUser && (msg.personalDataUsed || msg.webSearchUsed) && (
                  <p className="px-1 text-[11px] text-muted-foreground">
                    {msg.personalDataUsed && (
                      <span className="inline-flex items-center gap-1 text-electric">
                        <ShieldCheck className="h-3 w-3" /> Authorized account data checked
                      </span>
                    )}
                    {msg.personalDataUsed && msg.webSearchUsed && (
                      <span aria-hidden="true"> · </span>
                    )}
                    {msg.webSearchUsed && (
                      <span className="inline-flex items-center gap-1 text-electric">
                        <Globe className="h-3 w-3" /> Web research included
                      </span>
                    )}
                  </p>
                )}
              </div>
            );
          })}

          {sending && (
            <div className="flex items-start gap-2.5" aria-live="polite">
              <div className="flex items-center gap-2 rounded-2xl border border-electric/35 bg-white/[0.04] px-4 py-3 text-xs font-medium text-electric">
                <span className="flex h-4 items-center gap-1" aria-hidden="true">
                  <span className="animate-ai-bar-wave h-3 w-1 rounded-full bg-neon" />
                  <span
                    className="animate-ai-bar-wave h-4 w-1 rounded-full bg-electric"
                    style={{ animationDelay: "160ms" }}
                  />
                  <span
                    className="animate-ai-bar-wave h-3 w-1 rounded-full bg-neon-pink"
                    style={{ animationDelay: "320ms" }}
                  />
                </span>
                <span>FREE CITY AI is thinking…</span>
              </div>
            </div>
          )}
        </div>

        {/* Retry bar on error */}
        {lastError && lastFailedPrompt && !sending && (
          <div className="flex items-center justify-between gap-2 border-t border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-foreground">
            <span className="truncate text-muted-foreground">Last message did not complete.</span>
            <button
              type="button"
              onClick={() => void handleSubmitQuestion(lastFailedPrompt)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-semibold text-electric hover:underline"
            >
              <RotateCcw className="h-3 w-3" /> Retry
            </button>
          </div>
        )}

        {/* Suggested Questions */}
        <div className="shrink-0 border-t border-glass-border bg-black/25 px-3 py-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-electric" aria-hidden="true" />
            {suggestedQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => void handleSubmitQuestion(q)}
                className="shrink-0 cursor-pointer rounded-lg border border-glass-border bg-white/5 px-2.5 py-1.5 text-xs font-medium text-foreground/90 whitespace-nowrap transition-colors hover:border-electric/60 hover:bg-electric/15 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Composer */}
        <form
          onSubmit={handleFormSubmit}
          className="shrink-0 border-t border-glass-border bg-[#090514]/90 p-3"
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <button
              type="button"
              onClick={() => {
                if (searchConfigured) {
                  setUseWebSearch((prev) => !prev);
                }
              }}
              disabled={!searchConfigured}
              title={
                searchConfigured
                  ? "Toggle live internet search for external gaming & general topics"
                  : "Live web search is currently unavailable"
              }
              className={cn(
                "inline-flex min-h-[28px] items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors",
                !searchConfigured
                  ? "cursor-not-allowed border-glass-border text-muted-foreground opacity-75"
                  : useWebSearch
                    ? "cursor-pointer border-electric/60 bg-electric/15 text-electric"
                    : "cursor-pointer border-glass-border text-muted-foreground hover:text-foreground",
              )}
            >
              <Globe className="h-3 w-3 shrink-0" />
              {!searchConfigured
                ? "Web Search: Unavailable"
                : useWebSearch
                  ? "Web Search: On"
                  : "Web Search: Auto"}
            </button>
            <span className="tabular-nums">
              {input.length}/{maxInputChars}
            </span>
          </div>

          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={maxInputChars}
              rows={2}
              placeholder="Ask about FC Top-Up, VIP Titans, Server Rules, your account, or general topics..."
              aria-label="Message FREE CITY AI"
              className="min-h-[44px] max-h-28 flex-1 resize-none rounded-xl border border-glass-border bg-white/5 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-electric focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-electric"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message to FREE CITY AI"
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-gradient-to-br from-neon to-electric text-white shadow-neon transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </section>
    </>
  );
}
