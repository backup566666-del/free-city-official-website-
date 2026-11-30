import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Flag, Plus, ShieldAlert, Trash2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import {
  hasAdminPermission,
  RESTRICTED_FEATURE_OPTIONS,
  type AdminCallerContext,
  type ModerationQueueStatus,
  type ModerationReport,
  type ModerationTargetType,
} from "@/lib/admin";
import {
  actOnModerationReportClient,
  createModerationReportClient,
  fetchModerationReports,
} from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";
import { cn } from "@/lib/utils";

const MODERATION_QUEUES: Array<{ id: ModerationQueueStatus | "all"; label: string }> = [
  { id: "new", label: "New Reports" },
  { id: "under_review", label: "Under Review" },
  { id: "action_taken", label: "Action Taken" },
  { id: "resolved", label: "Resolved" },
  { id: "appealed", label: "Appealed" },
  { id: "all", label: "All Cases" },
];

export function AdminModerationSection({
  user,
  caller,
}: {
  user: User;
  caller: AdminCallerContext;
}) {
  const queryClient = useQueryClient();
  const canAct = hasAdminPermission(caller.permissions, "moderation.act");
  const canRestrict = hasAdminPermission(caller.permissions, "members.restrict");
  const canWarn =
    hasAdminPermission(caller.permissions, "discipline.issue") ||
    hasAdminPermission(caller.permissions, "members.discipline");

  const [queue, setQueue] = useState<ModerationQueueStatus | "all">("new");
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [targetType, setTargetType] = useState<ModerationTargetType>("post");
  const [targetId, setTargetId] = useState("");
  const [targetUid, setTargetUid] = useState("");
  const [targetAuthorName, setTargetAuthorName] = useState("");
  const [contentSnippet, setContentSnippet] = useState("");
  const [category, setCategory] = useState("Rule Violation");
  const [reason, setReason] = useState("");
  const [creating, setCreating] = useState(false);

  const [actingReport, setActingReport] = useState<ModerationReport | null>(null);
  const [nextQueueStatus, setNextQueueStatus] = useState<ModerationQueueStatus>("action_taken");
  const [contentRemoved, setContentRemoved] = useState(false);
  const [actionSummary, setActionSummary] = useState("");
  const [responseToReporter, setResponseToReporter] = useState("");
  const [restrictFeatures, setRestrictFeatures] = useState<string[]>([]);
  const [warningReason, setWarningReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  const reportsQuery = useQuery({
    queryKey: ["admin-moderation", user.uid, queue],
    queryFn: () => fetchModerationReports(user, queue),
  });

  const reports = reportsQuery.data ?? [];

  async function refreshModeration() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-moderation", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-overview", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", user.uid] }),
    ]);
  }

  async function handleCreateReport(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    try {
      await createModerationReportClient(user, {
        targetType,
        targetId: targetId.trim(),
        ...(targetUid.trim() ? { targetUid: targetUid.trim() } : {}),
        targetAuthorName: targetAuthorName.trim(),
        contentSnippet: contentSnippet.trim(),
        category: category.trim(),
        reason: reason.trim(),
      });
      toast.success("Logged moderation report.");
      setShowCreateForm(false);
      setTargetId("");
      setTargetUid("");
      setTargetAuthorName("");
      setContentSnippet("");
      setReason("");
      await refreshModeration();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not log moderation report.");
    } finally {
      setCreating(false);
    }
  }

  function openActPanel(report: ModerationReport) {
    setActingReport(report);
    setNextQueueStatus(report.queueStatus === "new" ? "under_review" : report.queueStatus);
    setContentRemoved(report.contentRemoved);
    setActionSummary(report.actionSummary ?? "");
    setResponseToReporter(report.responseToReporter ?? "");
    setRestrictFeatures([]);
    setWarningReason("");
  }

  async function executeModerationAction() {
    if (!actingReport) return;
    setSubmittingAction(true);
    try {
      await actOnModerationReportClient(user, actingReport.reportId, {
        queueStatus: nextQueueStatus,
        contentRemoved,
        ...(actionSummary.trim() ? { actionSummary: actionSummary.trim() } : {}),
        ...(responseToReporter.trim() ? { responseToReporter: responseToReporter.trim() } : {}),
        ...(restrictFeatures.length > 0 ? { restrictTargetFeatures: restrictFeatures } : {}),
        ...(warningReason.trim() ? { issueWarningReason: warningReason.trim() } : {}),
      });
      toast.success(`Updated moderation case ${actingReport.reportId}.`);
      setConfirmOpen(false);
      setActingReport(null);
      await refreshModeration();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save moderation decision.");
    } finally {
      setSubmittingAction(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <ShieldAlert className="h-5 w-5 text-electric" /> Website Moderation
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Review reported posts, comments, and accounts, remove violating content, respond to
              reporters, and process moderation appeals.
            </p>
          </div>
          <Button
            type="button"
            variant="gold"
            size="sm"
            onClick={() => setShowCreateForm((v) => !v)}
          >
            <Plus className="h-3.5 w-3.5" /> {showCreateForm ? "Close Form" : "Log Report"}
          </Button>
        </div>

        {/* Queue Tabs */}
        <div className="mt-4 flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-1.5">
          {MODERATION_QUEUES.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => setQueue(q.id)}
              className={cn(
                "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold uppercase tracking-[0.1em] transition-colors",
                queue === q.id
                  ? "bg-neon/25 text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {q.label}
            </button>
          ))}
        </div>

        {showCreateForm && (
          <form
            onSubmit={handleCreateReport}
            className="mt-4 space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label className="text-[11px] uppercase">Target Type</Label>
                <select
                  value={targetType}
                  onChange={(e) => setTargetType(e.target.value as ModerationTargetType)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
                >
                  <option value="post">Reported Post</option>
                  <option value="comment">Reported Comment</option>
                  <option value="account">Reported Account</option>
                </select>
              </div>
              <div>
                <Label className="text-[11px] uppercase">Target Content / Account ID</Label>
                <Input
                  required
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  placeholder="post-104 or account ID"
                  className="mt-1"
                />
              </div>
              <div>
                <Label className="text-[11px] uppercase">Author Name</Label>
                <Input
                  required
                  value={targetAuthorName}
                  onChange={(e) => setTargetAuthorName(e.target.value)}
                  placeholder="Member display name"
                  className="mt-1"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-[11px] uppercase">Target Member ID (Optional)</Label>
                <Input
                  value={targetUid}
                  onChange={(e) => setTargetUid(e.target.value)}
                  placeholder="Member ID if known"
                  className="mt-1"
                />
              </div>
              <div>
                <Label className="text-[11px] uppercase">Rule Category</Label>
                <Input
                  required
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>
            <div>
              <Label className="text-[11px] uppercase">Reported Content Excerpt</Label>
              <Textarea
                required
                rows={2}
                value={contentSnippet}
                onChange={(e) => setContentSnippet(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Report Reason</Label>
              <Textarea
                required
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1"
              />
            </div>
            <Button type="submit" variant="gold" size="sm" disabled={creating}>
              {creating ? "Submitting…" : "Submit to Moderation Queue"}
            </Button>
          </form>
        )}

        {/* Reports List */}
        <div className="mt-4 space-y-3">
          {reportsQuery.isPending ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Loading moderation cases…
            </p>
          ) : reports.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No moderation reports in this queue.
            </p>
          ) : (
            reports.map((rep) => (
              <article
                key={rep.reportId}
                className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-4"
              >
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Flag className="h-3.5 w-3.5 text-amber-300" />
                      <span className="font-mono text-xs font-bold text-electric">
                        {rep.reportId}
                      </span>
                      <span className="font-bold uppercase text-foreground">
                        {rep.targetType}: {rep.targetAuthorName}
                      </span>
                      <span className="rounded border border-white/15 px-2 py-0.5 font-mono text-[10px] uppercase text-gold">
                        {rep.queueStatus.replace("_", " ")}
                      </span>
                      {rep.contentRemoved && (
                        <span className="font-mono text-[10px] font-bold uppercase text-destructive">
                          Content Removed
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Category: {rep.category} · Reported by {rep.reporterName} on{" "}
                      {formatFirestoreDate(rep.createdAt)}
                    </p>
                  </div>
                  {canAct && (
                    <Button
                      type="button"
                      variant="glass"
                      size="sm"
                      onClick={() => openActPanel(rep)}
                    >
                      Review Case
                    </Button>
                  )}
                </div>

                <p className="rounded-lg border border-white/10 bg-black/30 p-2.5 text-xs text-zinc-200">
                  “{rep.contentSnippet}”
                </p>
                <p className="text-xs text-zinc-300">
                  <strong className="text-muted-foreground">Reason:</strong> {rep.reason}
                </p>
                {rep.actionSummary && (
                  <p className="text-xs text-emerald-300">Action Summary: {rep.actionSummary}</p>
                )}
                {rep.appealNote && (
                  <p className="text-xs text-amber-300">Member Appeal: {rep.appealNote}</p>
                )}
              </article>
            ))
          )}
        </div>
      </div>

      {/* Inline Case Review & Action Panel */}
      {actingReport && (
        <div className="glass-obsidian space-y-3 rounded-2xl border border-electric/40 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-black uppercase text-electric">
              Moderate Case — {actingReport.reportId} ({actingReport.targetAuthorName})
            </h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => setActingReport(null)}>
              Close
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-[11px] uppercase">Queue Status</Label>
              <select
                value={nextQueueStatus}
                onChange={(e) => setNextQueueStatus(e.target.value as ModerationQueueStatus)}
                className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
              >
                <option value="under_review">Under Review</option>
                <option value="action_taken">Action Taken</option>
                <option value="resolved">Resolved</option>
                <option value="appealed">Appealed</option>
              </select>
            </div>
            <label className="mt-5 flex items-center gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <input
                type="checkbox"
                checked={contentRemoved}
                onChange={(e) => setContentRemoved(e.target.checked)}
              />
              <Trash2 className="h-3.5 w-3.5" /> Remove violating website content
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-[11px] uppercase">Action Summary</Label>
              <Textarea
                rows={2}
                value={actionSummary}
                onChange={(e) => setActionSummary(e.target.value)}
                placeholder="Document decision taken..."
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Response to Reporter</Label>
              <Textarea
                rows={2}
                value={responseToReporter}
                onChange={(e) => setResponseToReporter(e.target.value)}
                placeholder="Update shown to reporting member..."
                className="mt-1"
              />
            </div>
          </div>

          {canRestrict && actingReport.targetUid && (
            <div>
              <Label className="text-[11px] uppercase">
                Optional Temporary Website Feature Restrictions
              </Label>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {RESTRICTED_FEATURE_OPTIONS.map((opt) => {
                  const checked = restrictFeatures.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-1.5 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setRestrictFeatures((prev) =>
                            e.target.checked
                              ? [...prev, opt.id]
                              : prev.filter((id) => id !== opt.id),
                          )
                        }
                      />
                      {opt.label}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {canWarn && actingReport.targetUid && (
            <div>
              <Label className="text-[11px] uppercase">
                Optional Written Warning Reason (Auto-dispatches to Member)
              </Label>
              <Input
                value={warningReason}
                onChange={(e) => setWarningReason(e.target.value)}
                placeholder="Leave blank to skip issuing a formal warning"
                className="mt-1"
              />
            </div>
          )}

          <Button type="button" variant="gold" size="sm" onClick={() => setConfirmOpen(true)}>
            Save Moderation Decision
          </Button>
        </div>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="border-white/15 bg-[#0d081c]">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Moderation Action</AlertDialogTitle>
            <AlertDialogDescription>
              Apply queue status &ldquo;{nextQueueStatus}&rdquo;
              {contentRemoved ? ", remove violating content," : ""} and log this decision to the
              immutable audit trail?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={submittingAction}
              onClick={() => void executeModerationAction()}
            >
              {submittingAction ? "Saving…" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
