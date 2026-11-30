import { Activity, Coins, Crown, FileText, RefreshCw, UserRound } from "lucide-react";
import { DiscordIcon } from "@/components/site/DiscordIcon";
import {
  formatFirestoreDate,
  type DiscordConnectionDoc,
  type MemberApplicationDoc,
  type UserProfileDoc,
} from "@/lib/firebase";
import type { PaymentTransactionSummary } from "@/lib/payments";
import type { VipSubscriptionDoc } from "@/lib/vip";

export const MAX_RECENT_ACTIVITY_ITEMS = 5;

export type RecentActivityCategory = "account" | "discord" | "vip" | "payment" | "application";

export type RecentActivityItem = {
  id: string;
  category: RecentActivityCategory;
  title: string;
  detail: string;
  dateLabel: string;
  sortMs: number;
};

export function toActivitySortMillis(value: unknown): number {
  if (!value) return 0;
  if (
    typeof value === "object" &&
    value !== null &&
    "toMillis" in value &&
    typeof (value as { toMillis: unknown }).toMillis === "function"
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function buildRecentActivityEntries(input: {
  profile?: Partial<UserProfileDoc> | null | undefined;
  connection?: Partial<DiscordConnectionDoc> | null | undefined;
  vipSubscription?: Partial<VipSubscriptionDoc> | null | undefined;
  applications?:
    | ReadonlyArray<
        Pick<
          MemberApplicationDoc,
          "id" | "characterName" | "discordHandle" | "status" | "createdAt"
        >
      >
    | undefined;
  transactions?: ReadonlyArray<PaymentTransactionSummary> | undefined;
}): RecentActivityItem[] {
  const entries: RecentActivityItem[] = [];
  const { profile, connection, vipSubscription, applications = [], transactions = [] } = input;

  const createdMs = toActivitySortMillis(profile?.createdAt);
  const updatedMs = toActivitySortMillis(profile?.updatedAt);

  if (profile?.createdAt) {
    entries.push({
      id: "profile-created",
      category: "account",
      title: "Free City account registered",
      detail: profile.email ? `Signed in with ${profile.email}` : "Citizen profile created",
      dateLabel: formatFirestoreDate(profile.createdAt),
      sortMs: createdMs,
    });
  }

  if (profile?.updatedAt && createdMs > 0 && updatedMs - createdMs > 60_000) {
    entries.push({
      id: "profile-updated",
      category: "account",
      title: "Profile updated",
      detail: profile.fullName
        ? `Display profile saved for ${profile.fullName}`
        : "Account details saved",
      dateLabel: formatFirestoreDate(profile.updatedAt),
      sortMs: updatedMs,
    });
  }

  if (connection?.connectedAt) {
    entries.push({
      id: "discord-connected",
      category: "discord",
      title: "Discord account connected",
      detail: connection.username ? `@${connection.username}` : "Discord identity linked",
      dateLabel: formatFirestoreDate(connection.connectedAt),
      sortMs: toActivitySortMillis(connection.connectedAt),
    });
  }

  if (connection?.botSyncedAt && connection.botSyncStatus === "synced") {
    entries.push({
      id: "discord-sync-successful",
      category: "discord",
      title: "Discord Sync Successful",
      detail:
        connection.roles && connection.roles.length > 0
          ? `Free City membership data synchronized · ${connection.roles.length} server role(s) synced`
          : "Free City membership data synchronized",
      dateLabel: formatFirestoreDate(connection.botSyncedAt),
      sortMs: toActivitySortMillis(connection.botSyncedAt),
    });
  }

  const coveredVipRefs = new Set<string>();

  for (const tx of transactions) {
    const timestamp = tx.verifiedAt ?? tx.updatedAt ?? tx.createdAt;
    const sortMs = toActivitySortMillis(timestamp);
    if (tx.catalogType === "vip_subscription" && tx.status === "successful") {
      coveredVipRefs.add(tx.reference);
      const title =
        tx.vipAction === "upgrade"
          ? "VIP Tier Upgraded"
          : tx.vipAction === "renew"
            ? "VIP Tier Renewed"
            : "VIP Subscription Activated";
      entries.push({
        id: `tx-vip-${tx.reference}`,
        category: "vip",
        title,
        detail: `${tx.packageName} · ${tx.reference}`,
        dateLabel: formatFirestoreDate(timestamp),
        sortMs,
      });
      continue;
    }

    const title =
      tx.status === "successful"
        ? "FC Top-Up Completed"
        : tx.status === "failed"
          ? "Payment Failed"
          : tx.status === "refunded"
            ? "Payment Refunded"
            : "Payment Initiated";
    const detail =
      tx.fcAmount > 0
        ? `${tx.packageName} (${tx.fcAmount.toLocaleString()} FC) · ${tx.reference}`
        : `${tx.packageName} · ${tx.reference}`;
    entries.push({
      id: `tx-${tx.reference}`,
      category: "payment",
      title,
      detail,
      dateLabel: formatFirestoreDate(timestamp),
      sortMs,
    });
  }

  if (
    vipSubscription?.tierName &&
    (!vipSubscription.lastTransactionReference ||
      !coveredVipRefs.has(vipSubscription.lastTransactionReference))
  ) {
    const vipTimestamp = vipSubscription.updatedAt ?? vipSubscription.startsAt;
    entries.push({
      id: `vip-${vipSubscription.tierId ?? "sub"}`,
      category: "vip",
      title: vipSubscription.previousTierId ? "VIP Tier Upgraded" : "VIP Subscription Activated",
      detail: `${vipSubscription.tierName} · ${vipSubscription.status === "active" ? "Active" : "Updated"}`,
      dateLabel: formatFirestoreDate(vipTimestamp),
      sortMs: toActivitySortMillis(vipTimestamp),
    });
  }

  for (const app of applications.slice(0, 5)) {
    entries.push({
      id: `app-${app.id}`,
      category: "application",
      title: `Character application · ${app.characterName}`,
      detail: `Status: ${app.status} · Discord: ${app.discordHandle}`,
      dateLabel: formatFirestoreDate(app.createdAt),
      sortMs: toActivitySortMillis(app.createdAt),
    });
  }

  return entries.sort((a, b) => b.sortMs - a.sortMs).slice(0, MAX_RECENT_ACTIVITY_ITEMS);
}

function ActivityCategoryIcon({ item }: { item: RecentActivityItem }) {
  if (item.category === "vip") {
    return <Crown className="h-4 w-4 text-gold" aria-hidden="true" />;
  }
  if (item.category === "discord") {
    return item.id === "discord-sync-successful" ? (
      <RefreshCw className="h-4 w-4 text-electric" aria-hidden="true" />
    ) : (
      <DiscordIcon className="h-4 w-4 text-electric" />
    );
  }
  if (item.category === "payment") {
    return <Coins className="h-4 w-4 text-gold" aria-hidden="true" />;
  }
  if (item.category === "application") {
    return <FileText className="h-4 w-4 text-neon-pink" aria-hidden="true" />;
  }
  return <UserRound className="h-4 w-4 text-foreground/80" aria-hidden="true" />;
}

export function RecentActivityWidget(props: { entries: RecentActivityItem[]; isLoading: boolean }) {
  const visibleEntries = props.entries.slice(0, MAX_RECENT_ACTIVITY_ITEMS);

  return (
    <div
      className="animate-fade-up glass-obsidian rounded-3xl border border-white/12 p-6 md:p-8"
      data-testid="recent-activity-widget"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 font-display text-2xl font-extrabold uppercase tracking-wide">
          <Activity className="h-6 w-6 text-neon-pink" aria-hidden="true" /> Recent Activity
        </h2>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Last {MAX_RECENT_ACTIVITY_ITEMS} actions</span>
          <span aria-hidden="true">·</span>
          <span>Account, VIP &amp; Discord</span>
        </div>
      </div>

      {props.isLoading ? (
        <div
          className="mt-5 h-24 animate-pulse rounded-2xl border border-glass-border"
          aria-label="Loading recent activity"
        />
      ) : visibleEntries.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          No activity recorded yet. Account registration, Discord syncs, VIP upgrades, and top-ups
          will appear here automatically.
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-glass-border rounded-2xl border border-glass-border">
          {visibleEntries.map((item) => (
            <li
              key={item.id}
              className="flex flex-col justify-between gap-2 p-4 transition-colors hover:bg-white/[0.02] sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03]">
                  <ActivityCategoryIcon item={item} />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{item.title}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.detail}</p>
                </div>
              </div>
              <span className="shrink-0 pl-11 text-xs font-medium text-electric tabular-nums sm:pl-0">
                {item.dateLabel}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
