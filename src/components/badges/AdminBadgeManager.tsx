import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Award, ShieldAlert, Trash2, UserCog } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  canAdminAssignBadge,
  canAdminAssignRole,
  FREE_CITY_BADGE_CATALOG,
  getBadgeDefinition,
  ROLE_LABELS,
  type FreeCityBadgeId,
  type FreeCityRoleId,
} from "@/lib/badges";
import {
  awardMemberBadgeOrRole,
  fetchAdminBadgeMembers,
  revokeMemberBadge,
} from "@/lib/badges-client";
import { formatFirestoreDate, type UserProfileDoc } from "@/lib/firebase";

const ASSIGNABLE_ROLES = (Object.keys(ROLE_LABELS) as FreeCityRoleId[]).filter((role) =>
  canAdminAssignRole(role),
);

const ASSIGNABLE_BADGES = FREE_CITY_BADGE_CATALOG.filter((badge) => canAdminAssignBadge(badge.id));

type AdminBadgeManagerProps = {
  adminUser: User;
};

export function AdminBadgeManager({ adminUser }: AdminBadgeManagerProps) {
  const queryClient = useQueryClient();

  const membersQuery = useQuery({
    queryKey: ["admin-badge-members", adminUser.uid],
    queryFn: () => fetchAdminBadgeMembers(adminUser),
  });

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const [selectedUid, setSelectedUid] = useState<string>("");
  const [selectedRole, setSelectedRole] = useState<FreeCityRoleId>("citizen");
  const [selectedBadge, setSelectedBadge] = useState<FreeCityBadgeId>("official_staff");
  const [awardReason, setAwardReason] = useState<string>("");

  const selectedMember: UserProfileDoc | null = useMemo(() => {
    if (members.length === 0) return null;
    return members.find((m) => m.uid === selectedUid) ?? members[0] ?? null;
  }, [members, selectedUid]);

  useEffect(() => {
    if (!selectedMember) return;
    if (!selectedUid) {
      setSelectedUid(selectedMember.uid);
    }
    const rawRole = selectedMember.role as FreeCityRoleId | undefined;
    if (rawRole && canAdminAssignRole(rawRole)) {
      setSelectedRole(rawRole);
    } else {
      setSelectedRole("citizen");
    }
  }, [selectedMember, selectedUid]);

  const invalidateBadgeQueries = async (targetUid: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-badge-members"] }),
      queryClient.invalidateQueries({ queryKey: ["member-identity"] }),
      queryClient.invalidateQueries({ queryKey: ["member-profile", targetUid] }),
    ]);
  };

  const assignMutation = useMutation({
    mutationFn: async (mode: "role" | "badge") => {
      if (!selectedMember) throw new Error("Select a member first.");
      await awardMemberBadgeOrRole({
        adminUser,
        targetProfile: selectedMember,
        ...(mode === "role" ? { roleId: selectedRole } : { badgeId: selectedBadge }),
        ...(awardReason.trim() ? { reason: awardReason.trim() } : {}),
      });
      return { mode, targetUid: selectedMember.uid };
    },
    onSuccess: async ({ mode, targetUid }) => {
      toast.success(mode === "role" ? "Member role updated securely." : "Badge awarded to member.");
      setAwardReason("");
      await invalidateBadgeQueries(targetUid);
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not update member badges.");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (badgeId: FreeCityBadgeId) => {
      if (!selectedMember) throw new Error("Select a member first.");
      await revokeMemberBadge({
        adminUser,
        targetProfile: selectedMember,
        badgeId,
      });
      return selectedMember.uid;
    },
    onSuccess: async (targetUid) => {
      toast.success("Badge removed from member.");
      await invalidateBadgeQueries(targetUid);
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not remove badge.");
    },
  });

  const targetManualBadges = useMemo(() => {
    return (selectedMember?.awardedBadges ?? []).filter((grant) => {
      const def = getBadgeDefinition(grant.badgeId);
      return Boolean(def && canAdminAssignBadge(def.id));
    });
  }, [selectedMember]);

  return (
    <div
      className="animate-fade-up glass-neon rounded-3xl p-6 md:p-8"
      data-testid="admin-badge-manager"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-glass-border pb-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.32em] text-neon-pink">
            Authorized Administration
          </p>
          <h2 className="mt-1.5 flex items-center gap-2.5 font-display text-2xl font-black uppercase tracking-wide text-foreground">
            <UserCog className="h-6 w-6 text-neon-pink" aria-hidden />
            Member Roles &amp; Badge Manager
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Assign staff roles, community leadership titles, developer designations, and special
            honors. System-managed badges (Founder, Chief Administrator, Verified Member, VIP Tiers)
            remain strictly locked.
          </p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
          Owner &amp; Verification Protected
        </span>
      </div>

      {membersQuery.isPending ? (
        <div className="mt-6 h-36 animate-pulse rounded-2xl border border-glass-border" />
      ) : membersQuery.isError ? (
        <div className="mt-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-foreground">
          {membersQuery.error instanceof Error
            ? membersQuery.error.message
            : "Could not load member accounts."}
        </div>
      ) : members.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          No registered member profiles found yet.
        </p>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* Left: Target selection & Role assignment */}
          <div className="space-y-4 rounded-2xl border border-glass-border bg-white/[0.02] p-5">
            <div>
              <label
                htmlFor="admin-badge-member-select"
                className="block text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground"
              >
                Select Free City Member
              </label>
              <select
                id="admin-badge-member-select"
                value={selectedMember?.uid ?? ""}
                onChange={(e) => setSelectedUid(e.target.value)}
                className="mt-2 w-full rounded-xl border border-glass-border bg-background/80 px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-neon-pink"
              >
                {members.map((member) => (
                  <option key={member.uid} value={member.uid}>
                    {(member.fullName || member.email || member.uid) +
                      ` — ${member.email} (${member.role ?? "citizen"})`}
                  </option>
                ))}
              </select>
            </div>

            {selectedMember && (
              <div className="rounded-xl border border-glass-border/80 bg-black/25 p-3.5 text-xs">
                <p className="font-bold text-foreground">
                  {selectedMember.fullName || selectedMember.email}
                </p>
                <p className="mt-0.5 break-all text-muted-foreground">{selectedMember.email}</p>
                <p className="mt-1 font-mono text-[11px] text-electric">
                  UID: {selectedMember.uid}
                </p>
              </div>
            )}

            <div>
              <label
                htmlFor="admin-role-select"
                className="block text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground"
              >
                Assign Role (Protected Owner Roles Excluded)
              </label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <select
                  id="admin-role-select"
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value as FreeCityRoleId)}
                  className="w-full rounded-xl border border-glass-border bg-background/80 px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-neon-pink"
                >
                  {ASSIGNABLE_ROLES.map((roleId) => (
                    <option key={roleId} value={roleId}>
                      {ROLE_LABELS[roleId]}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="glass"
                  disabled={!selectedMember || assignMutation.isPending}
                  onClick={() => assignMutation.mutate("role")}
                  className="shrink-0"
                >
                  Save Role
                </Button>
              </div>
            </div>
          </div>

          {/* Right: Badge grant & revocation */}
          <div className="space-y-4 rounded-2xl border border-glass-border bg-white/[0.02] p-5">
            <div>
              <label
                htmlFor="admin-badge-select"
                className="block text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground"
              >
                Award Official Badge
              </label>
              <select
                id="admin-badge-select"
                value={selectedBadge}
                onChange={(e) => setSelectedBadge(e.target.value as FreeCityBadgeId)}
                className="mt-2 w-full rounded-xl border border-glass-border bg-background/80 px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-neon-pink"
              >
                {ASSIGNABLE_BADGES.map((badge) => (
                  <option key={badge.id} value={badge.id}>
                    {badge.category} — {badge.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="admin-badge-reason"
                className="block text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground"
              >
                Optional Award Note / Event Name
              </label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="admin-badge-reason"
                  type="text"
                  maxLength={140}
                  value={awardReason}
                  onChange={(e) => setAwardReason(e.target.value)}
                  placeholder="e.g. Season 4 RP Tournament Winner"
                  className="w-full rounded-xl border border-glass-border bg-background/80 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-neon-pink"
                />
                <Button
                  type="button"
                  variant="neon"
                  disabled={!selectedMember || assignMutation.isPending}
                  onClick={() => assignMutation.mutate("badge")}
                  className="shrink-0"
                >
                  <Award className="h-4 w-4" aria-hidden />
                  Award Badge
                </Button>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                Manually Awarded Badges on Member
              </p>
              {targetManualBadges.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  No manually assigned staff or achievement badges on this member yet.
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {targetManualBadges.map((grant) => {
                    const def = getBadgeDefinition(grant.badgeId);
                    return (
                      <li
                        key={grant.badgeId}
                        className="flex items-center justify-between gap-2 rounded-xl border border-glass-border bg-black/25 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-foreground">{def?.name ?? grant.badgeId}</p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {formatFirestoreDate(grant.awardedAt)}
                            {grant.reason ? ` · ${grant.reason}` : ""}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          disabled={revokeMutation.isPending}
                          onClick={() => revokeMutation.mutate(grant.badgeId as FreeCityBadgeId)}
                          aria-label={`Remove ${def?.name ?? grant.badgeId} badge`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
