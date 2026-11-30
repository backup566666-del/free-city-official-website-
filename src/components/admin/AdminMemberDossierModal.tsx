import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ReceiptViewerModal } from "@/components/payments/ReceiptViewerModal";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  DISCIPLINARY_ACTION_LABELS,
  hasAdminPermission,
  RESTRICTED_FEATURE_OPTIONS,
  type AdminCallerContext,
  type CitizenStatus,
  type DisciplinaryActionType,
  type MemberAccountStatus,
  type MemberAdminNote,
} from "@/lib/admin";
import {
  addMemberAdminNoteClient,
  fetchMemberFullDossier,
  initiatePaystackRefundClient,
  issueDisciplinaryActionClient,
  restrictOrSuspendMemberClient,
  updateMemberGovernanceClient,
} from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";
import { cn } from "@/lib/utils";

type DossierTabId = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I";

const DOSSIER_TABS: Array<{ id: DossierTabId; label: string }> = [
  { id: "A", label: "A. Overview" },
  { id: "B", label: "B. Account Info" },
  { id: "C", label: "C. Discord Info" },
  { id: "D", label: "D. Roles & Membership" },
  { id: "E", label: "E. Disciplinary History" },
  { id: "F", label: "F. Payment History" },
  { id: "G", label: "G. Support History" },
  { id: "H", label: "H. Admin Notes" },
  { id: "I", label: "I. Account Activity" },
];

type AdminMemberDossierModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: User;
  caller: AdminCallerContext;
  targetUid: string | null;
};

