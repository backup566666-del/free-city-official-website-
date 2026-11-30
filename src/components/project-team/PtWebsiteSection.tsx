import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  deletePtWebsiteAnnouncement,
  fetchPtWebsiteState,
  savePtWebsiteAnnouncement,
  savePtWebsiteConfig,
} from "@/lib/project-team-client";
import type { WebsiteConfigDoc } from "@/lib/project-team";
import { hasProjectTeamModulePermission, type CallerRbacContext } from "@/lib/rbac";

export function PtWebsiteSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canCreate = hasProjectTeamModulePermission(rbac, "website", "create");
  const canEdit = hasProjectTeamModulePermission(rbac, "website", "edit");
  const canDelete = hasProjectTeamModulePermission(rbac, "website", "delete");

  const webQuery = useQuery({
    queryKey: ["pt-website", user.uid],
    queryFn: () => fetchPtWebsiteState(user),
  });

  const [configDraft, setConfigDraft] = useState<WebsiteConfigDoc | null>(null);
  const [savingCfg, setSavingCfg] = useState(false);

  // New page / nav drafts
  const [newPageTitle, setNewPageTitle] = useState("");
  const [newPageSlug, setNewPageSlug] = useState("");
  const [newNavLabel, setNewNavLabel] = useState("");
  const [newNavHref, setNewNavHref] = useState("");

  // Announcement form
  const [annTag, setAnnTag] = useState("Update");
  const [annTitle, setAnnTitle] = useState("");
  const [annContent, setAnnContent] = useState("");
  const [annAudience, setAnnAudience] = useState<"public" | "citizens" | "all">("all");
  const [savingAnn, setSavingAnn] = useState(false);

  useEffect(() => {
    if (webQuery.data?.config) {
      setConfigDraft(webQuery.data.config);
    }
  }, [webQuery.data]);

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    if (!configDraft) return;
    setSavingCfg(true);
    try {
      await savePtWebsiteConfig(user, configDraft);
      toast.success("Website content & appearance saved.");
      await queryClient.invalidateQueries({ queryKey: ["pt-website", user.uid] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save website config.");
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleAddAnnouncement(e: FormEvent) {
    e.preventDefault();
    setSavingAnn(true);
    try {
      await savePtWebsiteAnnouncement(user, {
        tag: annTag.trim() || "Update",
        title: annTitle.trim(),
        content: annContent.trim(),
        published: true,
        pinned: false,
        audience: annAudience,
      });
      toast.success("Website announcement published.");
      setAnnTitle("");
      setAnnContent("");
      await queryClient.invalidateQueries({ queryKey: ["pt-website", user.uid] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not publish announcement.");
    } finally {
      setSavingAnn(false);
    }
  }

  if (webQuery.isPending || !configDraft) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />;
  }

  const announcements = webQuery.data?.announcements ?? [];

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="text-xl font-semibold text-slate-50">Website Management</h2>
        <p className="mt-1 text-sm text-slate-400">
          Manage homepage content, pages, navigation links, announcements, and website
          configuration.
        </p>
      </div>

      {/* Homepage Content & Appearance */}
      <form
        onSubmit={handleSaveConfig}
        className="space-y-5 rounded-xl border border-slate-800 bg-[#0f1623] p-5"
      >
        <h3 className="text-sm font-semibold text-slate-100">
          Homepage Content &amp; Appearance Configuration
        </h3>
        <div className="grid gap-4 md:grid-cols-2 text-xs">
          <div>
            <label className="mb-1 block text-slate-400">Hero Headline</label>
            <Input
              value={configDraft.heroHeadline}
              disabled={!canEdit}
              onChange={(e) => setConfigDraft({ ...configDraft, heroHeadline: e.target.value })}
              className="border-slate-700 bg-slate-900 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-slate-400">Primary CTA Label</label>
            <Input
              value={configDraft.heroCtaLabel}
              disabled={!canEdit}
              onChange={(e) => setConfigDraft({ ...configDraft, heroCtaLabel: e.target.value })}
              className="border-slate-700 bg-slate-900 text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-slate-400">Hero Subheadline</label>
            <Textarea
              rows={2}
              value={configDraft.heroSubheadline}
              disabled={!canEdit}
              onChange={(e) => setConfigDraft({ ...configDraft, heroSubheadline: e.target.value })}
              className="border-slate-700 bg-slate-900 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-slate-400">Theme Mode</label>
            <select
              value={configDraft.themeMode}
              disabled={!canEdit}
              onChange={(e) =>
                setConfigDraft({
                  ...configDraft,
                  themeMode: e.target.value as WebsiteConfigDoc["themeMode"],
                })
              }
              className="h-9 w-full rounded-md border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100"
            >
              <option value="obsidian">Obsidian</option>
              <option value="midnight">Midnight</option>
              <option value="charcoal">Charcoal</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-slate-400">Footer Notice</label>
            <Input
              value={configDraft.footerNotice}
              disabled={!canEdit}
              onChange={(e) => setConfigDraft({ ...configDraft, footerNotice: e.target.value })}
              className="border-slate-700 bg-slate-900 text-xs"
            />
          </div>
        </div>

        {/* Pages & Navigation */}
        <div className="grid gap-6 border-t border-slate-800 pt-4 md:grid-cols-2">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-200">
              Managed Pages ({configDraft.pages.length})
            </p>
            <div className="space-y-2 text-xs">
              {configDraft.pages.map((pg, idx) => (
                <div
                  key={pg.pageId}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2"
                >
                  <div>
                    <p className="font-medium text-slate-100">{pg.title}</p>
                    <p className="font-mono text-[11px] text-slate-400">{pg.slug}</p>
                  </div>
                  <label className="flex items-center gap-1.5 text-slate-300">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={pg.published}
                      onChange={(e) => {
                        const next = [...configDraft.pages];
                        next[idx] = { ...pg, published: e.target.checked };
                        setConfigDraft({ ...configDraft, pages: next });
                      }}
                    />
                    Published
                  </label>
                </div>
              ))}
            </div>
            {canEdit && (
              <div className="flex gap-2">
                <Input
                  placeholder="Page title"
                  value={newPageTitle}
                  onChange={(e) => setNewPageTitle(e.target.value)}
                  className="border-slate-700 bg-slate-900 text-xs"
                />
                <Input
                  placeholder="/slug"
                  value={newPageSlug}
                  onChange={(e) => setNewPageSlug(e.target.value)}
                  className="border-slate-700 bg-slate-900 text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="border-slate-700 text-xs"
                  onClick={() => {
                    if (!newPageTitle.trim() || !newPageSlug.trim()) return;
                    setConfigDraft({
                      ...configDraft,
                      pages: [
                        ...configDraft.pages,
                        {
                          pageId: `page_${Date.now()}`,
                          slug: newPageSlug.trim(),
                          title: newPageTitle.trim(),
                          summary: "",
                          body: "",
                          published: true,
                          showInNav: true,
                          updatedAt: new Date().toISOString(),
                          updatedBy: user.email || "staff",
                        },
                      ],
                    });
                    setNewPageTitle("");
                    setNewPageSlug("");
                  }}
                >
                  Add
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-200">
              Navigation Links ({configDraft.navigation.length})
            </p>
            <div className="space-y-2 text-xs">
              {configDraft.navigation.map((nav, idx) => (
                <div
                  key={nav.linkId}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2"
                >
                  <div>
                    <p className="font-medium text-slate-100">{nav.label}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {nav.location} · {nav.href}
                    </p>
                  </div>
                  <label className="flex items-center gap-1.5 text-slate-300">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={nav.visible}
                      onChange={(e) => {
                        const next = [...configDraft.navigation];
                        next[idx] = { ...nav, visible: e.target.checked };
                        setConfigDraft({ ...configDraft, navigation: next });
                      }}
                    />
                    Visible
                  </label>
                </div>
              ))}
            </div>
            {canEdit && (
              <div className="flex gap-2">
                <Input
                  placeholder="Nav label"
                  value={newNavLabel}
                  onChange={(e) => setNewNavLabel(e.target.value)}
                  className="border-slate-700 bg-slate-900 text-xs"
                />
                <Input
                  placeholder="/path or https://..."
                  value={newNavHref}
                  onChange={(e) => setNewNavHref(e.target.value)}
                  className="border-slate-700 bg-slate-900 text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="border-slate-700 text-xs"
                  onClick={() => {
                    if (!newNavLabel.trim() || !newNavHref.trim()) return;
                    setConfigDraft({
                      ...configDraft,
                      navigation: [
                        ...configDraft.navigation,
                        {
                          linkId: `nav_${Date.now()}`,
                          label: newNavLabel.trim(),
                          href: newNavHref.trim(),
                          location: "header",
                          order: configDraft.navigation.length + 1,
                          visible: true,
                          external: newNavHref.trim().startsWith("http"),
                        },
                      ],
                    });
                    setNewNavLabel("");
                    setNewNavHref("");
                  }}
                >
                  Add
                </Button>
              </div>
            )}
          </div>
        </div>

        {canEdit && (
          <Button
            type="submit"
            disabled={savingCfg}
            className="bg-emerald-600 text-xs text-white hover:bg-emerald-500"
          >
            <Save className="h-3.5 w-3.5" /> {savingCfg ? "Saving…" : "Save Website Configuration"}
          </Button>
        )}
      </form>

      {/* Website Announcements */}
      <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-100">Website Announcements</h3>
        {canCreate && (
          <form onSubmit={handleAddAnnouncement} className="grid gap-3 sm:grid-cols-4 text-xs">
            <Input
              placeholder="Tag"
              value={annTag}
              onChange={(e) => setAnnTag(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
            />
            <Input
              placeholder="Announcement title"
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs sm:col-span-2"
              required
            />
            <select
              value={annAudience}
              onChange={(e) => setAnnAudience(e.target.value as "public" | "citizens" | "all")}
              className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs text-slate-100"
            >
              <option value="all">All Visitors</option>
              <option value="public">Public Only</option>
              <option value="citizens">Verified Citizens</option>
            </select>
            <Textarea
              placeholder="Announcement body..."
              value={annContent}
              onChange={(e) => setAnnContent(e.target.value)}
              rows={2}
              className="border-slate-700 bg-slate-900 text-xs sm:col-span-3"
              required
            />
            <Button
              type="submit"
              disabled={savingAnn}
              className="self-end bg-emerald-600 text-xs text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" /> {savingAnn ? "Publishing…" : "Publish"}
            </Button>
          </form>
        )}
        <div className="space-y-2 text-xs">
          {announcements.length === 0 ? (
            <p className="text-slate-400">No announcements published yet.</p>
          ) : (
            announcements.map((a) => (
              <div
                key={a.announcementId}
                className="flex items-start justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3"
              >
                <div>
                  <p className="font-mono text-[11px] uppercase text-cyan-300">
                    [{a.tag}] · {a.audience}
                  </p>
                  <p className="font-semibold text-slate-100">{a.title}</p>
                  <p className="mt-0.5 text-slate-400">{a.content}</p>
                </div>
                {canDelete && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={async () => {
                      await deletePtWebsiteAnnouncement(user, a.announcementId);
                      await queryClient.invalidateQueries({ queryKey: ["pt-website", user.uid] });
                      toast.success("Announcement removed.");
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
    </div>
  );
}
