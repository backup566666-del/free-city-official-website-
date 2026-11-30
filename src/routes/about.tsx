import { createFileRoute, Link } from "@tanstack/react-router";
import { Compass, Crown, ScrollText, ShieldCheck } from "lucide-react";
import chopperArtwork from "@/assets/images/freecity_hero_chopper_1795942595685.jpg";
import { DiscordButton } from "@/components/site/DiscordButton";
import { PageIntro } from "@/components/site/PageIntro";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About — Free City Organization" },
      {
        name: "description",
        content: "Learn about Free City Organization, an open-world RPG roleplay community.",
      },
      { property: "og:title", content: "About — Free City Organization" },
      {
        property: "og:description",
        content: "Learn about Free City Organization, an open-world RPG roleplay community.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});

const ORGANIZATION_PILLARS = [
  {
    icon: ShieldCheck,
    title: "Structured Roleplay Standards",
    text: "30 clear, accessible rules governing character continuity, fair combat, economy conduct, and respectful community behavior.",
  },
  {
    icon: Compass,
    title: "Persistent Member Identity",
    text: "Citizens sign in securely, link their Discord profiles, track applications, and earn 27 recognized badges.",
  },
  {
    icon: Crown,
    title: "Transparent Supporter System",
    text: "All VIP Titans tiers and FC top-ups run through our official checkout with tracked receipts and guaranteed delivery.",
  },
];

function Page() {
  return (
    <PageIntro eyebrow="Free City Organization" title="About Free City">
      <div className="space-y-8">
        <div className="glass-obsidian relative overflow-hidden rounded-3xl border border-white/12">
          <div className="relative h-56 sm:h-72">
            <img
              src={chopperArtwork}
              alt="Free City helicopter cruising across the illuminated skyline"
              className="h-full w-full object-cover object-center opacity-75"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#06040b] via-[#06040b]/55 to-transparent" />
          </div>
          <div className="p-6 md:p-8">
            <h2 className="font-display text-3xl font-black uppercase tracking-wide text-foreground">
              Built for Open-World Storytelling
            </h2>
            <p className="mt-3 max-w-3xl text-base leading-relaxed text-muted-foreground">
              Free City Organization brings together roleplay players, aviation crews, legal
              organizations, and city creators inside one unified platform. Every member connects
              through verified accounts, Discord role sync, and clear server standards so the city
              stays fair and immersive.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <DiscordButton>Join our Discord</DiscordButton>
              <Button asChild variant="glass" size="xl">
                <Link to="/rules">
                  <ScrollText className="h-4 w-4" /> Explore 30 Server Rules
                </Link>
              </Button>
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {ORGANIZATION_PILLARS.map(({ icon: Icon, title, text }) => (
            <article key={title} className="glass-obsidian rounded-2xl border border-white/12 p-6">
              <Icon className="h-6 w-6 text-gold" />
              <h3 className="mt-4 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground">
                {title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text}</p>
            </article>
          ))}
        </div>
      </div>
    </PageIntro>
  );
}
