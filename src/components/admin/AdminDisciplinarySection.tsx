import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Gavel, RotateCcw } from "lucide-react";
import { useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import {
  DISCIPLINARY_ACTION_LABELS,
  hasAdminPermission,
  type AdminCallerContext,
  type DisciplinaryActionType,
  type DisciplinaryRecord,
} from "@/lib/admin";
import {
  amendOrRevokeDisciplinaryRecordClient,
  fetchAdminMembers,
  fetchDisciplinaryRecords,
  issueDisciplinaryActionClient,
} from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";

export function AdminDisciplinarySection({
  user,
  caller,
}: {
  user: User;
  caller: AdminCallerContext;
}) {
  const queryClient = useQueryClient();
  const canIssue =
    hasAdminPermission(caller.permissions, "discipline.issue") ||
    hasAdminPermission(caller.permissions, "members.discipline");
  const canAmend = hasAdminPermission(caller.permissions, "discipline.amend_revoke");

  const [memberSearch, setMemberSearch] = useState("");
  const [targetUid, setTargetUid] = useState("");
  const [actionType, setActionType] = useState<DisciplinaryActionType>("verbal_warning");
  const [reason, setReason] = useState("");
  const [evidenceOrNotes, setEvidenceOrNotes] = useState("");
  const [durationHours, setDurationHours] = useState("24");
  const [customPenaltyLabel, setCustomPenaltyLabel] = useState("");
  const [issueConfirmOpen, setIssueConfirmOpen] = useState(false);
  const [issuing, setIssuing] = useState(false);

  const [amendingRecord, setAmendingRecord] = useState<DisciplinaryRecord | null>(null);
  const [amendNextStatus, setAmendNextStatus] = useState<"amended" | "revoked">("revoked");
  const [amendReason, setAmendReason] = useState("");
  const [submittingAmend, setSubmittingAmend] = useState(false);

  const recordsQuery = useQuery({
    queryKey: ["admin-discipline", user.uid],
    queryFn: () => fetchDisciplinaryRecords(user),
  });

  const memberPickerQuery = useQuery({
    queryKey: ["admin-members-picker", user.uid, memberSearch],
    enabled: canIssue,
    queryFn: () => fetchAdminMembers(user, { search: memberSearch, page: 1, pageSize: 20 }),
  });

  const records = recordsQuery.data ?? [];
  const candidateMembers = memberPickerQuery.data?.members ?? [];

  async function refreshDiscipline() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-discipline", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-members", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-overview", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", user.uid] }),
    ]);
  }

  function handlePreSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!targetUid.trim() || !reason.trim() || !evidenceOrNotes.trim()) {
      toast.error("Target member, reason, and evidence/supporting notes are required.");
      return;
    }
    setIssueConfirmOpen(true);
  }

  async function confirmIssueAction() {
    setIssuing(true);
    try {
      const created = await issueDisciplinaryActionClient(user, {
        targetUid: targetUid.trim(),
        actionType,
        reason: reason.trim(),
        evidenceOrNotes: evidenceOrNotes.trim(),
        ...(actionType === "temp_suspension" && Number(durationHours) > 0
          ? { durationHours: Number(durationHours) }
          : {}),
        ...(actionType === "custom_penalty" && customPenaltyLabel.trim()
          ? { customPenaltyLabel: customPenaltyLabel.trim() }
          : {}),
      });
      toast.success(
        `Issued ${DISCIPLINARY_ACTION_LABELS[created.actionType]} to ${created.targetDisplayName}.`,
      );
      setIssueConfirmOpen(false);
      setReason("");
      setEvidenceOrNotes("");
      setCustomPenaltyLabel("");
      await refreshDiscipline();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not issue disciplinary action.");
    } finally {
      setIssuing(false);
    }
  }

  async function confirmAmendOrRevoke() {
    if (!amendingRecord || !amendReason.trim()) {
      toast.error("Amendment or revocation reason is required.");
      return;
    }
    setSubmittingAmend(true);
    try {
      await amendOrRevokeDisciplinaryRecordClient(user, amendingRecord.recordId, {
        nextStatus: amendNextStatus,
        amendmentReason: amendReason.trim(),
      });
      toast.success(`Record ${amendingRecord.recordId} marked ${amendNextStatus}.`);
      setAmendingRecord(null);
      setAmendReason("");
      await refreshDiscipline();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not amend/revoke record.");
    } finally {
      setSubmittingAmend(false);
    }
  }

  return (
    <div className="space-y-5">
      {canIssue && (
        <form
          onSubmit={handlePreSubmit}
          className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5"
        >
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <Gavel className="h-5 w-5 text-gold" /> Disciplinary Center
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Every disciplinary record logs issuing admin, timestamp, reason, and evidence, and
              automatically dispatches Website Notification, Discord DM, and Official Email notices.
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <Label className="text-[11px] uppercase">Find Member</Label>
              <Input
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Filter member list…"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Target Member</Label>
              <select
                aria-label="Target member"
                value={targetUid}
                onChange={(e) => setTargetUid(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
              >
                <option value="">Select registered member…</option>
                {candidateMembers.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.username} ({m.freeCityPlayerId ?? m.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-[11px] uppercase">Action Type</Label>
              <select
                aria-label="Disciplinary action type"
                value={actionType}
                onChange={(e) => setActionType(e.target.value as DisciplinaryActionType)}
                className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
              >
                {Object.entries(DISCIPLINARY_ACTION_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {actionType === "temp_suspension" && (
            <div className="max-w-xs">
              <Label className="text-[11px] uppercase">Suspension Duration (Hours)</Label>
              <Input
                type="number"
                min={1}
                value={durationHours}
                onChange={(e) => setDurationHours(e.target.value)}
                className="mt-1"
              />
            </div>
          )}

          {actionType === "custom_penalty" && (
            <div className="max-w-md">
              <Label className="text-[11px] uppercase">Custom Penalty Label</Label>
              <Input
                required
                value={customPenaltyLabel}
                onChange={(e) => setCustomPenaltyLabel(e.target.value)}
                placeholder="e.g. Community Event Cooldown (14 days)"
                className="mt-1"
              />
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label className="text-[11px] uppercase">Reason (Required)</Label>
              <Textarea
                required
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Clear rule citation and violation summary"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">
                Evidence / Supporting Notes (Required)
              </Label>
              <Textarea
                required
                rows={2}
                value={evidenceOrNotes}
                onChange={(e) => setEvidenceOrNotes(e.target.value)}
                placeholder="Message IDs, report references, screenshots, audit context"
                className="mt-1"
              />
            </div>
          </div>

          <Button type="submit" variant="gold" size="sm">
            <Gavel className="h-3.5 w-3.5" /> Review &amp; Issue Disciplinary Action
          </Button>
        </form>
      )}

      {/* Permanent Disciplinary History */}
      <div className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5">
        <h3 className="font-display text-lg font-extrabold uppercase tracking-wide">
          Permanent Disciplinary Log
        </h3>

        {recordsQuery.isPending ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            Loading disciplinary history…
          </p>
        ) : records.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            No disciplinary records logged yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {records.map((rec) => (
              <article
                key={rec.recordId}
                className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4"
              >
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-electric">{rec.recordId}</span>
                    <span className="font-bold text-foreground">{rec.targetDisplayName}</span>
                    <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-amber-300">
                      {DISCIPLINARY_ACTION_LABELS[rec.actionType]}
                    </span>
                    <span className="font-mono text-[11px] uppercase text-zinc-400">
                      Status: {rec.status} · Appeal: {rec.appealStatus}
                    </span>
                  </div>

                  {canAmend && rec.status === "active" && (
                    <Button
                      type="button"
                      variant="glass"
                      size="sm"
                      onClick={() => {
                        setAmendingRecord(rec);
                        setAmendNextStatus("revoked");
                        setAmendReason("");
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Amend / Revoke
                    </Button>
                  )}
                </div>

                <p className="text-xs text-zinc-200">{rec.reason}</p>
                <p className="text-[11px] text-zinc-400">Evidence: {rec.evidenceOrNotes}</p>
                <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                  <span>
                    Issued by {rec.issuingAdminEmail} on {formatFirestoreDate(rec.createdAt)}
                  </span>
                  {rec.notificationDispatch && (
                    <span className="font-mono text-electric">
                      Notice Dispatch · Website:{" "}
                      {rec.notificationDispatch.websiteNotified ? "sent" : "failed"} · Discord DM:{" "}
                      {rec.notificationDispatch.discordDmStatus} · Email:{" "}
                      {rec.notificationDispatch.emailStatus}
                    </span>
                  )}
                </div>
                {rec.amendmentReason && (
                  <p className="text-xs text-amber-300">
                    Amendment Note ({rec.status}): {rec.amendmentReason}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Confirm Issue Disciplinary Action */}
      <AlertDialog open={issueConfirmOpen} onOpenChange={setIssueConfirmOpen}>
        <AlertDialogContent className="border-white/15 bg-[#0d081c]">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Disciplinary Action</AlertDialogTitle>
            <AlertDialogDescription>
              Issue {DISCIPLINARY_ACTION_LABELS[actionType]} and automatically notify the target
              member via Website Notification, Discord DM, and Official Email?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={issuing} onClick={() => void confirmIssueAction()}>
              {issuing ? "Issuing…" : "Confirm & Dispatch Notice"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Amend / Revoke Dialog */}
      <AlertDialog
        open={Boolean(amendingRecord)}
        onOpenChange={(open) => !open && setAmendingRecord(null)}
      >
        <AlertDialogContent className="border-white/15 bg-[#0d081c]">
          <AlertDialogHeader>
            <AlertDialogTitle>Amend or Revoke {amendingRecord?.recordId}</AlertDialogTitle>
            <AlertDialogDescription>
              All amendments preserve the historical record and update member standing
              automatically.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-[11px] uppercase">New Record Status</Label>
              <select
                value={amendNextStatus}
                onChange={(e) => setAmendNextStatus(e.target.value as "amended" | "revoked")}
                className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
              >
                <option value="revoked">Revoked (Overturn Penalty)</option>
                <option value="amended">Amended (Modify Record)</option>
              </select>
            </div>
            <div>
              <Label className="text-[11px] uppercase">Required Reason</Label>
              <Textarea
                rows={2}
                value={amendReason}
                onChange={(e) => setAmendReason(e.target.value)}
                placeholder="Reason for amendment or revocation..."
                className="mt-1"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={submittingAmend || !amendReason.trim()}
              onClick={() => void confirmAmendOrRevoke()}
            >
              {submittingAmend ? "Saving…" : "Confirm Update"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
