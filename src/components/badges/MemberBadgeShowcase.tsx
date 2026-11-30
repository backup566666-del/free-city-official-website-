import {
  Award,
  BadgeCheck,
  Code2,
  Crown,
  Lock,
  Shield,
  Sparkles,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  BADGE_CATEGORIES,
  FREE_CITY_BADGE_CATALOG,
  type BadgeCategory,
  type BadgeVisualTone,
  type FreeCityBadgeId,
  type ResolvedMemberIdentity,
} from "@/lib/badges";
import { formatFirestoreDate } from "@/lib/firebase";

type FilterTab = "Earned" | "All" | BadgeCategory;

const FILTER_TABS: readonly FilterTab[] = ["Earned", "All", ...BADGE_CATEGORIES];

const TONE_CARD_CLASSES: Record<BadgeVisualTone, string> = {
  gold: "border-amber-400/50 bg-gradient-to-br from-amber-500/15 via-amber-400/5 to-transparent",
  royal: "border-neon-pink/55 bg-gradient-to-br from-neon-pink/15 via-neon/10 to-transparent",
  emerald:
    "border-emerald-400/50 bg-gradient-to-br from-emerald-500/15 via-emerald-400/5 to-transparent",
  electric: "border-electric/50 bg-gradient-to-br from-electric/15 via-neon/10 to-transparent",
  bronze:
    "border-orange-400/45 bg-gradient-to-br from-orange-500/15 via-amber-700/10 to-transparent",
  silver: "border-slate-300/45 bg-gradient-to-br from-slate-300/15 via-slate-400/5 to-transparent",
  amber: "border-yellow-400/45 bg-gradient-to-br from-yellow-500/15 via-amber-500/5 to-transparent",
  slate: "border-glass-border bg-white/[0.03]",
};

const TONE_ICON_CLASSES: Record<BadgeVisualTone, string> = {
  gold: "border-amber-400/50 bg-amber-500/20 text-amber-300",
  royal: "border-neon-pink/50 bg-neon-pink/20 text-neon-pink",
  emerald: "border-emerald-400/50 bg-emerald-500/20 text-emerald-300",
  electric: "border-electric/50 bg-electric/15 text-electric",
  bronze: "border-orange-400/50 bg-orange-500/20 text-orange-300",
  silver: "border-slate-300/50 bg-slate-300/15 text-slate-200",
  amber: "border-yellow-400/50 bg-yellow-500/20 text-yellow-300",
  slate: "border-glass-border bg-white/10 text-foreground",
};

function renderBadgeIcon(category: BadgeCategory, badgeId: FreeCityBadgeId) {
  if (badgeId === "founder" || badgeId === "chief_administrator" || category === "VIP") {
    return <Crown className="h-5 w-5" aria-hidden />;
  }
  if (category === "Leadership") return <Shield className="h-5 w-5" aria-hidden />;
  if (category === "Community") return <Users className="h-5 w-5" aria-hidden />;
  if (category === "Development") return <Code2 className="h-5 w-5" aria-hidden />;
  if (badgeId === "verified_member") return <BadgeCheck className="h-5 w-5" aria-hidden />;
  if (category === "Verification") return <Sparkles className="h-5 w-5" aria-hidden />;
  if (category === "Achievements") return <Trophy className="h-5 w-5" aria-hidden />;
  return <UserCheck className="h-5 w-5" aria-hidden />;
}

type MemberBadgeShowcaseProps = {
  identity: ResolvedMemberIdentity;
};

