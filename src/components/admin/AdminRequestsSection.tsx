import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { CheckCircle2, FileWarning, Lock, Plus, XCircle } from "lucide-react";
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
  ALL_ADMIN_PERMISSION_KEYS,
  hasAdminPermission,
  type AdminCallerContext,
  type AdminPermissionKey,
  type AdminRequestCategory,
  type AdminRequestItem,
  type AdminRequestStatus,
} from "@/lib/admin";
import {
  createAdminRequestClient,
  fetchAdminRequests,
  resolveAdminRequestClient,
} from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";
import { cn } from "@/lib/utils";

const REQUEST_CATEGORIES: Array<{ id: AdminRequestCategory; label: string }> = [
  { id: "admin_request", label: "Admin Request" },
  { id: "permission_request", label: "Permission Request" },
  { id: "refund_request", label: "Refund Request" },
  { id: "member_appeal", label: "Member Appeal" },
  { id: "moderation_appeal", label: "Moderation Appeal" },
  { id: "account_restoration", label: "Account Restoration" },
  { id: "technical_request", label: "Technical Request" },
  { id: "website_improvement", label: "Website Improvement" },
];

export function AdminRequestsSection({ user, caller }: { user: User; caller: AdminCallerContext }) {
  const queryClient = useQueryClient();
  const canResolve = hasAdminPermission(caller.permissions, "requests.resolve");

  const [categoryFilter, setCategoryFilter] = useState<AdminRequestCategory | "all">("all");
  const [showCreate, setShowCreate] = useState(false);
  const [newCategory, setNewCategory] = useState<AdminRequestCategory>("admin_request");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [relatedReference, setRelatedReference] = useState("");
  const [requestedPermission, setRequestedPermission] = useState<string>("");
  const [creating, setCreating] = useState(false);

  const [pendingDecision, setPendingDecision] = useState<{
    item: AdminRequestItem;
    status: Extract<AdminRequestStatus, "under_review" | "approved" | "rejected">;
  } | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [resolving, setResolving] = useState(false);

  const requestsQuery = useQuery({
    queryKey: ["admin-requests", user.uid, categoryFilter],
    queryFn: () => fetchAdminRequests(user, categoryFilter),
  });

  const items = requestsQuery.data ?? [];

  async function refreshRequests() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-requests", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-overview", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", user.uid] }),
    ]);
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    try {
      await createAdminRequestClient(user, {
        category: newCategory,
        title: title.trim(),
        details: details.trim(),
        ...(relatedReference.trim() ? { relatedReference: relatedReference.trim() } : {}),
        ...(newCategory === "permission_request" && requestedPermission
          ? { requestedPermission: requestedPermission as AdminPermissionKey }
          : {}),
      });
      toast.success("Submitted request / escalation.");
      setShowCreate(false);
      setTitle("");
      setDetails("");
      setRelatedReference("");
      setRequestedPermission("");
      await refreshRequests();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit request.");
    } finally {
      setCreating(false);
    }
  }

  async function confirmDecision() {
    if (!pendingDecision || !decisionNote.trim()) {
      toast.error("Please enter a decision note.");
      return;
    }
    setResolving(true);
    try {
      await resolveAdminRequestClient(user, pendingDecision.item.requestId, {
        status: pendingDecision.status,
        decisionNote: decisionNote.trim(),
      });
      toast.success(`Request ${pendingDecision.item.requestId} marked ${pendingDecision.status}.`);
      setPendingDecision(null);
      setDecisionNote("");
      await refreshRequests();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update request.");
    } finally {
      setResolving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <FileWarning className="h-5 w-5 text-electric" /> Requests &amp; Appeals
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Manage staff escalations, permission requests, refund approvals, member &amp;
              moderation appeals, and account restorations. Self-approval is strictly blocked.
            </p>
          </div>
          <Button type="button" variant="gold" size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-3.5 w-3.5" /> {showCreate ? "Close Form" : "New Request"}
          </Button>
        </div>

        {/* Category Filter Tabs */}
        <div className="mt-4 flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter("all")}
            className={cn(
              "cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px] font-bold uppercase transition-colors",
              categoryFilter === "all"
                ? "bg-neon/25 text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            All Categories
          </button>
          {REQUEST_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px] font-bold uppercase transition-colors",
                categoryFilter === cat.id
                  ? "bg-neon/25 text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {showCreate && (
          <form
            onSubmit={handleCreate}
            className="mt-4 space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-[11px] uppercase">Category</Label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as AdminRequestCategory)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
                >
                  {REQUEST_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-[11px] uppercase">Related Reference (Optional)</Label>
                <Input
                  value={relatedReference}
                  onChange={(e) => setRelatedReference(e.target.value)}
                  placeholder="FC-TXN-..., report ID, or record ID"
                  className="mt-1"
                />
              </div>
            </div>

            {newCategory === "permission_request" && (
              <div>
                <Label className="text-[11px] uppercase">Requested Permission Key</Label>
                <select
                  value={requestedPermission}
                  onChange={(e) => setRequestedPermission(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
                >
                  <option value="">Select permission…</option>
                  {ALL_ADMIN_PERMISSION_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <Label className="text-[11px] uppercase">Title</Label>
              <Input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Concise summary of request or escalation"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Details &amp; Justification</Label>
              <Textarea
                required
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className="mt-1"
              />
            </div>

            <Button type="submit" variant="gold" size="sm" disabled={creating}>
              {creating ? "Submitting…" : "Submit Request"}
            </Button>
          </form>
        )}

        {/* Request List */}
        <div className="mt-4 space-y-3">
          {requestsQuery.isPending ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Loading requests &amp; appeals…
            </p>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No requests or appeals in this category.
            </p>
          ) : (
            items.map((item) => {
              const isSelfRequester = item.requesterUid === caller.uid;
              return (
                <article
                  key={item.requestId}
                  className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4"
                >
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-electric">{item.requestId}</span>
                        <span className="font-bold text-foreground">{item.title}</span>
                        <span className="rounded border border-white/15 px-2 py-0.5 font-mono text-[10px] uppercase text-gold">
                          {item.category.replace("_", " ")}
                        </span>
                        <span className="font-mono text-[11px] font-bold uppercase text-amber-300">
                          {item.status.replace("_", " ")}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        By {item.requesterName} ({item.requesterEmail}) on{" "}
                        {formatFirestoreDate(item.createdAt)}
                        {item.relatedReference ? ` · Ref: ${item.relatedReference}` : ""}
                      </p>
                    </div>

                    {canResolve &&
                      (item.status === "pending" || item.status === "under_review") && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isSelfRequester ? (
                            <span className="flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300">
                              <Lock className="h-3 w-3" /> Self-approval prohibited
                            </span>
                          ) : (
                            <>
                              {item.status === "pending" && (
                                <Button
                                  type="button"
                                  variant="glass"
                                  size="sm"
                                  onClick={() => {
                                    setPendingDecision({ item, status: "under_review" });
                                    setDecisionNote("");
                                  }}
                                >
                                  Under Review
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="neon"
                                size="sm"
                                onClick={() => {
                                  setPendingDecision({ item, status: "approved" });
                                  setDecisionNote("");
                                }}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </Button>
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                onClick={() => {
                                  setPendingDecision({ item, status: "rejected" });
                                  setDecisionNote("");
                                }}
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                  </div>

                  <p className="text-xs text-zinc-200">{item.details}</p>
                  {item.decisionNote && (
                    <p className="text-xs text-emerald-300">
                      Decision ({item.reviewerEmail}): {item.decisionNote}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      <AlertDialog
        open={Boolean(pendingDecision)}
        onOpenChange={(open) => !open && setPendingDecision(null)}
      >
        <AlertDialogContent className="border-white/15 bg-[#0d081c]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Confirm Decision: {pendingDecision?.status.replace("_", " ").toUpperCase()}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Update request {pendingDecision?.item.requestId} (&ldquo;{pendingDecision?.item.title}
              &rdquo;). This action is permanently recorded in the audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-2">
            <Label className="text-[11px] uppercase">Required Decision Note</Label>
            <Textarea
              rows={2}
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
              placeholder="Reason or instructions for requester..."
              className="mt-1"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={resolving || !decisionNote.trim()}
              onClick={() => void confirmDecision()}
            >
              {resolving ? "Saving…" : "Confirm Decision"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
