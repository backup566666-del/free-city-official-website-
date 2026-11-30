import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Plus, Save } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createPtGameUpdate, fetchPtGameOps, savePtGameOpsConfig } from "@/lib/project-team-client";
import type { GameOpsConfigDoc, GameUpdateRecord } from "@/lib/project-team";
import { hasProjectTeamModulePermission, type CallerRbacContext } from "@/lib/rbac";

export function PtGameOpsSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canCreate = hasProjectTeamModulePermission(rbac, "game_ops", "create");
  const canEdit = hasProjectTeamModulePermission(rbac, "game_ops", "edit");

  const opsQuery = useQuery({
    queryKey: ["pt-game-ops", user.uid],
    queryFn: () => fetchPtGameOps(user),
  });

  const [draft, setDraft] = useState<GameOpsConfigDoc | null>(null);
  const [saving, setSaving] = useState(false);

  const [updVersion, setUpdVersion] = useState("");
  const [updTitle, setUpdTitle] = useState("");
  const [updType, setUpdType] = useState<GameUpdateRecord["type"]>("patch");
  const [updSummary, setUpdSummary] = useState("");
  const [publishingUpd, setPublishingUpd] = useState(false);

  useEffect(() => {
    if (opsQuery.data?.config) {
      setDraft(opsQuery.data.config);
    }
  }, [opsQuery.data]);

  async function handleSaveOps(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      await savePtGameOpsConfig(user, draft);
      toast.success("Game operations configuration saved.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pt-game-ops", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["pt-overview", user.uid] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save Game Operations state.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateUpdate(e: FormEvent) {
    e.preventDefault();
    setPublishingUpd(true);
    try {
      await createPtGameUpdate(user, {
        version: updVersion.trim(),
        title: updTitle.trim(),
        type: updType,
        summary: updSummary.trim(),
        published: true,
      });
      toast.success("Game update published.");
      setUpdVersion("");
      setUpdTitle("");
      setUpdSummary("");
      await queryClient.invalidateQueries({ queryKey: ["pt-game-ops", user.uid] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not publish game update.");
    } finally {
      setPublishingUpd(false);
    }
  }

  if (opsQuery.isPending || !draft) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />;
  }

  const updates = opsQuery.data?.updates ?? [];

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="text-xl font-semibold text-slate-50">
          Game Operations &amp; Server Control
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Server status, player capacity, maintenance notices, service health, and live patch
          updates.
        </p>
      </div>

      <form
        onSubmit={handleSaveOps}
        className="space-y-4 rounded-xl border border-slate-800 bg-[#0f1623] p-5 text-xs"
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-slate-400">Server Name</label>
            <Input
              value={draft.serverName}
              disabled={!canEdit}
              onChange={(e) => setDraft({ ...draft, serverName: e.target.value })}
              className="border-slate-700 bg-slate-900 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-slate-400">Server Status</label>
            <select
              value={draft.serverStatus}
              disabled={!canEdit}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  serverStatus: e.target.value as GameOpsConfigDoc["serverStatus"],
                })
              }
              className="h-9 w-full rounded-md border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100"
            >
              <option value="online">Online</option>
              <option value="maintenance">Maintenance</option>
              <option value="degraded">Degraded</option>
              <option value="offline">Offline</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-slate-400">Current Build Version</label>
            <Input
              value={draft.currentVersion}
              disabled={!canEdit}
              onChange={(e) => setDraft({ ...draft, currentVersion: e.target.value })}
              className="border-slate-700 bg-slate-900 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-slate-400">Max Players Capacity</label>
            <Input
              type="number"
              min={1}
              value={draft.maxPlayers}
              disabled={!canEdit}
              onChange={(e) => setDraft({ ...draft, maxPlayers: Number(e.target.value || 200) })}
              className="border-slate-700 bg-slate-900 text-xs"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <label className="mb-1 block text-slate-400">Maintenance / Operations Banner</label>
            <Input
              value={draft.maintenanceBanner}
              disabled={!canEdit}
              onChange={(e) => setDraft({ ...draft, maintenanceBanner: e.target.value })}
              placeholder="Optional announcement banner for upcoming maintenance window..."
              className="border-slate-700 bg-slate-900 text-xs"
            />
          </div>
        </div>

        {/* Service Health Matrix */}
        <div className="space-y-2 border-t border-slate-800 pt-4">
          <p className="font-semibold text-slate-200">Operational Services</p>
          <div className="grid gap-3 md:grid-cols-3">
            {draft.services.map((svc, idx) => (
              <div
                key={svc.serviceId}
                className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2"
              >
                <p className="font-medium text-slate-100">{svc.name}</p>
                <select
                  value={svc.status}
                  disabled={!canEdit}
                  onChange={(e) => {
                    const next = [...draft.services];
                    next[idx] = { ...svc, status: e.target.value as never };
                    setDraft({ ...draft, services: next });
                  }}
                  className="h-8 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                >
                  <option value="operational">Operational</option>
                  <option value="degraded">Degraded</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="offline">Offline</option>
                </select>
              </div>
            ))}
          </div>
        </div>

        {canEdit && (
          <Button type="submit" disabled={saving} className="bg-emerald-600 text-xs">
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save Server Operations State"}
          </Button>
        )}
      </form>

      {/* Game Updates */}
      <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-4 text-xs">
        <h3 className="text-sm font-semibold text-slate-100">Game Updates &amp; Maintenance Log</h3>
        {canCreate && (
          <form onSubmit={handleCreateUpdate} className="grid gap-3 sm:grid-cols-4">
            <Input
              placeholder="Version (e.g. 1.4.2)"
              value={updVersion}
              onChange={(e) => setUpdVersion(e.target.value)}
              className="border-slate-700 bg-slate-900"
              required
            />
            <Input
              placeholder="Update title"
              value={updTitle}
              onChange={(e) => setUpdTitle(e.target.value)}
              className="border-slate-700 bg-slate-900 sm:col-span-2"
              required
            />
            <select
              value={updType}
              onChange={(e) => setUpdType(e.target.value as GameUpdateRecord["type"])}
              className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs"
            >
              <option value="patch">Patch</option>
              <option value="hotfix">Hotfix</option>
              <option value="season">Season Update</option>
              <option value="maintenance">Maintenance</option>
            </select>
            <Textarea
              placeholder="Patch notes & maintenance details..."
              value={updSummary}
              onChange={(e) => setUpdSummary(e.target.value)}
              rows={2}
              className="border-slate-700 bg-slate-900 sm:col-span-3"
              required
            />
            <Button
              type="submit"
              disabled={publishingUpd}
              className="self-end bg-emerald-600 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Publish Update
            </Button>
          </form>
        )}
        <div className="space-y-2">
          {updates.length === 0 ? (
            <p className="text-slate-400">No game updates logged yet.</p>
          ) : (
            updates.map((u) => (
              <div
                key={u.updateId}
                className="rounded-lg border border-slate-800 bg-slate-900/70 p-3"
              >
                <p className="font-mono text-[11px] uppercase text-cyan-300">
                  {u.version} · {u.type} · {new Date(u.createdAt).toLocaleString()}
                </p>
                <p className="font-semibold text-slate-100">{u.title}</p>
                <p className="mt-0.5 text-slate-400">{u.summary}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
