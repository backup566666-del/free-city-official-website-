import { createFileRoute, Link } from "@tanstack/react-router";
import { Award, ShieldCheck, Users } from "lucide-react";
import { DiscordButton } from "@/components/site/DiscordButton";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import { PageIntro } from "@/components/site/PageIntro";
import { Button } from "@/components/ui/button";
import { DISCORD_INVITE_URL } from "@/lib/site-links";

export const Route = createFileRoute("/community")({
  head: () => ({
    meta: [
      { title: "Community — Free City Organization" },
      {
        name: "description",
        content: "Meet the players and creators of the Free City roleplay community.",
      },
      { property: "og:title", content: "Community — Free City Organization" },
      {
        property: "og:description",
        content: "Meet the players and creators of the Free City roleplay community.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});

function Page() {
  return (
    <PageIntro eyebrow="Meet the city" title="Community">
      <div className="space-y-6">
        <div className="glass-obsidian rounded-3xl border border-electric/35 p-6 md:p-10">
          <h2 className="flex items-center gap-3 font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">
            <DiscordIcon className="h-6 w-6 text-electric" /> Official Free City Discord
          </h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
            Connect with Free City Organization members, stay up to date on community announcements,
            join squad voice channels, and submit support tickets in our official Discord server.
          </p>
          <p className="mt-3 break-all text-sm text-muted-foreground">
            Invitation link:{" "}
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-electric underline underline-offset-4 transition-colors hover:text-foreground"
            >
              {DISCORD_INVITE_URL}
            </a>
          </p>
          <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <DiscordButton>Join our Discord</DiscordButton>
            <Button asChild variant="glass" size="xl">
              <Link to="/login">Connect Discord in Portal</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <article className="glass-obsidian rounded-2xl border border-white/12 p-6">
            <Users className="h-6 w-6 text-neon" />
            <h3 className="mt-4 font-display text-xl font-extrabold uppercase tracking-wide">
              Factions &amp; Crews
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Organize squads, business groups, and roleplay crews through verified whitelist
              character applications.
            </p>
          </article>
          <article className="glass-obsidian rounded-2xl border border-white/12 p-6">
            <Award className="h-6 w-6 text-gold" />
            <h3 className="mt-4 font-display text-xl font-extrabold uppercase tracking-wide">
              Citizen Badges
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Earn recognition across Leadership, Community, Verification, VIP, and Achievement
              milestones inside your profile.
            </p>
          </article>
          <article className="glass-obsidian rounded-2xl border border-white/12 p-6">
            <ShieldCheck className="h-6 w-6 text-electric" />
            <h3 className="mt-4 font-display text-xl font-extrabold uppercase tracking-wide">
              Moderated Fair Play
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Active staff oversight backed by 30 clear server rules keeps every roleplay story fair
              and welcoming.
            </p>
          </article>
        </div>
      </div>
    </PageIntro>
  );
}
