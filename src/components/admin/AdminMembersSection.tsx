import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { ChevronLeft, ChevronRight, Eye, Search, Users } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AdminCallerContext } from "@/lib/admin";
import { fetchAdminMembers } from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";
import { AdminMemberDossierModal } from "./AdminMemberDossierModal";

export function AdminMembersSection({ user, caller }: { user: User; caller: AdminCallerContext }) {
  const [search, setSearch] = useState("");
  const [memberCategory, setMemberCategory] = useState("all");
  const [citizenStatus, setCitizenStatus] = useState("all");
  const [accountStatus, setAccountStatus] = useState("all");
  const [sortBy, setSortBy] = useState("registrationDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: [
      "admin-members",
      user.uid,
      search,
      memberCategory,
      citizenStatus,
      accountStatus,
      sortBy,
      sortDir,
      page,
    ],
    queryFn: () =>
      fetchAdminMembers(user, {
        search,
        memberCategory,
        citizenStatus,
        accountStatus,
        sortBy,
        sortDir,
        page,
        pageSize: 15,
      }),
  });

  const data = membersQuery.data;
  const members = data?.members ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 15));

  return (
    <div className="space-y-4">
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <Users className="h-5 w-5 text-electric" /> All Members Directory
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Search registered Free City accounts by Username, Discord ID, Free City Player ID, or
              In-Game ID.
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {total} total records
          </span>
        </div>

        {data?.firestoreAdminConfigured === false && (
          <div className="mt-3 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100">
            Backend Firestore Admin SDK credentials are not configured in this environment yet.
            Verified accounts saved directly in Firestore still appear for the Designated Owner, but
            new unverified signups require{" "}
            <code className="font-mono text-amber-200">FIREBASE_SERVICE_ACCOUNT_JSON</code> on the
            server to persist automatically.
          </div>
        )}

        {/* Search & Filters */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Search members"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Username, Discord ID, FC-ID, In-Game ID..."
              className="pl-9"
            />
          </div>

          <select
            aria-label="Filter by member category"
            value={memberCategory}
            onChange={(e) => {
              setMemberCategory(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
          >
            <option value="all">All Categories</option>
            <option value="website_member">Website Member</option>
            <option value="verified_citizen">Verified Citizen</option>
            <option value="vip_supporter">VIP Supporter</option>
            <option value="staff">Staff</option>
          </select>

          <select
            aria-label="Filter by citizen status"
            value={citizenStatus}
            onChange={(e) => {
              setCitizenStatus(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
          >
            <option value="all">All Citizen Status</option>
            <option value="verified_citizen">Verified Citizen</option>
            <option value="pending">Pending Citizen</option>
            <option value="none">Website Account Only</option>
            <option value="revoked">Citizen Revoked</option>
          </select>

          <select
            aria-label="Filter by account status"
            value={accountStatus}
            onChange={(e) => {
              setAccountStatus(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
          >
            <option value="all">All Account Status</option>
            <option value="active">Active</option>
            <option value="restricted">Restricted</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
          </select>

          <select
            aria-label="Sort members"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [by, dir] = e.target.value.split(":");
              setSortBy(by || "registrationDate");
              setSortDir(dir === "asc" ? "asc" : "desc");
            }}
            className="h-10 rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
          >
            <option value="registrationDate:desc">Newest First</option>
            <option value="registrationDate:asc">Oldest First</option>
            <option value="username:asc">Username (A–Z)</option>
            <option value="citizenStatus:asc">Citizen Status</option>
          </select>
        </div>

        {/* Table */}
        <div className="mt-4 overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                <th className="px-3.5 py-3">Member</th>
                <th className="px-3.5 py-3">FC-ID / In-Game</th>
                <th className="px-3.5 py-3">Discord</th>
                <th className="px-3.5 py-3">Category &amp; Citizen</th>
                <th className="px-3.5 py-3">Role / Dept</th>
                <th className="px-3.5 py-3">Registered</th>
                <th className="px-3.5 py-3">Status</th>
                <th className="px-3.5 py-3 text-right">Dossier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {membersQuery.isPending ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                    Loading Free City members directory…
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                    No members matched the active search or filters.
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m.uid} className="hover:bg-white/[0.02]">
                    <td className="px-3.5 py-3">
                      <div className="flex items-center gap-2.5">
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt={m.username}
                            className="h-8 w-8 shrink-0 rounded-lg border border-white/15 object-cover"
                          />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] font-display text-xs font-black text-gold">
                            {(m.username || "FC").slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-bold text-foreground">{m.username}</p>
                          <p className="truncate text-[11px] text-muted-foreground">{m.fullName}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3.5 py-3 font-mono">
                      <p className="font-semibold text-gold">{m.freeCityPlayerId ?? "—"}</p>
                      <p className="text-[11px] text-zinc-400">IG: {m.inGameId ?? "Unassigned"}</p>
                    </td>
                    <td className="px-3.5 py-3">
                      <p className="text-foreground">
                        {m.discordUsername ? `@${m.discordUsername}` : "Not linked"}
                      </p>
                      <p className="font-mono text-[11px] text-zinc-400">
                        {m.discordUserId ?? "—"}
                      </p>
                    </td>
                    <td className="px-3.5 py-3">
                      <p className="font-semibold uppercase text-foreground">
                        {m.memberCategory.replace("_", " ")}
                      </p>
                      <p className="text-[11px] text-electric">
                        {m.citizenStatus === "verified_citizen"
                          ? "Verified Citizen"
                          : m.citizenStatus === "pending"
                            ? "Pending Citizen"
                            : "Website Account"}
                      </p>
                    </td>
                    <td className="px-3.5 py-3">
                      <p className="text-foreground">{m.roleLabel}</p>
                      <p className="text-[11px] text-zinc-400">
                        {m.factionOrDepartment ?? "No faction"}
                      </p>
                    </td>
                    <td className="px-3.5 py-3 font-mono text-zinc-300 tabular-nums">
                      {formatFirestoreDate(m.registrationDate)}
                    </td>
                    <td className="px-3.5 py-3">
                      <p className="font-bold uppercase text-foreground">{m.accountStatus}</p>
                      <p className="text-[11px] text-amber-300">
                        {m.disciplinaryStatus.replace("_", " ")}
                      </p>
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        className="whitespace-nowrap"
                        onClick={() => setSelectedUid(m.uid)}
                      >
                        <Eye className="h-3.5 w-3.5" /> Open Dossier
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="glass"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" /> Previous
            </Button>
            <Button
              type="button"
              variant="glass"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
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