export function MemberBadgeShowcase({ identity }: MemberBadgeShowcaseProps) {
  const [activeTab, setActiveTab] = useState<FilterTab>("Earned");

  const awardedMap = useMemo(
    () => new Map(identity.awardedBadges.map((badge) => [badge.id, badge])),
    [identity.awardedBadges],
  );

  const visibleEntries = useMemo(() => {
    if (activeTab === "Earned") {
      return identity.awardedBadges.map((awarded) => ({
        definition: awarded,
        awarded,
      }));
    }
    return FREE_CITY_BADGE_CATALOG.filter(
      (def) => activeTab === "All" || def.category === activeTab,
    ).map((definition) => ({
      definition,
      awarded: awardedMap.get(definition.id) ?? null,
    }));
  }, [activeTab, awardedMap, identity.awardedBadges]);

  return (
    <div
      className="animate-fade-up glass rounded-3xl p-6 md:p-8"
      data-testid="badge-collection-section"
    >
      <div className="flex flex-col justify-between gap-4 border-b border-glass-border pb-6 lg:flex-row lg:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.32em] text-electric">
            Official Recognition
          </p>
          <h2 className="mt-1.5 flex items-center gap-2.5 font-display text-2xl font-black uppercase tracking-wide text-foreground md:text-3xl">
            <Award className="h-6 w-6 text-neon-pink" aria-hidden />
            Badge Collection
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Server-verified roles, Firebase email verification, active VIP Titans tiers, and
            qualifying Free City achievements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-2xl border border-glass-border bg-white/[0.03] px-4 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-muted-foreground">
              Badges Earned
            </p>
            <p className="mt-0.5 font-display text-xl font-black text-foreground tabular-nums">
              {identity.awardedBadges.length}
              <span className="ml-1 text-sm font-semibold text-muted-foreground">
                / {FREE_CITY_BADGE_CATALOG.length}
              </span>
            </p>
          </div>
          <div className="rounded-2xl border border-glass-border bg-white/[0.03] px-4 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-muted-foreground">
              Verification
            </p>
            <p
              className={`mt-0.5 text-sm font-bold ${
                identity.emailVerified ? "text-emerald-400" : "text-amber-300"
              }`}
            >
              {identity.emailVerified ? "Firebase Verified" : "Not Verified"}
            </p>
          </div>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div
        className="mt-5 flex flex-wrap gap-2"
        role="tablist"
        aria-label="Filter Free City badge categories"
      >
        {FILTER_TABS.map((tab) => {
          const isSelected = activeTab === tab;
          const tabCount =
            tab === "Earned"
              ? identity.awardedBadges.length
              : tab === "All"
                ? FREE_CITY_BADGE_CATALOG.length
                : FREE_CITY_BADGE_CATALOG.filter((b) => b.category === tab).length;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-bold uppercase tracking-wider transition-all ${
                isSelected
                  ? "border-neon-pink/70 bg-neon-pink/20 text-foreground shadow-neon-pink"
                  : "border-glass-border bg-white/[0.02] text-muted-foreground hover:border-electric/50 hover:text-foreground"
              }`}
            >
              {tab} ({tabCount})
            </button>
          );
        })}
      </div>

      {/* Badge Grid */}
      {visibleEntries.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-glass-border p-6 text-sm text-muted-foreground">
          No badges earned in this view yet.
        </p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleEntries.map(({ definition, awarded }) => {
            const isEarned = awarded !== null;
            return (
              <article
                key={definition.id}
                data-testid={`badge-card-${definition.id}`}
                data-earned={isEarned ? "true" : "false"}
                className={`flex flex-col justify-between rounded-2xl border p-5 transition-all ${
                  isEarned
                    ? TONE_CARD_CLASSES[definition.tone]
                    : "border-glass-border/70 bg-black/20 opacity-75"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                          isEarned
                            ? TONE_ICON_CLASSES[definition.tone]
                            : "border-glass-border bg-white/5 text-muted-foreground"
                        }`}
                      >
                        {isEarned ? (
                          renderBadgeIcon(definition.category, definition.id)
                        ) : (
                          <Lock className="h-4 w-4" aria-hidden />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-electric">
                          {definition.category}
                        </p>
                        <h3 className="mt-0.5 font-display text-lg font-extrabold uppercase tracking-wide text-foreground">
                          {definition.name}
                        </h3>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        isEarned
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                          : "border-glass-border bg-white/5 text-muted-foreground"
                      }`}
                    >
                      {isEarned ? "Earned" : "Locked"}
                    </span>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {definition.description}
                  </p>
                </div>

                <div className="mt-4 border-t border-glass-border/70 pt-3 text-xs">
                  {isEarned ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground/90">{awarded.awardSource}</span>
                      <span className="font-mono text-[11px] text-electric tabular-nums">
                        Awarded {formatFirestoreDate(awarded.awardedAt)}
                      </span>
                    </div>
                  ) : (
                    <p className="text-muted-foreground">
                      <span className="font-semibold text-foreground/80">Requirement: </span>
                      {definition.eligibilityHint}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
