import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDown,
  CalendarDays,
  Compass,
  Crown,
  Gamepad2,
  MapPinned,
  Megaphone,
  ScrollText,
  ShieldCheck,
  UserPlus,
  UserRound,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import characters from "@/assets/characters.webp";
import gameLauncherArt from "@/assets/images/freecity_game_launcher_1795942598030.jpg";
import chopperArtwork from "@/assets/images/freecity_hero_chopper_1795942595685.jpg";
import freeCityEmblem from "@/assets/images/freecity_logo_emblem_1795942597308.jpg";
import supercar from "@/assets/supercar.webp";
import { DiscordButton } from "@/components/site/DiscordButton";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import { Button } from "@/components/ui/button";
import { SERVER_RULES } from "@/data/server-rules";
import { TOP_UP_PACKAGES } from "@/lib/payments";
import { VIP_TITAN_PACKAGES } from "@/lib/vip";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Free City Organization — Your City. Your Story." },
      {
        name: "description",
        content:
          "Welcome to Free City Organization. An open-world roleplay gaming organization where you build your character, join organized events, and write your own story.",
      },
      { property: "og:title", content: "Free City Organization — Your City. Your Story." },
      {
        property: "og:description",
        content:
          "Enter the world of Free City Roleplay. Build your character, connect Discord, and explore the city.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Home,
});

const PILLARS = [
  {
    icon: UserRound,
    title: "Build your character",
    text: "Shape who you are — your look, your background, and the reputation you build across districts.",
  },
  {
    icon: MapPinned,
    title: "Discover the city",
    text: "From neon-lit downtown towers to coastal helipads and dockside garages, Free City lives around you.",
  },
  {
    icon: Users,
    title: "Meet people",
    text: "Cross paths with crews, organizations, and fellow roleplayers through organized Discord channels.",
  },
  {
    icon: Compass,
    title: "Create your story",
    text: "Every alliance and career choice writes your next chapter under fair server-wide standards.",
  },
];

const ANNOUNCEMENTS = [
  {
    tag: "Rulebook Live",
    title: "30 Official Free City Server Rules Active",
    text: "Browse the structured directory covering roleplay ethics, combat standards, economy fairness, and staff conduct.",
    to: "/rules" as const,
    cta: "Read Rulebook",
  },
  {
    tag: "Member Portal",
    title: "VIP Titans & Official Store Online",
    text: "Bronze, Silver, Gold, and Private Jet VIP tiers alongside 8 official Free City Cash bundles.",
    to: "/login" as const,
    cta: "Open Member Portal",
  },
  {
    tag: "Identity Sync",
    title: "27 Citizen & Leadership Badges",
    text: "Link Discord inside your dashboard to sync roles, server verification, and progression awards.",
    to: "/login" as const,
    cta: "Link Account",
  },
];

const STEPS = [
  {
    title: "Join the Discord",
    text: "Our community hub for updates, support tickets, and roleplay conversation.",
  },
  {
    title: "Read the server rules",
    text: "Know all 30 official standards that keep the city balanced for every citizen.",
  },
  {
    title: "Create your character",
    text: "Sign in to submit your whitelist application and begin your story.",
  },
];

type HomeEvent = {
  id: string;
  title: string;
  startsAt: string;
  location?: string;
  description: string;
};

