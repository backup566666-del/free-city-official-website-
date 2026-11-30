import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Plus, Shield, Trash2, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  assignPtUserRoles,
  createPtCustomPermission,
  deletePtCustomPermission,
  deletePtRbacRole,
  fetchPtRbacWorkspace,
  savePtRbacRole,
} from "@/lib/project-team-client";
import {
  ADMINISTRATOR_MODULES,
  PROJECT_TEAM_MODULES,
  hasProjectTeamModulePermission,
  type AdministratorModuleId,
  type CallerRbacContext,
  type DashboardEnvironment,
  type ModuleCrudPermissions,
  type ProjectTeamModuleId,
  type RbacRoleDefinition,
} from "@/lib/rbac";

const EMPTY_ROW: ModuleCrudPermissions = { read: false, create: false, edit: false, delete: false };

export function PtRbacSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canCreate = hasProjectTeamModulePermission(rbac, "rbac", "create");
  const canEdit = hasProjectTeamModulePermission(rbac, "rbac", "edit");
  const canDelete = hasProjectTeamModulePermission(rbac, "rbac", "delete");

  const workspaceQuery = useQuery({
    queryKey: ["pt-rbac", user.uid],
    queryFn: () => fetchPtRbacWorkspace(user),
  });

  // Role Builder state
  const [roleIdDraft, setRoleIdDraft] = useState("");
  const [roleName, setRoleName] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [roleEnv, setRoleEnv] = useState<DashboardEnvironment>("project_team");
  const [dashboards, setDashboards] = useState<DashboardEnvironment[]>(["project_team"]);
  const [ptMatrix, setPtMatrix] = useState<
    Partial<Record<ProjectTeamModuleId, ModuleCrudPermissions>>
  >({});
  const [adminMatrix, setAdminMatrix] = useState<
    Partial<Record<AdministratorModuleId, ModuleCrudPermissions>>
  >({});
  const [roleCustomPerms, setRoleCustomPerms] = useState<string[]>([]);
  const [savingRole, setSavingRole] = useState(false);

  // Custom Permission state
  const [permKey, setPermKey] = useState("");
  const [permName, setPermName] = useState("");
  const [permModule, setPermModule] = useState("projects");
  const [permDesc, setPermDesc] = useState("");

  // Assignment state
  const [targetUid, setTargetUid] = useState("");
  const [targetEmail, setTargetEmail] = useState("");
  const [assignRoleIds, setAssignRoleIds] = useState<string[]>([]);
  const [explicitMemberAccess, setExplicitMemberAccess] = useState<"default" | "allow" | "deny">(
    "default",
  );
  const [assignStatus, setAssignStatus] = useState<"active" | "suspended" | "revoked">("active");
  const [savingAssign, setSavingAssign] = useState(false);

  const roles = workspaceQuery.data?.roles ?? [];
  const customPermissions = workspaceQuery.data?.customPermissions ?? [];
  const assignments = workspaceQuery.data?.assignments ?? [];
  const auditLogs = workspaceQuery.data?.auditLogs ?? [];
  const accounts = workspaceQuery.data?.accounts ?? [];

  function loadRoleIntoEditor(role: RbacRoleDefinition) {
    setRoleIdDraft(role.roleId);
    setRoleName(role.name);
    setRoleDesc(role.description);
    setRoleEnv(role.environment);
    setDashboards(role.dashboards);
    setPtMatrix(role.projectTeamModules ?? {});
    setAdminMatrix(role.administratorModules ?? {});
    setRoleCustomPerms(role.customPermissions ?? []);
  }

  function togglePtCrud(modId: ProjectTeamModuleId, action: keyof ModuleCrudPermissions) {
    setPtMatrix((prev) => {
      const current = prev[modId] ?? { ...EMPTY_ROW };
      return { ...prev, [modId]: { ...current, [action]: !current[action] } };
    });
  }

  function toggleAdminCrud(modId: AdministratorModuleId, action: keyof ModuleCrudPermissions) {
    setAdminMatrix((prev) => {
      const current = prev[modId] ?? { ...EMPTY_ROW };
      return { ...prev, [modId]: { ...current, [action]: !current[action] } };
    });
  }

  function toggleDashboard(env: DashboardEnvironment) {
    setDashboards((prev) => (prev.includes(env) ? prev.filter((x) => x !== env) : [...prev, env]));
  }

  async function handleSaveRole(e: FormEvent) {
    e.preventDefault();
    if (!roleName.trim()) return;
    setSavingRole(true);
    try {
      await savePtRbacRole(user, {
        ...(roleIdDraft.trim() ? { roleId: roleIdDraft.trim() } : {}),
        name: roleName.trim(),
        description: roleDesc.trim(),
        environment: roleEnv,
        dashboards: dashboards.length > 0 ? dashboards : [roleEnv],
        projectTeamModules: ptMatrix,
        administratorModules: adminMatrix,
        customPermissions: roleCustomPerms,
      });
      toast.success(`Saved role "${roleName.trim()}".`);
      setRoleIdDraft("");
      setRoleName("");
      setRoleDesc("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pt-rbac", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["pt-overview", user.uid] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save role.");
    } finally {
      setSavingRole(false);
    }
  }

  async function handleCreateCustomPerm(e: FormEvent) {
    e.preventDefault();
    try {
      await createPtCustomPermission(user, {
        permissionId: permKey.trim(),
        name: permName.trim(),
        description: permDesc.trim(),
        moduleId: permModule,
      });
      toast.success("Custom permission created.");
      setPermKey("");
      setPermName("");
      setPermDesc("");
      await queryClient.invalidateQueries({ queryKey: ["pt-rbac", user.uid] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create permission.");
    }
  }

  async function handleAssignRoles(e: FormEvent) {
    e.preventDefault();
    if (!targetUid.trim() || !targetEmail.trim()) {
      toast.error("Select or enter target UID and email.");
      return;
    }
    setSavingAssign(true);
    try {
      await assignPtUserRoles(user, {
        targetUid: targetUid.trim(),
        targetEmail: targetEmail.trim(),
        assignedRoleIds: assignRoleIds,
        status: assignStatus,
        ...(explicitMemberAccess !== "default"
          ? {
              explicitDashboardAccess: {
                member: explicitMemberAccess === "allow",
              },
            }
          : {}),
      });
      toast.success(`Updated role assignments for ${targetEmail.trim()}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pt-rbac", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["pt-accounts", user.uid] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not assign roles.");
    } finally {
      setSavingAssign(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="text-xl font-semibold text-slate-50">Roles &amp; Permissions Authority</h2>
        <p className="mt-1 text-sm text-slate-400">
          Configure roles, per-module Read/Create/Edit/Delete matrices, dashboard access isolation,
          and role assignments.
        </p>
      </div>

      {/* Assign Role to User */}
      {(canEdit || canCreate) && (
        <form
          onSubmit={handleAssignRoles}
          className="space-y-4 rounded-xl border border-slate-800 bg-[#0f1623] p-5"
        >
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <UserPlus className="h-4 w-4 text-emerald-400" /> Assign / Revoke User Roles
          </h3>
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Select Account (Quick Fill)
              </label>
              <select
                aria-label="Select registered account"
                value={targetUid}
                onChange={(e) => {
                  const selected = accounts.find((a) => a.uid === e.target.value);
                  setTargetUid(e.target.value);
                  if (selected) {
                    setTargetEmail(selected.email);
                    setAssignRoleIds(selected.rbacRoleIds);
                  }
                }}
                className="h-9 w-full rounded-md border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100"
              >
                <option value="">Choose registered user or type below...</option>
                {accounts.map((acc) => (
                  <option key={acc.uid} value={acc.uid}>
                    {acc.fullName || acc.username} ({acc.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Target UID</label>
              <Input
                value={targetUid}
                onChange={(e) => setTargetUid(e.target.value)}
                placeholder="Firebase UID"
                className="border-slate-700 bg-slate-900 text-xs"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Target Email</label>
              <Input
                value={targetEmail}
                onChange={(e) => setTargetEmail(e.target.value)}
                placeholder="user@example.com"
                className="border-slate-700 bg-slate-900 text-xs"
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-300">Roles Assigned</p>
            <div className="flex flex-wrap gap-2">
              {roles.map((r) => {
                const checked = assignRoleIds.includes(r.roleId);
                return (
                  <label
                    key={r.roleId}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setAssignRoleIds((prev) =>
                          checked ? prev.filter((x) => x !== r.roleId) : [...prev, r.roleId],
                        )
                      }
                    />
                    <span>{r.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Citizen Portal Access</label>
              <select
                value={explicitMemberAccess}
                onChange={(e) =>
                  setExplicitMemberAccess(e.target.value as "default" | "allow" | "deny")
                }
                className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100"
              >
                <option value="default">Role Default (PT excluded unless Admin/Citizen)</option>
                <option value="allow">Explicitly Allow Member Portal</option>
                <option value="deny">Explicitly Block Member Portal</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Assignment Status</label>
              <select
                value={assignStatus}
                onChange={(e) =>
                  setAssignStatus(e.target.value as "active" | "suspended" | "revoked")
                }
                className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100"
              >
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>
            <Button
              type="submit"
              disabled={savingAssign}
              className="mt-5 bg-emerald-600 text-xs text-white hover:bg-emerald-500"
            >
              {savingAssign ? "Applying…" : "Apply Role Assignment"}
            </Button>
          </div>
        </form>
      )}

      {/* Existing Roles List + Role Builder */}
      <div className="grid gap-6 xl:grid-cols-5">
        <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0f1623] p-5 xl:col-span-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Shield className="h-4 w-4 text-cyan-400" /> Defined Roles ({roles.length})
          </h3>
          <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
            {roles.map((r) => (
              <div
                key={r.roleId}
                className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-100">{r.name}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {r.roleId} · Dashboards: {r.dashboards.join(", ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {canEdit && r.roleId !== "project_owner" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 border-slate-700 text-xs"
                        onClick={() => loadRoleIntoEditor(r)}
                      >
                        Edit
                      </Button>
                    )}
                    {canDelete && !r.isSystem && (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={async () => {
                          await deletePtRbacRole(user, r.roleId);
                          await queryClient.invalidateQueries({ queryKey: ["pt-rbac", user.uid] });
                          toast.success("Role deleted.");
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                <p className="text-slate-400">{r.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Create / Edit Role Matrix */}
        {(canCreate || canEdit) && (
          <form
            onSubmit={handleSaveRole}
            className="space-y-4 rounded-xl border border-slate-800 bg-[#0f1623] p-5 xl:col-span-3"
          >
            <h3 className="text-sm font-semibold text-slate-100">
              {roleIdDraft ? `Edit Role (${roleIdDraft})` : "Create New Role & CRUD Matrix"}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                placeholder="Role Name (e.g. Release Coordinator)"
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                className="border-slate-700 bg-slate-900 text-xs"
                required
              />
              <select
                value={roleEnv}
                onChange={(e) => setRoleEnv(e.target.value as DashboardEnvironment)}
                className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100"
              >
                <option value="project_team">Primary: Project Team</option>
                <option value="administrator">Primary: Administrator</option>
                <option value="member">Primary: Member</option>
              </select>
              <Textarea
                placeholder="Role responsibilities..."
                value={roleDesc}
                onChange={(e) => setRoleDesc(e.target.value)}
                rows={2}
                className="border-slate-700 bg-slate-900 text-xs sm:col-span-2"
              />
            </div>

            <div>
              <p className="mb-1.5 text-xs font-medium text-slate-300">Allowed Dashboards</p>
              <div className="flex flex-wrap gap-3 text-xs">
                {(["project_team", "administrator", "member"] as const).map((env) => (
                  <label key={env} className="flex items-center gap-1.5 text-slate-200">
                    <input
                      type="checkbox"
                      checked={dashboards.includes(env)}
                      onChange={() => toggleDashboard(env)}
                    />
                    <span className="font-mono uppercase">{env}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-300">
                Project Team Module Permissions (Read / Create / Edit / Delete)
              </p>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/90 text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Module</th>
                      <th className="px-2 py-2 text-center">Read</th>
                      <th className="px-2 py-2 text-center">Create</th>
                      <th className="px-2 py-2 text-center">Edit</th>
                      <th className="px-2 py-2 text-center">Delete</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {PROJECT_TEAM_MODULES.map((mod) => {
                      const row = ptMatrix[mod.id] ?? EMPTY_ROW;
                      return (
                        <tr key={mod.id}>
                          <td className="px-3 py-1.5 text-slate-200">{mod.label}</td>
                          {(["read", "create", "edit", "delete"] as const).map((act) => (
                            <td key={act} className="px-2 py-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(row[act])}
                                onChange={() => togglePtCrud(mod.id, act)}
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-300">
                Administrator Module Permissions (Read / Create / Edit / Delete)
              </p>
              <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/90 text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Admin Module</th>
                      <th className="px-2 py-2 text-center">Read</th>
                      <th className="px-2 py-2 text-center">Create</th>
                      <th className="px-2 py-2 text-center">Edit</th>
                      <th className="px-2 py-2 text-center">Delete</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {ADMINISTRATOR_MODULES.map((mod) => {
                      const row = adminMatrix[mod.id] ?? EMPTY_ROW;
                      return (
                        <tr key={mod.id}>
                          <td className="px-3 py-1.5 text-slate-200">{mod.label}</td>
                          {(["read", "create", "edit", "delete"] as const).map((act) => (
                            <td key={act} className="px-2 py-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(row[act])}
                                onChange={() => toggleAdminCrud(mod.id, act)}
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={savingRole}
                className="bg-emerald-600 text-xs text-white hover:bg-emerald-500"
              >
                <Plus className="h-3.5 w-3.5" /> {savingRole ? "Saving…" : "Save Role Definition"}
              </Button>
              {roleIdDraft && (
                <Button
                  type="button"
                  variant="outline"
                  className="border-slate-700 text-xs"
                  onClick={() => {
                    setRoleIdDraft("");
                    setRoleName("");
                    setRoleDesc("");
                    setPtMatrix({});
                    setAdminMatrix({});
                  }}
                >
                  Clear Editor
                </Button>
              )}
            </div>
          </form>
        )}
      </div>

      {/* Custom Permissions Registry */}
      <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-100">Custom Permissions</h3>
        {canCreate && (
          <form onSubmit={handleCreateCustomPerm} className="grid gap-3 sm:grid-cols-4">
            <Input
              placeholder="Key (e.g. bank.export_audit)"
              value={permKey}
              onChange={(e) => setPermKey(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
              required
            />
            <Input
              placeholder="Display Name"
              value={permName}
              onChange={(e) => setPermName(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
              required
            />
            <Input
              placeholder="Module (e.g. bank)"
              value={permModule}
              onChange={(e) => setPermModule(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
            />
            <Button type="submit" className="bg-slate-800 text-xs hover:bg-slate-700">
              Add Custom Permission
            </Button>
          </form>
        )}
        <div className="space-y-1.5 text-xs">
          {customPermissions.length === 0 ? (
            <p className="text-slate-400">No custom permissions created yet.</p>
          ) : (
            customPermissions.map((cp) => (
              <div
                key={cp.permissionId}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2"
              >
                <div>
                  <span className="font-mono text-emerald-400">{cp.permissionId}</span> ·{" "}
                  <span className="font-semibold text-slate-100">{cp.name}</span>{" "}
                  <span className="text-slate-400">({cp.moduleId})</span>
                </div>
                {canDelete && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={async () => {
                      await deletePtCustomPermission(user, cp.permissionId);
                      await queryClient.invalidateQueries({ queryKey: ["pt-rbac", user.uid] });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Role Assignment & Permission Change History */}
      <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">
          Role Assignment &amp; Permission Change History ({assignments.length} active assignments)
        </h3>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-400">No role or permission changes recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {auditLogs.map((log) => (
                  <tr key={log.logId}>
                    <td className="py-2 pr-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3 font-mono text-cyan-300">{log.actionType}</td>
                    <td className="py-2 pr-3 text-slate-200">{log.actorEmail}</td>
                    <td className="py-2 text-slate-300">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
