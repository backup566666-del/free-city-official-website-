import { Link } from "@tanstack/react-router";
import { Menu, UserPlus } from "lucide-react";
import { useState } from "react";
import freeCityEmblem from "@/assets/images/freecity_logo_emblem_1795942597308.jpg";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useSessionUser } from "@/hooks/use-session-user";
import { DISCORD_INVITE_URL, NAV_LINKS } from "@/lib/site-links";
import { cn } from "@/lib/utils";

function BrandMark({ onClick }: { onClick?: () => void }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <Link
      to="/"
      onClick={onClick}
      className="group flex shrink-0 items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {!imgFailed && (
        <img
          src={freeCityEmblem}
          alt="Free City Organization crest"
          width={36}
          height={36}
          onError={() => setImgFailed(true)}
          className="h-9 w-9 shrink-0 rounded-xl border border-gold/45 object-cover shadow-gold transition-transform duration-300 group-hover:scale-105"
        />
      )}
      <div className="min-w-0">
        <span className="block whitespace-nowrap font-display text-lg font-black uppercase tracking-[0.26em] text-foreground md:text-xl">
          Free City
        </span>
        <span className="hidden text-[9px] font-bold uppercase tracking-[0.3em] text-gold sm:block">
          Organization
        </span>
      </div>
    </Link>
  );
}

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { user } = useSessionUser();
  const isSignedIn = Boolean(user);

  return (
    <header className="glass-strong fixed inset-x-0 top-0 z-50 border-b border-white/10">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 md:h-20 md:px-8">
        {/* Left: Mobile top-left 3-line hamburger menu + Free City crest & wordmark */}
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-foreground transition-colors hover:border-neon/60 lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <Menu className="h-5 w-5" />
          </button>

          <BrandMark onClick={() => setOpen(false)} />
        </div>

        {/* Desktop Single-Line Website Navigation */}
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {NAV_LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              activeOptions={{ exact: true }}
              className="group relative whitespace-nowrap shrink-0 px-3.5 py-2 text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground transition-colors hover:text-foreground data-[status=active]:text-foreground xl:px-4"
            >
              {l.label}
              <span className="absolute inset-x-3.5 -bottom-0.5 h-px origin-left scale-x-0 bg-gradient-neon transition-transform duration-300 group-hover:scale-x-100 group-data-[status=active]:scale-x-100" />
            </Link>
          ))}
        </nav>

        {/* Right: Quick Discord + Auth Actions */}
        <div className="flex shrink-0 items-center gap-2">
          <a
            href={DISCORD_INVITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Join Free City Discord"
            title="Join Free City Discord"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-electric transition-colors hover:border-electric/60 hover:bg-electric/10"
          >
            <DiscordIcon className="h-4 w-4" />
          </a>

          {isSignedIn ? (
            <Link
              to="/dashboard"
              className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-xl border border-neon/50 bg-gradient-neon px-4 text-xs font-black uppercase tracking-[0.16em] text-primary-foreground shadow-neon transition-all hover:brightness-110"
            >
              Dashboard
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-xs font-bold uppercase tracking-[0.14em] text-foreground transition-colors hover:border-electric/60 sm:px-4"
              >
                Sign In
              </Link>
              <Link
                to="/login"
                hash="signup"
                className="hidden h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-gold px-4 text-xs font-black uppercase tracking-[0.14em] text-zinc-950 shadow-gold transition-all hover:brightness-110 sm:inline-flex"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Create Account
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Mobile Website Slide-Out Sidebar Drawer (Preserves Normal Browser Website Experience — No Bottom Nav) */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="left"
          className="glass-strong flex h-full w-[84vw] max-w-xs flex-col overflow-hidden border-r border-neon/35 p-0 text-foreground"
        >
          <div className="shrink-0 border-b border-white/10 px-5 py-4 pr-12">
            <SheetTitle asChild>
              <div>
                <BrandMark onClick={() => setOpen(false)} />
              </div>
            </SheetTitle>
            <SheetDescription className="sr-only">
              Free City Organization Website Navigation Menu
            </SheetDescription>
          </div>

          <nav aria-label="Mobile" className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            <ul className="space-y-1.5">
              {NAV_LINKS.map((l) => (
                <li key={l.to}>
                  <Link
                    to={l.to}
                    activeOptions={{ exact: true }}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "flex min-h-[46px] items-center justify-between rounded-xl border border-transparent px-4 py-2.5 font-display text-2xl font-bold uppercase tracking-wide text-muted-foreground transition-all hover:border-neon/40 hover:bg-white/5 hover:text-foreground data-[status=active]:border-neon/60 data-[status=active]:bg-neon/15 data-[status=active]:text-foreground",
                    )}
                  >
                    <span>{l.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="shrink-0 space-y-2.5 border-t border-white/10 p-4">
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-electric/45 bg-electric/10 px-4 text-xs font-bold uppercase tracking-[0.16em] text-electric"
            >
              <DiscordIcon className="h-4 w-4" /> Join Free City Discord
            </a>

            {isSignedIn ? (
              <Link
                to="/dashboard"
                onClick={() => setOpen(false)}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-gradient-neon px-4 text-xs font-black uppercase tracking-[0.16em] text-primary-foreground shadow-neon"
              >
                Open Member Dashboard
              </Link>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  to="/login"
                  onClick={() => setOpen(false)}
                  className="flex min-h-[44px] items-center justify-center rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold uppercase tracking-[0.14em] text-foreground"
                >
                  Sign In
                </Link>
                <Link
                  to="/login"
                  search={{ mode: "signup" }}
                  onClick={() => setOpen(false)}
                  className="flex min-h-[44px] items-center justify-center rounded-xl bg-gradient-gold px-3 text-xs font-black uppercase tracking-[0.14em] text-zinc-950"
                >
                  Sign Up
                </Link>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}
