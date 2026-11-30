import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CheckCircle2,
  Clock,
  Download,
  Gamepad2,
  ScrollText,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import gameLauncherArt from "@/assets/images/freecity_game_launcher_1795942598030.jpg";
import { DiscordButton } from "@/components/site/DiscordButton";
import { Button } from "@/components/ui/button";
import { fetchDiscordConnection } from "@/lib/firebase";

export const Route = createFileRoute("/_authenticated/dashboard/game")({
  head: () => ({
    meta: [
      { title: "Game Website & Installation — Member Dashboard — Free City Organization" },
      {
        name: "description",
        content: "Official Free City Roleplay installation and connection instructions.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: GameInstallationPage,
});

const INSTALL_STEPS = [
  {
    step: "01",
    title: "Verify Account & Join Discord",
    text: "Confirm your Free City account and join the official Discord server to unlock verified launcher releases.",
  },
  {
    step: "02",
    title: "Review Server Rulebook",
    text: "Read all 30 official roleplay, economy, and combat rules before connecting to downtown districts.",
  },
  {
    step: "03",
    title: "Submit Whitelist Character",
    text: "Create your character identity in the Applications section so staff can review your arrival dossier.",
  },
];

function GameInstallationPage() {
  const { user } = Route.useRouteContext();
  const [heroError, setHeroError] = useState(false);

  const isVerified = user.emailVerified === true;
  const connectionQuery = useQuery({
    queryKey: ["discord-connection", user.uid],
    enabled: isVerified,
    queryFn: () => fetchDiscordConnection(user.uid),
  });

  const connection = connectionQuery.data ?? null;

  return (
    <section className="space-y-8 pb-10">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.4em] text-electric">Play Free City</p>
        <h1 className="hero-title mt-2 font-display text-4xl font-black uppercase leading-[0.95] md:text-5xl">
          Game Website &amp; Installation
        </h1>
      </div>

      {/* Hero Showcase */}
      <div className="animate-fade-up glass-obsidian overflow-hidden rounded-3xl border border-white/15">
        <div className="relative min-h-[260px] sm:min-h-[320px]">
          {!heroError ? (
            <img
              src={gameLauncherArt}
              alt="Free City custom hypercar inside penthouse garage"
              onError={() => setHeroError(true)}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_30%,_rgba(56,189,248,0.28),_#06040b_78%)]" />
          )}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06040b] via-[#06040b]/75 to-transparent lg:bg-gradient-to-r lg:from-[#06040b]/95 lg:via-[#06040b]/78 lg:to-black/25"
          />

          <div className="relative z-10 flex min-h-[260px] max-w-2xl flex-col justify-between p-6 sm:min-h-[320px] sm:p-8">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.34em] text-gold">
                Official Client Distribution
              </p>
              <h2 className="mt-2 flex items-center gap-3 font-display text-3xl font-black uppercase tracking-wide text-foreground sm:text-4xl">
                <Gamepad2 className="h-7 w-7 text-electric" />
                Installation &amp; Launch Guide
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-zinc-200 sm:text-base">
                Official Free City Roleplay client downloads, launcher updates, and server
                connection packages are distributed exclusively through our official Discord server
                and will link here once published.
              </p>
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <DiscordButton className="w-full sm:w-auto">Join Free City Discord</DiscordButton>
              <Button asChild variant="glass" size="xl" className="w-full sm:w-auto">
                <Link to="/dashboard/rules">
                  <ScrollText className="h-4 w-4" /> Review 30 Rules
                </Link>
              </Button>
            </div>
          </div>
        </div>

        {/* Citizen Readiness Strip */}
        <div className="grid divide-y divide-white/10 border-t border-white/10 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="flex items-center gap-3 p-5">
            <CheckCircle2
              className={isVerified ? "h-5 w-5 text-emerald-400" : "h-5 w-5 text-muted-foreground"}
            />
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                Account Verification
              </p>
              <p className="text-sm font-semibold text-foreground">
                {isVerified ? "Verified Citizen" : "Verify Email Required"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-5">
            {connection ? (
              <CheckCircle2 className="h-5 w-5 text-electric" />
            ) : (
              <Clock className="h-5 w-5 text-muted-foreground" />
            )}
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                Discord Link
              </p>
              <p className="text-sm font-semibold text-foreground">
                {connection ? `@${connection.username}` : "Recommended before launch"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-5">
            <Download className="h-5 w-5 text-gold" />
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                Launcher Mirror
              </p>
              <p className="text-sm font-semibold text-foreground">Distributed via Discord</p>
            </div>
          </div>
        </div>
      </div>

      {/* Onboarding Checklist */}
      <div className="grid gap-4 md:grid-cols-3">
        {INSTALL_STEPS.map((item) => (
          <article
            key={item.step}
            className="glass-obsidian rounded-2xl border border-white/12 p-6"
          >
            <p className="font-display text-4xl font-black text-gradient-neon">{item.step}</p>
            <h3 className="mt-3 font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
              {item.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.text}</p>
          </article>
        ))}
      </div>

      {/* Security Disclosure */}
      <div className="glass-obsidian flex flex-col justify-between gap-4 rounded-2xl border border-white/12 p-6 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
          <div>
            <p className="font-semibold text-foreground">Official Source Verification Only</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Always verify file checksums and client announcements inside official Free City
              Discord channels before installing any mods or executable launchers.
            </p>
          </div>
        </div>
        <Button asChild variant="glass" size="default" className="shrink-0">
          <Link to="/dashboard/applications">
            <Terminal className="h-4 w-4" /> Submit Application
          </Link>
        </Button>
      </div>
    </section>
  );
}
