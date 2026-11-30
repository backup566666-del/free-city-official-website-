import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Lock, Shield, SlidersHorizontal, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ADMIN_PERMISSION_META,
  ADMIN_ROLE_LABELS,
  ADMIN_ROLE_PRESETS,
  ALL_ADMIN_PERMISSION_KEYS,
  hasAdminPermission,
  type AdminAccountStatus,
  type AdminCallerContext,
  type AdminPermissionKey,
  type AdminRoleKey,
} from "@/lib/admin";
import {
  appointAdminMemberClient,
  fetchAdminRoster,
  updateAdminRosterMemberClient,
  type EnrichedAdminRosterEntry,
} from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";

const APPOINTABLE_ROLES: Array<{ value: Exclude<AdminRoleKey, "founder">; label: string }> = [
  { value: "head_administrator", label: ADMIN_ROLE_LABELS.head_administrator },
  { value: "finance_administrator", label: ADMIN_ROLE_LABELS.finance_administrator },
  { value: "website_moderator", label: ADMIN_ROLE_LABELS.website_moderator },
];

export function AdminRosterSection({ user, caller }: { user: User; caller: AdminCallerContext }) {
  const queryClient = useQueryClient();
  const canManageAdmins = hasAdminPermission(caller.permissions, "admins.manage");
  const canCustomizePermissions = hasAdminPermission(
    caller.permissions,
    "admins.customize_permissions",
  );

  const [targetIdentifier, setTargetIdentifier] = useState("");
  const [appointRole, setAppointRole] =
    useState<Exclude<AdminRoleKey, "founder">>("website_moderator");
  const [appointNotes, setAppointNotes] = useState("");
  const [submittingAppoint, setSubmittingAppoint] = useState(false);

  const [editingPermissionsFor, setEditingPermissionsFor] =
    useState<EnrichedAdminRosterEntry | null>(null);
  const [draftAllow, setDraftAllow] = useState<AdminPermissionKey[]>([]);
  const [draftDeny, setDraftDeny] = useState<AdminPermissionKey[]>([]);
  const [savingPermissions, setSavingPermissions] = useState(false);

  const [pendingStatusConfirm, setPendingStatusConfirm] = useState<{
    entry: EnrichedAdminRosterEntry;
    nextStatus: AdminAccountStatus;
  } | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const rosterQuery = useQuery({
    queryKey: ["admin-roster", user.uid],
    queryFn: () => fetchAdminRoster(user),
  });

  const roster = rosterQuery.data?.roster ?? [];

  async function refreshRoster() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-roster", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-overview", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", user.uid] }),
    ]);
  }

  async function handleAppoint(event: FormEvent) {
    event.preventDefault();
    if (!targetIdentifier.trim()) {
      toast.error("Enter the registered Free City member UID or email address.");
      return;
    }
    setSubmittingAppoint(true);
    try {
      const record = await appointAdminMemberClient(user, {
        targetIdentifier: targetIdentifier.trim(),
        role: appointRole,
        ...(appointNotes.trim() ? { notes: appointNotes.trim() } : {}),
      });
      toast.success(`Appointed ${record.email} as ${ADMIN_ROLE_LABELS[record.role]}.`);
      setTargetIdentifier("");
      setAppointNotes("");
      await refreshRoster();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not appoint administrator.");
    } finally {
      setSubmittingAppoint(false);
    }
  }

  async function handleRoleChange(entry: EnrichedAdminRosterEntry, role: AdminRoleKey) {
    setBusyUid(entry.uid);
    try {
      await updateAdminRosterMemberClient(user, entry.uid, { role });
      toast.success(`Updated ${entry.email} role to ${ADMIN_ROLE_LABELS[role]}.`);
      await refreshRoster();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update administrator role.");
    } finally {
      setBusyUid(null);
    }
  }

  async function confirmStatusChange() {
    if (!pendingStatusConfirm) return;
    const { entry, nextStatus } = pendingStatusConfirm;
    setBusyUid(entry.uid);
    try {
      await updateAdminRosterMemberClient(user, entry.uid, { status: nextStatus });
      toast.success(`Administrator ${entry.email} is now ${nextStatus}.`);
      setPendingStatusConfirm(null);
      await refreshRoster();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update administrator status.");
    } finally {
      setBusyUid(null);
    }
  }

  function openPermissionMatrix(entry: EnrichedAdminRosterEntry) {
    setEditingPermissionsFor(entry);
    setDraftAllow([...(entry.customAllowPermissions ?? [])]);
    setDraftDeny([...(entry.customDenyPermissions ?? [])]);
  }

  function togglePermissionState(key: AdminPermissionKey) {
    if (!editingPermissionsFor) return;
    const presetHas = (ADMIN_ROLE_PRESETS[editingPermissionsFor.role] ?? []).includes(key);
    const isAllowed = draftAllow.includes(key);
    const isDenied = draftDeny.includes(key);

    if (presetHas) {
      if (isDenied) {
        setDraftDeny((prev) => prev.filter((k) => k !== key));
      } else {
        setDraftDeny((prev) => [...prev, key]);
      }
      setDraftAllow((prev) => prev.filter((k) => k !== key));
    } else {
      if (isAllowed) {
        setDraftAllow((prev) => prev.filter((k) => k !== key));
      } else {
        setDraftAllow((prev) => [...prev, key]);
      }
      setDraftDeny((prev) => prev.filter((k) => k !== key));
    }
  }

  async function savePermissions() {
    if (!editingPermissionsFor) return;
    setSavingPermissions(true);
    try {
      await updateAdminRosterMemberClient(user, editingPermissionsFor.uid, {
        customAllowPermissions: draftAllow,
        customDenyPermissions: draftDeny,
      });
      toast.success(`Saved custom permission overrides for ${editingPermissionsFor.email}.`);
      setEditingPermissionsFor(null);
      await refreshRoster();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update custom permissions.");
    } finally {
      setSavingPermissions(false);
    }
  }

  const groupedPermissions = ALL_ADMIN_PERMISSION_KEYS.reduce<Record<string, AdminPermissionKey[]>>(
    (acc, key) => {
      const group = ADMIN_PERMISSION_META[key].group;
      if (!acc[group]) acc[group] = [];
      acc[group].push(key);
      return acc;
    },
    {},
  );

  return (
    <div className="space-y-5">
      {/* Appoint Registered Member */}
      {canManageAdmins && (
        <form
          onSubmit={handleAppoint}
          className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5"
        >
          <div>
            <h2 className="flex items-center gap-2 font-display text-xl font-black uppercase tracking-wide">
              <UserPlus className="h-5 w-5 text-gold" /> Appoint Registered Member as Administrator
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Internal appointment only (no public administrator signup). The target user must
              already have a registered Free City account.
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <Label className="text-[11px] uppercase">Registered Member Email or UID</Label>
              <Input
                required
                value={targetIdentifier}
                onChange={(e) => setTargetIdentifier(e.target.value)}
                placeholder="member@freecity.org or UID"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Assigned Role</Label>
              <select
                aria-label="Assigned administrative role"
                value={appointRole}
                onChange={(e) => setAppointRole(e.target.value as Exclude<AdminRoleKey, "founder">)}
                className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
              >
                {APPOINTABLE_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-[11px] uppercase">Appointment Note (Optional)</Label>
              <Input
                value={appointNotes}
                onChange={(e) => setAppointNotes(e.target.value)}
                placeholder="Reason / scope"
                className="mt-1"
              />
            </div>
          </div>

          <Button type="submit" variant="gold" size="sm" disabled={submittingAppoint}>
            <UserPlus className="h-3.5 w-3.5" />
            {submittingAppoint ? "Appointing…" : "Appoint Administrator"}
          </Button>
        </form>
      )}

      {/* Administrator Roster */}
      <div className="glass-obsidian space-y-4 rounded-2xl border border-white/12 p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="flex items-center gap-2 font-display text-xl font-black uppercase tracking-wide">
              <Shield className="h-5 w-5 text-electric" /> Active &amp; Historical Administrators
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Self-appointment, self-elevation, and modifications to the Designated Owner are
              enforced as blocked on the server.
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {roster.length} record(s)
          </span>
        </div>

        <div className="space-y-3">
          {rosterQuery.isPending ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Loading administrator roster…
            </p>
          ) : roster.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No administrator roster records found.
            </p>
          ) : (
            roster.map((entry) => {
              const isFounderOrSelf = entry.role === "founder" || entry.uid === caller.uid;
              return (
                <article
                  key={entry.uid}
                  className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4"
                >
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-black uppercase text-foreground">
                          {entry.displayName || entry.username}
                        </span>
                        <span className="font-mono text-xs text-electric">{entry.email}</span>
                        <span className="rounded-md border border-white/15 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-gold">
                          {ADMIN_ROLE_LABELS[entry.role]}
                        </span>
                        <span
                          className={
                            entry.status === "active"
                              ? "font-mono text-[11px] font-bold uppercase text-emerald-300"
                              : "font-mono text-[11px] font-bold uppercase text-destructive"
                          }
                        >
                          {entry.status} · {entry.presenceStatus}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Appointed by {entry.appointedByEmail} on{" "}
                        {formatFirestoreDate(entry.appointedAt)} ·{" "}
                        {entry.effectivePermissions.length} active permission(s)
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canManageAdmins && !isFounderOrSelf && (
                        <>
                          <select
                            aria-label={`Change role for ${entry.email}`}
                            value={entry.role}
                            disabled={busyUid === entry.uid}
                            onChange={(e) =>
                              void handleRoleChange(entry, e.target.value as AdminRoleKey)
                            }
                            className="h-8 rounded-lg border border-white/15 bg-[#0e091f] px-2.5 text-xs text-foreground"
                          >
                            {APPOINTABLE_ROLES.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </select>

                          {entry.status === "active" ? (
                            <Button
                              type="button"
                              variant="glass"
                              size="sm"
                              disabled={busyUid === entry.uid}
                              onClick={() =>
                                setPendingStatusConfirm({ entry, nextStatus: "suspended" })
                              }
                            >
                              Suspend
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="neon"
                              size="sm"
                              disabled={busyUid === entry.uid}
                              onClick={() =>
                                setPendingStatusConfirm({ entry, nextStatus: "active" })
                              }
                            >
                              Reactivate
                            </Button>
                          )}

                          {entry.status !== "revoked" && (
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              disabled={busyUid === entry.uid}
                              onClick={() =>
                                setPendingStatusConfirm({ entry, nextStatus: "revoked" })
                              }
                            >
                              Revoke
                            </Button>
                          )}
                        </>
                      )}

                      {canCustomizePermissions && !isFounderOrSelf && (
                        <Button
                          type="button"
                          variant="gold"
                          size="sm"
                          onClick={() => openPermissionMatrix(entry)}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" /> Customize Permissions
                        </Button>
                      )}

                      {isFounderOrSelf && (
                        <span className="flex items-center gap-1 font-mono text-[11px] text-zinc-400">
                          <Lock className="h-3 w-3" /> Protected / Self
                        </span>
                      )}
                    </div>
                  </div>

                  {entry.recentActions.length > 0 && (
                    <div className="border-t border-white/10 pt-2.5">
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                        Recent Admin Actions
                      </p>
                      <div className="mt-1 space-y-1">
                        {entry.recentActions.slice(0, 3).map((act) => (
                          <p key={act.logId} className="text-xs text-zinc-300">
                            <span className="font-mono text-electric">{act.action}</span> —{" "}
                            {act.summary}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Founder-Only Granular Permission Matrix Modal */}
      {editingPermissionsFor && (
        <div className="glass-obsidian space-y-4 rounded-2xl border border-gold/40 p-5">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <h4 className="font-display text-lg font-black uppercase text-gold">
                Granular Permissions — {editingPermissionsFor.email}
              </h4>
              <p className="text-xs text-muted-foreground">
                Base preset: {ADMIN_ROLE_LABELS[editingPermissionsFor.role]}. Check or uncheck any
                individual capability to apply explicit allow/deny overrides.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="glass"
                size="sm"
                onClick={() => setEditingPermissionsFor(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="gold"
                size="sm"
                disabled={savingPermissions}
                onClick={() => void savePermissions()}
              >
                {savingPermissions ? "Saving…" : "Save Permission Overrides"}
              </Button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Object.entries(groupedPermissions).map(([group, keys]) => (
              <div
                key={group}
                className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3.5"
              >
                <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-electric">
                  {group}
                </p>
                {keys.map((key) => {
                  const presetHas = (ADMIN_ROLE_PRESETS[editingPermissionsFor.role] ?? []).includes(
                    key,
                  );
                  const checked =
                    (presetHas && !draftDeny.includes(key)) || draftAllow.includes(key);
                  return (
                    <label
                      key={key}
                      className="flex cursor-pointer items-start gap-2 text-xs text-zinc-200"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePermissionState(key)}
                        className="mt-0.5"
                      />
                      <span>
                        {ADMIN_PERMISSION_META[key].label}
                        {ADMIN_PERMISSION_META[key].sensitive && (
                          <span className="ml-1 font-mono text-[10px] text-amber-300">
                            (Sensitive)
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Suspend / Revoke Confirmation Dialog */}
      <AlertDialog
        open={Boolean(pendingStatusConfirm)}
        onOpenChange={(open) => !open && setPendingStatusConfirm(null)}
      >
        <AlertDialogContent className="border-white/15 bg-[#0d081c]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Confirm Administrator {pendingStatusConfirm?.nextStatus.toUpperCase()}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Change status of {pendingStatusConfirm?.entry.email} to{" "}
              {pendingStatusConfirm?.nextStatus}? Suspended or revoked administrators lose immediate
              access to the Control Center and all administrative API routes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmStatusChange()}>
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
