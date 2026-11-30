import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AdminAuditLogsSection } from "@/components/admin/AdminAuditLogsSection";
import { AdminCitizensSection } from "@/components/admin/AdminCitizensSection";
import { AdminCommunicationsSection } from "@/components/admin/AdminCommunicationsSection";
import { AdminControlShell } from "@/components/admin/AdminControlShell";
import { AdminDisciplinarySection } from "@/components/admin/AdminDisciplinarySection";
import { AdminMembersSection } from "@/components/admin/AdminMembersSection";
import { AdminModerationSection } from "@/components/admin/AdminModerationSection";
import { AdminOverviewSection } from "@/components/admin/AdminOverviewSection";
import { AdminPaymentsRefundsSection } from "@/components/admin/AdminPaymentsRefundsSection";
import { AdminReportsSection } from "@/components/admin/AdminReportsSection";
import { AdminRequestsSection } from "@/components/admin/AdminRequestsSection";
import { AdminRosterSection } from "@/components/admin/AdminRosterSection";
import { AdminSettingsSection } from "@/components/admin/AdminSettingsSection";
import { AdminTopUpSection } from "@/components/admin/AdminTopUpSection";
import { Button } from "@/components/ui/button";
import { ADMIN_SIDEBAR_SECTIONS, type AdminPresenceStatus, type AdminSectionId } from "@/lib/admin";
import { fetchAdminMe, fetchAdminOverview, updateAdminPresenceClient } from "@/lib/admin-client";

type AdminSearchParams = {
  section?: AdminSectionId;
};

const VALID_SECTIONS = new Set<string>(ADMIN_SIDEBAR_SECTIONS.map((s) => s.id));

export const Route = createFileRoute("/_authenticated/admin/")({
  validateSearch: (search: Record<string, unknown>): AdminSearchParams => {
    const raw = typeof search["section"] === "string" ? search["section"] : undefined;
    if (raw && VALID_SECTIONS.has(raw)) {
      return { section: raw as AdminSectionId };
    }
    return {};
  },
  head: () => ({
    meta: [
      { title: "Administration Control Center — Free City Organization" },
      {
        name: "description",
        content:
          "Internal Free City Administration Control Center for appointed staff and moderators.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminControlCenterPage,
});

function AdminControlCenterPage() {
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [updatingPresence, setUpdatingPresence] = useState(false);

  const meQuery = useQuery({
    queryKey: ["admin-me", user.uid],
    queryFn: () => fetchAdminMe(user),
    staleTime: 30_000,
  });

  const caller = meQuery.data?.isAuthorizedAdmin ? meQuery.data.caller : null;

  const overviewQuery = useQuery({
    queryKey: ["admin-overview", user.uid],
    enabled: Boolean(caller),
    queryFn: () => fetchAdminOverview(user),
    refetchInterval: 60_000,
  });

  if (meQuery.isPending) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 p-6">
        <div className="h-20 animate-pulse rounded-2xl border border-white/10 bg-white/[0.02]" />
        <div className="h-96 animate-pulse rounded-2xl border border-white/10 bg-white/[0.02]" />
      </div>
    );
  }

  if (meQuery.isError || !caller) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#06040b] px-4 py-12">
        <div className="glass-obsidian max-w-lg rounded-3xl border border-destructive/45 p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-destructive" />
          <h1 className="mt-4 font-display text-3xl font-black uppercase tracking-wide text-foreground">
            Restricted — Appointed Administrators Only
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The Free City Administration Control Center is restricted to verified, active
            administrators and website moderators appointed internally by the Project Team or
            Founder.
          </p>
          <Button asChild variant="glass" size="lg" className="mt-6">
            <Link to="/dashboard">Return to Member Dashboard</Link>
          </Button>
        </div>
      </div>
    );
  }

  const allowedSections = caller.visibleSections;
  const fallbackSection: AdminSectionId = allowedSections[0] ?? "overview";
  const activeSection: AdminSectionId =
    search.section && allowedSections.includes(search.section) ? search.section : fallbackSection;

  function handleSelectSection(nextSection: AdminSectionId) {
    if (!allowedSections.includes(nextSection)) {
      toast.error("Your assigned administrative role does not include access to that section.");
      return;
    }
    void navigate({
      to: "/admin",
      search: nextSection === "overview" ? {} : { section: nextSection },
      replace: false,
    });
  }

  async function handleChangePresence(nextStatus: AdminPresenceStatus) {
    setUpdatingPresence(true);
    try {
      const updatedCaller = await updateAdminPresenceClient(user, nextStatus);
      queryClient.setQueryData(["admin-me", user.uid], {
        ok: true,
        isAuthorizedAdmin: true,
        caller: updatedCaller,
      });
      toast.success(`Presence updated to ${nextStatus}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update presence status.");
    } finally {
      setUpdatingPresence(false);
    }
  }

  function renderActiveSection() {
    switch (activeSection) {
      case "overview":
        return (
          <AdminOverviewSection
            caller={caller!}
            overview={overviewQuery.data}
            isLoading={overviewQuery.isPending}
            onNavigateSection={handleSelectSection}
          />
        );
      case "members":
        return <AdminMembersSection user={user} caller={caller!} />;
      case "citizens":
        return <AdminCitizensSection user={user} caller={caller!} />;
      case "admins":
        return <AdminRosterSection user={user} caller={caller!} />;
      case "moderation":
        return <AdminModerationSection user={user} caller={caller!} />;
      case "discipline":
        return <AdminDisciplinarySection user={user} caller={caller!} />;
      case "payments":
        return <AdminPaymentsRefundsSection user={user} caller={caller!} />;
      case "topups":
        return <AdminTopUpSection user={user} caller={caller!} />;
      case "requests":
        return <AdminRequestsSection user={user} caller={caller!} />;
      case "communications":
        return <AdminCommunicationsSection user={user} caller={caller!} />;
      case "reports":
        return <AdminReportsSection user={user} caller={caller!} />;
      case "audit_logs":
        return <AdminAuditLogsSection user={user} />;
      case "settings":
        return <AdminSettingsSection user={user} caller={caller!} />;
      default:
        return null;
    }
  }

  return (
    <AdminControlShell
      caller={caller}
      activeSection={activeSection}
      onSelectSection={handleSelectSection}
      onChangePresence={(next) => void handleChangePresence(next)}
      updatingPresence={updatingPresence}
      unreadNotificationsCount={overviewQuery.data?.unreadNotificationsCount ?? 0}
      notifications={overviewQuery.data?.adminNotifications ?? []}
    >
      {renderActiveSection()}
    </AdminControlShell>
  );
}
