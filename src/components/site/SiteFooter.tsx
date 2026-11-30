import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import freeCityEmblem from "@/assets/images/freecity_logo_emblem_1795942597308.jpg";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import { useSessionUser } from "@/hooks/use-session-user";
import { DISCORD_INVITE_URL, NAV_LINKS } from "@/lib/site-links";

export function SiteFooter() {
  const { user } = useSessionUser();
  const [year, setYear] = useState(2026);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setYear(new Date().getFullYear());
  }, []);

  const account = user
    ? ({ to: "/dashboard", label: "Member Dashboard" } as const)
    : ({ to: "/login", label: "Sign In" } as const);

  return (
    <footer className="glass-obsidian border-x-0 border-b-0 border-t border-white/10">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-12 md:grid-cols-[1.5fr_1fr_1fr] md:px-8">
        <div>
          <div className="flex items-center gap-3">
            {!imgFailed && (
              <img
                src={freeCityEmblem}
                alt="Free City Organization crest"
                width={40}
                height={40}
                onError={() => setImgFailed(true)}
                className="h-10 w-10 rounded-xl border border-gold/45 object-cover shadow-gold"
              />
            )}
            <div>
              <p className="font-display text-2xl font-black uppercase tracking-[0.26em] text-foreground">
                Free City Organization
              </p>
              <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-gold">
                Your City · Your Story
              </p>
            </div>
          </div>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
            Open-world roleplay organization built around character identity, structured rules,
            organized events, and a unified Discord-connected citizen portal.
          </p>
        </div>

        <nav aria-label="Footer">
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-electric">
            Explore Portal
          </p>
          <ul className="mt-4 space-y-2.5">
            {NAV_LINKS.map((l) => (
              <li key={l.to}>
                <Link
                  to={l.to}
                  className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-gold">Citizen Access</p>
          <ul className="mt-4 space-y-2.5">
            <li>
              <Link
                to={account.to}
                className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {account.label}
              </Link>
            </li>
            {!user && (
              <li>
                <Link
                  to="/login"
                  hash="signup"
                  className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  Create Account
                </Link>
              </li>
            )}
            <li>
              <a
                href={DISCORD_INVITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-sm font-medium text-electric transition-colors hover:text-foreground"
              >
                <DiscordIcon className="h-4 w-4" />
                Official Discord Server
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-2 px-5 py-5 text-xs text-muted-foreground sm:flex-row sm:items-center md:px-8">
          <p>© {year} Free City Organization. All rights reserved.</p>
          <p>Fan-made open-world roleplay community portal.</p>
        </div>
      </div>
    </footer>
  );
}