function Home() {
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [publishedEvents, setPublishedEvents] = useState<HomeEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    setLoadingEvents(true);
    void Promise.all([import("@/lib/firebase"), import("firebase/auth")])
      .then(async ([fb, fbAuth]) => {
        if (!active) return;
        if (fb?.auth) {
          setIsSignedIn(Boolean(fb.auth.currentUser));
          unsubscribe = fbAuth.onAuthStateChanged(fb.auth, (firebaseUser) => {
            if (active) setIsSignedIn(Boolean(firebaseUser));
          });
        }
        if (typeof fb?.fetchPublishedEvents === "function") {
          try {
            const list = await fb.fetchPublishedEvents();
            if (active) setPublishedEvents(list);
          } catch {
            // Public homepage degrades gracefully if network/Firestore is unavailable.
          }
        }
      })
      .catch(() => {
        // Ignore partial module mocks in isolated component tests.
      })
      .finally(() => {
        if (active) setLoadingEvents(false);
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  return (
    <>
      <Hero isSignedIn={isSignedIn} />
      <OrganizationStats eventCount={publishedEvents.length} />
      <Pillars />
      <GamingHighlights />
      <AnnouncementsAndEvents events={publishedEvents} loadingEvents={loadingEvents} />
      <GetStarted />
      <FinalCta isSignedIn={isSignedIn} />
    </>
  );
}

function Hero({ isSignedIn }: { isSignedIn: boolean }) {
  const [chopperFailed, setChopperFailed] = useState(false);

  return (
    <section className="relative flex min-h-[100svh] flex-col overflow-hidden lg:block">
      {/* Subtle tactical helicopter sky layer behind character/supercar foreground */}
      {!chopperFailed && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-0 opacity-35">
          <img
            src={chopperArtwork}
            alt=""
            onError={() => setChopperFailed(true)}
            className="h-full w-full object-cover object-top"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#06040b]/75 via-[#06040b]/40 to-[#06040b]" />
        </div>
      )}

      {/* Center Hero Copy & Organization CTAs */}
      <div className="relative z-20 mx-auto w-full max-w-4xl px-5 pt-24 text-center md:pt-32 xl:pt-36">
        <div className="animate-fade-up inline-flex items-center gap-3">
          <img
            src={freeCityEmblem}
            alt="Free City Organization crest"
            width={40}
            height={40}
            className="h-10 w-10 rounded-xl border border-gold/50 object-cover shadow-gold"
          />
          <span className="text-[11px] font-extrabold uppercase tracking-[0.42em] text-gold md:text-xs">
            Free City Organization
          </span>
        </div>

        <h1
          className="animate-fade-up hero-title mt-4 text-balance font-display text-[3.2rem] font-black uppercase leading-[0.86] tracking-tight sm:text-7xl md:text-8xl xl:text-[7.2rem]"
          style={{ animationDelay: "100ms" }}
        >
          Welcome to
          <span className="block text-gradient-neon">Free City</span>
        </h1>

        <p
          className="animate-fade-up mt-4 font-display text-lg font-bold uppercase tracking-[0.34em] text-gold md:text-2xl"
          style={{ animationDelay: "200ms" }}
        >
          Your city. Your story.
        </p>

        <p
          className="animate-fade-up text-shadow-soft mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-zinc-200 md:text-base"
          style={{ animationDelay: "280ms" }}
        >
          An open-world roleplay gaming organization built for ambitious stories, structured
          factions, custom fleets, and a verified Discord-connected community.
        </p>

        {/* Hero Action Bar: Sign In, Create Account, Discord Access */}
        <div
          className="animate-fade-up mt-7 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center"
          style={{ animationDelay: "360ms" }}
        >
          {isSignedIn ? (
            <Button asChild variant="gold" size="xl">
              <Link to="/dashboard">Open Member Dashboard</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="neon" size="xl">
                <Link to="/login">Sign In</Link>
              </Button>
              <Button asChild variant="gold" size="xl">
                <Link to="/login" hash="signup">
                  <UserPlus className="h-4 w-4" />
                  Create Account
                </Link>
              </Button>
            </>
          )}

          <DiscordButton size="xl">Join our Discord</DiscordButton>

          {!isSignedIn && (
            <Button asChild variant="glass" size="xl">
              <Link to="/login" hash="discord">
                <DiscordIcon className="h-4 w-4 text-electric" />
                Connect with Discord
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Cinematic Foreground Scene: Characters + Supercar */}
      <div className="pointer-events-none relative z-10 mt-6 min-h-[260px] flex-1 sm:min-h-[380px] lg:absolute lg:inset-0 lg:mt-0">
        <div className="animate-neon-pulse absolute bottom-[10%] left-[5%] h-1/2 w-1/3 rounded-full bg-neon/25 blur-[95px]" />
        <div className="absolute bottom-[8%] right-[5%] h-1/3 w-1/3 rounded-full bg-electric/20 blur-[95px]" />

        <div className="ground-shadow absolute bottom-[2%] left-[-4%] h-16 w-[62%] lg:left-[0%] lg:w-[34%]" />
        <img
          src={characters}
          alt="Free City roleplay protagonists standing at night"
          width={755}
          height={1252}
          className="animate-slide-left subject-characters absolute bottom-[3%] left-[-2%] h-[94%] w-auto max-w-none sm:left-[4%] lg:bottom-[4%] lg:left-[2%] lg:h-[68%] xl:left-[4%]"
          style={{ animationDelay: "300ms" }}
        />

        <div className="ground-shadow absolute bottom-[0%] right-[-6%] h-20 w-[78%] lg:right-[2%] lg:w-[46%]" />
        <img
          src={supercar}
          alt="Luxury supercar parked in downtown Free City"
          width={1435}
          height={733}
          className="animate-slide-right subject-car absolute bottom-[2%] right-[-14%] w-[82%] max-w-none sm:right-[-4%] sm:w-[62%] lg:bottom-[5%] lg:right-[2%] lg:w-[42%] xl:right-[4%] xl:w-[40%]"
          style={{ animationDelay: "460ms" }}
        />
      </div>

      <div className="fade-bottom pointer-events-none absolute inset-x-0 bottom-0 z-10 h-28" />
      <a
        href="#explore"
        aria-label="Scroll to explore"
        className="absolute bottom-5 left-1/2 z-20 hidden -translate-x-1/2 text-muted-foreground transition-colors hover:text-foreground lg:block"
      >
        <ArrowDown className="h-5 w-5 animate-bounce" />
      </a>
    </section>
  );
}

function OrganizationStats({ eventCount }: { eventCount: number }) {
  const stats = [
    {
      label: "Official Server Rules",
      value: String(SERVER_RULES.length),
      detail: "Structured across 5 conduct chapters",
      accent: "text-electric",
    },
    {
      label: "VIP Titans Tiers",
      value: `0${VIP_TITAN_PACKAGES.length}`,
      detail: "Bronze, Silver, Gold & Private Jet",
      accent: "text-gold",
    },
    {
      label: "Official FC Top-Up Packs",
      value: `0${TOP_UP_PACKAGES.length}`,
      detail: "Official Nigerian Naira packages",
      accent: "text-neon-pink",
    },
    {
      label: "Published Events",
      value: String(eventCount),
      detail: "Live on the Free City calendar",
      accent: "text-foreground",
    },
  ];

  return (
    <section className="mx-auto max-w-7xl px-5 pt-10 md:px-8">
      <div className="glass-obsidian grid divide-y divide-white/10 rounded-3xl border border-white/12 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="p-6">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-muted-foreground">
              {stat.label}
            </p>
            <p className={`mt-2 font-display text-4xl font-black tabular-nums ${stat.accent}`}>
              {stat.value}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{stat.detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function SectionHeading({
  eyebrow,
  title,
  accentClass = "text-electric",
}: {
  eyebrow: string;
  title: string;
  accentClass?: string;
}) {
  return (
    <div className="max-w-2xl">
      <p className={`text-[11px] font-bold uppercase tracking-[0.4em] ${accentClass} md:text-xs`}>
        {eyebrow}
      </p>
      <h2 className="hero-title mt-3 text-balance font-display text-4xl font-black uppercase leading-[0.9] md:text-6xl">
        {title}
      </h2>
    </div>
  );
}

function Pillars() {
  return (
    <section id="explore" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20 md:px-8 md:py-28">
      <SectionHeading eyebrow="Explore Free City" title="One city. Endless stories." />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PILLARS.map(({ icon: Icon, title, text }) => (
          <article
            key={title}
            className="glass-obsidian group rounded-2xl p-6 transition-all duration-300 hover:-translate-y-1 hover:border-neon/50 hover:shadow-neon"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-electric transition-colors group-hover:text-neon">
              <Icon className="h-5 w-5" />
            </span>
            <h3 className="mt-6 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground">
              {title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function GamingHighlights() {
  const [chopperErr, setChopperErr] = useState(false);
  const [garageErr, setGarageErr] = useState(false);

  return (
    <section className="mx-auto max-w-7xl px-5 pb-20 md:px-8 md:pb-28">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <SectionHeading
          eyebrow="Gaming Highlights"
          title="Built for high-stakes open-world RP."
          accentClass="text-gold"
        />
        <Link
          to="/about"
          className="text-xs font-bold uppercase tracking-[0.2em] text-electric underline-offset-4 hover:underline"
        >
          About Free City Organization →
        </Link>
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <article className="glass-obsidian group relative overflow-hidden rounded-3xl border border-white/12">
          <div className="relative h-64 overflow-hidden sm:h-72">
            {!chopperErr ? (
              <img
                src={chopperArtwork}
                alt="Tactical black helicopter flying over neon Free City towers"
                onError={() => setChopperErr(true)}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            ) : (
              <div className="h-full w-full bg-[radial-gradient(circle_at_top,_rgba(168,85,247,0.35),_#06040b)]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#06040b] via-[#06040b]/35 to-transparent" />
          </div>
          <div className="p-6 md:p-8">
            <p className="text-[11px] font-bold uppercase tracking-[0.26em] text-electric">
              Aviation &amp; Executive Fleet
            </p>
            <h3 className="mt-2 font-display text-3xl font-black uppercase tracking-wide text-foreground">
              Choppers, Private Jets &amp; Yachts
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Elevate your status across Free City skies and coastal waters with VIP Titans tiers
              backed by instant confirmation and tracked receipts.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button asChild variant="gold" size="default">
                <Link to="/dashboard/vip">
                  <Crown className="h-4 w-4" /> Explore VIP Titans
                </Link>
              </Button>
            </div>
          </div>
        </article>

        <article className="glass-obsidian group relative overflow-hidden rounded-3xl border border-white/12">
          <div className="relative h-64 overflow-hidden sm:h-72">
            {!garageErr ? (
              <img
                src={gameLauncherArt}
                alt="Gold and black hypercar inside Free City penthouse garage"
                onError={() => setGarageErr(true)}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            ) : (
              <div className="h-full w-full bg-[radial-gradient(circle_at_top,_rgba(56,189,248,0.3),_#06040b)]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#06040b] via-[#06040b]/35 to-transparent" />
          </div>
          <div className="p-6 md:p-8">
            <p className="text-[11px] font-bold uppercase tracking-[0.26em] text-neon-pink">
              Client &amp; Whitelist Ready
            </p>
            <h3 className="mt-2 font-display text-3xl font-black uppercase tracking-wide text-foreground">
              Launcher Setup &amp; Character Dossier
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Review all 30 official roleplay rules, submit your character whitelist application,
              and access verified game launch instructions from your citizen dashboard.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button asChild variant="neon" size="default">
                <Link to="/rules">
                  <ScrollText className="h-4 w-4" /> View Server Rules
                </Link>
              </Button>
              <Button asChild variant="glass" size="default">
                <Link to="/dashboard/game">
                  <Gamepad2 className="h-4 w-4" /> Game Setup
                </Link>
              </Button>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}

function AnnouncementsAndEvents({
  events,
  loadingEvents,
}: {
  events: Array<{
    id: string;
    title: string;
    startsAt: string;
    location?: string;
    description: string;
  }>;
  loadingEvents: boolean;
}) {
  return (
    <section className="mx-auto max-w-7xl px-5 pb-20 md:px-8 md:pb-28">
      <div className="grid gap-8 lg:grid-cols-2">
        {/* Latest Announcements */}
        <div className="glass-obsidian rounded-3xl border border-white/12 p-6 md:p-8">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-gold">
                Portal Feed
              </p>
              <h2 className="mt-1 flex items-center gap-2 font-display text-3xl font-black uppercase tracking-wide">
                <Megaphone className="h-6 w-6 text-gold" /> Latest Announcements
              </h2>
            </div>
          </div>

          <div className="mt-5 space-y-3">
            {ANNOUNCEMENTS.map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 transition-colors hover:border-neon/45"
              >
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-electric">
                  {item.tag}
                </p>
                <h3 className="mt-1 font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                  {item.title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.text}</p>
                <Link
                  to={item.to}
                  className="mt-3 inline-flex text-xs font-bold uppercase tracking-[0.16em] text-gold hover:underline"
                >
                  {item.cta} →
                </Link>
              </div>
            ))}
          </div>
        </div>

        {/* Upcoming Community Events */}
        <div className="glass-obsidian rounded-3xl border border-white/12 p-6 md:p-8">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-electric">
                Live Schedule
              </p>
              <h2 className="mt-1 flex items-center gap-2 font-display text-3xl font-black uppercase tracking-wide">
                <CalendarDays className="h-6 w-6 text-electric" /> Upcoming Events
              </h2>
            </div>
            <Link
              to="/events"
              className="text-xs font-bold uppercase tracking-[0.18em] text-electric hover:underline"
            >
              All Events →
            </Link>
          </div>

          {loadingEvents ? (
            <div className="mt-5 h-48 animate-pulse rounded-2xl border border-white/10" />
          ) : events.length === 0 ? (
            <div className="mt-5 space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-6">
              <div className="flex items-center gap-2.5 text-electric">
                <ShieldCheck className="h-5 w-5" />
                <p className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                  Official Event Calendar Ready
                </p>
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                No upcoming public events are currently posted in the calendar. Community rallies,
                citywide drops, and seasonal tournaments published by Free City admins appear here
                automatically.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button asChild variant="glass" size="default">
                  <Link to="/events">Check Events Page</Link>
                </Button>
                <Button asChild variant="glass" size="default">
                  <Link to="/community">View Discord Hub</Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {events.slice(0, 3).map((ev) => (
                <article
                  key={ev.id}
                  className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 transition-colors hover:border-electric/50"
                >
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.18em] text-electric">
                    <CalendarDays className="h-3.5 w-3.5" /> {ev.startsAt}
                    {ev.location ? ` · ${ev.location}` : ""}
                  </p>
                  <h3 className="mt-1 font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                    {ev.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                    {ev.description}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function GetStarted() {
  return (
    <section className="mx-auto max-w-7xl px-5 pb-20 md:px-8 md:pb-28">
      <div className="glass-obsidian grid gap-10 rounded-3xl p-6 md:p-12 lg:grid-cols-[1fr_1.4fr] lg:items-center">
        <SectionHeading eyebrow="Getting started" title="Your first steps in the city." />
        <ol className="grid gap-3">
          {STEPS.map((s, i) => (
            <li
              key={s.title}
              className="flex items-start gap-5 rounded-2xl border border-white/12 bg-white/[0.02] p-5 transition-colors hover:border-electric/50"
            >
              <span className="font-display text-4xl font-black leading-none text-gradient-neon">
                0{i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-foreground">
                  {s.title}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
                {i === 0 && (
                  <div className="mt-4">
                    <DiscordButton size="lg" className="w-full rounded-full sm:w-auto">
                      Join the Discord
                    </DiscordButton>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function FinalCta({ isSignedIn }: { isSignedIn: boolean }) {
  return (
    <section className="relative px-5 pb-28 md:px-8 md:pb-32">
      <div className="glass-obsidian mx-auto max-w-4xl rounded-3xl border border-gold/30 p-8 text-center md:p-12">
        <p className="text-xs font-bold uppercase tracking-[0.38em] text-gold">
          Step Into Free City
        </p>
        <h2 className="hero-title mt-3 font-display text-5xl font-black uppercase leading-[0.88] md:text-7xl">
          The city is <span className="text-gradient-neon">waiting.</span>
        </h2>
        <p className="mx-auto mt-4 max-w-md text-muted-foreground">
          Join the official Discord hub, create your Free City citizen account, and review the
          server rulebook before your first session.
        </p>
        <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <DiscordButton>Join our Discord</DiscordButton>
          <Button asChild variant="glass" size="xl">
            <Link to="/rules">Read the rules</Link>
          </Button>
          {!isSignedIn && (
            <Button asChild variant="gold" size="xl">
              <Link to="/login" hash="signup">
                Create Account
              </Link>
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
