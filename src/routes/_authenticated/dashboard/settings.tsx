import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { signOut } from "firebase/auth";
import { ClipboardList, LogOut, ReceiptText, RefreshCw, Settings } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useMemberProfile } from "@/hooks/use-member-profile";
import { fetchAdminMe } from "@/lib/admin-client";
import { auth, formatFirestoreDate, isAdminUser, syncUserProfile } from "@/lib/firebase";

export const Route = createFileRoute("/_authenticated/dashboard/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Member Dashboard — Free City Organization" },
      {
        name: "description",
        content: "Manage your Free City account, profile sync, and active session.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const profileQuery = useMemberProfile(user);
  const adminMeQuery = useQuery({
    queryKey: ["admin-me", user.uid],
    enabled: user.emailVerified === true,
    staleTime: 60_000,
    queryFn: () => fetchAdminMe(user).catch(() => null),
  });
  const isAdmin = Boolean(adminMeQuery.data?.isAuthorizedAdmin) || isAdminUser(user);

  const [syncing, setSyncing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function handleRefreshProfile() {
    setSyncing(true);
    try {
      await syncUserProfile(user);
      await queryClient.invalidateQueries({ queryKey: ["profile", user.uid] });
      toast.success("Account profile details refreshed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not refresh profile details.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    await queryClient.cancelQueries();
    await signOut(auth);
    queryClient.removeQueries();
    navigate({ to: "/login", replace: true });
  }

  const profile = profileQuery.data;

  return (
    <section className="space-y-8 pb-10">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.4em] text-gold">
          Account &amp; Session
        </p>
        <h1 className="hero-title mt-2 font-display text-4xl font-black uppercase leading-[0.95] md:text-5xl">
          Settings
        </h1>
      </div>

      <div className="animate-fade-up glass-obsidian rounded-3xl border border-white/12 p-6 md:p-8">
        <div className="flex items-center gap-3">
          <Settings className="h-6 w-6 text-electric" />
          <h2 className="font-display text-2xl font-extrabold uppercase tracking-wide">
            Account &amp; Profile Sync
          </h2>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Your Free City member profile stays synchronized with your verified account. If you
          recently updated your display name or avatar, you can refresh it below.
        </p>

        <dl className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-glass-border p-5">
            <dt className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
              Sign-in Method
            </dt>
            <dd className="mt-2 text-foreground">
              {(() => {
                const providers = (user.providerData ?? [])
                  .map((p) => {
                    if (p.providerId === "google.com") return "Google";
                    if (p.providerId === "password") return "Email & Password";
                    return p.providerId;
                  })
                  .filter(Boolean);
                return providers.length > 0
                  ? `Signed in with ${Array.from(new Set(providers)).join(" + ")}`
                  : "Verified Free City Account";
              })()}
            </dd>
          </div>
          <div className="rounded-2xl border border-glass-border p-5">
            <dt className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
              Last Profile Update
            </dt>
            <dd className="mt-2 text-foreground">{formatFirestoreDate(profile?.updatedAt)}</dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button
            type="button"
            variant="glass"
            size="xl"
            className="w-full sm:w-auto"
            onClick={handleRefreshProfile}
            disabled={syncing}
          >
            <RefreshCw className={syncing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {syncing ? "Refreshing…" : "Refresh profile"}
          </Button>
          <Button
            type="button"
            variant="neon"
            size="xl"
            className="w-full sm:w-auto"
            onClick={handleLogout}
            disabled={signingOut}
          >
            <LogOut className="h-4 w-4" />
            {signingOut ? "Logging out…" : "Log Out"}
          </Button>
        </div>
      </div>

      {isAdmin && (
        <div className="animate-fade-up glass-gold rounded-3xl p-6 md:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.25em] text-gold">
                Administration Workspace
              </p>
              <h2 className="mt-1 flex items-center gap-2.5 font-display text-2xl font-extrabold uppercase tracking-wide text-foreground">
                <ClipboardList className="h-6 w-6 text-gold" /> Administration Control Center
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
                Manage member directories, citizen approvals, top-up order fulfillment, receipts,
                and community moderation from your authorized workspace.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button asChild variant="gold" size="lg" className="min-h-[44px] shrink-0">
                <Link to="/admin">Open Control Center</Link>
              </Button>
              <Button asChild variant="glass" size="lg" className="min-h-[44px] shrink-0">
                <Link to="/dashboard/admin-orders">Orders Queue</Link>
              </Button>
              <Button asChild variant="glass" size="lg" className="min-h-[44px] shrink-0">
                <Link to="/dashboard/transactions">
                  <ReceiptText className="h-4 w-4" /> My Receipts
                </Link>
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
