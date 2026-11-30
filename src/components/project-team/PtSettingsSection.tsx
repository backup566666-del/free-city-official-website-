import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { KeyRound, Save } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchPtPlatformSettings, savePtPlatformSettings } from "@/lib/project-team-client";
import type { PlatformAccountSettingsDoc } from "@/lib/project-team";
import { hasProjectTeamModulePermission, type CallerRbacContext } from "@/lib/rbac";

export function PtSettingsSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canEdit = hasProjectTeamModulePermission(rbac, "settings", "edit");

  const settingsQuery = useQuery({
    queryKey: ["pt-settings", user.uid],
    queryFn: () => fetchPtPlatformSettings(user),
  });

  const [draft, setDraft] = useState<PlatformAccountSettingsDoc | null>(null);
  const [paystackWebhookSecret, setPaystackWebhookSecret] = useState("");
  const [internalServiceKey, setInternalServiceKey] = useState("");
  const [smtpRelayKey, setSmtpRelayKey] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settingsQuery.data?.settings) {
      setDraft(settingsQuery.data.settings);
    }
  }, [settingsQuery.data]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      await savePtPlatformSettings(user, {
        patch: draft,
        ...(paystackWebhookSecret.trim() || internalServiceKey.trim() || smtpRelayKey.trim()
          ? {
              secretUpdates: {
                ...(paystackWebhookSecret.trim()
                  ? { paystackWebhookSecret: paystackWebhookSecret.trim() }
                  : {}),
                ...(internalServiceKey.trim()
                  ? { internalServiceKey: internalServiceKey.trim() }
                  : {}),
                ...(smtpRelayKey.trim() ? { smtpRelayKey: smtpRelayKey.trim() } : {}),
              },
            }
          : {}),
      });
      setPaystackWebhookSecret("");
      setInternalServiceKey("");
      setSmtpRelayKey("");
      toast.success("Platform settings saved.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pt-settings", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["pt-overview", user.uid] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save platform settings.");
    } finally {
      setSaving(false);
    }
  }

  if (settingsQuery.isPending || !draft) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />;
  }

  const secretStatus = settingsQuery.data?.secretStatus;

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="text-xl font-semibold text-slate-50">Platform Account Settings</h2>
        <p className="mt-1 text-sm text-slate-400">
          Central authentication, registration, Discord linking, verification, and security
          configuration.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* General & Authentication Settings */}
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0f1623] p-5">
            <h3 className="text-sm font-semibold text-slate-100">
              General Website &amp; Verification Policy
            </h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-400">Site Name</label>
                <Input
                  value={draft.siteName}
                  disabled={!canEdit}
                  onChange={(e) => setDraft({ ...draft, siteName: e.target.value })}
                  className="border-slate-700 bg-slate-900 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Platform Tagline</label>
                <Input
                  value={draft.tagline}
                  disabled={!canEdit}
                  onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
                  className="border-slate-700 bg-slate-900 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Discord Invite URL</label>
                <Input
                  value={draft.discordInviteUrl}
                  disabled={!canEdit}
                  onChange={(e) => setDraft({ ...draft, discordInviteUrl: e.target.value })}
                  className="border-slate-700 bg-slate-900 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Maintenance Message</label>
                <Input
                  value={draft.maintenanceMessage}
                  disabled={!canEdit}
                  onChange={(e) => setDraft({ ...draft, maintenanceMessage: e.target.value })}
                  placeholder="Optional banner message shown during maintenance..."
                  className="border-slate-700 bg-slate-900 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0f1623] p-5">
            <h3 className="text-sm font-semibold text-slate-100">
              Registration, Auth &amp; Security Toggles
            </h3>
            <div className="space-y-2.5 text-xs text-slate-200">
              {(
                [
                  ["registrationOpen", "Allow New Account Registrations"],
                  ["requireEmailVerification", "Require Email Verification"],
                  ["allowGoogleAuth", "Enable Google Authentication"],
                  ["allowPasswordAuth", "Enable Email / Password Authentication"],
                  ["discordLinkingEnabled", "Enable Discord Account Linking"],
                  ["emailNotificationsEnabled", "Send Transactional Email Notifications"],
                  ["maintenanceMode", "Platform Maintenance Mode"],
                ] as const
              ).map(([field, label]) => (
                <label
                  key={field}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={Boolean(draft[field])}
                    onChange={(e) => setDraft({ ...draft, [field]: e.target.checked })}
                  />
                </label>
              ))}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="mb-1 block text-slate-400">Session Timeout (Hours)</label>
                  <Input
                    type="number"
                    min={1}
                    max={720}
                    disabled={!canEdit}
                    value={draft.securitySessionTimeoutHours}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        securitySessionTimeoutHours: Number(e.target.value || 72),
                      })
                    }
                    className="border-slate-700 bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Max Login Warnings</label>
                  <Input
                    type="number"
                    min={1}
                    max={25}
                    disabled={!canEdit}
                    value={draft.maxLoginWarnings}
                    onChange={(e) =>
                      setDraft({ ...draft, maxLoginWarnings: Number(e.target.value || 5) })
                    }
                    className="border-slate-700 bg-slate-900 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Protected Backend Secrets (Write-only, never readable) */}
        <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <KeyRound className="h-4 w-4 text-amber-400" /> Protected Backend Secrets
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Secrets are hashed/stored server-side only and are never returned readable to the
                browser.
              </p>
            </div>
          </div>

          {secretStatus && (
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6 text-xs">
              {(
                [
                  ["Paystack Secret", secretStatus.paystackSecretConfigured],
                  ["Paystack Public", secretStatus.paystackPublicConfigured],
                  ["Discord Bot", secretStatus.discordBotTokenConfigured],
                  ["Gmail OAuth", secretStatus.gmailOAuthConfigured],
                  ["Gemini AI", secretStatus.geminiApiKeyConfigured],
                  ["Firebase Admin", secretStatus.firebaseAdminConfigured],
                ] as const
              ).map(([name, configured]) => (
                <div
                  key={name}
                  className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2"
                >
                  <p className="text-slate-400">{name}</p>
                  <p
                    className={
                      configured
                        ? "mt-0.5 font-mono text-emerald-400"
                        : "mt-0.5 font-mono text-amber-400"
                    }
                  >
                    {configured ? "Configured" : "Not Set"}
                  </p>
                </div>
              ))}
            </div>
          )}

          {canEdit && (
            <div className="grid gap-3 md:grid-cols-3 text-xs">
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="Write-only: Update Paystack Webhook Secret"
                value={paystackWebhookSecret}
                onChange={(e) => setPaystackWebhookSecret(e.target.value)}
                className="border-slate-700 bg-slate-900 text-xs"
              />
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="Write-only: Update Internal Service Key"
                value={internalServiceKey}
                onChange={(e) => setInternalServiceKey(e.target.value)}
                className="border-slate-700 bg-slate-900 text-xs"
              />
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="Write-only: Update Email Relay Key"
                value={smtpRelayKey}
                onChange={(e) => setSmtpRelayKey(e.target.value)}
                className="border-slate-700 bg-slate-900 text-xs"
              />
            </div>
          )}
        </div>

        {canEdit && (
          <Button
            type="submit"
            disabled={saving}
            className="bg-emerald-600 text-xs text-white hover:bg-emerald-500"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save Platform Settings"}
          </Button>
        )}
      </form>
    </div>
  );
}