export function AdminMemberDossierModal({
  open,
  onOpenChange,
  user,
  caller,
  targetUid,
}: AdminMemberDossierModalProps) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<DossierTabId>("A");
  const [busy, setBusy] = useState(false);

  // Governance editor fields (Tab D)
  const [inGameIdInput, setInGameIdInput] = useState("");
  const [factionInput, setFactionInput] = useState("");
  const [citizenStatusInput, setCitizenStatusInput] = useState<CitizenStatus>("none");

  // Account restriction / suspension fields (Tab B)
  const [restrictFeatures, setRestrictFeatures] = useState<string[]>([]);
  const [restrictReason, setRestrictReason] = useState("");
  const [pendingStatusAction, setPendingStatusAction] = useState<{
    accountStatus: MemberAccountStatus;
    title: string;
    description: string;
  } | null>(null);

  // Disciplinary action fields (Tab E)
  const [discActionType, setDiscActionType] = useState<DisciplinaryActionType>("verbal_warning");
  const [discReason, setDiscReason] = useState("");
  const [discEvidence, setDiscEvidence] = useState("");
  const [discDurationHours, setDiscDurationHours] = useState("24");
  const [discCustomLabel, setDiscCustomLabel] = useState("");
  const [confirmDisciplineOpen, setConfirmDisciplineOpen] = useState(false);

  // Note fields (Tab H)
  const [noteCategory, setNoteCategory] = useState<MemberAdminNote["category"]>("general");
  const [noteContent, setNoteContent] = useState("");

  // Payments receipt & refund (Tab F)
  const [receiptRef, setReceiptRef] = useState<string | null>(null);
  const [refundTargetRef, setRefundTargetRef] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState("");

  const dossierQuery = useQuery({
    queryKey: ["admin-member-dossier", user.uid, targetUid],
    enabled: open && Boolean(targetUid),
    queryFn: () => fetchMemberFullDossier(user, targetUid!),
  });

  const dossier = dossierQuery.data;

  useEffect(() => {
    if (open) {
      setTab("A");
    }
  }, [open, targetUid]);

  useEffect(() => {
    if (!dossier) return;
    setInGameIdInput(dossier.summary.inGameId ?? "");
    setFactionInput(dossier.rolesAndMembership.factionOrDepartment ?? "");
    setCitizenStatusInput(dossier.rolesAndMembership.citizenStatus);
    setRestrictFeatures(dossier.accountInfo.restrictedFeatures ?? []);
  }, [dossier]);

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-member-dossier", user.uid, targetUid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-members"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-citizens"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-discipline"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-audit-logs"] }),
    ]);
  }

  async function handleSaveGovernance() {
    if (!targetUid) return;
    setBusy(true);
    try {
      await updateMemberGovernanceClient(user, targetUid, {
        inGameId: inGameIdInput.trim(),
        factionOrDepartment: factionInput.trim(),
        ...(hasAdminPermission(caller.permissions, "citizens.manage")
          ? { citizenStatus: citizenStatusInput }
          : {}),
      });
      await refreshAll();
      toast.success("Member citizen & department governance saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update governance.");
    } finally {
      setBusy(false);
    }
  }

  async function executeStatusAction() {
    if (!targetUid || !pendingStatusAction) return;
    setBusy(true);
    try {
      await restrictOrSuspendMemberClient(user, targetUid, {
        accountStatus: pendingStatusAction.accountStatus,
        restrictedFeatures: pendingStatusAction.accountStatus === "active" ? [] : restrictFeatures,
        reason:
          restrictReason.trim() ||
          `Administrator updated account status to ${pendingStatusAction.accountStatus}.`,
      });
      setPendingStatusAction(null);
      setRestrictReason("");
      await refreshAll();
      toast.success(`Account status updated to ${pendingStatusAction.accountStatus}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Account status update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function executeIssueDiscipline() {
    if (!targetUid) return;
    setBusy(true);
    try {
      await issueDisciplinaryActionClient(user, {
        targetUid,
        actionType: discActionType,
        reason: discReason.trim(),
        evidenceOrNotes: discEvidence.trim(),
        durationHours:
          discActionType === "temp_suspension" ? Number(discDurationHours) || 24 : null,
        ...(discActionType === "custom_penalty" && discCustomLabel.trim()
          ? { customPenaltyLabel: discCustomLabel.trim() }
          : {}),
      });
      setConfirmDisciplineOpen(false);
      setDiscReason("");
      setDiscEvidence("");
      setDiscCustomLabel("");
      await refreshAll();
      toast.success("Disciplinary record logged & 3-channel notice dispatched.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not issue disciplinary action.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddNote() {
    if (!targetUid) return;
    if (noteContent.trim().length < 3) {
      toast.error("Administrative note must be at least 3 characters.");
      return;
    }
    setBusy(true);
    try {
      await addMemberAdminNoteClient(user, targetUid, {
        category: noteCategory,
        content: noteContent.trim(),
      });
      setNoteContent("");
      await refreshAll();
      toast.success("Administrative note added to dossier.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add note.");
    } finally {
      setBusy(false);
    }
  }

  async function executeRefund() {
    if (!refundTargetRef) return;
    setBusy(true);
    try {
      const res = await initiatePaystackRefundClient(user, refundTargetRef, {
        reason: refundReason.trim() || "Refund approved via Member Dossier",
      });
      setRefundTargetRef(null);
      setRefundReason("");
      await refreshAll();
      toast.success(res.providerMessage);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Paystack refund failed.");
    } finally {
      setBusy(false);
    }
  }

  const canCitizen = hasAdminPermission(caller.permissions, "citizens.manage");
  const canRestrict = hasAdminPermission(caller.permissions, "members.restrict");
  const canSuspend = hasAdminPermission(caller.permissions, "members.suspend");
  const canDiscipline =
    hasAdminPermission(caller.permissions, "discipline.issue") ||
    hasAdminPermission(caller.permissions, "members.discipline");
  const canNotes = hasAdminPermission(caller.permissions, "members.notes");
  const canPayments = hasAdminPermission(caller.permissions, "payments.view");
  const canRefund = hasAdminPermission(caller.permissions, "payments.refund");

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="z-50 max-h-[92vh] max-w-5xl overflow-y-auto border-white/15 bg-[#090612] p-5 text-foreground sm:rounded-2xl sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-black uppercase tracking-wide">
              {dossier ? dossier.summary.username : "Member Dossier"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {dossier
                ? `${dossier.summary.fullName} · ${dossier.summary.email} · UID: ${dossier.summary.uid}`
                : "Complete Free City member dossier (Tabs A–I)"}
            </DialogDescription>
          </DialogHeader>

          {dossierQuery.isPending ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-electric" />
              Loading 9-tab member dossier…
            </div>
          ) : dossierQuery.isError || !dossier ? (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              Could not load member dossier.
            </div>
          ) : (
            <div className="space-y-4">
              {/* 9-Tab Bar (A through I) */}
              <div
                role="tablist"
                aria-label="Member dossier tabs"
                className="flex flex-wrap gap-1.5 border-b border-white/10 pb-3"
              >
                {DOSSIER_TABS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "cursor-pointer whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors",
                      tab === item.id
                        ? "border-electric/60 bg-electric/15 text-electric"
                        : "border-white/10 bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* A. Overview */}
              {tab === "A" && (
                <div className="space-y-4">
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                      <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                        Account Status
                      </dt>
                      <dd className="mt-1 text-sm font-bold uppercase text-foreground">
                        {dossier.summary.accountStatus}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                      <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                        Disciplinary Standing
                      </dt>
                      <dd className="mt-1 text-sm font-bold uppercase text-amber-300">
                        {dossier.summary.disciplinaryStatus.replace("_", " ")}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                      <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                        Citizen Status
                      </dt>
                      <dd className="mt-1 text-sm font-bold uppercase text-electric">
                        {dossier.summary.citizenStatus.replace("_", " ")}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                      <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                        Free City Player ID
                      </dt>
                      <dd className="mt-1 font-mono text-xs font-bold text-gold">
                        {dossier.summary.freeCityPlayerId ?? "Not Assigned"}
                      </dd>
                    </div>
                  </dl>

                  <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">
                      Quick Authorized Actions
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {canDiscipline && (
                        <Button type="button" variant="gold" size="sm" onClick={() => setTab("E")}>
                          <ShieldAlert className="h-3.5 w-3.5" /> Warn / Strike / Penalty
                        </Button>
                      )}
                      {(canRestrict || canSuspend) && (
                        <Button type="button" variant="glass" size="sm" onClick={() => setTab("B")}>
                          <AlertTriangle className="h-3.5 w-3.5" /> Restrict / Suspend / Reinstate
                        </Button>
                      )}
                      {canNotes && (
                        <Button type="button" variant="glass" size="sm" onClick={() => setTab("H")}>
                          Add Admin Note
                        </Button>
                      )}
                      {canPayments && (
                        <Button type="button" variant="glass" size="sm" onClick={() => setTab("F")}>
                          Review Payments / Refunds
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* B. Account Information */}
              {tab === "B" && (
                <div className="space-y-4">
                  <dl className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                      <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                        Account UID
                      </dt>
                      <dd className="mt-1 font-mono text-foreground">{dossier.accountInfo.uid}</dd>
                    </div>
                    <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                      <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                        Verified Email
                      </dt>
                      <dd className="mt-1 text-foreground">{dossier.accountInfo.email}</dd>
                    </div>
                    <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                      <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                        Registered Date
                      </dt>
                      <dd className="mt-1 font-mono text-foreground tabular-nums">
                        {formatFirestoreDate(dossier.accountInfo.createdAt)}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                      <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                        Suspended Until
                      </dt>
                      <dd className="mt-1 font-mono text-foreground tabular-nums">
                        {dossier.accountInfo.suspendedUntil
                          ? formatFirestoreDate(dossier.accountInfo.suspendedUntil)
                          : "—"}
                      </dd>
                    </div>
                  </dl>

                  {(canRestrict || canSuspend) && (
                    <div className="space-y-3 rounded-xl border border-white/12 bg-white/[0.02] p-4">
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-electric">
                        Account Restrictions &amp; Status Enforcement
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {RESTRICTED_FEATURE_OPTIONS.map((opt) => {
                          const checked = restrictFeatures.includes(opt.id);
                          return (
                            <label
                              key={opt.id}
                              className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setRestrictFeatures((prev) => [...prev, opt.id]);
                                  } else {
                                    setRestrictFeatures((prev) =>
                                      prev.filter((item) => item !== opt.id),
                                    );
                                  }
                                }}
                                className="h-4 w-4 accent-purple-500"
                              />
                              <span>{opt.label}</span>
                            </label>
                          );
                        })}
                      </div>
                      <div>
                        <Label htmlFor="member-restrict-reason" className="text-xs">
                          Action Reason (Logged to Audit Trail)
                        </Label>
                        <Input
                          id="member-restrict-reason"
                          value={restrictReason}
                          onChange={(e) => setRestrictReason(e.target.value)}
                          placeholder="Explain why features or account status are being changed..."
                          className="mt-1"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {canRestrict && (
                          <Button
                            type="button"
                            variant="glass"
                            size="sm"
                            disabled={busy || restrictReason.trim().length < 4}
                            onClick={() =>
                              setPendingStatusAction({
                                accountStatus: "restricted",
                                title: "Apply Selected Feature Restrictions",
                                description: `Restrict selected account features for ${dossier.summary.email}?`,
                              })
                            }
                          >
                            Restrict Selected Features
                          </Button>
                        )}
                        {canSuspend && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={busy || restrictReason.trim().length < 4}
                            onClick={() =>
                              setPendingStatusAction({
                                accountStatus: "suspended",
                                title: "Suspend Member Account",
                                description: `Suspend ${dossier.summary.email} and notify the member?`,
                              })
                            }
                          >
                            Suspend Account
                          </Button>
                        )}
                        {(canSuspend || canRestrict) &&
                          dossier.accountInfo.accountStatus !== "active" && (
                            <Button
                              type="button"
                              variant="neon"
                              size="sm"
                              disabled={busy || restrictReason.trim().length < 4}
                              onClick={() =>
                                setPendingStatusAction({
                                  accountStatus: "active",
                                  title: "Reinstate Member Account",
                                  description: `Restore full active standing and clear restrictions for ${dossier.summary.email}?`,
                                })
                              }
                            >
                              <UserCheck className="h-3.5 w-3.5" /> Reinstate Account
                            </Button>
                          )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* C. Discord Information */}
              {tab === "C" && (
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                    <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                      Linked Status
                    </dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {dossier.discordInfo.linked ? "Linked" : "Not Linked"}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                    <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                      Discord Username
                    </dt>
                    <dd className="mt-1 text-foreground">
                      {dossier.discordInfo.username ? `@${dossier.discordInfo.username}` : "—"}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                    <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                      Discord User ID
                    </dt>
                    <dd className="mt-1 font-mono text-foreground">
                      {dossier.discordInfo.discordUserId ?? "—"}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                    <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                      Free City Player ID
                    </dt>
                    <dd className="mt-1 font-mono font-bold text-gold">
                      {dossier.discordInfo.freeCityPlayerId ?? "—"}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                    <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                      Bot Level / XP / Messages
                    </dt>
                    <dd className="mt-1 font-mono text-foreground tabular-nums">
                      Lvl {dossier.discordInfo.level ?? "—"} · {dossier.discordInfo.xp ?? "—"} XP ·{" "}
                      {dossier.discordInfo.messageCount ?? "—"} msgs
                    </dd>
                  </div>
                  <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                    <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                      Discord Server Roles
                    </dt>
                    <dd className="mt-1 text-foreground">
                      {dossier.discordInfo.roles.length > 0
                        ? dossier.discordInfo.roles.join(", ")
                        : "None synced"}
                    </dd>
                  </div>
                </dl>
              )}

              {/* D. Roles & Membership */}
              {tab === "D" && (
                <div className="space-y-4">
                  <dl className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                      <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                        Assigned Role
                      </dt>
                      <dd className="mt-1 font-semibold text-foreground">
                        {dossier.rolesAndMembership.roleLabel}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                      <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                        Member Category
                      </dt>
                      <dd className="mt-1 font-semibold uppercase text-electric">
                        {dossier.rolesAndMembership.memberCategory.replace("_", " ")}
                      </dd>
                    </div>
                    <div className="rounded-xl border border-white/10 p-3.5 text-xs">
                      <dt className="font-bold uppercase tracking-[0.15em] text-muted-foreground">
                        VIP Titans Tier
                      </dt>
                      <dd className="mt-1 font-semibold text-gold">
                        {dossier.rolesAndMembership.vipTierName ?? "Standard"}
                      </dd>
                    </div>
                  </dl>

                  {(canCitizen || canDiscipline) && (
                    <div className="space-y-3 rounded-xl border border-white/12 bg-white/[0.02] p-4">
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-gold">
                        Citizen Verification &amp; In-Game Assignment
                      </p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <Label htmlFor="gov-ingame-id" className="text-xs">
                            In-Game ID
                          </Label>
                          <Input
                            id="gov-ingame-id"
                            value={inGameIdInput}
                            onChange={(e) => setInGameIdInput(e.target.value)}
                            placeholder="e.g. RP-1042"
                            className="mt-1"
                          />
                        </div>
                        <div>
                          <Label htmlFor="gov-faction" className="text-xs">
                            Faction / Department
                          </Label>
                          <Input
                            id="gov-faction"
                            value={factionInput}
                            onChange={(e) => setFactionInput(e.target.value)}
                            placeholder="e.g. LSPD / EMS / Civilian"
                            className="mt-1"
                          />
                        </div>
                        {canCitizen && (
                          <div>
                            <Label htmlFor="gov-citizen-status" className="text-xs">
                              Citizen Status (Explicit Only)
                            </Label>
                            <select
                              id="gov-citizen-status"
                              value={citizenStatusInput}
                              onChange={(e) =>
                                setCitizenStatusInput(e.target.value as CitizenStatus)
                              }
                              className="mt-1 flex h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
                            >
                              <option value="none">Website Member Only (Not Citizen)</option>
                              <option value="pending">Pending Citizen Verification</option>
                              <option value="verified_citizen">Verified In-Game Citizen</option>
                              <option value="revoked">Citizen Status Revoked</option>
                            </select>
                          </div>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="gold"
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleSaveGovernance()}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Save Citizen &amp; Department Info
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* E. Disciplinary History */}
              {tab === "E" && (
                <div className="space-y-4">
                  {canDiscipline && (
                    <div className="space-y-3 rounded-xl border border-white/12 bg-white/[0.02] p-4">
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300">
                        Issue Warning, Strike, Penalty, or Suspension
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <Label htmlFor="dossier-disc-type" className="text-xs">
                            Action Type
                          </Label>
                          <select
                            id="dossier-disc-type"
                            value={discActionType}
                            onChange={(e) =>
                              setDiscActionType(e.target.value as DisciplinaryActionType)
                            }
                            className="mt-1 flex h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
                          >
                            {Object.entries(DISCIPLINARY_ACTION_LABELS).map(([key, label]) => (
                              <option key={key} value={key}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                        {discActionType === "temp_suspension" && (
                          <div>
                            <Label htmlFor="dossier-disc-hours" className="text-xs">
                              Suspension Duration (Hours)
                            </Label>
                            <Input
                              id="dossier-disc-hours"
                              type="number"
                              min={1}
                              max={8760}
                              value={discDurationHours}
                              onChange={(e) => setDiscDurationHours(e.target.value)}
                              className="mt-1"
                            />
                          </div>
                        )}
                        {discActionType === "custom_penalty" && (
                          <div>
                            <Label htmlFor="dossier-disc-custom" className="text-xs">
                              Custom Penalty Title
                            </Label>
                            <Input
                              id="dossier-disc-custom"
                              value={discCustomLabel}
                              onChange={(e) => setDiscCustomLabel(e.target.value)}
                              placeholder="e.g. Vehicle Impound 48h"
                              className="mt-1"
                            />
                          </div>
                        )}
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <Label htmlFor="dossier-disc-reason" className="text-xs">
                            Reason (Required)
                          </Label>
                          <Textarea
                            id="dossier-disc-reason"
                            value={discReason}
                            onChange={(e) => setDiscReason(e.target.value)}
                            placeholder="Clear rule violation summary..."
                            rows={2}
                            className="mt-1"
                          />
                        </div>
                        <div>
                          <Label htmlFor="dossier-disc-evidence" className="text-xs">
                            Evidence / Support Notes (Required)
                          </Label>
                          <Textarea
                            id="dossier-disc-evidence"
                            value={discEvidence}
                            onChange={(e) => setDiscEvidence(e.target.value)}
                            placeholder="Clip reference, log ID, screenshot link, or case notes..."
                            rows={2}
                            className="mt-1"
                          />
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={
                          busy || discReason.trim().length < 4 || discEvidence.trim().length < 3
                        }
                        onClick={() => setConfirmDisciplineOpen(true)}
                      >
                        Issue Disciplinary Action
                      </Button>
                    </div>
                  )}

                  {dossier.disciplinaryHistory.length === 0 ? (
                    <p className="py-4 text-xs text-muted-foreground">
                      Clean standing — no disciplinary records on file.
                    </p>
                  ) : (
                    <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
                      {dossier.disciplinaryHistory.map((rec) => (
                        <li key={rec.recordId} className="space-y-1 p-3.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-foreground">
                              {rec.customPenaltyLabel || DISCIPLINARY_ACTION_LABELS[rec.actionType]}
                            </span>
                            <span className="font-mono text-[11px] uppercase text-amber-300">
                              {rec.status} · Appeal: {rec.appealStatus}
                            </span>
                          </div>
                          <p className="text-zinc-200">{rec.reason}</p>
                          <p className="text-zinc-400">Evidence: {rec.evidenceOrNotes}</p>
                          <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                            Issued by {rec.issuingAdminEmail} · {formatFirestoreDate(rec.createdAt)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* F. Payment History */}
              {tab === "F" && (
                <div className="space-y-3">
                  {!canPayments ? (
                    <p className="rounded-xl border border-white/10 p-4 text-xs text-muted-foreground">
                      Your role does not permit viewing financial payment records.
                    </p>
                  ) : dossier.paymentHistory.transactions.length === 0 ? (
                    <p className="py-4 text-xs text-muted-foreground">
                      No Paystack payment records found for this member.
                    </p>
                  ) : (
                    <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
                      {dossier.paymentHistory.transactions.map((tx) => (
                        <li
                          key={tx.reference}
                          className="flex flex-col justify-between gap-2 p-3.5 text-xs sm:flex-row sm:items-center"
                        >
                          <div>
                            <p className="font-mono font-bold text-foreground">
                              {tx.reference} · {tx.packageName ?? "Store Purchase"}
                            </p>
                            <p className="text-zinc-300">
                              {(tx.amountMinor / 100).toFixed(2)} {tx.currency} · Status:{" "}
                              <strong className="uppercase">{tx.status}</strong>
                              {tx.orderDeliveryStatus
                                ? ` · Delivery: ${tx.orderDeliveryStatus}`
                                : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="glass"
                              size="sm"
                              onClick={() => setReceiptRef(tx.reference)}
                            >
                              <ReceiptText className="h-3.5 w-3.5" /> Receipt
                            </Button>
                            {canRefund && tx.status === "successful" && (
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                onClick={() => setRefundTargetRef(tx.reference)}
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Refund
                              </Button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* G. Support History */}
              {tab === "G" && (
                <div className="space-y-4 text-xs">
                  <div>
                    <p className="font-bold uppercase tracking-[0.16em] text-muted-foreground">
                      Character Applications ({dossier.supportHistory.applications.length})
                    </p>
                    {dossier.supportHistory.applications.length === 0 ? (
                      <p className="mt-1 text-zinc-400">None submitted.</p>
                    ) : (
                      <ul className="mt-2 divide-y divide-white/10 rounded-xl border border-white/10">
                        {dossier.supportHistory.applications.map((a) => (
                          <li key={a.id} className="flex items-center justify-between p-3">
                            <span>
                              {a.characterName} (@{a.discordHandle})
                            </span>
                            <span className="font-mono uppercase text-electric">{a.status}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <p className="font-bold uppercase tracking-[0.16em] text-muted-foreground">
                      Requests &amp; Appeals ({dossier.supportHistory.requests.length})
                    </p>
                    {dossier.supportHistory.requests.length === 0 ? (
                      <p className="mt-1 text-zinc-400">None submitted.</p>
                    ) : (
                      <ul className="mt-2 divide-y divide-white/10 rounded-xl border border-white/10">
                        {dossier.supportHistory.requests.map((r) => (
                          <li key={r.requestId} className="flex items-center justify-between p-3">
                            <span>
                              {r.title} ({r.category.replace(/_/g, " ")})
                            </span>
                            <span className="font-mono uppercase text-gold">{r.status}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {/* H. Administrative Notes */}
              {tab === "H" && (
                <div className="space-y-4">
                  {canNotes && (
                    <div className="space-y-2 rounded-xl border border-white/12 bg-white/[0.02] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label htmlFor="dossier-note-content" className="text-xs">
                          Add Internal Administrative Note
                        </Label>
                        <select
                          aria-label="Note category"
                          value={noteCategory}
                          onChange={(e) =>
                            setNoteCategory(e.target.value as MemberAdminNote["category"])
                          }
                          className="h-8 rounded-lg border border-white/15 bg-[#0e091f] px-2 text-xs text-foreground"
                        >
                          <option value="general">General</option>
                          <option value="moderation">Moderation</option>
                          <option value="finance">Finance</option>
                          <option value="citizenship">Citizenship</option>
                        </select>
                      </div>
                      <Textarea
                        id="dossier-note-content"
                        value={noteContent}
                        onChange={(e) => setNoteContent(e.target.value)}
                        rows={2}
                        placeholder="Record internal staff context..."
                      />
                      <Button
                        type="button"
                        variant="gold"
                        size="sm"
                        disabled={busy || noteContent.trim().length < 3}
                        onClick={() => void handleAddNote()}
                      >
                        Save Internal Note
                      </Button>
                    </div>
                  )}
                  {dossier.adminNotes.length === 0 ? (
                    <p className="py-4 text-xs text-muted-foreground">No internal notes yet.</p>
                  ) : (
                    <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
                      {dossier.adminNotes.map((n) => (
                        <li key={n.noteId} className="p-3.5 text-xs">
                          <div className="flex justify-between gap-2">
                            <span className="font-bold uppercase text-electric">{n.category}</span>
                            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              {n.authorEmail} · {formatFirestoreDate(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-zinc-200">{n.content}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* I. Account Activity */}
              {tab === "I" && (
                <div>
                  {dossier.accountActivity.length === 0 ? (
                    <p className="py-4 text-xs text-muted-foreground">
                      No account activity audit entries recorded yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
                      {dossier.accountActivity.map((log) => (
                        <li key={log.logId} className="flex justify-between gap-3 p-3.5 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground">{log.summary}</p>
                            <p className="text-zinc-400">
                              {log.action} · Actor: {log.actorEmail}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                            {formatFirestoreDate(log.performedAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Receipt Modal (uses /api/admin/payments/receipts) */}
      <ReceiptViewerModal
        open={Boolean(receiptRef)}
        onOpenChange={(isOpen) => !isOpen && setReceiptRef(null)}
        user={user}
        reference={receiptRef}
        receiptPathPrefix="/api/admin/payments/receipts"
      />

      {/* Confirm Account Status Change */}
      <AlertDialog
        open={Boolean(pendingStatusAction)}
        onOpenChange={(isOpen) => !isOpen && setPendingStatusAction(null)}
      >
        <AlertDialogContent className="border-white/15 bg-[#0a0714] text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingStatusAction?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pendingStatusAction?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void executeStatusAction()}>
              Confirm Status Update
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm Disciplinary Action */}
      <AlertDialog open={confirmDisciplineOpen} onOpenChange={setConfirmDisciplineOpen}>
        <AlertDialogContent className="border-white/15 bg-[#0a0714] text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Disciplinary Action</AlertDialogTitle>
            <AlertDialogDescription>
              Issuing {DISCIPLINARY_ACTION_LABELS[discActionType]} will notify the member via
              Website Notification, Discord DM, and Official Email, and write a permanent audit
              entry.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void executeIssueDiscipline()}>
              Issue Action &amp; Notify
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm Paystack Refund */}
      <AlertDialog
        open={Boolean(refundTargetRef)}
        onOpenChange={(isOpen) => !isOpen && setRefundTargetRef(null)}
      >
        <AlertDialogContent className="border-white/15 bg-[#0a0714] text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Paystack Refund ({refundTargetRef})</AlertDialogTitle>
            <AlertDialogDescription>
              This calls Paystack&apos;s refund endpoint directly and updates transaction, order,
              and receipt status to Refunded.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-2">
            <Label htmlFor="dossier-refund-reason" className="text-xs">
              Refund Reason (Required)
            </Label>
            <Input
              id="dossier-refund-reason"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Explain the verified reason for this refund..."
              className="mt-1"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy || refundReason.trim().length < 4}
              onClick={() => void executeRefund()}
            >
              Execute Paystack Refund
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
