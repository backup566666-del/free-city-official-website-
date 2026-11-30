import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  Building2,
  CheckCircle2,
  Eye,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hasAdminPermission, type AdminCallerContext } from "@/lib/admin";
import {
  deleteAdminFactionClient,
  fetchAdminFactionsClient,
  fetchCitizensAndApplications,
  reviewCitizenApplicationClient,
  saveAdminFactionClient,
} from "@/lib/admin-client";
import { formatFirestoreDate, type MemberApplicationDoc } from "@/lib/firebase";
import type { FactionRecord } from "@/lib/project-team";
import { AdminMemberDossierModal } from "./AdminMemberDossierModal";

export function AdminCitizensSection({ user, caller }: { user: User; caller: AdminCallerContext }) {
  const queryClient = useQueryClient();
  const canManageCitizens = hasAdminPermission(caller.permissions, "citizens.manage");

  const [search, setSearch] = useState("");
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [busyAppId, setBusyAppId] = useState<string | null>(null);
  const [factionDrafts, setFactionDrafts] = useState<Record<string, string>>({});
  const [inGameIdDrafts, setInGameIdDrafts] = useState<Record<string, string>>({});
  const [verifyFlags, setVerifyFlags] = useState<Record<string, boolean>>({});

  const citizensQuery = useQuery({
    queryKey: ["admin-citizens", user.uid],
    queryFn: () => fetchCitizensAndApplications(user),
  });

  const factionsQuery = useQuery({
    queryKey: ["admin-factions", user.uid],
    queryFn: () => fetchAdminFactionsClient(user),
  });

  const [factionName, setFactionName] = useState("");
  const [factionCode, setFactionCode] = useState("");
  const [factionType, setFactionType] = useState<FactionRecord["type"]>("civilian");
  const [factionLeader, setFactionLeader] = useState("");
  const [factionDesc, setFactionDesc] = useState("");
  const [savingFaction, setSavingFaction] = useState(false);

  async function handleSaveFaction(e: FormEvent) {
    e.preventDefault();
    if (!factionName.trim() || !factionCode.trim()) return;
    setSavingFaction(true);
    try {
      await saveAdminFactionClient(user, {
        name: factionName.trim(),
        code: factionCode.trim().toUpperCase(),
        type: factionType,
        leaderName: factionLeader.trim() || "Unassigned",
        recruiting: true,
        status: "active",
        description: factionDesc.trim(),
      });
      toast.success(`Faction "${factionName.trim()}" saved.`);
      setFactionName("");
      setFactionCode("");
      setFactionLeader("");
      setFactionDesc("");
      await queryClient.invalidateQueries({ queryKey: ["admin-factions", user.uid] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save faction.");
    } finally {
      setSavingFaction(false);
    }
  }

  async function handleToggleFactionStatus(f: FactionRecord) {
    try {
      const nextStatus = f.status === "active" ? "frozen" : "active";
      await saveAdminFactionClient(user, {
        factionId: f.factionId,
        name: f.name,
        code: f.code,
        type: f.type,
        leaderName: f.leaderName,
        recruiting: nextStatus === "active",
        status: nextStatus,
        description: f.description,
        memberCount: f.memberCount,
      });
      await queryClient.invalidateQueries({ queryKey: ["admin-factions", user.uid] });
      toast.success(`Updated ${f.name} to ${nextStatus}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update faction.");
    }
  }

  async function handleDeleteFaction(factionId: string) {
    try {
      await deleteAdminFactionClient(user, factionId);
      await queryClient.invalidateQueries({ queryKey: ["admin-factions", user.uid] });
      toast.success("Faction removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete faction.");
    }
  }

  const citizens = useMemo(() => citizensQuery.data?.citizens ?? [], [citizensQuery.data]);
  const applications = citizensQuery.data?.applications ?? [];

  const filteredCitizens = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return citizens;
    return citizens.filter((c) =>
      [
        c.username,
        c.fullName,
        c.freeCityPlayerId ?? "",
        c.inGameId ?? "",
        c.discordUserId ?? "",
        c.discordUsername ?? "",
        c.factionOrDepartment ?? "",
      ].some((v) => v.toLowerCase().includes(q)),
    );
  }, [citizens, search]);

  async function handleReview(app: MemberApplicationDoc, decision: "approved" | "rejected") {
    const appId = app.id;
    setBusyAppId(appId);
    try {
      const verifyAsCitizen = decision === "approved" ? (verifyFlags[appId] ?? true) : false;
      const factionOrDepartment = (factionDrafts[appId] ?? "").trim();
      const inGameId = (inGameIdDrafts[appId] ?? "").trim();

      await reviewCitizenApplicationClient(user, appId, {
        decision,
        verifyAsCitizen,
        ...(factionOrDepartment ? { factionOrDepartment } : {}),
        ...(inGameId ? { inGameId } : {}),
      });
      toast.success(
        decision === "approved"
          ? `Approved ${app.characterName}'s application.`
          : `Rejected ${app.characterName}'s application.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-citizens", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["admin-members", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["admin-overview", user.uid] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not review citizen application.");
    } finally {
      setBusyAppId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Verified Citizens Directory */}
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <UserCheck className="h-5 w-5 text-electric" /> Citizens Directory
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Verified and pending in-game Free City Citizens only. Ordinary registered website
              accounts remain separated under All Members until verified here.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Search citizens"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Citizen, FC-ID, IG ID, Faction..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[860px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                <th className="px-3.5 py-3">Citizen</th>
                <th className="px-3.5 py-3">Citizen / FC-ID</th>
                <th className="px-3.5 py-3">In-Game ID &amp; Faction</th>
                <th className="px-3.5 py-3">Discord</th>
                <th className="px-3.5 py-3">Citizen Status</th>
                <th className="px-3.5 py-3">Warnings &amp; Standing</th>
                <th className="px-3.5 py-3 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {citizensQuery.isPending ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    Loading verified citizens…
                  </td>
                </tr>
              ) : filteredCitizens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    No verified or pending citizens matched your search.
                  </td>
                </tr>
              ) : (
                filteredCitizens.map((c) => (
                  <tr key={c.uid} className="hover:bg-white/[0.02]">
                    <td className="px-3.5 py-3">
                      <p className="font-bold text-foreground">{c.username}</p>
                      <p className="text-[11px] text-muted-foreground">{c.fullName}</p>
                    </td>
                    <td className="px-3.5 py-3 font-mono">
                      <p className="font-semibold text-gold">{c.freeCityPlayerId ?? "No FC-ID"}</p>
                      <p className="text-[11px] text-zinc-400">UID: {c.uid.slice(0, 12)}…</p>
                    </td>
                    <td className="px-3.5 py-3">
                      <p className="font-mono text-foreground">{c.inGameId ?? "Unassigned"}</p>
                      <p className="text-[11px] text-electric">
                        {c.factionOrDepartment ?? "Unassigned Faction"}
                      </p>
                    </td>
                    <td className="px-3.5 py-3">
                      <p className="text-foreground">
                        {c.discordUsername ? `@${c.discordUsername}` : "Not linked"}
                      </p>
                      <p className="font-mono text-[11px] text-zinc-400">
                        {c.discordUserId ?? "—"}
                      </p>
                    </td>
                    <td className="px-3.5 py-3">
                      <span
                        className={
                          c.citizenStatus === "verified_citizen"
                            ? "font-bold uppercase text-emerald-300"
                            : "font-bold uppercase text-amber-300"
                        }
                      >
                        {c.citizenStatus === "verified_citizen"
                          ? "Verified Citizen"
                          : "Pending Verification"}
                      </span>
                      <p className="text-[11px] text-zinc-400">Account: {c.accountStatus}</p>
                    </td>
                    <td className="px-3.5 py-3">
                      <p className="font-semibold uppercase text-foreground">
                        {c.disciplinaryStatus.replace("_", " ")}
                      </p>
                      <p className="text-[11px] text-amber-300 tabular-nums">
                        {c.warningsAndStrikesCount} recorded action(s)
                      </p>
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        onClick={() => setSelectedUid(c.uid)}
                      >
                        <Eye className="h-3.5 w-3.5" /> Citizen Dossier
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Citizen & Character Applications Review */}
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase tracking-wide">
              <ShieldCheck className="h-5 w-5 text-gold" /> Citizen Applications Queue
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Review submitted Free City character applications and optionally verify approved
              applicants as official Citizens.
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {applications.length} application(s)
          </span>
        </div>

        <div className="mt-4 space-y-3">
          {applications.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-6 text-center text-xs text-muted-foreground">
              No character applications submitted yet.
            </div>
          ) : (
            applications.map((app) => {
              const verifyChecked = verifyFlags[app.id] ?? true;
              const isBusy = busyAppId === app.id;
              return (
                <div
                  key={app.id}
                  className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4"
                >
                  <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-black uppercase text-foreground">
                          {app.characterName}
                        </span>
                        <span className="font-mono text-xs text-electric">
                          @{app.discordHandle}
                        </span>
                        <span className="font-mono text-[11px] uppercase text-amber-300">
                          Status: {app.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-300">
                        Applicant UID: <code className="text-electric">{app.userId}</code> ·
                        Applied: {formatFirestoreDate(app.createdAt)}
                      </p>
                      <p className="mt-2 rounded-lg border border-white/10 bg-black/30 p-2.5 text-xs text-zinc-300">
                        {app.backstory}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedUid(app.userId)}
                    >
                      <Eye className="h-3.5 w-3.5" /> View Applicant
                    </Button>
                  </div>

                  {canManageCitizens && app.status === "pending" && (
                    <div className="grid gap-2.5 border-t border-white/10 pt-3 sm:grid-cols-4">
                      <Input
                        placeholder="In-Game ID (optional)"
                        value={inGameIdDrafts[app.id] ?? ""}
                        onChange={(e) =>
                          setInGameIdDrafts((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                      />
                      <Input
                        placeholder="Faction / Dept (optional)"
                        value={factionDrafts[app.id] ?? ""}
                        onChange={(e) =>
                          setFactionDrafts((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                      />
                      <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-3 text-xs text-zinc-200">
                        <input
                          type="checkbox"
                          checked={verifyChecked}
                          onChange={(e) =>
                            setVerifyFlags((prev) => ({ ...prev, [app.id]: e.target.checked }))
                          }
                        />
                        Verify as Citizen
                      </label>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="neon"
                          size="sm"
                          className="flex-1"
                          disabled={isBusy}
                          onClick={() => void handleReview(app, "approved")}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="flex-1"
                          disabled={isBusy}
                          onClick={() => void handleReview(app, "rejected")}
                        >
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Faction Management */}
      <div className="glass-obsidian space-y-4 rounded-2xl border border-white/12 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <Building2 className="h-5 w-5 text-electric" /> Faction &amp; Department Management
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Manage official Free City factions, leadership assignments, and recruitment status.
            </p>
          </div>
        </div>

        {canManageCitizens && (
          <form
            onSubmit={handleSaveFaction}
            className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Input
              placeholder="Faction Name (e.g. LSPD)"
              value={factionName}
              onChange={(e) => setFactionName(e.target.value)}
              required
            />
            <Input
              placeholder="Code (e.g. PD)"
              value={factionCode}
              onChange={(e) => setFactionCode(e.target.value.toUpperCase())}
              required
            />
            <select
              aria-label="Faction category"
              value={factionType}
              onChange={(e) => setFactionType(e.target.value as FactionRecord["type"])}
              className="h-10 rounded-md border border-input bg-background px-3 text-xs text-foreground"
            >
              <option value="government">Government</option>
              <option value="law_enforcement">Law Enforcement</option>
              <option value="medical">Medical / EMS</option>
              <option value="civilian">Civilian Organization</option>
              <option value="enterprise">Enterprise / Business</option>
              <option value="syndicate">Syndicate</option>
            </select>
            <Input
              placeholder="Leader Name / Handle"
              value={factionLeader}
              onChange={(e) => setFactionLeader(e.target.value)}
            />
            <Textarea
              placeholder="Faction charter or overview..."
              value={factionDesc}
              onChange={(e) => setFactionDesc(e.target.value)}
              rows={2}
              className="sm:col-span-2 lg:col-span-3"
            />
            <Button type="submit" variant="gold" disabled={savingFaction} className="self-end">
              <Plus className="h-4 w-4" /> {savingFaction ? "Saving…" : "Save Faction"}
            </Button>
          </form>
        )}

        <div className="space-y-2.5">
          {(factionsQuery.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No factions registered yet.</p>
          ) : (
            (factionsQuery.data ?? []).map((f) => (
              <div
                key={f.factionId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-gold">[{f.code}]</span>
                    <span className="font-semibold text-foreground">{f.name}</span>
                    <span className="font-mono uppercase text-zinc-400">
                      {f.type.replace("_", " ")}
                    </span>
                    <span
                      className={
                        f.status === "active"
                          ? "font-mono uppercase text-emerald-400"
                          : "font-mono uppercase text-amber-300"
                      }
                    >
                      {f.status}
                    </span>
                  </div>
                  <p className="text-zinc-400">
                    Leader: {f.leaderName} · {f.description || "No description"}
                  </p>
                </div>
                {canManageCitizens && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="glass"
                      size="sm"
                      onClick={() => void handleToggleFactionStatus(f)}
                    >
                      {f.status === "active" ? "Freeze" : "Activate"}
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => void handleDeleteFaction(f.factionId)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <AdminMemberDossierModal
        open={Boolean(selectedUid)}
        onOpenChange={(isOpen) => !isOpen && setSelectedUid(null)}
        user={user}
        caller={caller}
        targetUid={selectedUid}
      />
    </div>
  );
}
