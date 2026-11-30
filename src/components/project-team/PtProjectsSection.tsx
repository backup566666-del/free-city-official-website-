import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createPtProjectAnnouncement,
  createPtRelease,
  deletePtProjectEntity,
  fetchPtProjectsWorkspace,
  savePtBugReport,
  savePtDocument,
  savePtFeatureRequest,
  savePtRoadmapItem,
  savePtTaskItem,
} from "@/lib/project-team-client";
import { hasProjectTeamModulePermission, type CallerRbacContext } from "@/lib/rbac";

type ProjectTab = "roadmap" | "tasks" | "bugs" | "features" | "releases" | "comms_docs";

export function PtProjectsSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canCreate = hasProjectTeamModulePermission(rbac, "projects", "create");
  const canEdit = hasProjectTeamModulePermission(rbac, "projects", "edit");
  const canDelete = hasProjectTeamModulePermission(rbac, "projects", "delete");

  const [tab, setTab] = useState<ProjectTab>("roadmap");

  const wsQuery = useQuery({
    queryKey: ["pt-projects", user.uid],
    queryFn: () => fetchPtProjectsWorkspace(user),
  });

  // Draft states
  const [roadTitle, setRoadTitle] = useState("");
  const [roadQuarter, setRoadQuarter] = useState("Q1 2027");
  const [roadMilestone, setRoadMilestone] = useState("");
  const [roadPct, setRoadPct] = useState("0");

  const [taskTitle, setTaskTitle] = useState("");
  const [taskDesc, setTaskDesc] = useState("");
  const [taskPriority, setTaskPriority] = useState<"low" | "medium" | "high" | "critical">(
    "medium",
  );
  const [taskAssignee, setTaskAssignee] = useState("");

  const [bugTitle, setBugTitle] = useState("");
  const [bugSeverity, setBugSeverity] = useState<"low" | "medium" | "high" | "critical">("medium");
  const [bugArea, setBugArea] = useState("Platform");
  const [bugNotes, setBugNotes] = useState("");

  const [featTitle, setFeatTitle] = useState("");
  const [featDesc, setFeatDesc] = useState("");

  const [relVersion, setRelVersion] = useState("");
  const [relTitle, setRelTitle] = useState("");
  const [relNotes, setRelNotes] = useState("");

  const [ptAnnTitle, setPtAnnTitle] = useState("");
  const [ptAnnMsg, setPtAnnMsg] = useState("");

  const [docTitle, setDocTitle] = useState("");
  const [docCategory, setDocCategory] = useState("Architecture");
  const [docContent, setDocContent] = useState("");

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["pt-projects", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["pt-overview", user.uid] }),
    ]);
  }

  const ws = wsQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">Project Management</h2>
          <p className="mt-1 text-sm text-slate-400">
            Roadmap, engineering tasks, bug reports, feature requests, releases, announcements, and
            project docs.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["roadmap", "Roadmap"],
              ["tasks", "Tasks"],
              ["bugs", "Bug Reports"],
              ["features", "Feature Requests"],
              ["releases", "Releases"],
              ["comms_docs", "Team Notes & Docs"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium ${
                tab === id
                  ? "bg-emerald-600 text-white"
                  : "border border-slate-800 bg-[#0f1623] text-slate-300 hover:bg-slate-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {wsQuery.isPending || !ws ? (
        <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />
      ) : (
        <>
          {tab === "roadmap" && (
            <div className="space-y-4">
              {canCreate && (
                <form
                  onSubmit={async (e: FormEvent) => {
                    e.preventDefault();
                    await savePtRoadmapItem(user, {
                      title: roadTitle,
                      quarter: roadQuarter,
                      milestone: roadMilestone,
                      status: "in_progress",
                      progressPct: Number(roadPct || 0),
                    });
                    setRoadTitle("");
                    setRoadMilestone("");
                    setRoadPct("0");
                    toast.success("Roadmap item added.");
                    await refresh();
                  }}
                  className="grid gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4 sm:grid-cols-4 text-xs"
                >
                  <Input
                    placeholder="Roadmap item title"
                    value={roadTitle}
                    onChange={(e) => setRoadTitle(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                    required
                  />
                  <Input
                    placeholder="Quarter (e.g. Q1 2027)"
                    value={roadQuarter}
                    onChange={(e) => setRoadQuarter(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                  />
                  <Input
                    placeholder="Milestone"
                    value={roadMilestone}
                    onChange={(e) => setRoadMilestone(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                  />
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      placeholder="Progress %"
                      value={roadPct}
                      onChange={(e) => setRoadPct(e.target.value)}
                      className="border-slate-700 bg-slate-900"
                    />
                    <Button type="submit" className="bg-emerald-600 text-xs">
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </form>
              )}
              <div className="space-y-2 text-xs">
                {ws.roadmap.length === 0 ? (
                  <p className="text-slate-400">No roadmap milestones recorded yet.</p>
                ) : (
                  ws.roadmap.map((r) => (
                    <div
                      key={r.itemId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4"
                    >
                      <div>
                        <p className="font-mono text-[11px] text-cyan-300">
                          {r.quarter} · {r.milestone} · {r.progressPct}%
                        </p>
                        <p className="font-semibold text-slate-100">{r.title}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {canEdit && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 border-slate-700 text-xs"
                            onClick={async () => {
                              await savePtRoadmapItem(user, {
                                ...r,
                                status: r.status === "completed" ? "in_progress" : "completed",
                                progressPct: r.status === "completed" ? 50 : 100,
                              });
                              await refresh();
                            }}
                          >
                            {r.status === "completed" ? "Reopen" : "Complete"}
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={async () => {
                              await deletePtProjectEntity(user, "roadmap", r.itemId);
                              await refresh();
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "tasks" && (
            <div className="space-y-4">
              {canCreate && (
                <form
                  onSubmit={async (e: FormEvent) => {
                    e.preventDefault();
                    await savePtTaskItem(user, {
                      title: taskTitle,
                      description: taskDesc,
                      priority: taskPriority,
                      status: "todo",
                      ...(taskAssignee.trim() ? { assigneeEmail: taskAssignee.trim() } : {}),
                    });
                    setTaskTitle("");
                    setTaskDesc("");
                    setTaskAssignee("");
                    toast.success("Task created.");
                    await refresh();
                  }}
                  className="grid gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4 sm:grid-cols-4 text-xs"
                >
                  <Input
                    placeholder="Task title"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                    required
                  />
                  <select
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as never)}
                    className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                  <Input
                    placeholder="Assignee email (optional)"
                    value={taskAssignee}
                    onChange={(e) => setTaskAssignee(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                  />
                  <Button type="submit" className="bg-emerald-600 text-xs">
                    <Plus className="h-3.5 w-3.5" /> Add Task
                  </Button>
                  <Textarea
                    placeholder="Task description..."
                    value={taskDesc}
                    onChange={(e) => setTaskDesc(e.target.value)}
                    rows={2}
                    className="border-slate-700 bg-slate-900 sm:col-span-4"
                  />
                </form>
              )}
              <div className="space-y-2 text-xs">
                {ws.tasks.length === 0 ? (
                  <p className="text-slate-400">No engineering tasks created yet.</p>
                ) : (
                  ws.tasks.map((t) => (
                    <div
                      key={t.taskId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4"
                    >
                      <div>
                        <p className="font-mono text-[11px] uppercase text-emerald-400">
                          [{t.priority}] · {t.status} · Assignee: {t.assigneeEmail}
                        </p>
                        <p className="font-semibold text-slate-100">{t.title}</p>
                        {t.description && <p className="text-slate-400">{t.description}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        {canEdit && (
                          <select
                            value={t.status}
                            onChange={async (e) => {
                              await savePtTaskItem(user, { ...t, status: e.target.value as never });
                              await refresh();
                            }}
                            className="h-8 rounded-md border border-slate-700 bg-slate-900 px-2 text-xs"
                          >
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
                            <option value="review">Review</option>
                            <option value="done">Done</option>
                          </select>
                        )}
                        {canDelete && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={async () => {
                              await deletePtProjectEntity(user, "tasks", t.taskId);
                              await refresh();
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "bugs" && (
            <div className="space-y-4">
              {canCreate && (
                <form
                  onSubmit={async (e: FormEvent) => {
                    e.preventDefault();
                    await savePtBugReport(user, {
                      title: bugTitle,
                      severity: bugSeverity,
                      status: "open",
                      area: bugArea,
                      notes: bugNotes,
                    });
                    setBugTitle("");
                    setBugNotes("");
                    toast.success("Bug report logged.");
                    await refresh();
                  }}
                  className="grid gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4 sm:grid-cols-4 text-xs"
                >
                  <Input
                    placeholder="Bug title"
                    value={bugTitle}
                    onChange={(e) => setBugTitle(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                    required
                  />
                  <select
                    value={bugSeverity}
                    onChange={(e) => setBugSeverity(e.target.value as never)}
                    className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                  <Input
                    placeholder="Affected area (e.g. Payments)"
                    value={bugArea}
                    onChange={(e) => setBugArea(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                  />
                  <Button type="submit" className="bg-emerald-600 text-xs">
                    Log Bug
                  </Button>
                  <Textarea
                    placeholder="Reproduction notes..."
                    value={bugNotes}
                    onChange={(e) => setBugNotes(e.target.value)}
                    rows={2}
                    className="border-slate-700 bg-slate-900 sm:col-span-4"
                  />
                </form>
              )}
              <div className="space-y-2 text-xs">
                {ws.bugs.length === 0 ? (
                  <p className="text-slate-400">No bug reports logged.</p>
                ) : (
                  ws.bugs.map((b) => (
                    <div
                      key={b.bugId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4"
                    >
                      <div>
                        <p className="font-mono text-[11px] uppercase text-amber-400">
                          {b.severity} · {b.area} · {b.status}
                        </p>
                        <p className="font-semibold text-slate-100">{b.title}</p>
                        {b.notes && <p className="text-slate-400">{b.notes}</p>}
                      </div>
                      {canEdit && (
                        <select
                          value={b.status}
                          onChange={async (e) => {
                            await savePtBugReport(user, { ...b, status: e.target.value as never });
                            await refresh();
                          }}
                          className="h-8 rounded-md border border-slate-700 bg-slate-900 px-2 text-xs"
                        >
                          <option value="open">Open</option>
                          <option value="triaged">Triaged</option>
                          <option value="fixing">Fixing</option>
                          <option value="resolved">Resolved</option>
                          <option value="closed">Closed</option>
                        </select>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "features" && (
            <div className="space-y-4">
              {canCreate && (
                <form
                  onSubmit={async (e: FormEvent) => {
                    e.preventDefault();
                    await savePtFeatureRequest(user, {
                      title: featTitle,
                      description: featDesc,
                      status: "proposed",
                    });
                    setFeatTitle("");
                    setFeatDesc("");
                    toast.success("Feature request saved.");
                    await refresh();
                  }}
                  className="grid gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4 sm:grid-cols-3 text-xs"
                >
                  <Input
                    placeholder="Feature title"
                    value={featTitle}
                    onChange={(e) => setFeatTitle(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                    required
                  />
                  <Input
                    placeholder="Summary"
                    value={featDesc}
                    onChange={(e) => setFeatDesc(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                  />
                  <Button type="submit" className="bg-emerald-600 text-xs">
                    Add Feature Request
                  </Button>
                </form>
              )}
              <div className="space-y-2 text-xs">
                {ws.features.length === 0 ? (
                  <p className="text-slate-400">No feature requests yet.</p>
                ) : (
                  ws.features.map((f) => (
                    <div
                      key={f.featureId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4"
                    >
                      <div>
                        <p className="font-mono text-[11px] uppercase text-cyan-300">
                          {f.status} · {f.votes} votes
                        </p>
                        <p className="font-semibold text-slate-100">{f.title}</p>
                        <p className="text-slate-400">{f.description}</p>
                      </div>
                      {canEdit && (
                        <select
                          value={f.status}
                          onChange={async (e) => {
                            await savePtFeatureRequest(user, {
                              ...f,
                              status: e.target.value as never,
                            });
                            await refresh();
                          }}
                          className="h-8 rounded-md border border-slate-700 bg-slate-900 px-2 text-xs"
                        >
                          <option value="proposed">Proposed</option>
                          <option value="planned">Planned</option>
                          <option value="building">Building</option>
                          <option value="shipped">Shipped</option>
                          <option value="declined">Declined</option>
                        </select>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "releases" && (
            <div className="space-y-4">
              {canCreate && (
                <form
                  onSubmit={async (e: FormEvent) => {
                    e.preventDefault();
                    await createPtRelease(user, {
                      version: relVersion,
                      title: relTitle,
                      notes: relNotes,
                      status: "released",
                    });
                    setRelVersion("");
                    setRelTitle("");
                    setRelNotes("");
                    toast.success("Release logged.");
                    await refresh();
                  }}
                  className="grid gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-4 sm:grid-cols-3 text-xs"
                >
                  <Input
                    placeholder="Version (e.g. v2.4.0)"
                    value={relVersion}
                    onChange={(e) => setRelVersion(e.target.value)}
                    className="border-slate-700 bg-slate-900"
                    required
                  />
                  <Input
                    placeholder="Release title"
                    value={relTitle}
                    onChange={(e) => setRelTitle(e.target.value)}
                    className="border-slate-700 bg-slate-900 sm:col-span-2"
                    required
                  />
                  <Textarea
                    placeholder="Changelog & deployment notes..."
                    value={relNotes}
                    onChange={(e) => setRelNotes(e.target.value)}
                    rows={2}
                    className="border-slate-700 bg-slate-900 sm:col-span-2"
                  />
                  <Button type="submit" className="self-end bg-emerald-600 text-xs">
                    Publish Release
                  </Button>
                </form>
              )}
              <div className="space-y-2 text-xs">
                {ws.releases.length === 0 ? (
                  <p className="text-slate-400">No development releases published yet.</p>
                ) : (
                  ws.releases.map((rel) => (
                    <div
                      key={rel.releaseId}
                      className="rounded-xl border border-slate-800 bg-[#0f1623] p-4"
                    >
                      <p className="font-mono text-[11px] text-emerald-400">
                        {rel.version} · {new Date(rel.releasedAt).toLocaleString()}
                      </p>
                      <p className="font-semibold text-slate-100">{rel.title}</p>
                      <p className="mt-1 whitespace-pre-line text-slate-400">{rel.notes}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "comms_docs" && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0f1623] p-5 text-xs">
                <h3 className="text-sm font-semibold text-slate-100">
                  Internal Team Announcements
                </h3>
                {canCreate && (
                  <form
                    onSubmit={async (e: FormEvent) => {
                      e.preventDefault();
                      await createPtProjectAnnouncement(user, {
                        title: ptAnnTitle,
                        message: ptAnnMsg,
                      });
                      setPtAnnTitle("");
                      setPtAnnMsg("");
                      toast.success("Posted internal announcement.");
                      await refresh();
                    }}
                    className="space-y-2"
                  >
                    <Input
                      placeholder="Announcement title"
                      value={ptAnnTitle}
                      onChange={(e) => setPtAnnTitle(e.target.value)}
                      className="border-slate-700 bg-slate-900"
                      required
                    />
                    <Textarea
                      placeholder="Team update message..."
                      value={ptAnnMsg}
                      onChange={(e) => setPtAnnMsg(e.target.value)}
                      rows={2}
                      className="border-slate-700 bg-slate-900"
                      required
                    />
                    <Button type="submit" className="bg-emerald-600 text-xs">
                      Post to Team
                    </Button>
                  </form>
                )}
                <div className="space-y-2">
                  {ws.announcements.length === 0 ? (
                    <p className="text-slate-400">No internal project announcements yet.</p>
                  ) : (
                    ws.announcements.map((a) => (
                      <div
                        key={a.announcementId}
                        className="rounded-lg border border-slate-800 bg-slate-900/70 p-3"
                      >
                        <p className="font-semibold text-slate-100">{a.title}</p>
                        <p className="text-slate-400">{a.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0f1623] p-5 text-xs">
                <h3 className="text-sm font-semibold text-slate-100">Project Documents</h3>
                {canCreate && (
                  <form
                    onSubmit={async (e: FormEvent) => {
                      e.preventDefault();
                      await savePtDocument(user, {
                        title: docTitle,
                        category: docCategory,
                        content: docContent,
                      });
                      setDocTitle("");
                      setDocContent("");
                      toast.success("Project document saved.");
                      await refresh();
                    }}
                    className="space-y-2"
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        placeholder="Document title"
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        className="border-slate-700 bg-slate-900"
                        required
                      />
                      <Input
                        placeholder="Category (e.g. Runbook)"
                        value={docCategory}
                        onChange={(e) => setDocCategory(e.target.value)}
                        className="border-slate-700 bg-slate-900"
                      />
                    </div>
                    <Textarea
                      placeholder="Technical specification or runbook content..."
                      value={docContent}
                      onChange={(e) => setDocContent(e.target.value)}
                      rows={3}
                      className="border-slate-700 bg-slate-900"
                      required
                    />
                    <Button type="submit" className="bg-slate-800 text-xs hover:bg-slate-700">
                      Save Document
                    </Button>
                  </form>
                )}
                <div className="space-y-2">
                  {ws.documents.length === 0 ? (
                    <p className="text-slate-400">No project documents created yet.</p>
                  ) : (
                    ws.documents.map((doc) => (
                      <div
                        key={doc.docId}
                        className="rounded-lg border border-slate-800 bg-slate-900/70 p-3"
                      >
                        <p className="font-mono text-[11px] uppercase text-cyan-300">
                          {doc.category}
                        </p>
                        <p className="font-semibold text-slate-100">{doc.title}</p>
                        <p className="mt-1 whitespace-pre-line text-slate-400">{doc.content}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
