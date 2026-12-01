import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DISCORD_OAUTH_MESSAGE_TYPE, DISCORD_OAUTH_STORAGE_KEY } from "@/lib/discord";
import { completeDiscordOAuth } from "@/lib/discord-client";
import { auth } from "@/lib/firebase";
import { PageIntro } from "@/components/site/PageIntro";
import { Button } from "@/components/ui/button";

// Discord sends members back here. Public on purpose: Discord's return address must not be a
// members-only page.
export const Route = createFileRoute("/discord/callback")({
  head: () => ({
    meta: [
      { title: "Connecting Discord — Free City Organization" },
      {
        name: "description",
        content: "Finishing your Discord connection to your Free City member account.",
      },
      { property: "og:title", content: "Connecting Discord — Free City Organization" },
      {
        property: "og:description",
        content: "Finishing your Discord connection to your Free City member account.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DiscordCallback,
});

type Phase =
  | { kind: "working" }
  | { kind: "signin" }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

function readStoredOAuthResult(): {
  code: string | null;
  state: string | null;
  error: string | null;
} | null {
  try {
    const raw = window.sessionStorage.getItem(DISCORD_OAUTH_STORAGE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(DISCORD_OAUTH_STORAGE_KEY);
    const parsed = JSON.parse(raw) as { code?: unknown; state?: unknown; error?: unknown };
    return {
      code: typeof parsed.code === "string" ? parsed.code : null,
      state: typeof parsed.state === "string" ? parsed.state : null,
      error: typeof parsed.error === "string" ? parsed.error : null,
    };
  } catch {
    return null;
  }
}

function DiscordCallback() {
  const [phase, setPhase] = useState<Phase>({ kind: "working" });
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const stored = readStoredOAuthResult();
    const discordError = params.get("error") ?? stored?.error ?? null;
    const code = params.get("code") ?? stored?.code ?? null;
    const state = params.get("state") ?? stored?.state ?? null;

    if (params.has("code") || params.has("state") || params.has("error")) {
      window.history.replaceState(null, "", window.location.pathname);
    }

    // Popup flow fallback when static hosting serves the SPA directly without server route interception.
    if (window.opener) {
      try {
        window.opener.postMessage(
          {
            type: DISCORD_OAUTH_MESSAGE_TYPE,
            code,
            state,
            error: discordError,
          },
          "*",
        );
        window.close();
      } catch {
        // Fall through to status UI below if popup self-close is blocked
      }
      setPhase({
        kind: discordError ? "error" : "done",
        message: discordError
          ? discordError === "access_denied"
            ? "You cancelled the Discord connection. You can close this window."
            : "Discord didn't complete the authorization. You can close this window."
          : "Authorization received. Finishing setup in your Free City dashboard—you may close this window.",
      });
      return () => {
        active = false;
      };
    }

    if (discordError) {
      setPhase({
        kind: "error",
        message:
          discordError === "access_denied"
            ? "You cancelled the Discord connection."
            : "Discord didn't complete the authorization.",
      });
      return () => {
        active = false;
      };
    }

    if (!code || !state) {
      setPhase({
        kind: "error",
        message: "Missing Discord authorization parameters. Please start from your dashboard.",
      });
      return () => {
        active = false;
      };
    }

    void auth.authStateReady().then(async () => {
      if (!active) return;
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setPhase({ kind: "signin" });
        return;
      }

      try {
        const result = await completeDiscordOAuth(currentUser, code, state);
        if (!active) return;
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["discord-connection", currentUser.uid] }),
          queryClient.invalidateQueries({ queryKey: ["player-identity", currentUser.uid] }),
          queryClient.invalidateQueries({ queryKey: ["member-identity", currentUser.uid] }),
          queryClient.invalidateQueries({ queryKey: ["rbac-me", currentUser.uid] }),
        ]);
        setPhase({
          kind: "done",
          message:
            result.botSyncStatus === "synced"
              ? "Your Discord account and Free City profile are now connected."
              : "Your Discord account is connected. Community progression will sync shortly.",
        });
        setTimeout(() => {
          if (active) navigate({ to: "/dashboard", replace: true });
        }, 1200);
      } catch (err) {
        if (!active) return;
        setPhase({
          kind: "error",
          message: err instanceof Error ? err.message : "Could not complete Discord linking.",
        });
      }
    });

    return () => {
      active = false;
    };
  }, [navigate, queryClient]);

  return (
    <PageIntro eyebrow="Members" title="Discord">
      <div className="glass max-w-md space-y-5 rounded-2xl p-6 md:p-8">
        {phase.kind === "working" && (
          <p className="text-muted-foreground">Completing your Discord connection…</p>
        )}
        {phase.kind === "signin" && (
          <>
            <p className="text-muted-foreground">
              Sign in to your Free City Google account first, then connect Discord from your member
              dashboard.
            </p>
            <Button asChild variant="neon" size="xl">
              <Link to="/login">Sign in</Link>
            </Button>
          </>
        )}
        {(phase.kind === "done" || phase.kind === "error") && (
          <>
            <p className={phase.kind === "error" ? "text-destructive" : "text-foreground"}>
              {phase.message}
            </p>
            <Button asChild variant="glass" size="xl">
              <Link to="/dashboard">Back to dashboard</Link>
            </Button>
          </>
        )}
      </div>
    </PageIntro>
  );
}
